// Manual translation: finds store content the automatic translation left untranslated
// for one language (optionally for one market), and lets the merchant type and save those
// translations by hand or have AI translate an item again.
// Products include their options; the theme is one huge resource, so it's split into groups.
import { createHash } from "node:crypto";
import prisma from "../db.server";
import { adminQuery, userErrorMessage } from "./admin-graphql.server";
import { GeminiQuotaError, translateTexts } from "./gemini.server";
import { hasMarkup, htmlTexts, rebuildHtml } from "./html-segments.js";
import {
  fieldLabel,
  matchesStatus,
  plainText,
  resourceTitle,
  themeGroupDescription,
} from "./manual-translation-labels.js";
import { CONTENT_TYPES, isThemeArea, themeArea } from "./manual-translation-content.js";
import { getAppInstallationMetafields } from "./metafields.server";
import { getLocaleOverview, shopLocalesForLanguage } from "./shop-locales.server";
import { getActiveLanguageCodes, getTranslationStatuses } from "./translation-jobs.server";
import { isEditableText } from "./translation-content.js";
import { TRANSLATION_STEPS } from "./translation-steps.js";

const SCAN_PAGE_SIZE = 100;
const SCAN_PAGES_PER_REQUEST = 6;
const ITEMS_PER_REQUEST = 20;
const MAX_KEYS_PER_MUTATION = 100;
const THEME_TYPE = "ONLINE_STORE_THEME";
// Product options are shown inside their product, not as separate items.
const OPTION_TYPES = new Set(["PRODUCT_OPTION", "PRODUCT_OPTION_VALUE"]);
// "All content" is what the automatic translation covers, in its order.
const SCAN_STEPS = TRANSLATION_STEPS.filter(({ type }) => !OPTION_TYPES.has(type));
/** The list's status filters: what an item needs to show up. */
export const STATUS_FILTERS = ["all", "untranslated", "outdated"];
const TYPE_LABELS = {
  EMAIL_TEMPLATE: "Notification",
  PACKING_SLIP_TEMPLATE: "Packing slip",
  ONLINE_STORE_THEME_APP_EMBED: "App embed",
  SHOP: "Store details",
  MENU: "Menu",
  LINK: "Menu link",
  COLLECTION: "Collection",
  PRODUCT: "Product",
  SELLING_PLAN_GROUP: "Subscription plan",
  SELLING_PLAN: "Subscription option",
  FILTER: "Filter",
  PAGE: "Page",
  BLOG: "Blog",
  ARTICLE: "Blog post",
  METAOBJECT: "Custom content",
  METAFIELD: "Custom field",
  MEDIA_IMAGE: "Image description",
  SHOP_POLICY: "Policy",
  DELIVERY_METHOD_DEFINITION: "Shipping method",
};

// With a market, its own translations come too; the language's translations are its fallback.
const RESOURCE_FIELDS = `
  resourceId
  translatableContent { key value digest type }
  translations(locale: $locale) { key value outdated }
  marketTranslations: translations(locale: $locale, marketId: $marketId) @include(if: $withMarket) { key value outdated }`;
const SCOPE_VARIABLES = "$locale: String!, $marketId: ID, $withMarket: Boolean!";

const RESOURCES_PAGE_QUERY = `#graphql
  query ManualTranslationPage($resourceType: TranslatableResourceType!, ${SCOPE_VARIABLES}, $first: Int!, $after: String) {
    translatableResources(first: $first, resourceType: $resourceType, after: $after) {
      nodes { ${RESOURCE_FIELDS} }
      pageInfo { hasNextPage endCursor }
    }
  }`;

const RESOURCE_QUERY = `#graphql
  query ManualTranslationResource($resourceId: ID!, ${SCOPE_VARIABLES}) {
    translatableResource(resourceId: $resourceId) { ${RESOURCE_FIELDS} }
  }`;

const RESOURCES_BY_IDS_QUERY = `#graphql
  query OptionTranslations($ids: [ID!]!, ${SCOPE_VARIABLES}, $first: Int!) {
    translatableResourcesByIds(first: $first, resourceIds: $ids) {
      nodes { ${RESOURCE_FIELDS} }
    }
  }`;

const PRODUCT_OPTIONS_QUERY = `#graphql
  query ProductOptionIds($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        options { id name optionValues { id } }
      }
    }
  }`;

const MARKETS_QUERY = `#graphql
  query ManualTranslationMarkets {
    markets(first: 50) { nodes { id name status } }
  }`;

const CONTEXT_QUERY = `#graphql
  query ManualTranslationContext {
    shop { name }
    shopLocales { locale name primary }
  }`;

const MAIN_THEME_QUERY = `#graphql
  query ManualTranslationTheme {
    themes(first: 1, roles: [MAIN]) { nodes { id } }
  }`;

const REGISTER_MUTATION = `#graphql
  mutation ManualTranslationRegister($resourceId: ID!, $translations: [TranslationInput!]!) {
    translationsRegister(resourceId: $resourceId, translations: $translations) {
      translations { key }
      userErrors { field message }
    }
  }`;

const REMOVE_MUTATION = `#graphql
  mutation ManualTranslationRemove($resourceId: ID!, $keys: [String!]!, $locales: [String!]!, $marketIds: [ID!]) {
    translationsRemove(resourceId: $resourceId, translationKeys: $keys, locales: $locales, marketIds: $marketIds) {
      translations { key }
      userErrors { field message }
    }
  }`;

/** Query variables for one language, and one market when given. */
const scopeOf = (locale, marketId = null) => ({ locale, marketId: marketId || null, withMarket: Boolean(marketId) });

const chunk = (items, size) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

/**
 * Each editable field with this language's translation and whether it still needs work.
 * For a market, the market's own translation wins; without one, buyers there see the
 * language's translation, so that's shown (`inherited`) and counts as translated.
 * HTML fields carry `segments`: the sentences to translate, without any tags; saving puts
 * the translated sentences back into the original markup.
 */
function editableFields(resource, { theme = false } = {}) {
  const byKey = (list) => new Map((list || []).map((translation) => [translation.key, translation]));
  const general = byKey(resource.translations);
  const market = resource.marketTranslations ? byKey(resource.marketTranslations) : null;
  return resource.translatableContent
    .filter(isEditableText)
    .map(({ key, value, type }) => {
      // The translation saved where this editor saves: the market's own, or the language's.
      const own = market ? market.get(key) : general.get(key);
      const translation = own?.value ? own : general.get(key);
      const field = {
        key,
        label: fieldLabel(key, { theme }),
        type,
        original: value,
        translation: translation?.value || "",
        hasOwn: Boolean(own?.value),
        inherited: Boolean(market && !own?.value && translation?.value),
        // What buyers in the market see without a market translation.
        fallback: market ? general.get(key)?.value || "" : "",
        status: !translation?.value ? "untranslated" : translation.outdated ? "outdated" : "translated",
        // The automatic translation keeps web addresses as they are, so an untranslated one
        // is normal: it's shown for editing but doesn't put the item on the list.
        optional: key === "handle",
      };
      if (!hasMarkup(value)) return field;
      const segments = htmlTexts(value);
      const translated = field.translation ? htmlTexts(field.translation) : [];
      return {
        ...field,
        segments,
        // An earlier translation with a different structure can't be lined up sentence by sentence.
        translationSegments: translated.length === segments.length ? translated : segments.map(() => ""),
      };
    })
    .filter((field) => !field.segments || field.segments.length);
}

export const pendingCount = (fields) =>
  fields.filter(({ status, optional }) => !optional && status !== "translated").length;
const statusCount = (fields, wanted) => fields.filter(({ status, optional }) => !optional && status === wanted).length;

/** An item's counts for the list, and whether it belongs under a status filter. */
function itemCounts(fields) {
  return {
    pending: pendingCount(fields),
    untranslated: statusCount(fields, "untranslated"),
    outdated: statusCount(fields, "outdated"),
  };
}
const countedTotal = (fields) => fields.filter(({ optional }) => !optional).length;

async function getMainThemeId(admin) {
  const data = await adminQuery(admin, MAIN_THEME_QUERY);
  return data.themes.nodes[0]?.id || null;
}

/**
 * The languages listed under Translation status on the General tab, in the same order,
 * as the Shopify locale each one was translated into.
 */
export async function getEditableLanguages(admin, shop) {
  const [{ metafieldMap }, overview, statuses] = await Promise.all([
    getAppInstallationMetafields(admin),
    getLocaleOverview(admin),
    getTranslationStatuses(shop),
  ]);
  const codes = getActiveLanguageCodes({
    savedCodes: metafieldMap.language_general?.activeLanguages,
    overview,
    statuses,
  });
  const languages = [];
  for (const code of codes) {
    const job = statuses[code];
    const shopLocale =
      overview.shopLocales.find(({ locale }) => locale === job?.locale) ||
      shopLocalesForLanguage(code, overview.shopLocales)[0];
    if (!shopLocale || shopLocale.primary || languages.some(({ value }) => value === shopLocale.locale)) continue;
    languages.push({
      value: shopLocale.locale,
      label: shopLocale.name,
      published: Boolean(shopLocale.published),
      // What the General tab reports as "couldn't be translated" for the latest run.
      failedFields: job?.failedFields || 0,
    });
  }
  return languages;
}

/** The store's active markets, for translations that apply to one market only. */
export async function getMarkets(admin) {
  const data = await adminQuery(admin, MARKETS_QUERY);
  return data.markets.nodes
    .filter(({ status }) => status === "ACTIVE")
    .map(({ id, name }) => ({ value: id, label: name }));
}

/** Option sections for products: { productId: [{ resource, heading }] }, option first, then its values. */
async function getOptionSections(admin, productIds, locale, marketId = null) {
  if (!productIds.length) return new Map();
  const data = await adminQuery(admin, PRODUCT_OPTIONS_QUERY, { ids: productIds });
  const owners = new Map();
  const headings = new Map();
  const labels = new Map();
  for (const product of data.nodes.filter((node) => node?.options)) {
    for (const option of product.options) {
      owners.set(option.id, product.id);
      headings.set(option.id, option.name);
      labels.set(option.id, "Option name");
      for (const value of option.optionValues) {
        owners.set(value.id, product.id);
        headings.set(value.id, option.name);
        labels.set(value.id, "Value");
      }
    }
  }
  const ids = [...owners.keys()];
  const sections = new Map();
  for (const group of chunk(ids, 250)) {
    const resources = await adminQuery(admin, RESOURCES_BY_IDS_QUERY, { ids: group, ...scopeOf(locale, marketId), first: group.length });
    for (const resource of resources.translatableResourcesByIds.nodes) {
      const productId = owners.get(resource.resourceId);
      if (!sections.has(productId)) sections.set(productId, []);
      sections.get(productId).push({
        resource,
        heading: headings.get(resource.resourceId),
        label: labels.get(resource.resourceId),
      });
    }
  }
  // Keep the product's option order: each option before its values.
  for (const list of sections.values()) list.sort((a, b) => ids.indexOf(a.resource.resourceId) - ids.indexOf(b.resource.resourceId));
  return sections;
}

// Themes often repeat one text in several places (the same block on several product
// layouts). Each distinct untranslated text is one item; saving it fills every place.
const textId = (original) => createHash("sha1").update(original).digest("hex").slice(0, 16);

/** Untranslated theme fields grouped by their text: Map of text id -> fields. `area` keeps one theme area. */
function untranslatedThemeTexts(resource, area = null) {
  const texts = new Map();
  for (const field of editableFields(resource, { theme: true })) {
    if (field.status === "translated") continue;
    if (area && themeArea(field.key) !== area) continue;
    const id = textId(field.original);
    if (!texts.has(id)) texts.set(id, []);
    texts.get(id).push(field);
  }
  return texts;
}

const placesNote = (count) => (count > 1 ? ` · ${count} places` : "");

/** Explains which places a save changes: only the ones without a translation yet. */
function placesToFixNote(places) {
  const open = places.filter(({ status }) => status !== "translated").length;
  if (!open) return "All of them are translated.";
  if (open === places.length) return "Your translation is saved to all of them.";
  return `${open} still ${open === 1 ? "needs" : "need"} a translation; your translation is saved only there. The others keep their translation.`;
}

function themeItems(resource, area = null) {
  return [...untranslatedThemeTexts(resource, area).entries()].map(([id, fields]) => ({
    id: `theme:${id}`,
    title: plainText(fields[0].original, 70) || "Theme text",
    kind: `${themeGroupDescription(fields[0].key)}${placesNote(fields.length)}`,
    ...itemCounts(fields),
    total: fields.length,
  }));
}

/** What one Content choice scans: a resource type, or one area of the published theme. */
function stepsFor(type) {
  if (!type) return SCAN_STEPS;
  if (isThemeArea(type)) return [{ type: THEME_TYPE, area: type }];
  const label = CONTENT_TYPES.find(({ value }) => value === type)?.label || type;
  return [{ type, label }];
}

/**
 * Untranslated items for the list, across all store content in the worker's order, or
 * one content `type`; `status` keeps only items with untranslated or outdated fields.
 * With `marketId`, a field counts as translated when the market or the language has a translation.
 * Scans a few pages per request; `cursor` resumes where the last request stopped.
 */
export async function listUntranslated(admin, { shop = null, locale, marketId = null, cursor = null, type = null, status = "all" }) {
  const steps = stepsFor(type);
  // Only a scan of everything gives the real total for the General tab's count.
  const fullScan = !type && status === "all" && !marketId;
  const scope = scopeOf(locale, marketId);
  // `pending` carries the running total of untranslated fields across requests.
  let position = { step: 0, after: null, pending: 0 };
  try {
    if (cursor) position = { ...position, ...JSON.parse(cursor) };
  } catch {
    // An unreadable cursor starts the scan again.
  }

  const items = [];
  let pages = 0;
  while (position.step < steps.length && pages < SCAN_PAGES_PER_REQUEST && items.length < ITEMS_PER_REQUEST) {
    const step = steps[position.step];
    pages += 1;

    if (step.type === THEME_TYPE) {
      const themeId = await getMainThemeId(admin);
      if (themeId) {
        const data = await adminQuery(admin, RESOURCE_QUERY, { resourceId: themeId, ...scope });
        if (data.translatableResource) {
          items.push(...themeItems(data.translatableResource, step.area).filter((item) => matchesStatus(item, status)));
        }
      }
      position = { ...position, step: position.step + 1, after: null };
      continue;
    }

    const data = await adminQuery(admin, RESOURCES_PAGE_QUERY, {
      resourceType: step.type,
      ...scope,
      first: SCAN_PAGE_SIZE,
      after: position.after,
    });
    const resources = data.translatableResources.nodes;
    const options = step.type === "PRODUCT"
      ? await getOptionSections(admin, resources.map(({ resourceId }) => resourceId), locale, marketId)
      : new Map();
    for (const resource of resources) {
      const fields = [
        ...editableFields(resource),
        ...(options.get(resource.resourceId) || []).flatMap((section) => editableFields(section.resource)),
      ];
      const counts = itemCounts(fields);
      if (!matchesStatus(counts, status)) continue;
      items.push({
        id: resource.resourceId,
        title: resourceTitle(resource.translatableContent, TYPE_LABELS[step.type] || step.label),
        kind: TYPE_LABELS[step.type] || step.label,
        ...counts,
        total: countedTotal(fields),
      });
    }
    const { hasNextPage, endCursor } = data.translatableResources.pageInfo;
    position = hasNextPage
      ? { ...position, after: endCursor }
      : { ...position, step: position.step + 1, after: null };
  }

  position.pending = (Number(position.pending) || 0) + items.reduce((sum, { pending }) => sum + pending, 0);
  const done = position.step >= steps.length;
  if (done && fullScan) await reconcileFailedCount(shop, locale, position.pending);
  return { items, cursor: done ? null : JSON.stringify(position) };
}

/**
 * One item for the editor, as sections of fields per Shopify resource:
 * a product's own fields, then one section per option.
 */
async function readItem(admin, { id, locale, marketId = null }) {
  const scope = scopeOf(locale, marketId);
  if (id.startsWith("theme:")) {
    const text = id.slice("theme:".length);
    const themeId = await getMainThemeId(admin);
    if (!themeId) throw new Error("This store has no published theme.");
    const data = await adminQuery(admin, RESOURCE_QUERY, { resourceId: themeId, ...scope });
    if (!data.translatableResource) throw new Error("Shopify couldn't read the theme's content.");
    const resource = data.translatableResource;
    // Every place with this text, translated or not, so the item still opens after saving.
    const places = editableFields(resource, { theme: true }).filter((field) => textId(field.original) === text);
    if (!places.length) throw new Error("This text is no longer in the published theme.");
    const [first] = places;
    const shown = places.find(({ status }) => status !== "translated") || first;
    // The same text is often already translated in another place: offer to reuse it.
    const reuse = places.find((place) => place.status === "translated" && place.key !== shown.key)?.translation || "";
    const reuseSegments = reuse && shown.segments ? htmlTexts(reuse) : null;
    const field = {
      ...shown,
      places: places.map(({ key, translation, hasOwn, fallback, status }) => ({ key, translation, hasOwn, fallback, status })),
      ...(shown.status !== "translated" && reuse
        ? shown.segments
          ? reuseSegments.length === shown.segments.length && { reuseSegments }
          : { reuse }
        : {}),
    };
    return {
      id,
      title: plainText(first.original, 70) || "Theme text",
      description:
        places.length > 1
          ? `${themeGroupDescription(first.key)} · used in ${places.length} places. ${placesToFixNote(places)}`
          : themeGroupDescription(first.key),
      sections: [{ resource, heading: null, fields: [field] }],
    };
  }

  const data = await adminQuery(admin, RESOURCE_QUERY, { resourceId: id, ...scope });
  const resource = data.translatableResource;
  if (!resource) throw new Error("This item no longer exists.");
  const sections = [{ resource, heading: null, fields: editableFields(resource) }];
  if (id.startsWith("gid://shopify/Product/")) {
    const options = await getOptionSections(admin, [id], locale, marketId);
    for (const section of options.get(id) || []) {
      // Options and values each have a single "name" field; label it by what it is.
      const fields = editableFields(section.resource).map((field) => ({ ...field, label: section.label || field.label }));
      sections.push({ ...section, fields });
    }
  }
  return { id, title: resourceTitle(resource.translatableContent, id), sections };
}

/** Numbers repeated labels in one section ("Image with text › Text (2)"), e.g. two sections of the same kind. */
function numberRepeatedLabels(fields) {
  const totals = new Map();
  for (const { label } of fields) totals.set(label, (totals.get(label) || 0) + 1);
  const seen = new Map();
  return fields.map((field) => {
    if (totals.get(field.label) < 2) return field;
    const count = (seen.get(field.label) || 0) + 1;
    seen.set(field.label, count);
    return { ...field, label: `${field.label} (${count})` };
  });
}

export async function getItem(admin, { id, locale, marketId = null }) {
  const { title, description = null, sections } = await readItem(admin, { id, locale, marketId });
  return {
    id,
    title,
    description,
    sections: sections
      .map(({ resource, heading, fields }) => ({
        resourceId: resource.resourceId,
        heading,
        // `places` is only needed on the server to save repeated theme text.
        fields: numberRepeatedLabels(fields).map((field) => {
          const shown = { ...field };
          delete shown.places;
          return shown;
        }),
      }))
      .filter(({ fields }) => fields.length),
  };
}

/**
 * Keeps the General tab's "couldn't be translated" count in step with manual work:
 * fields fixed by hand move from failed to translated on the language's latest run,
 * and a cleared translation moves back.
 */
async function recordManualFixes(shop, locale, { fixed, unfixed }) {
  const change = fixed - unfixed;
  if (!shop || !change) return;
  const job = await prisma.languageTranslationJob.findFirst({
    where: { shop, locale },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!job) return;
  // Increments are atomic, so a run that's writing its own counts at the same time isn't overwritten.
  await prisma.languageTranslationJob.update({
    where: { id: job.id },
    data: { failedFields: { decrement: change }, translatedFields: { increment: change } },
  });
  await prisma.languageTranslationJob.updateMany({ where: { id: job.id, failedFields: { lt: 0 } }, data: { failedFields: 0 } });
  await prisma.languageTranslationJob.updateMany({ where: { id: job.id, translatedFields: { lt: 0 } }, data: { translatedFields: 0 } });
}

/**
 * After a full scan, sets the General tab's "couldn't be translated" count to what's
 * really left, which also catches fixes made elsewhere (for example in Translate & Adapt).
 * A run still in progress keeps its own counts.
 */
async function reconcileFailedCount(shop, locale, untranslated) {
  if (!shop) return;
  const job = await prisma.languageTranslationJob.findFirst({
    where: { shop, locale },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, failedFields: true },
  });
  if (!job || job.status !== "completed" || job.failedFields === untranslated) return;
  const change = job.failedFields - untranslated;
  await prisma.languageTranslationJob.updateMany({
    where: { id: job.id, status: "completed", failedFields: job.failedFields },
    data: { failedFields: untranslated, translatedFields: { increment: change } },
  });
  await prisma.languageTranslationJob.updateMany({ where: { id: job.id, translatedFields: { lt: 0 } }, data: { translatedFields: 0 } });
}

const CHANGED_ERROR = "Some fields changed since the page loaded. Reload and try again.";

/**
 * Writes final translations for one item: `values` is { resourceId: { key: text } }.
 * An empty text removes the translation saved at this scope (the market's own, or the
 * language's), so the storefront falls back to the language's translation or the original.
 * Repeated theme text is written to the places still waiting for a translation, or to
 * every place with `everywhere` (AI retranslation of the whole item).
 */
async function writeTranslations(admin, { shop, locale, marketId, sections, values, everywhere = false }) {
  const byResource = new Map(sections.map((section) => [section.resource.resourceId, section]));
  let saved = 0;
  // Fields the automatic translation counts: everything except web addresses.
  let fixed = 0;
  let unfixed = 0;

  for (const [resourceId, resourceValues] of Object.entries(values)) {
    const section = byResource.get(resourceId);
    if (!section) throw new Error(CHANGED_ERROR);
    const fields = new Map(section.fields.map((field) => [field.key, field]));
    const digests = new Map(section.resource.translatableContent.map(({ key, digest }) => [key, digest]));
    const sets = [];
    const removes = [];
    for (const [key, value] of Object.entries(resourceValues)) {
      const field = fields.get(key);
      if (!field) throw new Error(CHANGED_ERROR);
      // Repeated theme text: places that already have a translation, such as the automatic
      // translation's, aren't changed by a manual save, so a fully translated text can't be
      // edited by accident.
      const targets = !field.places
        ? [{ key, translation: field.translation, hasOwn: field.hasOwn, fallback: field.fallback, status: field.status }]
        : everywhere
          ? field.places
          : field.places.filter(({ status }) => status !== "translated");
      if (!targets.length) {
        throw new Error("This text is already translated everywhere it appears, so nothing was changed.");
      }
      for (const target of targets) {
        // A market translation equal to the language's is refused by Shopify, and buyers
        // there see that text anyway: the market just goes back to the language's translation.
        const sameAsFallback = Boolean(marketId && target.fallback && value.trim() === target.fallback.trim());
        if (value.trim() && !sameAsFallback) {
          sets.push({
            key: target.key,
            locale,
            value,
            translatableContentDigest: digests.get(target.key),
            ...(marketId ? { marketId } : {}),
          });
          if (!field.optional && target.status !== "translated") fixed += 1;
        } else if (target.hasOwn) {
          removes.push(target.key);
          if (!field.optional && !sameAsFallback) unfixed += 1;
        }
      }
    }
    for (const group of chunk(removes, MAX_KEYS_PER_MUTATION)) {
      const data = await adminQuery(admin, REMOVE_MUTATION, {
        resourceId,
        keys: group,
        locales: [locale],
        marketIds: marketId ? [marketId] : null,
      });
      const error = userErrorMessage(data.translationsRemove?.userErrors);
      if (error) throw new Error(error);
    }
    for (const group of chunk(sets, MAX_KEYS_PER_MUTATION)) {
      const data = await adminQuery(admin, REGISTER_MUTATION, { resourceId, translations: group });
      const errors = data.translationsRegister?.userErrors || [];
      if (errors.length) {
        // field is ["translations", "<index>", "value"]: name the field Shopify refused.
        const index = Number(errors[0].field?.[1]);
        const label = fields.get(group[index]?.key)?.label;
        const message = userErrorMessage(errors);
        throw new Error(label ? `${label}: ${message}` : message);
      }
    }
    saved += sets.length + removes.length;
  }
  // A market's own translations don't change what the language's run left untranslated.
  if (!marketId) await recordManualFixes(shop, locale, { fixed, unfixed });
  return { saved, fixed };
}

/**
 * Saves the merchant's translations: `values` is { resourceId: { key: text | { segments } } }.
 * HTML arrives as translated sentences and is put back into the original markup.
 */
export async function saveItem(admin, { shop, id, locale, marketId = null, values }) {
  const { sections } = await readItem(admin, { id, locale, marketId });
  const byResource = new Map(sections.map((section) => [section.resource.resourceId, section]));
  const finals = {};
  for (const [resourceId, resourceValues] of Object.entries(values)) {
    const section = byResource.get(resourceId);
    if (!section || !resourceValues || typeof resourceValues !== "object") throw new Error(CHANGED_ERROR);
    const fields = new Map(section.fields.map((field) => [field.key, field]));
    finals[resourceId] = {};
    for (const [key, raw] of Object.entries(resourceValues)) {
      const field = fields.get(key);
      if (!field) throw new Error(CHANGED_ERROR);
      let value;
      if (field.segments) {
        const parts = Array.isArray(raw?.segments) ? raw.segments.map((part) => String(part ?? "")) : null;
        if (!parts || parts.length !== field.segments.length) throw new Error(CHANGED_ERROR);
        const filled = parts.filter((part) => part.trim()).length;
        if (filled && filled < parts.length) {
          throw new Error(`Translate every part of "${field.label}", or clear them all to keep the original.`);
        }
        value = filled ? rebuildHtml(field.original, parts) : "";
      } else {
        value = typeof raw === "string" ? raw : "";
      }
      finals[resourceId][key] = value;
    }
  }
  return writeTranslations(admin, { shop, locale, marketId, sections, values: finals });
}

/** The languages to translate between, and the store name, which AI keeps as it is. */
async function translationContext(admin, locale) {
  const data = await adminQuery(admin, CONTEXT_QUERY);
  const primary = data.shopLocales.find((shopLocale) => shopLocale.primary);
  const target = data.shopLocales.find((shopLocale) => shopLocale.locale === locale);
  return {
    sourceLanguage: primary ? `${primary.name} (${primary.locale})` : "the store's default language",
    targetLanguage: target ? `${target.name} (${target.locale})` : locale,
    protectedTerms: [data.shop?.name].filter(Boolean),
  };
}

const busyMessage = (retryAt) => {
  const minutes = Math.max(1, Math.ceil((retryAt.getTime() - Date.now()) / 60_000));
  return `AI translation is busy right now. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
};

/**
 * Translates every field of an item again with AI and saves the result, replacing the
 * translations at this scope (including the merchant's edits). Web addresses are left alone,
 * like the automatic translation does.
 */
export async function retranslateItem(admin, { shop, id, locale, marketId = null }) {
  const [{ sections }, context] = await Promise.all([
    readItem(admin, { id, locale, marketId }),
    translationContext(admin, locale),
  ]);
  const items = [];
  sections.forEach((section, index) => {
    for (const field of section.fields) {
      if (field.optional) continue;
      items.push({ id: `${index}|${field.key}`, key: field.key, text: field.original });
    }
  });
  if (!items.length) throw new Error("There's nothing in this item for AI to translate.");

  let results;
  try {
    results = await translateTexts({ items, ...context });
  } catch (error) {
    if (error instanceof GeminiQuotaError) throw new Error(busyMessage(error.retryAt));
    throw error;
  }

  const values = {};
  let failed = 0;
  let unchanged = 0;
  for (const item of items) {
    const translated = results.get(item.id);
    if (!translated) {
      failed += 1;
      continue;
    }
    // Names and brands often stay the same. Shopify refuses a translation equal to the
    // original, and buyers see the original anyway, so the field is left as it is.
    if (translated.trim() === item.text.trim()) {
      unchanged += 1;
      continue;
    }
    const resourceId = sections[Number(item.id.split("|")[0])].resource.resourceId;
    (values[resourceId] ||= {})[item.key] = translated;
  }
  if (!Object.keys(values).length) {
    throw new Error(
      unchanged && !failed
        ? "AI kept this item's text as it is in the original, so there was nothing new to save."
        : "AI couldn't translate this item. Try again, or type the translation yourself.",
    );
  }
  const result = await writeTranslations(admin, { shop, locale, marketId, sections, values, everywhere: true });
  return { ...result, translated: items.length - failed - unchanged, unchanged, failed };
}
