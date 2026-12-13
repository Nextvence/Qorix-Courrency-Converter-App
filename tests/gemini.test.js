import assert from "node:assert/strict";
import process from "node:process";
import test from "node:test";
import {
  GeminiQuotaError,
  isSafeTranslation,
  maskTags,
  translateTexts,
  unmaskTags,
} from "../app/utils/gemini.server.js";

const PRIMARY = "gemini-3.5-flash-lite";
const SECONDARY = "gemini-3.1-flash-lite";
const GEMMA = "gemma-4-31b-it";
const languages = {
  sourceLanguage: "English (en)",
  targetLanguage: "French (fr)",
};
const item = (id, text = `Product name ${id}`) => ({
  id: String(id),
  key: "title",
  text,
});

function mockProvider(t, respond, models = "") {
  const settings = {
    GEMINI_API_KEY: "test-key",
    GEMINI_MODELS: models,
    GEMINI_MODEL: "",
    GEMINI_PAID_TIER: "",
  };
  const previous = Object.keys(settings).map((key) => [key, process.env[key]]);
  Object.assign(process.env, settings);
  global.__qorixGeminiModels.clear();
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  t.mock.method(console, "warn", () => {});
  const requests = [];
  t.mock.method(global, "fetch", async (url, options) => {
    const model = new URL(url).pathname.split("/").pop().split(":")[0];
    const payload = JSON.parse(options.body);
    const { items } = JSON.parse(payload.contents[0].parts[0].text);
    requests.push({ model, items, config: payload.generationConfig });
    return respond(requests.at(-1), requests.length);
  });
  return requests;
}

function translated(items, { fenced = false, finishReason = "STOP" } = {}) {
  const json = JSON.stringify({
    translations: items.map(({ id, text }) => ({ id, text: `FR ${text}` })),
  });
  const text = fenced ? `\`\`\`json\n${json}\n\`\`\`` : json;
  return Response.json({
    candidates: [{ finishReason, content: { parts: [{ text }] } }],
  });
}

test("daily quota switches to the next model and restores the primary after Pacific midnight", async (t) => {
  // Start before the spring clock change, on a 23-hour Pacific day.
  let now = Date.parse("2026-03-08T08:30:00Z");
  t.mock.method(Date, "now", () => now);
  const requests = mockProvider(t, ({ items }, count) =>
    count === 1
      ? Response.json(
          { error: { message: "Daily request limit exceeded" } },
          { status: 429 },
        )
      : translated(items),
  );

  await translateTexts({ ...languages, items: [item(1)] });
  await translateTexts({ ...languages, items: [item(2)] });
  now = Date.parse("2026-03-09T07:02:00Z");
  await translateTexts({ ...languages, items: [item(3)] });

  assert.deepEqual(
    requests.map(({ model }) => model),
    [PRIMARY, SECONDARY, SECONDARY, PRIMARY],
  );
});

test("uses each model's batch size and sends each distinct source once after fallback", async (t) => {
  const requests = mockProvider(
    t,
    ({ model, items }) =>
      model === PRIMARY
        ? Response.json(
            {
              error: {
                details: [
                  {
                    "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                    violations: [
                      {
                        quotaMetric:
                          "generate_content_free_tier_requests_per_day",
                      },
                    ],
                  },
                ],
              },
            },
            { status: 429 },
          )
        : translated(items, { fenced: true }),
    `${PRIMARY},${GEMMA}`,
  );

  const items = Array.from({ length: 10 }, (_, index) =>
    item(index, `${index} ${"x".repeat(898)}`),
  );
  items.push(item("duplicate", items[0].text));
  const memory = new Map([[items[1].text, "existing translation"]]);
  const result = await translateTexts({ ...languages, items, memory });

  assert.deepEqual(
    requests.map(({ model, items }) => [model, items.length]),
    [
      [PRIMARY, 9],
      [GEMMA, 8],
      [GEMMA, 1],
    ],
  );
  assert.equal(requests[1].config.responseSchema, undefined);
  assert.equal(result.size, items.length);
  assert.equal(result.get("duplicate"), result.get("0"));
  assert.equal(result.get("1"), "existing translation");
  await translateTexts({ ...languages, items, memory });
  assert.equal(requests.length, 3);
});

test("pauses at the earliest retry time and reuses work completed before the pause", async (t) => {
  let now = Date.parse("2026-12-09T06:00:00Z");
  t.mock.method(Date, "now", () => now);
  const requests = mockProvider(
    t,
    ({ model, items }, count) => {
      if (count === 1 || count > 3) return translated(items);
      if (model === PRIMARY) {
        return Response.json(
          { error: { message: "Requests per day exceeded" } },
          { status: 429 },
        );
      }
      return Response.json(
        {
          error: {
            details: [
              {
                "@type": "type.googleapis.com/google.rpc.RetryInfo",
                retryDelay: "110s",
              },
            ],
          },
        },
        { status: 429, headers: { "Retry-After": "120" } },
      );
    },
    `${PRIMARY},${SECONDARY}`,
  );
  const items = Array.from({ length: 161 }, (_, index) => item(index));
  const memory = new Map();

  await assert.rejects(
    translateTexts({ ...languages, items, memory }),
    (error) =>
      error instanceof GeminiQuotaError &&
      error.retryAt.getTime() === now + 120_000,
  );
  assert.equal(memory.size, 160);
  now += 120_000;

  const result = await translateTexts({ ...languages, items, memory });
  assert.equal(result.size, 161);
  assert.deepEqual(
    requests.map(({ model, items }) => [model, items.length]),
    [
      [PRIMARY, 160],
      [PRIMARY, 1],
      [SECONDARY, 1],
      [SECONDARY, 1],
    ],
  );
});

test("uses only one request at the daily boundary when two jobs run together", async (t) => {
  const requests = mockProvider(t, ({ items }) => translated(items));
  await translateTexts({ ...languages, items: [item(1)] });
  global.__qorixGeminiModels.get(PRIMARY).requestsToday = 499;

  await Promise.all(
    [2, 3].map((id) => translateTexts({ ...languages, items: [item(id)] })),
  );

  assert.deepEqual(
    requests.map(({ model }) => model),
    [PRIMARY, PRIMARY, SECONDARY],
  );
});

test("routes around models with zero quota or unavailable model IDs", async (t) => {
  const unavailable = "removed-model";
  const requests = mockProvider(
    t,
    ({ model, items }) => {
      if (model === unavailable) return Response.json({}, { status: 404 });
      if (model === PRIMARY)
        return Response.json(
          { error: { message: "Quota exceeded, limit: 0, model: flash" } },
          { status: 429 },
        );
      return translated(items);
    },
    `${unavailable},${PRIMARY},${SECONDARY}`,
  );

  await translateTexts({ ...languages, items: [item(1)] });
  await translateTexts({ ...languages, items: [item(2)] });

  assert.deepEqual(
    requests.map(({ model }) => model),
    [unavailable, PRIMARY, SECONDARY, SECONDARY],
  );
});

test("does not spend fallback requests on invalid credentials", async (t) => {
  const requests = mockProvider(t, () => Response.json({}, { status: 401 }));

  await assert.rejects(
    translateTexts({ ...languages, items: [item(1)] }),
    (error) => error.status === 401 && error.retryable === false,
  );
  assert.deepEqual(
    requests.map(({ model }) => model),
    [PRIMARY],
  );
});

test("shrinks subsequent requests after truncation and retries only missing items", async (t) => {
  const requests = mockProvider(t, ({ items }, count) =>
    count === 1
      ? translated(items.slice(0, 79), { finishReason: "MAX_TOKENS" })
      : translated(items),
  );
  const items = Array.from({ length: 160 }, (_, index) => item(index));
  const result = await translateTexts({ ...languages, items });

  assert.equal(result.size, items.length);
  assert.deepEqual(
    requests.map(({ items }) => items.length),
    [160, 80, 1],
  );
  assert.equal(requests[1].items[0].id, "79");
});

test("rejects changed HTML attributes and retains valid HTML and placeholders", () => {
  const source = '<a title="3>2" href="/cart">Cart {{ count }}</a>';
  assert.equal(
    isSafeTranslation(source, source.replace("Cart", "Panier")),
    true,
  );
  assert.equal(
    isSafeTranslation(source, source.replace("/cart", "/another-page")),
    false,
  );
  assert.equal(
    isSafeTranslation(source, source.replace("{{ count }}", "")),
    false,
  );
});

test("accepts a translation that moved or dropped line breaks, but not other tags", () => {
  const source = '<h4 class="title">It pains me,<br> rendered pathetic.</h4><p>Cool<br/> place.</p>';
  assert.equal(isSafeTranslation(source, '<h4 class="title">ترجمہ</h4><p>جگہ<br>ٹھنڈی۔</p>'), true);
  assert.equal(isSafeTranslation(source, '<h4 class="title">ترجمہ<br> ترجمہ</h4>جگہ'), false);
  assert.equal(isSafeTranslation(source, '<h4 class="other">ترجمہ</h4><p>جگہ</p>'), false);
});

test("tags go to the model as markers and come back exactly as they were", () => {
  const source = `<div data-text='Opt out of the "sale"'><p>Hello</p><br></div>`;
  const { masked, tags } = maskTags(source);
  assert.equal(masked, "⟦1⟧⟦2⟧Hello⟦3⟧⟦4⟧⟦5⟧");
  assert.equal(unmaskTags("⟦1⟧⟦2⟧Bonjour⟦3⟧⟦4⟧⟦5⟧", tags), `<div data-text='Opt out of the "sale"'><p>Bonjour</p><br></div>`);
  assert.equal(unmaskTags("⟦1⟧⟦2⟧Bonjour⟦3⟧⟦9⟧", tags), null);
  assert.deepEqual(maskTags("Plain text ⟦1⟧"), { masked: "Plain text ⟦1⟧", tags: [] });
});

test("text in HTML attributes never reaches the model, so an apostrophe can't break the page", async (t) => {
  const source = `<div data-description='If you would like to opt out, submit your email.'><p>We may share data.</p></div>`;
  const requests = mockProvider(t, ({ items }) => {
    const text = items[0].text
      .replace("We may share data.", "Podimus partzire datos.")
      // A model touching attribute text would produce s'atividade inside a '...' attribute.
      .replace("opt out", "nche essire de s'atividade");
    return Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ translations: [{ id: items[0].id, text }] }) }] } }],
    });
  });

  const result = await translateTexts({ ...languages, items: [item("page", source)] });

  assert.equal(requests[0].items[0].text, "⟦1⟧⟦2⟧We may share data.⟦3⟧⟦4⟧");
  assert.equal(
    result.get("page"),
    `<div data-description='If you would like to opt out, submit your email.'><p>Podimus partzire datos.</p></div>`,
  );
});

test("a translation that drops a tag marker is rejected and retried", async (t) => {
  const requests = mockProvider(t, ({ items }) =>
    Response.json({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ translations: [{ id: items[0].id, text: "Bonjour" }] }) }] } }],
    }),
  );
  const result = await translateTexts({ ...languages, items: [item("x", "<p>Hello</p>")] });
  assert.equal(result.has("x"), false);
  assert.equal(requests.length, 2);
});
