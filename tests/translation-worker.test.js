import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import process from "node:process";
import test from "node:test";
import { createContext, SourceTextModule, SyntheticModule } from "node:vm";
import * as adminGraphql from "../app/utils/admin-graphql.server.js";
import * as gemini from "../app/utils/gemini.server.js";
import * as translationContent from "../app/utils/translation-content.js";

const workerSource = await readFile(
  new URL("../app/utils/translation-worker.server.js", import.meta.url),
  "utf8",
);

async function runWorker(
  t,
  {
    rotateOnUnauthorized = false,
    rejectSave = false,
    renewDuringTranslation = false,
    extraProducts = 0,
    saveLatencyMs = 0,
  } = {},
) {
  const errors = [];
  const job = {
    id: "job",
    shop: "store.myshopify.com",
    locale: "fr",
    status: "pending",
    stepIndex: 0,
    cursor: null,
  };
  const writes = [];
  const checkpoints = [];
  const fetched = [];
  const calls = [];
  const timeline = [];
  const attempts = [];
  let inFlightSaves = 0;
  let peakSaves = 0;
  let accessToken = "initial-token";
  let sessionLoads = 0;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });
  const prisma = {
    languageTranslationJob: {
      findFirst: async () => (job.status === "pending" ? { ...job } : null),
      findUnique: async () => ({ status: job.status }),
      update: async () => {},
      updateMany: async ({ where, data }) => {
        if (where.status !== job.status) return { count: 0 };
        if (data.processedResources) {
          timeline.push("checkpoint");
          checkpoints.push([
            data.stepIndex,
            data.cursor,
            data.processedResources.increment,
          ]);
        }
        Object.assign(job, data);
        if (data.status === "completed" || data.status === "failed") finish();
        return { count: 1 };
      },
    },
  };
  const node = (resourceId, value, existing) => ({
    resourceId,
    translatableContent: [
      { key: "title", value, type: "STRING", digest: `digest-${resourceId}` },
    ],
    translations: existing
      ? [{ key: "title", value: existing, outdated: false }]
      : [],
  });
  const pages = new Map([
    ["SHOP:null", { nodes: [node("shop", "Welcome")], pageInfo: {} }],
    [
      "PRODUCT:null",
      {
        nodes: [
          node("product-1", "Shopping cart"),
          node("existing", "Size", "Taille"),
        ],
        pageInfo: { hasNextPage: true, endCursor: "next" },
      },
    ],
    [
      "PRODUCT:next",
      {
        nodes: [
          node("product-2", "Shopping cart"),
          ...Array.from({ length: extraProducts }, (_, index) =>
            node(`extra-${index}`, "Shopping cart"),
          ),
        ],
        pageInfo: {},
      },
    ],
  ]);
  const resolveQuery = async (query, variables) => {
    if (query.includes("query TranslationJobContext"))
      return {
        shop: { name: "Example" },
        shopLocales: [
          { locale: "en", name: "English", primary: true },
          { locale: "fr", name: "French" },
        ],
      };
    if (query.includes("query TranslatableResourcesPage")) {
      const key = `${variables.resourceType}:${variables.after}`;
      fetched.push(key);
      return { translatableResources: pages.get(key) };
    }
    assert.match(query, /mutation RegisterTranslations/);
    inFlightSaves += 1;
    peakSaves = Math.max(peakSaves, inFlightSaves);
    if (saveLatencyMs) {
      await new Promise((resolve) => setTimeout(resolve, saveLatencyMs));
    }
    inFlightSaves -= 1;
    timeline.push("write");
    writes.push([
      variables.resourceId,
      variables.translations[0].value,
      variables.translations[0].translatableContentDigest,
    ]);
    return { translationsRegister: { translations: [{ key: "title" }] } };
  };

  const env = {
    GEMINI_API_KEY: "test-key",
    GEMINI_MODELS: "gemini-3.5-flash-lite",
    GEMINI_MODEL: "",
  };
  const previous = Object.entries(env).map(([key]) => [key, process.env[key]]);
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  t.mock.method(global, "fetch", async (_url, options) => {
    const payload = JSON.parse(options.body);
    const { items } = JSON.parse(payload.contents[0].parts[0].text);
    calls.push(items.map(({ text }) => text));
    if (renewDuringTranslation) accessToken = "new-token";
    const text = JSON.stringify({
      translations: items.map(({ id, text }) => ({ id, text: `FR ${text}` })),
    });
    return Response.json({
      candidates: [{ content: { parts: [{ text }] } }],
    });
  });

  const dependencies = {
    "../db.server": { default: prisma },
    "../shopify.server": {
      unauthenticated: {
        admin: async (shop) => {
          assert.equal(shop, job.shop);
          sessionLoads += 1;
          const token = accessToken;
          return {
            session: { accessToken: token },
            admin: {
              graphql: async (query, { variables }) => {
                if (query.includes("mutation RegisterTranslations")) {
                  attempts.push({ token, variables });
                  if (token === "initial-token" && rejectSave) {
                    if (rotateOnUnauthorized) accessToken = "new-token";
                    throw Object.assign(
                      new Error(
                        "Received an error response (401) from Shopify",
                      ),
                      {
                        response: {
                          code: 401,
                          body: { errors: { networkStatusCode: 401 } },
                        },
                      },
                    );
                  }
                }
                return Response.json({
                  data: await resolveQuery(query, variables),
                });
              },
            },
          };
        },
      },
    },
    "./admin-graphql.server": adminGraphql,
    "./gemini.server": gemini,
    "./shop-locales.server": {
      publishShopLocale: async () => timeline.push("publish"),
    },
    "./translation-content": translationContent,
    "./translation-steps": {
      TRANSLATION_STEPS: [{ type: "SHOP" }, { type: "PRODUCT" }],
    },
  };
  const context = createContext({
    console: { warn: console.warn, error: (_, error) => errors.push(error) },
    setTimeout,
    setInterval,
    clearInterval,
  });
  context.global = context;
  const worker = new SourceTextModule(workerSource, { context });
  await worker.link((path) => {
    const entries = Object.entries(dependencies[path]);
    return new SyntheticModule(
      entries.map(([name]) => name),
      function load() {
        for (const [name, value] of entries) this.setExport(name, value);
      },
      { context },
    );
  });
  await worker.evaluate();
  worker.namespace.kickTranslationWorker();
  await finished;

  return {
    job,
    writes,
    checkpoints,
    fetched,
    calls,
    timeline,
    attempts,
    sessionLoads,
    errors,
    peakSaves,
  };
}

test(
  "the worker combines small Shopify pages and checkpoints after writing translations",
  { timeout: 5_000 },
  async (t) => {
    const { job, fetched, calls, writes, checkpoints, timeline, errors } =
      await runWorker(t);
    assert.deepEqual(errors, []);
    assert.equal(job.status, "completed");
    assert.deepEqual(fetched, ["SHOP:null", "PRODUCT:null", "PRODUCT:next"]);
    assert.deepEqual(calls, [["Welcome", "Shopping cart"]]);
    assert.deepEqual(writes, [
      ["shop", "FR Welcome", "digest-shop"],
      ["product-1", "FR Shopping cart", "digest-product-1"],
      ["product-2", "FR Shopping cart", "digest-product-2"],
    ]);
    assert.deepEqual(checkpoints, [[2, null, 4]]);
    assert.deepEqual(timeline, [
      "write",
      "write",
      "write",
      "checkpoint",
      "publish",
    ]);
  },
);

test(
  "the worker overlaps Shopify writes while keeping the Gemini request count unchanged",
  { timeout: 10_000 },
  async (t) => {
    const { job, calls, writes, checkpoints, peakSaves } = await runWorker(t, {
      extraProducts: 9,
      saveLatencyMs: 550,
    });

    assert.equal(job.status, "completed");
    assert.equal(calls.length, 1);
    assert.equal(writes.length, 12);
    assert.ok(
      peakSaves > 1 && peakSaves <= 4,
      `Expected bounded concurrent writes, got ${peakSaves}`,
    );
    assert.deepEqual(checkpoints, [[2, null, 13]]);
  },
);

test(
  "the worker picks up the updated offline token before saving after an AI wait",
  { timeout: 5_000 },
  async (t) => {
    const { job, calls, attempts } = await runWorker(t, {
      rejectSave: true,
      renewDuringTranslation: true,
    });

    assert.equal(job.status, "completed");
    assert.equal(calls.length, 1);
    assert.deepEqual(
      attempts.map(({ token }) => token),
      ["new-token", "new-token", "new-token"],
    );
  },
);

test(
  "the worker retries the same Shopify mutation once if a new token becomes available after 401",
  { timeout: 5_000 },
  async (t) => {
    const { job, calls, attempts, writes } = await runWorker(t, {
      rejectSave: true,
      rotateOnUnauthorized: true,
    });

    assert.equal(job.status, "completed");
    assert.equal(calls.length, 1);
    assert.deepEqual(
      attempts.map(({ token }) => token),
      ["initial-token", "new-token", "new-token", "new-token"],
    );
    assert.deepEqual(attempts[0].variables, attempts[1].variables);
    assert.equal(writes.length, 3);
  },
);

test(
  "an unrecoverable Shopify 401 stops the job without advancing its checkpoint or publishing",
  { timeout: 5_000 },
  async (t) => {
    const {
      job,
      writes,
      checkpoints,
      timeline,
      attempts,
      sessionLoads,
      errors,
    } = await runWorker(t, { rejectSave: true });

    assert.equal(job.status, "failed");
    assert.match(job.lastError, /Reopen the app from Shopify Admin/);
    assert.equal(errors[0].status, 401);
    assert.equal(attempts.length, 1);
    assert.equal(sessionLoads, 6);
    assert.deepEqual(writes, []);
    assert.deepEqual(checkpoints, []);
    assert.deepEqual(timeline, []);
  },
);
