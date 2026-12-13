// Decides which translatable fields the worker sends to Gemini, and rebuilds
// list and rich text values from their translated parts.

// Plain text and HTML: the whole value is translated as one piece.
const TEXT_TYPES = new Set([
  "STRING",
  "SINGLE_LINE_TEXT_FIELD",
  "MULTI_LINE_TEXT_FIELD",
  "HTML",
  "INLINE_RICH_TEXT",
]);
// JSON arrays of strings (list metafields): each entry is translated.
const LIST_TYPES = new Set(["LIST_SINGLE_LINE_TEXT_FIELD", "LIST_MULTI_LINE_TEXT_FIELD"]);
// Theme rich text settings hold HTML; rich text metafields hold a JSON tree.
const RICH_TEXT_TYPE = "RICH_TEXT_FIELD";

// Handles are left alone so links and URL redirects keep working.
const SKIPPED_KEYS = new Set(["handle"]);

function isTranslatableText(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return false;
  // Nothing to translate: no letters, a URL or path, a colour, or a snake_case identifier.
  if (!/\p{L}/u.test(text.replace(/<[^>]*>/g, ""))) return false;
  if (/^(https?:|shopify:|mailto:|tel:|\/)\S*$/i.test(text)) return false;
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return false;
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(text)) return false;
  return true;
}

function parseJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

// Visits the text nodes of a rich text JSON tree in document order.
function forEachRichTextNode(node, callback) {
  if (!node || typeof node !== "object") return;
  if (node.type === "text" && typeof node.value === "string") callback(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) forEachRichTextNode(child, callback);
  }
}

/**
 * Splits a field into the texts Gemini should translate.
 * Returns null when nothing in the field needs translating.
 */
function extractParts(content) {
  const { type, value } = content;

  if (TEXT_TYPES.has(type)) {
    return isTranslatableText(value) ? { format: "text", texts: [value] } : null;
  }

  if (type === RICH_TEXT_TYPE && typeof value === "string") {
    if (!value.trim().startsWith("{")) {
      return isTranslatableText(value) ? { format: "text", texts: [value] } : null;
    }
    const tree = parseJson(value);
    const texts = [];
    forEachRichTextNode(tree, (node) => {
      if (isTranslatableText(node.value)) texts.push(node.value);
    });
    return texts.length ? { format: "rich_text", source: tree, texts } : null;
  }

  if (LIST_TYPES.has(type) && typeof value === "string") {
    const list = parseJson(value);
    if (!Array.isArray(list)) return null;
    const texts = list.filter((item) => typeof item === "string" && isTranslatableText(item));
    return texts.length ? { format: "list", source: list, texts } : null;
  }

  return null;
}

/**
 * Whether the manual editor shows a field: text the worker would translate, plus the
 * handle (web address), which the worker leaves alone but a merchant may localize.
 */
export function isEditableText(content) {
  if (!content?.digest || typeof content.value !== "string") return false;
  if (content.key === "handle") return content.value.trim() !== "";
  return extractParts(content)?.format === "text";
}

export function needsTranslation(content, existingTranslation) {
  if (!content?.digest || SKIPPED_KEYS.has(content.key)) return false;
  if (!extractParts(content)) return false;
  // Keep up-to-date translations, including ones the merchant wrote by hand.
  return !(existingTranslation?.value && !existingTranslation.outdated);
}

/** Puts translated parts back into the field's original shape. */
export function rebuildValue(field, translatedTexts) {
  if (field.format === "text") return translatedTexts[0];

  let index = 0;
  const next = () => translatedTexts[index++];

  if (field.format === "list") {
    return JSON.stringify(
      field.source.map((item) =>
        typeof item === "string" && isTranslatableText(item) ? next() : item,
      ),
    );
  }

  const tree = JSON.parse(JSON.stringify(field.source));
  forEachRichTextNode(tree, (node) => {
    if (isTranslatableText(node.value)) node.value = next();
  });
  return JSON.stringify(tree);
}

/**
 * Flattens translatable resources into the fields that still need a translation.
 * Each field carries one part per text Gemini translates (lists and rich text
 * JSON have several).
 */
export function collectCandidates(nodes, fieldOffset = 0) {
  const fields = [];
  for (const node of nodes) {
    const existing = new Map(
      (node.translations || []).map((translation) => [translation.key, translation]),
    );
    for (const content of node.translatableContent || []) {
      if (!needsTranslation(content, existing.get(content.key))) continue;
      const { format, source, texts } = extractParts(content);
      const fieldId = fieldOffset + fields.length;
      fields.push({
        resourceId: node.resourceId,
        key: content.key,
        digest: content.digest,
        format,
        source,
        parts: texts.map((text, index) => ({
          id: texts.length === 1 ? String(fieldId) : `${fieldId}.${index}`,
          key: texts.length === 1 ? content.key : `${content.key}[${index}]`,
          text,
        })),
      });
    }
  }
  return fields;
}
