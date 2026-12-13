// Gemini (Google AI Studio) client used for store-content translation.
// Server-only: the API key must never reach the browser or the theme.
//
// Requests go to the first model in the chain that still has quota. When a model
// hits its per-minute or per-day limit, the next one takes over, and the first
// comes back once its limit resets. Requests are paced to stay under each
// model's free-tier limits, so few are wasted on 429 errors.

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_MS = 180_000;
const MAX_CHARS_PER_ITEM = 60_000;
// Requests one batch may use across models (errors, limits) before giving up.
const MAX_REQUESTS_PER_BATCH = 10;
// If every model is busy, wait this long at most; beyond it, report a quota pause.
const MAX_WAIT_FOR_ANY_MODEL_MS = 90_000;
// Each item gets one more try (batched with others) if its answer was missing or unsafe.
const MAX_PASSES_PER_ITEM = 2;
// Cut-off answers shrink later batches, down to this share of a model's batch size.
const MIN_BATCH_SCALE = 0.125;

// Free-tier limits shown in Google AI Studio. rpm: requests per minute,
// tpm: input tokens per minute, rpd: requests per day (resets at midnight Pacific).
const FLASH_LITE = {
  rpm: 15,
  tpm: 250_000,
  rpd: 500,
  maxItems: 160,
  maxChars: 30_000,
};
const GEMMA = {
  rpm: 30,
  tpm: 16_000,
  rpd: 14_400,
  maxItems: 60,
  maxChars: 8_000,
  promptJson: true,
};
const SMALL_DAILY = { tpm: 250_000, rpd: 20, maxItems: 120, maxChars: 30_000 };
const MODEL_PROFILES = {
  "gemini-3.5-flash-lite": {
    ...FLASH_LITE,
    thinking: { thinkingLevel: "minimal" },
  },
  "gemini-3.1-flash-lite": {
    ...FLASH_LITE,
    thinking: { thinkingLevel: "minimal" },
  },
  "gemma-4-31b-it": GEMMA,
  "gemma-4-26b-a4b-it": GEMMA,
  "gemini-2.5-flash-lite": { ...SMALL_DAILY, rpm: 10 },
  "gemini-3.6-flash": {
    ...SMALL_DAILY,
    rpm: 5,
    thinking: { thinkingLevel: "minimal" },
  },
  "gemini-3.8-flash": {
    ...SMALL_DAILY,
    rpm: 5,
    thinking: { thinkingLevel: "low" },
  },
  "gemini-3-flash-preview": {
    ...SMALL_DAILY,
    rpm: 5,
    thinking: { thinkingLevel: "minimal" },
  },
};
const DEFAULT_MODEL_CHAIN = Object.keys(MODEL_PROFILES);
const UNKNOWN_MODEL_PROFILE = {
  rpm: 10,
  tpm: 250_000,
  rpd: null,
  maxItems: 80,
  maxChars: 20_000,
};

const SYSTEM_PROMPT = `You are a professional e-commerce translator working on a Shopify online store.
Translate the "text" of every item from the source language into the target language.

Rules:
- Return exactly one result per input item, with the same "id".
- Markers such as ⟦1⟧ stand for HTML tags. Keep every marker exactly as written, once each and in the same order, and translate only the text around them.
- Keep any other HTML tag, attribute and entity exactly as it is.
- Never translate or change Liquid code ({{ ... }} and {% ... %}), placeholders such as %{name}, {0} or [name], URLs, email addresses, SKUs, product codes or numbers.
- Never translate the terms listed in "do_not_translate". Keep them exactly as written.
- If the text is already in the target language, or is not natural language, return it unchanged.
- Keep the meaning, tone, line breaks and leading or trailing spaces. SEO titles and descriptions should stay short.
- The "field" value only tells you where the text is used. Do not translate it.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    translations: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          text: { type: "STRING" },
        },
        required: ["id", "text"],
      },
    },
  },
  required: ["translations"],
};

export class GeminiError extends Error {
  constructor(message, { status = null, retryable = false } = {}) {
    super(message);
    this.name = "GeminiError";
    this.status = status;
    this.retryable = retryable;
  }
}

/** Every model in the chain is out of quota until retryAt (a Date). */
export class GeminiQuotaError extends GeminiError {
  constructor(retryAt) {
    super(
      `All translation models are temporarily unavailable. Next retry at ${retryAt.toISOString()}.`,
      {
        status: 429,
        retryable: true,
      },
    );
    this.name = "GeminiQuotaError";
    this.retryAt = retryAt;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getConfig() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new GeminiError(
      "GEMINI_API_KEY is not set on the server. Add it to the app's environment variables.",
    );
  }
  // GEMINI_MODELS="a,b,c" replaces the chain; GEMINI_MODEL puts one model first.
  const configured = (process.env.GEMINI_MODELS || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  const chain = configured.length ? configured : [...DEFAULT_MODEL_CHAIN];
  const preferred = process.env.GEMINI_MODEL?.trim();
  if (preferred) chain.unshift(preferred);
  return {
    apiKey,
    chain: [...new Set(chain)],
    // A paid key has far higher limits: skip the free-tier pacing and daily counts.
    paidTier: process.env.GEMINI_PAID_TIER === "true",
  };
}

const profileFor = (model) => MODEL_PROFILES[model] || UNKNOWN_MODEL_PROFILE;

// ---------------------------------------------------------------------------
// Per-model quota state, shared by every job in this server process.

const modelStates = (global.__qorixGeminiModels ??= new Map());

const PACIFIC_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function pacificClockAt(now) {
  const parts = Object.fromEntries(
    PACIFIC_CLOCK.formatToParts(new Date(now)).map((part) => [
      part.type,
      part.value,
    ]),
  );
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    msSinceMidnight:
      (Number(parts.hour) * 3600 +
        Number(parts.minute) * 60 +
        Number(parts.second)) *
      1000,
  };
}

// Convert tomorrow's Pacific midnight to UTC using the offset on that date.
function nextPacificMidnight(now) {
  const { day } = pacificClockAt(now);
  const midnightUtc = Date.parse(`${day}T00:00:00Z`) + 86_400_000;
  const { day: localDay, msSinceMidnight } = pacificClockAt(midnightUtc);
  const localTimeAsUtc = Date.parse(`${localDay}T00:00:00Z`) + msSinceMidnight;
  return midnightUtc + (midnightUtc - localTimeAsUtc) + 60_000;
}

function stateFor(model, now) {
  let state = modelStates.get(model);
  if (!state) {
    state = {
      blockedUntil: 0,
      recent: [],
      day: null,
      requestsToday: 0,
      serverErrors: 0,
    };
    modelStates.set(model, state);
  }
  const { day } = pacificClockAt(now);
  if (state.day !== day) {
    state.day = day;
    state.requestsToday = 0;
  }
  state.recent = state.recent.filter((entry) => now - entry.at < 60_000);
  return state;
}

const estimateTokens = (chars) => Math.ceil(chars / 3) + 600;

/** When this model can take a request of the given size (ms timestamp). */
function readyAt(model, estimatedTokens, now, paidTier) {
  const state = stateFor(model, now);
  const profile = profileFor(model);
  let ready = Math.max(now, state.blockedUntil);
  if (paidTier) return ready;

  if (profile.rpd && state.requestsToday >= profile.rpd) {
    return Math.max(ready, nextPacificMidnight(now));
  }
  // Stay one under the per-minute limits.
  if (state.recent.length >= Math.max(1, profile.rpm - 1)) {
    ready = Math.max(
      ready,
      state.recent[state.recent.length - Math.max(1, profile.rpm - 1)].at +
        60_000,
    );
  }
  const tokenLimit = profile.tpm * 0.9;
  let tokens = estimatedTokens;
  for (let index = state.recent.length - 1; index >= 0; index -= 1) {
    tokens += state.recent[index].tokens;
    if (tokens > tokenLimit) {
      ready = Math.max(ready, state.recent[index].at + 60_000);
      break;
    }
  }
  return ready;
}

function recordRequest(model, estimatedTokens, now) {
  const state = stateFor(model, now);
  const entry = { at: now, tokens: estimatedTokens };
  state.recent.push(entry);
  state.requestsToday += 1;
  return entry;
}

// A model that keeps failing is paused for longer each time: 30s, 1m, 2m ... up to 15m.
function blockAfterServerError(model, reason) {
  const state = stateFor(model, Date.now());
  state.serverErrors += 1;
  const pauseMs = Math.min(30_000 * 2 ** (state.serverErrors - 1), 15 * 60_000);
  blockModel(model, Date.now() + pauseMs, reason);
}

function blockModel(model, until, reason) {
  const state = stateFor(model, Date.now());
  if (until > state.blockedUntil) {
    state.blockedUntil = until;
    console.warn(
      `[translation] Gemini model ${model} paused until ${new Date(until).toISOString()}: ${reason}`,
    );
  }
}

function disableModel(model, reason) {
  const now = Date.now();
  const until = now + 86_400_000;
  stateFor(model, now).unavailableUntil = until;
  blockModel(model, until, reason);
}

/**
 * Reserves quota for the first ready model before another job can select it.
 * Rechecks every model after a wait, since another job may have used the slot.
 */
async function reserveModel(config, prepare) {
  for (;;) {
    const now = Date.now();
    let earliest = Infinity;
    for (const model of config.chain) {
      if (modelStates.get(model)?.unavailableUntil > now) continue;
      const plan = prepare(model);
      const { tokens } = plan;
      const ready = readyAt(model, tokens, now, config.paidTier);
      if (ready <= now) {
        return {
          ...plan,
          model,
          reservation: recordRequest(model, tokens, now),
        };
      }
      earliest = Math.min(earliest, ready);
    }
    if (!Number.isFinite(earliest)) {
      throw new GeminiError(
        "None of the configured Gemini models are available for translation.",
      );
    }
    if (earliest - now > MAX_WAIT_FOR_ANY_MODEL_MS) {
      throw new GeminiQuotaError(new Date(earliest));
    }
    await sleep(earliest - now);
  }
}

// ---------------------------------------------------------------------------
// HTTP

function parseQuotaError(body, retryAfter, now) {
  const details = Array.isArray(body?.error?.details) ? body.error.details : [];
  const violations = details
    .filter((detail) =>
      String(detail?.["@type"] || "").endsWith("QuotaFailure"),
    )
    .flatMap((detail) => detail.violations || []);
  const quotaNames = violations.flatMap((violation) => [
    violation.quotaId,
    violation.quotaMetric,
    violation.description,
  ]);
  for (const detail of details) quotaNames.push(detail.metadata?.quota_limit);
  const message = body?.error?.message || "";
  const retryInfo = details.find((detail) =>
    String(detail?.["@type"] || "").endsWith("RetryInfo"),
  );
  const match = /^(\d+(?:\.\d+)?)s$/.exec(retryInfo?.retryDelay || "");
  const headerMs = /^\d+$/.test(retryAfter || "")
    ? Number(retryAfter) * 1000
    : Date.parse(retryAfter) - now;
  const retryAfterMs = Math.max(
    Number.isFinite(headerMs) ? headerMs : 0,
    match ? Number(match[1]) * 1000 : 0,
  );
  return {
    disabled:
      violations.some(
        ({ quotaValue }) => quotaValue === 0 || quotaValue === "0",
      ) || /\blimit:\s*0(?=[\s,.;]|$)/i.test(message),
    daily: [...quotaNames, message].some((name) =>
      /per[\s_-]*day|\bdaily\b|\brpd\b/i.test(name || ""),
    ),
    retryAfterMs: Math.ceil(retryAfterMs) || 60_000,
  };
}

const MODEL_UNAVAILABLE_PATTERN =
  /not found|not supported|is not enabled|unsupported|does not exist/i;

/**
 * Sends one generateContent request, moving down the model chain when a model
 * is out of quota or unavailable. Each model uses its own batch and pacing.
 */
async function generateWithFallback(config, prepare) {
  let lastError = null;

  // Enough tries to reach every model in the chain at least once.
  const maxRequests = Math.max(MAX_REQUESTS_PER_BATCH, config.chain.length + 2);
  for (let attempt = 1; attempt <= maxRequests; attempt += 1) {
    const { model, batch, payload, reservation } = await reserveModel(
      config,
      prepare,
    );

    let response;
    let rawBody;
    try {
      response = await fetch(
        `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": config.apiKey,
          },
          body: payload,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      rawBody = await response.text();
    } catch (error) {
      lastError = new GeminiError(`Gemini request failed: ${error.message}`, {
        retryable: true,
      });
      blockAfterServerError(model, `request failed: ${error.message}`);
      continue;
    }

    let body = null;
    try {
      body = JSON.parse(rawBody);
    } catch {
      body = null;
    }
    if (response.ok) {
      stateFor(model, Date.now()).serverErrors = 0;
      const actualTokens = body?.usageMetadata?.promptTokenCount;
      if (Number.isFinite(actualTokens) && actualTokens > 0)
        reservation.tokens = actualTokens;
      return { body, model, batch };
    }

    const message = body?.error?.message || `HTTP ${response.status}`;
    lastError = new GeminiError(
      `Gemini ${response.status} (${model}): ${message}`,
      {
        status: response.status,
        retryable: true,
      },
    );

    if (response.status === 429) {
      const now = Date.now();
      const quota = parseQuotaError(
        body,
        response.headers.get("Retry-After"),
        now,
      );
      if (quota.disabled) {
        disableModel(model, "zero quota for the current project tier");
      } else if (quota.daily) {
        blockModel(model, nextPacificMidnight(now), "daily limit reached");
      } else {
        blockModel(
          model,
          now + Math.max(quota.retryAfterMs, 5_000),
          "rate limit reached",
        );
      }
      continue;
    }
    if (
      response.status === 404 ||
      (response.status === 400 && MODEL_UNAVAILABLE_PATTERN.test(message))
    ) {
      disableModel(model, "model unavailable for this request");
      continue;
    }
    if ([408, 500, 502, 503, 504].includes(response.status)) {
      blockAfterServerError(model, `server error ${response.status}`);
      continue;
    }
    // 400/401/403: the request or the key is wrong; another model won't help.
    lastError.retryable = false;
    throw lastError;
  }

  throw lastError || new GeminiError("Gemini request failed.");
}

// ---------------------------------------------------------------------------
// Translation

const PROTECTED_TOKEN_PATTERN =
  /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|%\{[^}]+\}|\{\d+\}/g;
const HTML_TAG_PATTERN = /<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^"'<>])*>/g;

const normalizeToken = (token) => token.replace(/\s+/g, "");

// A <br> inside a sentence often has no matching place once the word order changes
// (Urdu, Japanese, ...), so models drop or move it. Losing a line break can't break
// the page, so it isn't held against the translation.
const structuralTags = (html) =>
  (html.match(HTML_TAG_PATTERN) || []).filter((tag) => !/^<br\b/i.test(tag));

// HTML tags go to the model as numbered markers (⟦1⟧, ⟦2⟧, ...) and are put back from the
// original afterwards, so the model only sees text. It can't then translate text inside
// attributes (Shopify's privacy page keeps its opt-out form's wording in data-* attributes,
// where an apostrophe in the translation would end the attribute early) or drop a tag.
const TAG_MARKER = /⟦(\d+)⟧/g;

export function maskTags(text) {
  const tags = [];
  // A text that already contains markers is sent as it is.
  if (text.includes("⟦")) return { masked: text, tags };
  const masked = text.replace(HTML_TAG_PATTERN, (tag) => {
    tags.push(tag);
    return `⟦${tags.length}⟧`;
  });
  return { masked, tags };
}

/** Puts the original tags back; null when the model invented a marker. */
export function unmaskTags(text, tags) {
  if (typeof text !== "string") return null;
  let unknown = false;
  const restored = text.replace(TAG_MARKER, (marker, number) => {
    const tag = tags[Number(number) - 1];
    if (tag === undefined) unknown = true;
    return tag ?? marker;
  });
  return unknown ? null : restored;
}

// Rejects a translation that dropped Liquid/placeholders or broke the HTML structure.
export function isSafeTranslation(source, translated) {
  if (typeof translated !== "string" || !translated.trim()) return false;

  const translatedTokens = new Set(
    (translated.match(PROTECTED_TOKEN_PATTERN) || []).map(normalizeToken),
  );
  const sourceTokens = (source.match(PROTECTED_TOKEN_PATTERN) || []).map(
    normalizeToken,
  );
  if (sourceTokens.some((token) => !translatedTokens.has(token))) return false;

  const sourceTags = structuralTags(source);
  const translatedTags = structuralTags(translated);
  return (
    sourceTags.length === translatedTags.length &&
    sourceTags.every((tag, index) => tag === translatedTags[index])
  );
}

// Previews a batch without consuming the queue, so fallbacks can use smaller batches.
function previewBatch(queue, { maxItems, maxChars }, scale) {
  const batch = [];
  let chars = 0;
  const itemLimit = Math.max(1, Math.floor(maxItems * scale));
  const charLimit = Math.max(500, Math.floor(maxChars * scale));
  for (const item of queue) {
    const size = item.text.length;
    if (batch.length >= itemLimit || (batch.length && chars + size > charLimit))
      break;
    batch.push(item);
    chars += size;
  }
  return batch;
}

function readResponseText(body) {
  const candidate = body?.candidates?.[0];
  const text = (candidate?.content?.parts || [])
    .map((part) => (part.thought ? "" : part.text || ""))
    .join("");
  return { text, finishReason: candidate?.finishReason || null };
}

async function translateBatch(
  config,
  queue,
  scales,
  { sourceLanguage, targetLanguage, protectedTerms },
) {
  const plans = new Map();
  const prepare = (model) => {
    if (plans.has(model)) return plans.get(model);
    const profile = profileFor(model);
    const batch = previewBatch(queue, profile, scales.get(model) ?? 1);
    const generationConfig = { temperature: 0.2 };
    const { thinking, promptJson } = profile;
    if (thinking) generationConfig.thinkingConfig = thinking;
    if (!promptJson) {
      generationConfig.responseMimeType = "application/json";
      generationConfig.responseSchema = RESPONSE_SCHEMA;
    }
    const systemPrompt = promptJson
      ? `${SYSTEM_PROMPT}\nReturn only JSON in the form {"translations":[{"id":"input id","text":"translated text"}]}.`
      : SYSTEM_PROMPT;
    const input = JSON.stringify({
      source_language: sourceLanguage,
      target_language: targetLanguage,
      do_not_translate: protectedTerms,
      items: batch.map(({ id, key, masked }) => ({ id, field: key, text: masked })),
    });
    const payload = JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [
        {
          role: "user",
          parts: [{ text: input }],
        },
      ],
      generationConfig,
    });
    const plan = {
      batch,
      payload,
      tokens: estimateTokens(input.length + systemPrompt.length),
    };
    plans.set(model, plan);
    return plan;
  };

  const { body, model, batch } = await generateWithFallback(config, prepare);
  const { text, finishReason } = readResponseText(body);
  let parsed = null;
  try {
    const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text.trim());
    parsed = JSON.parse(fenced?.[1] ?? text);
  } catch {
    parsed = null;
  }

  const results = new Map();
  if (Array.isArray(parsed?.translations)) {
    const sourceById = new Map(batch.map((item) => [item.id, item]));
    for (const entry of parsed.translations) {
      const id = String(entry?.id ?? "");
      if (!sourceById.has(id) || results.has(id)) continue;
      const { text: source, tags } = sourceById.get(id);
      // A marker that went missing or was repeated shows up here as a changed tag list.
      const restored = unmaskTags(entry.text, tags);
      if (restored !== null && isSafeTranslation(source, restored)) results.set(id, restored);
    }
  }
  return { results, model, batch, incomplete: finishReason === "MAX_TOKENS" };
}

/**
 * Translates many short texts with as few Gemini requests as possible.
 * Identical texts are sent once, and texts already in `memory` aren't sent at all.
 *
 * @param {object} options
 * @param {{id: string, key: string, text: string}[]} options.items
 * @param {string} options.sourceLanguage e.g. "English (en)"
 * @param {string} options.targetLanguage e.g. "Bangla (bn)"
 * @param {string[]} [options.protectedTerms] brand names and other terms to keep as is
 * @param {Map<string, string>} [options.memory] source text -> translation, reused across calls of one job
 * @returns {Promise<Map<string, string>>} translated text by item id; missing ids failed
 * @throws {GeminiQuotaError} when every model is out of quota for a while
 */
export async function translateTexts({
  items,
  sourceLanguage,
  targetLanguage,
  protectedTerms = [],
  memory = new Map(),
}) {
  const context = { sourceLanguage, targetLanguage, protectedTerms };
  const translations = new Map();

  // One request entry per distinct text.
  const idsByText = new Map();
  const keyByText = new Map();
  for (const item of items) {
    if (item.text.length > MAX_CHARS_PER_ITEM) continue;
    if (memory.has(item.text)) {
      translations.set(item.id, memory.get(item.text));
      continue;
    }
    if (!idsByText.has(item.text)) {
      idsByText.set(item.text, []);
      keyByText.set(item.text, item.key);
    }
    idsByText.get(item.text).push(item.id);
  }

  if (!idsByText.size) return translations;
  const config = getConfig();
  let queue = [...idsByText.keys()].map((text, index) => ({
    id: String(index),
    key: keyByText.get(text),
    text,
    ...maskTags(text),
    passes: 0,
  }));
  let retryQueue = [];
  const scales = new Map();

  while (queue.length || retryQueue.length) {
    if (!queue.length) {
      queue = retryQueue;
      retryQueue = [];
    }

    const { results, model, batch, incomplete } = await translateBatch(
      config,
      queue,
      scales,
      context,
    );
    queue.splice(0, batch.length);
    for (const item of batch) {
      const value = results.get(item.id);
      if (value !== undefined) {
        memory.set(item.text, value);
        for (const id of idsByText.get(item.text)) translations.set(id, value);
      }
    }

    const missing = batch.filter((item) => !results.has(item.id));
    if (!missing.length) continue;

    const scale = scales.get(model) ?? 1;
    if (incomplete && missing.length > 1 && scale > MIN_BATCH_SCALE) {
      // The answer was cut off: send the rest again in smaller batches.
      scales.set(model, Math.max(MIN_BATCH_SCALE, scale / 2));
      queue.unshift(...missing);
      continue;
    }

    for (const item of missing) {
      item.passes += 1;
      if (item.passes < MAX_PASSES_PER_ITEM) retryQueue.push(item);
    }
  }

  return translations;
}
