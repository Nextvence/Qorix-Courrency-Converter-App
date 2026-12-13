// Splits HTML into the sentences a person translates, and puts a translation back into
// the original markup. Tags never reach the translator: line breaks (<br>) inside a
// sentence become new lines, and every other tag stays exactly where it was.

const TAG_SPLIT = /(<[^>]*>)/;
const TAG = /^<[^>]*>$/;
const BREAK = /^<br\s*\/?>$/i;
const HIDDEN_OPEN = /^<(script|style)\b/i;
const HIDDEN_CLOSE = /^<\/(script|style)\s*>$/i;
const MARKUP = /<\/?[a-z][^>]*>/i;
const LETTER = /\p{L}/u;

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (entity, name) => {
    const lower = name.toLowerCase();
    if (lower in NAMED_ENTITIES) return NAMED_ENTITIES[lower];
    if (lower.startsWith("#x")) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith("#")) return String.fromCodePoint(Number(lower.slice(1)));
    return entity;
  });
}

const encodeText = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Whether a value holds HTML tags rather than plain text. */
export const hasMarkup = (value) => typeof value === "string" && MARKUP.test(value);

/**
 * The translatable sentences of an HTML value, with where each sits in the token list:
 * [{ start, end, text, lead, trail, breakTag }].
 */
function segmentsOf(html) {
  const tokens = html.split(TAG_SPLIT);
  const segments = [];
  let run = null;
  let hidden = false;

  const close = () => {
    if (!run) return;
    const raw = tokens
      .slice(run.start, run.end + 1)
      .map((token) => (BREAK.test(token) ? "\n" : TAG.test(token) ? "" : decodeEntities(token)))
      .join("");
    const text = raw.replace(/[^\S\n]*\n[^\S\n]*/g, "\n").replace(/[^\S\n]+/g, " ").trim();
    if (LETTER.test(text)) {
      const first = tokens[run.start];
      const last = tokens[run.end];
      segments.push({
        ...run,
        text,
        lead: TAG.test(first) ? "" : first.match(/^\s*/)[0],
        trail: TAG.test(last) ? "" : last.match(/\s*$/)[0],
        breakTag: tokens.slice(run.start, run.end + 1).find((token) => BREAK.test(token)) || "<br>",
      });
    }
    run = null;
  };

  tokens.forEach((token, index) => {
    if (TAG.test(token)) {
      if (HIDDEN_OPEN.test(token)) hidden = true;
      if (HIDDEN_CLOSE.test(token)) hidden = false;
      if (!hidden && BREAK.test(token) && run) {
        run.end = index;
        return;
      }
      close();
      return;
    }
    if (hidden || !token) return;
    if (run) run.end = index;
    else run = { start: index, end: index };
  });
  close();

  // A run can't end on a line break; drop trailing breaks back into the markup.
  for (const segment of segments) {
    while (segment.end > segment.start && BREAK.test(tokens[segment.end])) segment.end -= 1;
  }
  return { tokens, segments };
}

/** The sentences to translate, in order. */
export function htmlTexts(html) {
  return segmentsOf(String(html || "")).segments.map(({ text }) => text);
}

/** The original HTML with each sentence replaced by its translation, tags untouched. */
export function rebuildHtml(html, translations) {
  const { tokens, segments } = segmentsOf(String(html || ""));
  if (translations.length !== segments.length) {
    throw new Error("The text changed since the page loaded. Reload and try again.");
  }
  const output = [...tokens];
  segments.forEach((segment, index) => {
    const text = encodeText(String(translations[index]).trim()).replace(/\r?\n/g, segment.breakTag);
    output[segment.start] = `${segment.lead}${text}${segment.trail}`;
    for (let position = segment.start + 1; position <= segment.end; position += 1) output[position] = "";
  });
  return output.join("");
}
