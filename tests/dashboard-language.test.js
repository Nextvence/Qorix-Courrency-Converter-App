import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createContext,
  runInNewContext,
  SourceTextModule,
  SyntheticModule,
} from "node:vm";

async function loadModule(file, dependencies) {
  const context = createContext({ console, Response });
  const makeDependency = (name) => {
    const exports = dependencies[name];
    assert.ok(exports, name);
    return new SyntheticModule(
      Object.keys(exports),
      function () {
        for (const [key, value] of Object.entries(exports))
          this.setExport(key, value);
      },
      { context },
    );
  };
  const source = await readFile(new URL(file, import.meta.url), "utf8");
  const module = new SourceTextModule(source, {
    context,
    importModuleDynamically: async (name) => {
      const dependency = makeDependency(name);
      await dependency.link(makeDependency);
      await dependency.evaluate();
      return dependency;
    },
  });
  await module.link(makeDependency);
  await module.evaluate();
  return module.namespace;
}

test("fallback options use the store primary language and published Shopify locales", async () => {
  const languages = JSON.parse(
    await readFile(
      new URL("../app/assets/data/languages.json", import.meta.url),
    ),
  );
  const { getPublishedLanguageOptions, getFallbackLanguageValue } =
    await loadModule("../app/utils/shop-locales.server.js", {
      "../assets/data/languages.json": { default: languages },
      "./admin-graphql.server": {
        adminQuery: () => {},
        isShopifySessionError: () => {},
        userErrorMessage: () => {},
      },
    });
  const options = getPublishedLanguageOptions([
    { locale: "de", name: "German", primary: true, published: true },
    { locale: "fr", name: "French", published: true },
    { locale: "pt-PT", name: "Portuguese", published: true },
    { locale: "hi", name: "Hindi", published: false },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(options)), [
    { value: "", label: "German (Store default)" },
    { value: "fr", label: "French" },
    { value: "pt-PT", label: "Portuguese" },
  ]);
  assert.equal(getFallbackLanguageValue(options, "pt"), "pt-PT");
  assert.equal(getFallbackLanguageValue(options, "hi"), "");
});

test("collects real language events separately from currency events for the authenticated shop", async () => {
  const written = [];
  const { action } = await loadModule("../app/routes/api.analytics.jsx", {
    "../shopify.server": {
      authenticate: {
        public: {
          appProxy: async () => ({ session: { shop: "store.myshopify.com" } }),
        },
      },
    },
    "../utils/analytics.server": {
      recordAnalyticsEvent: async (event) => written.push(event),
    },
  });
  const request = (payload) =>
    new Request("https://example.com/api/analytics", {
      method: "POST",
      body: JSON.stringify({ visitorId: "visitor-1", ...payload }),
    });
  assert.equal(
    (
      await action({
        request: request({
          eventType: "language_switch_manual",
          source: "manual",
          shop: "other.myshopify.com",
        }),
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await action({
        request: request({
          eventType: "currency_switch_manual",
          source: "manual",
          currencyCode: "eur",
        }),
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await action({
        request: request({
          eventType: "currency_switch_auto",
          currencyCode: "INVALID",
        }),
      })
    ).status,
    400,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(written)), [
    {
      shop: "store.myshopify.com",
      visitorId: "visitor-1",
      eventType: "language_switch_manual",
      currencyCode: null,
      source: "manual",
    },
    {
      shop: "store.myshopify.com",
      visitorId: "visitor-1",
      eventType: "currency_switch_manual",
      currencyCode: "EUR",
      source: "manual",
    },
  ]);

  const rows = [
    ...written.map((event) => ({
      ...event,
      createdAt: new Date("2026-12-08"),
    })),
    {
      shop: "store.myshopify.com",
      visitorId: "visitor-2",
      eventType: "language_switch_auto",
      createdAt: new Date("2026-12-03"),
    },
    {
      shop: "other.myshopify.com",
      visitorId: "visitor-3",
      eventType: "language_switch_manual",
      createdAt: new Date("2026-12-08"),
    },
  ];
  const filter = (where) =>
    rows.filter(
      (row) =>
        row.shop === where.shop &&
        (!where.eventType ||
          (typeof where.eventType === "string"
            ? row.eventType === where.eventType
            : where.eventType.in.includes(row.eventType))) &&
        (!where.createdAt ||
          (row.createdAt >= where.createdAt.gte &&
            (!where.createdAt.lt || row.createdAt < where.createdAt.lt))),
    );
  const { getAnalyticsSummary } = await loadModule(
    "../app/utils/analytics.server.js",
    {
      "../db.server": {
        default: {
          analyticsEvent: {
            count: async ({ where }) => filter(where).length,
            findFirst: async ({ where }) => filter(where)[0],
            groupBy: async ({ where, by }) =>
              [...new Set(filter(where).map((row) => row[by[0]]))].map(
                (value) => ({ [by[0]]: value }),
              ),
          },
        },
      },
    },
  );
  const summary = await getAnalyticsSummary({
    shop: "store.myshopify.com",
    currentWeekStart: new Date("2026-12-04"),
    previousWeekStart: new Date("2026-11-27"),
  });
  assert.equal(summary.sessionsThisWeek, 1);
  assert.equal(summary.currencySwitches, 1);
  assert.equal(summary.languageSwitches, 2);
  assert.equal(summary.languageSwitchesThisWeek, 1);
  assert.equal(summary.languageSwitchesPreviousWeek, 1);
});

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test("storefront consent gates analytics and overlapping widget views count once", async () => {
  const source = await readFile(
    new URL(
      "../extensions/app-embed/assets/qorix-storefront-analytics.js",
      import.meta.url,
    ),
    "utf8",
  );
  const requests = [];
  let allowed = false;
  const window = {
    Shopify: { customerPrivacy: { analyticsProcessingAllowed: () => allowed } },
    crypto: { randomUUID: () => "visitor-1" },
  };
  runInNewContext(source, {
    window,
    sessionStorage: storage(),
    fetch: async (url, options) => {
      requests.push({ url, ...JSON.parse(options.body) });
      return Response.json({ ok: true });
    },
  });
  const { trackView, track } = window.QorixStorefrontAnalytics;
  await trackView();
  assert.deepEqual(requests, []);
  allowed = true;
  await Promise.all([trackView(), trackView()]);
  await trackView();
  await track({ eventType: "language_switch_auto", source: "fallback" });
  assert.deepEqual(
    requests.map(({ eventType }) => eventType),
    ["widget_view", "language_switch_auto"],
  );
  assert.ok(
    requests.every(
      ({ visitorId, url }) =>
        visitorId === "visitor-1" &&
        url === "/apps/currency-converter/analytics",
    ),
  );
});

test("storefront fallback uses Shopify localization and counts the switch after the destination loads", async () => {
  const liquid = await readFile(
    new URL(
      "../extensions/app-embed/blocks/qorix-currency-converter-embed.liquid",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    liquid,
    /if app_behavior\.enableLanguage != false and localization\.available_languages\.size > 1/,
  );
  const inline = [...liquid.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(
    ([, source]) => source.includes("const languageConfig"),
  )[1];
  const sessionStorage = storage();
  const localStorage = storage();
  const events = [];
  const submissions = [];

  function visit(currentLanguage, autoDetect = true) {
    const listeners = new Map();
    const input = { value: currentLanguage };
    const languageConfig = {
      autoDetect,
      currentLanguage,
      fallbackLanguage: "fr",
      rememberPreference: true,
      preferenceVersion: 1,
      languages: [
        { code: "de", primary: true },
        { code: "fr", primary: false },
      ],
    };
    const script = inline.replace(
      /const languageConfig = \{[\s\S]*?\n      \};/,
      `const languageConfig = ${JSON.stringify(languageConfig)};`,
    );
    runInNewContext(script, {
      window: {
        QorixStorefrontAnalytics: {
          allowsAnalytics: () => true,
          allowsPreferences: () => true,
          privacyReady: async () => {},
          track: (event) => events.push(JSON.parse(JSON.stringify(event))),
        },
      },
      document: {
        readyState: "loading",
        addEventListener: (key, listener) => listeners.set(key, listener),
        getElementById: () => ({
          querySelector: () => input,
          submit: () => submissions.push(input.value),
        }),
      },
      navigator: { userAgent: "Browser", languages: ["es-ES"] },
      sessionStorage,
      localStorage,
    });
    return listeners.get("DOMContentLoaded")();
  }

  await visit("de", false);
  assert.deepEqual(submissions, []);
  await visit("de");
  assert.deepEqual(submissions, ["fr"]);
  assert.deepEqual(events, []);
  await visit("fr");
  await visit("fr");
  assert.deepEqual(events, [
    { eventType: "language_switch_auto", source: "fallback" },
  ]);
});
