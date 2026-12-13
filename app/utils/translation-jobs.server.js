// Connects the Language page to Shopify locales and the translation queue.
import prisma from "../db.server";
import languages from "../assets/data/languages.json";
import {
  enableShopLocale,
  getLocaleOverview,
  languageCodeForLocale,
  resolveShopLocale,
  shopLocalesForLanguage,
  unpublishShopLocale,
} from "./shop-locales.server";
import { kickTranslationWorker } from "./translation-worker.server";
import { TRANSLATION_STEPS } from "./translation-steps";

const ACTIVE_STATUSES = ["pending", "running"];
const KNOWN_LANGUAGE_CODES = new Set(languages.map((language) => language.code));

export function sanitizeLanguageCodes(codes) {
  if (!Array.isArray(codes)) return [];
  return [...new Set(codes.filter((code) => KNOWN_LANGUAGE_CODES.has(code)))];
}

/** App language codes of the languages that are live on the storefront (default excluded). */
export function getStoreLanguageCodes(overview) {
  return sanitizeLanguageCodes(
    overview.shopLocales
      .filter((shopLocale) => shopLocale.published && !shopLocale.primary)
      .map((shopLocale) => languageCodeForLocale(shopLocale.locale)),
  );
}

/**
 * The Language page's active list: what the merchant saved in the app plus every
 * language already live in Shopify, so languages turned on elsewhere show up too.
 * A translated language the merchant later turned off in Shopify is left out, so
 * saving the page doesn't switch it back on.
 */
export function getActiveLanguageCodes({ savedCodes, overview, statuses = {} }) {
  if (!overview) return sanitizeLanguageCodes(savedCodes);
  const turnedOffInShopify = (code) =>
    statuses[code]?.status === "completed" &&
    !shopLocalesForLanguage(code, overview.shopLocales).some((shopLocale) => shopLocale.published);

  return sanitizeLanguageCodes([
    ...sanitizeLanguageCodes(savedCodes),
    ...getStoreLanguageCodes(overview),
  ]).filter((code) => !turnedOffInShopify(code));
}

// Keeps only the newest record per language: the queue doesn't need history.
async function recordJob(shop, languageCode, locale, { status = "pending", lastError = null } = {}) {
  await prisma.languageTranslationJob.deleteMany({
    where: { shop, languageCode, status: { notIn: ACTIVE_STATUSES } },
  });
  return prisma.languageTranslationJob.create({
    data: {
      shop,
      languageCode,
      locale,
      status,
      lastError,
      finishedAt: status === "pending" ? null : new Date(),
    },
  });
}

async function prepareLanguage(admin, shop, languageCode, overview, { force }) {
  const locale = resolveShopLocale(languageCode, overview.availableLocales, overview.shopLocales);
  if (!locale) {
    const name = languages.find((language) => language.code === languageCode)?.name || languageCode;
    const error = `Shopify doesn't support ${name}.`;
    await recordJob(shop, languageCode, languageCode, { status: "failed", lastError: error });
    return { languageCode, queued: false, error };
  }

  if (overview.primaryLocale?.locale === locale) {
    const latest = await prisma.languageTranslationJob.findFirst({ where: { shop, languageCode } });
    if (latest?.status !== "primary") await recordJob(shop, languageCode, locale, { status: "primary" });
    return { languageCode, locale, queued: false };
  }

  const active = await prisma.languageTranslationJob.findFirst({
    where: { shop, languageCode, status: { in: ACTIVE_STATUSES } },
  });
  if (active) return { languageCode, locale, queued: false };

  const shopLocale = overview.shopLocales.find((item) => item.locale === locale);
  if (!force && shopLocale?.published) {
    const latest = await prisma.languageTranslationJob.findFirst({
      where: { shop, languageCode },
      orderBy: { createdAt: "desc" },
    });
    if (latest?.status === "completed") return { languageCode, locale, queued: false };
  }

  if (!shopLocale) {
    try {
      await enableShopLocale(admin, locale);
      overview.shopLocales.push({ locale, primary: false, published: false });
    } catch (error) {
      await recordJob(shop, languageCode, locale, { status: "failed", lastError: error.message });
      return { languageCode, locale, queued: false, error: error.message };
    }
  }

  await recordJob(shop, languageCode, locale);
  return { languageCode, locale, queued: true };
}

/**
 * Applies a change to the active language list: enables and queues translation
 * for languages that need it, and hides removed languages from the storefront.
 * Translations are kept, so turning a language back on is quick.
 */
export async function syncActiveLanguages({ admin, shop, previousCodes, nextCodes, overview }) {
  const previous = sanitizeLanguageCodes(previousCodes);
  const next = sanitizeLanguageCodes(nextCodes);
  const removed = previous.filter((code) => !next.includes(code));
  const localeOverview = overview || (await getLocaleOverview(admin));
  const errors = [];

  for (const languageCode of removed) {
    await prisma.languageTranslationJob.updateMany({
      where: { shop, languageCode, status: { in: ACTIVE_STATUSES } },
      data: { status: "cancelled", finishedAt: new Date() },
    });

    const liveLocales = shopLocalesForLanguage(languageCode, localeOverview.shopLocales).filter(
      (shopLocale) => shopLocale.published && !shopLocale.primary,
    );
    for (const shopLocale of liveLocales) {
      try {
        await unpublishShopLocale(admin, shopLocale.locale);
        shopLocale.published = false;
      } catch (error) {
        errors.push(error.message);
      }
    }
  }

  const { errors: queueErrors } = await queueLanguages(admin, shop, next, localeOverview);
  return { errors: [...errors, ...queueErrors] };
}

async function queueLanguages(admin, shop, codes, overview) {
  const errors = [];
  let queued = 0;
  for (const languageCode of codes) {
    const result = await prepareLanguage(admin, shop, languageCode, overview, { force: false });
    if (result.error) errors.push(result.error);
    if (result.queued) queued += 1;
  }
  if (queued) kickTranslationWorker();
  return { errors, queued };
}

/** Queues every active language that isn't translated yet (or whose last run failed). */
export async function translateLanguages({ admin, shop, codes, overview }) {
  const localeOverview = overview || (await getLocaleOverview(admin));
  return queueLanguages(admin, shop, sanitizeLanguageCodes(codes), localeOverview);
}

/** Translates new and changed content for one active language. */
export async function requestTranslation({ admin, shop, languageCode }) {
  if (!KNOWN_LANGUAGE_CODES.has(languageCode)) throw new Error("Unknown language.");
  const overview = await getLocaleOverview(admin);
  const result = await prepareLanguage(admin, shop, languageCode, overview, { force: true });
  if (result.queued) kickTranslationWorker();
  return result;
}

function serializeJob(job) {
  return {
    languageCode: job.languageCode,
    locale: job.locale,
    status: job.status,
    stepIndex: Math.min(job.stepIndex, TRANSLATION_STEPS.length),
    totalSteps: TRANSLATION_STEPS.length,
    processedResources: job.processedResources,
    translatedFields: job.translatedFields,
    failedFields: job.failedFields,
    lastError: job.lastError,
    finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
  };
}

/** Latest job for every language of a shop, keyed by language code. */
export async function getTranslationStatuses(shop) {
  const jobs = await prisma.languageTranslationJob.findMany({
    where: { shop },
    orderBy: [{ languageCode: "asc" }, { createdAt: "desc" }],
    distinct: ["languageCode"],
  });
  if (jobs.some((job) => ACTIVE_STATUSES.includes(job.status))) kickTranslationWorker();
  return Object.fromEntries(jobs.map((job) => [job.languageCode, serializeJob(job)]));
}

export async function cancelShopTranslations(shop) {
  await prisma.languageTranslationJob.updateMany({
    where: { shop, status: { in: ACTIVE_STATUSES } },
    data: { status: "cancelled", finishedAt: new Date() },
  });
}

export async function deleteShopTranslationJobs(shop) {
  await prisma.languageTranslationJob.deleteMany({ where: { shop } });
}
