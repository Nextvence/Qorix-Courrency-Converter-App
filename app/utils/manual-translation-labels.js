// Readable names for the manual translation editor: items, theme sections and fields.
// Merchants don't know theme file names ("product.grid-2-columns.json"), so theme items
// are named by their own text and described by section and page ("Image with text · Product page").
import {
  humanize,
  isGeneratedId,
  pageNameOf,
  withoutRandomSuffix,
} from "./dynamic-images/theme-image-label.js";
import { THEME_AREAS, themeArea } from "./manual-translation-content.js";

const FIELD_LABELS = {
  title: "Title",
  body_html: "Description",
  body: "Content",
  handle: "Web address",
  product_type: "Product type",
  meta_title: "SEO title",
  meta_description: "SEO description",
  summary_html: "Summary",
  name: "Name",
  label: "Label",
  alt: "Image description",
  value: "Value",
  description: "Description",
};

const withoutHash = (key) => String(key).replace(/:[a-z0-9]+$/i, "");
const readable = (parts) =>
  parts
    .filter((part) => !isGeneratedId(part))
    .map((part) => humanize(withoutRandomSuffix(part)))
    .join(" › ");

/** Plain text from a value that may hold HTML, for previews. */
export function plainText(value, length = 70) {
  const text = String(value || "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= length) return text;
  // End on a whole word when there's one close enough.
  const cut = text.slice(0, length - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > length * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "")}…`;
}

/**
 * A theme section key's parts: "section.product.grid-2-columns.json.image_with_text_n33U47.text:1nfa"
 * -> { groupId: "product.grid-2-columns.json.image_with_text_n33U47", section: "Image with text",
 *      page: "Product page", field: "Text" }. Null for theme text outside sections.
 */
export function themeSection(key) {
  const match = withoutHash(key).match(/^section\.(.+?)\.json\.([^.]+)\.(.+)$/);
  if (!match) return null;
  const [, template, sectionId, rest] = match;
  return {
    groupId: `${template}.json.${sectionId}`,
    section: isGeneratedId(sectionId) ? "Section" : humanize(withoutRandomSuffix(sectionId)),
    page: pageNameOf(template),
    field: readable(rest.split(".")) || "Text",
  };
}

/** Theme text outside sections (the theme's own wording), grouped by area. */
function themeTextGroup(key) {
  const [first] = withoutHash(key).split(".");
  if (first === "shopify") return "Checkout and system text";
  if (first === "general") return "Theme settings";
  return `Theme text › ${humanize(first)}`;
}

/** The editor item a theme field belongs to: one section, or an area of theme text. */
export function themeGroupId(key) {
  return themeSection(key)?.groupId || themeTextGroup(key);
}

/** How a theme item is described under its title: its section and page, or its theme area. */
export function themeGroupDescription(key) {
  const section = themeSection(key);
  return section ? `${section.section} · ${section.page}` : THEME_AREAS[themeArea(key)];
}

/** A field's label in the editor. */
export function fieldLabel(key, { theme = false } = {}) {
  if (!theme) return FIELD_LABELS[key] || humanize(String(key).split(".").pop());
  const section = themeSection(key);
  if (section) return section.field;
  return readable(withoutHash(key).split(".").slice(1)) || humanize(key);
}

const TITLE_KEYS = ["title", "name", "label", "alt", "value"];

/** A list title for a translatable resource, from its own content. */
export function resourceTitle(content, fallback) {
  for (const key of TITLE_KEYS) {
    const field = content.find((candidate) => candidate.key === key && candidate.value?.trim());
    if (field) return plainText(field.value, 80);
  }
  const first = content.find((candidate) => typeof candidate.value === "string" && candidate.value.trim());
  return (first && plainText(first.value, 80)) || fallback;
}

/** Whether an item with these counts belongs on the list under a status filter (all, untranslated, outdated). */
export const matchesStatus = (counts, status) =>
  status === "untranslated" ? counts.untranslated > 0 : status === "outdated" ? counts.outdated > 0 : counts.pending > 0;
