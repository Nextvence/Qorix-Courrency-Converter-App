// Background worker that translates a shop's content with Gemini and saves it
// with translationsRegister. Jobs live in the LanguageTranslationJob table, so a restart
// resumes from the last saved step and cursor.
import prisma from "../db.server";
import { unauthenticated } from "../shopify.server";
import {
  adminQuery,
  createOfflineAdmin,
  isShopifySessionError,
  userErrorMessage,
} from "./admin-graphql.server";
import { GeminiQuotaError, translateTexts } from "./gemini.server";
import { publishShopLocale } from "./shop-locales.server";
import { collectCandidates, rebuildValue } from "./translation-content";
import { TRANSLATION_STEPS } from "./translation-steps";

const MAX_PARALLEL_JOBS = 2;
// A running job refreshes heartbeatAt every minute; one silent for longer than
// this belongs to a server that stopped, so another runner may resume it.
const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const STALE_JOB_MS = 5 * 60 * 1000;
const PAGE_SIZE = 50;
// Fill a Gemini batch across small Shopify pages while bounding how much work is buffered.
const PAGES_PER_WINDOW = 4;
const FIELDS_PER_SLICE = 480;
const TRANSLATIONS_PER_MUTATION = 100;
const PARALLEL_TRANSLATION_WRITES = 4;
// Share about seven mutation starts per second across the store's language jobs.
const SHOP_WRITE_INTERVAL_MS = 150;
// While Gemini's limits are used up, check this often whether the job was cancelled.
const QUOTA_WAIT_CHECK_MS = 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const JOB_CONTEXT_QUERY = `#graphql
  query TranslationJobContext {
    shop {
      name
    }
    shopLocales {
      locale
      name
      primary
      published
    }
    themes(first: 1, roles: [MAIN]) {
      nodes {
        id
      }
    }
  }`;

const RESOURCES_PAGE_QUERY = `#graphql
  query TranslatableResourcesPage(
    $resourceType: TranslatableResourceType!
    $locale: String!
    $first: Int!
    $after: String
  ) {
    translatableResources(first: $first, resourceType: $resourceType, after: $after) {
      nodes {
        resourceId
        translatableContent {
          key
          value
          digest
          type
        }
        translations(locale: $locale) {
          key
          value
          outdated
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }`;

const SINGLE_RESOURCE_QUERY = `#graphql
  query TranslatableResourceById($resourceId: ID!, $locale: String!) {
    translatableResource(resourceId: $resourceId) {
      resourceId
      translatableContent {
        key
        value
        digest
        type
      }
      translations(locale: $locale) {
        key
        value
        outdated
      }
    }
  }`;

const REGISTER_TRANSLATIONS_MUTATION = `#graphql
  mutation RegisterTranslations($resourceId: ID!, $translations: [TranslationInput!]!) {
    translationsRegister(resourceId: $resourceId, translations: $translations) {
      translations {
        key
      }
      userErrors {
        field
        message
      }
    }
  }`;

const workerState = (global.__qorixTranslationWorker ??= {
  activeRunners: 0,
  booted: false,
});
const shopWriteSchedules = new Map();

const chunk = (items, size) => {
  const chunks = [];
  for (let index = 0; index < items.length; index += size)
    chunks.push(items.slice(index, index + size));
  return chunks;
};

/** Starts runners until MAX_PARALLEL_JOBS are working through the queue. */
export function kickTranslationWorker() {
  while (workerState.activeRunners < MAX_PARALLEL_JOBS) {
    workerState.activeRunners += 1;
    runWorker()
      .catch((error) => console.error("[translation] Worker stopped:", error))
      .finally(() => {
        workerState.activeRunners -= 1;
      });
  }
}

async function runWorker() {
  for (;;) {
    const job = await claimNextJob();
    if (!job) return;
    await runJob(job);
  }
}

async function claimNextJob() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const staleBefore = new Date(Date.now() - STALE_JOB_MS);
    const candidate = await prisma.languageTranslationJob.findFirst({
      where: {
        OR: [
          { status: "pending" },
          { status: "running", heartbeatAt: { lt: staleBefore } },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
    if (!candidate) return null;

    const now = new Date();
    const { count } = await prisma.languageTranslationJob.updateMany({
      where: {
        id: candidate.id,
        status: candidate.status,
        updatedAt: candidate.updatedAt,
      },
      data: {
        status: "running",
        heartbeatAt: now,
        startedAt: candidate.startedAt ?? now,
        lastError: null,
      },
    });
    if (count === 1) return { ...candidate, status: "running" };
  }
  return null;
}

async function isStillRunning(jobId) {
  const job = await prisma.languageTranslationJob.findUnique({
    where: { id: jobId },
    select: { status: true },
  });
  return job?.status === "running";
}

function friendlyError(error) {
  if (error?.status === 401) {
    return "Shopify rejected the app's connection. Reopen the app from Shopify Admin, then retry the translation.";
  }
  const message = error?.message || String(error);
  return message.length > 500 ? `${message.slice(0, 497)}...` : message;
}

async function runJob(job) {
  const writeSchedule = shopWriteSchedules.get(job.shop) ?? {
    jobs: 0,
    nextWriteAt: 0,
  };
  shopWriteSchedules.set(job.shop, writeSchedule);
  writeSchedule.jobs += 1;

  const heartbeatTimer = setInterval(() => {
    prisma.languageTranslationJob
      .updateMany({
        where: { id: job.id, status: "running" },
        data: { heartbeatAt: new Date() },
      })
      .catch((error) =>
        console.warn(
          `[translation] Heartbeat failed for ${job.id}: ${error.message}`,
        ),
      );
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref?.();

  try {
    const admin = createOfflineAdmin(job.shop, unauthenticated.admin);
    const context = await loadJobContext(admin, job);
    const finished = await translateAllSteps(admin, job, {
      ...context,
      writeSchedule,
    });
    if (!finished || !(await isStillRunning(job.id))) return;

    // A language that's already live keeps the markets the merchant chose for it.
    if (!context.targetPublished) await publishShopLocale(admin, job.locale);
    await prisma.languageTranslationJob.updateMany({
      where: { id: job.id, status: "running" },
      data: {
        status: "completed",
        stepIndex: TRANSLATION_STEPS.length,
        cursor: null,
        finishedAt: new Date(),
        heartbeatAt: new Date(),
      },
    });
  } catch (error) {
    console.error(
      `[translation] Job ${job.id} (${job.shop}, ${job.locale}) failed:`,
      error,
    );
    await prisma.languageTranslationJob.updateMany({
      where: { id: job.id, status: "running" },
      data: {
        status: "failed",
        finishedAt: new Date(),
        lastError: friendlyError(error),
      },
    });
  } finally {
    clearInterval(heartbeatTimer);
    writeSchedule.jobs -= 1;
    if (writeSchedule.jobs === 0) shopWriteSchedules.delete(job.shop);
  }
}

async function loadJobContext(admin, job) {
  const data = await adminQuery(admin, JOB_CONTEXT_QUERY);
  const primary = data.shopLocales.find((shopLocale) => shopLocale.primary);
  const target = data.shopLocales.find(
    (shopLocale) => shopLocale.locale === job.locale,
  );
  if (!target)
    throw new Error(`${job.locale} isn't enabled on the store any more.`);

  return {
    sourceLanguage: primary
      ? `${primary.name} (${primary.locale})`
      : "the store's default language",
    targetLanguage: `${target.name} (${target.locale})`,
    targetPublished: Boolean(target.published),
    protectedTerms: [data.shop?.name].filter(Boolean),
    mainThemeId: data.themes?.nodes?.[0]?.id || null,
    // Source text -> translation. Text repeated across products, menus and the
    // theme ("Add to cart", "Size") is sent to Gemini once per job.
    memory: new Map(),
  };
}

function quotaPauseNote(retryAt) {
  const time = retryAt.toISOString().slice(0, 16).replace("T", " ");
  return `All translation models are temporarily unavailable. Translation will retry automatically at ${time} UTC.`;
}

/**
 * Waits until Gemini has quota again. Returns false if the job was cancelled meanwhile.
 * The heartbeat keeps running, so the job isn't treated as abandoned.
 */
async function waitForQuota(job, retryAt) {
  console.warn(
    `[translation] Job ${job.id} paused until ${retryAt.toISOString()}: Gemini quota used up.`,
  );
  await prisma.languageTranslationJob.updateMany({
    where: { id: job.id, status: "running" },
    data: { lastError: quotaPauseNote(retryAt), heartbeatAt: new Date() },
  });

  while (Date.now() < retryAt.getTime()) {
    await sleep(Math.min(QUOTA_WAIT_CHECK_MS, retryAt.getTime() - Date.now()));
    if (!(await isStillRunning(job.id))) return false;
  }

  await prisma.languageTranslationJob.updateMany({
    where: { id: job.id, status: "running" },
    data: { lastError: null, heartbeatAt: new Date() },
  });
  return true;
}

/** Translates one slice, pausing while every Gemini model is out of quota. Null if cancelled. */
async function translateSlice(job, context, items) {
  for (;;) {
    try {
      return await translateTexts({
        items,
        sourceLanguage: context.sourceLanguage,
        targetLanguage: context.targetLanguage,
        protectedTerms: context.protectedTerms,
        memory: context.memory,
      });
    } catch (error) {
      if (!(error instanceof GeminiQuotaError)) throw error;
      // Texts translated before the limit hit are kept in context.memory and not sent again.
      if (!(await waitForQuota(job, error.retryAt))) return null;
    }
  }
}

async function translateAllSteps(admin, job, context) {
  let { stepIndex, cursor } = job;
  let fields = [];
  let pages = 0;
  let resources = 0;

  while (stepIndex < TRANSLATION_STEPS.length) {
    if (!(await isStillRunning(job.id))) return false;

    const step = TRANSLATION_STEPS[stepIndex];
    let page;
    try {
      page = await fetchResourcePage(admin, step, job.locale, cursor, context);
    } catch (error) {
      if (!error.accessDenied || isShopifySessionError(error)) throw error;
      console.warn(
        `[translation] Skipping ${step.type} for ${job.shop}: ${error.message}`,
      );
    }
    if (page) {
      fields = fields.concat(collectCandidates(page.nodes, fields.length));
      resources += page.nodes.length;
    }
    cursor = page?.hasNextPage ? page.endCursor : null;
    if (!cursor) stepIndex += 1;
    pages += 1;

    if (
      fields.length > 0 &&
      fields.length < FIELDS_PER_SLICE &&
      pages < PAGES_PER_WINDOW &&
      stepIndex < TRANSLATION_STEPS.length
    )
      continue;

    if (!(await translateFields(admin, fields, job, context))) return false;
    const { count } = await prisma.languageTranslationJob.updateMany({
      where: { id: job.id, status: "running" },
      data: {
        stepIndex,
        cursor,
        processedResources: { increment: resources },
        heartbeatAt: new Date(),
      },
    });
    if (!count) return false;
    fields = [];
    pages = 0;
    resources = 0;
  }
  return true;
}

async function fetchResourcePage(admin, step, locale, cursor, context) {
  if (step.mainThemeOnly) {
    if (!context.mainThemeId)
      return { nodes: [], hasNextPage: false, endCursor: null };
    const data = await adminQuery(admin, SINGLE_RESOURCE_QUERY, {
      resourceId: context.mainThemeId,
      locale,
    });
    const resource = data.translatableResource;
    return {
      nodes: resource ? [resource] : [],
      hasNextPage: false,
      endCursor: null,
    };
  }

  const data = await adminQuery(admin, RESOURCES_PAGE_QUERY, {
    resourceType: step.type,
    locale,
    first: PAGE_SIZE,
    after: cursor || null,
  });
  const connection = data.translatableResources;
  return {
    nodes: connection?.nodes || [],
    hasNextPage: Boolean(connection?.pageInfo?.hasNextPage),
    endCursor: connection?.pageInfo?.endCursor || null,
  };
}

async function registerTranslations(admin, resourceId, translations) {
  try {
    const data = await adminQuery(admin, REGISTER_TRANSLATIONS_MUTATION, {
      resourceId,
      translations,
    });
    const payload = data.translationsRegister;
    const message = userErrorMessage(payload?.userErrors);
    if (message) console.warn(`[translation] ${resourceId}: ${message}`);
    return payload?.translations?.length ?? 0;
  } catch (error) {
    if (
      error.accessDenied ||
      isShopifySessionError(error) ||
      error.throttled ||
      error.status === 429
    )
      throw error;
    console.warn(
      `[translation] Couldn't save translations for ${resourceId}: ${error.message}`,
    );
    return 0;
  }
}

async function translateFields(admin, fields, job, context) {
  for (const slice of chunk(fields, FIELDS_PER_SLICE)) {
    if (!(await isStillRunning(job.id))) return false;

    const results = await translateSlice(
      job,
      context,
      slice.flatMap((field) => field.parts),
    );
    if (!results || !(await isStillRunning(job.id))) return false;

    let failed = 0;
    const byResource = new Map();
    for (const field of slice) {
      const translatedTexts = field.parts.map((part) => results.get(part.id));
      if (translatedTexts.some((text) => text === undefined)) {
        failed += 1;
        continue;
      }
      if (!byResource.has(field.resourceId))
        byResource.set(field.resourceId, []);
      byResource.get(field.resourceId).push({
        locale: job.locale,
        key: field.key,
        value: rebuildValue(field, translatedTexts),
        translatableContentDigest: field.digest,
      });
    }

    let translated = 0;
    const { writeSchedule } = context;
    const resources = byResource.entries();
    let cancelled = false;
    let writeError;
    const writeResources = async () => {
      try {
        for (const [resourceId, inputs] of resources) {
          // Keep batches for a single resource ordered while different resources can overlap.
          for (const group of chunk(inputs, TRANSLATIONS_PER_MUTATION)) {
            if (cancelled || writeError) return;
            const now = Date.now();
            const startAt = Math.max(now, writeSchedule.nextWriteAt);
            writeSchedule.nextWriteAt = startAt + SHOP_WRITE_INTERVAL_MS;
            if (startAt > now) await sleep(startAt - now);
            if (cancelled || writeError) return;
            if (!(await isStillRunning(job.id))) {
              cancelled = true;
              return;
            }
            if (cancelled || writeError) return;

            const saved = await registerTranslations(admin, resourceId, group);
            translated += saved;
            failed += group.length - saved;
          }
        }
      } catch (error) {
        writeError ??= error;
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(byResource.size, PARALLEL_TRANSLATION_WRITES) },
        writeResources,
      ),
    );
    // Drain scheduled/in-flight writes before failing the job and leaving its cursor in place.
    if (writeError) throw writeError;
    if (cancelled) return false;

    await prisma.languageTranslationJob.update({
      where: { id: job.id },
      data: {
        translatedFields: { increment: translated },
        failedFields: { increment: failed },
        heartbeatAt: new Date(),
      },
    });
  }
  return true;
}

// Resume jobs that were queued or running when the server last stopped.
if (!workerState.booted) {
  workerState.booted = true;
  const timer = setTimeout(() => kickTranslationWorker(), 15_000);
  timer.unref?.();
}
