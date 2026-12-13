// Per-language image replacements swapped on the storefront (product images and any other
// Shopify-hosted image the merchant pastes), stored in the app metafield
// currency_converter.image_overrides. `items` drives the admin UI; `byLocale` is the
// lookup the storefront reads and is always rebuilt from `items`.
import { imageKey } from "./image-key.js";

export const IMAGE_OVERRIDES_KEY = "image_overrides";
export const defaultImageOverrides = { byLocale: {}, items: [] };
// JSON metafields allow more, but the storefront prints one locale's map on every page.
export const MAX_IMAGE_OVERRIDES_BYTES = 100_000;

const LOCALE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;
const GID = /^gid:\/\/shopify\/[A-Za-z]+\/\d+$/;
const IMAGE_EXTENSION = /\.(?:jpe?g|png|gif|webp|avif|svg|heic)$/i;

export const isLocale = (value) => typeof value === "string" && LOCALE.test(value);
export const isGid = (value) => typeof value === "string" && GID.test(value);
export const isShopifyCdnUrl = (value) =>
  typeof value === "string" && /^https:\/\/cdn\.shopify\.com\//.test(value);

/** An absolute https URL of an image hosted by Shopify, on its CDN or a store's /cdn/shop/ path. */
export function isShopifyImageUrl(value) {
  if (typeof value !== "string" || value.length > 2000) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const hosted = url.hostname === "cdn.shopify.com" || url.pathname.startsWith("/cdn/shop/");
  return hosted && IMAGE_EXTENSION.test(imageKey(value));
}

const cleanLabel = (value) => (typeof value === "string" ? value.trim().slice(0, 120) : "");

function normalizeItem(item) {
  if (!item || !isShopifyImageUrl(item.sourceUrl)) return null;
  const locales = {};
  for (const [locale, replacement] of Object.entries(item.locales || {})) {
    if (isLocale(locale) && isGid(replacement?.fileId) && isShopifyCdnUrl(replacement?.url)) {
      locales[locale] = { fileId: replacement.fileId, url: replacement.url };
    }
  }
  if (!Object.keys(locales).length) return null;
  return {
    sourceKey: imageKey(item.sourceUrl),
    sourceUrl: item.sourceUrl,
    label: cleanLabel(item.label),
    ...(isGid(item.productId) ? { productId: item.productId } : {}),
    ...(isGid(item.mediaId) ? { mediaId: item.mediaId } : {}),
    locales,
  };
}

export function buildByLocale(items) {
  const byLocale = {};
  for (const item of items) {
    for (const [locale, { url }] of Object.entries(item.locales)) {
      (byLocale[locale] ||= {})[item.sourceKey] = url;
    }
  }
  return byLocale;
}

export function normalizeImageOverrides(value) {
  // One entry per image file; a later entry for the same file adds its languages.
  const byKey = new Map();
  for (const item of (Array.isArray(value?.items) ? value.items : []).map(normalizeItem)) {
    if (!item) continue;
    const existing = byKey.get(item.sourceKey);
    byKey.set(item.sourceKey, existing ? { ...existing, locales: { ...existing.locales, ...item.locales } } : item);
  }
  const items = [...byKey.values()];
  return { byLocale: buildByLocale(items), items };
}

/** Sets the replacement for one image in one language. Returns new overrides. */
export function setImageSwap(overrides, { sourceUrl, label, productId, mediaId, locale, file }) {
  const { items } = normalizeImageOverrides(overrides);
  const sourceKey = imageKey(sourceUrl);
  const existing = items.find((item) => item.sourceKey === sourceKey);
  const next = existing
    ? items.map((item) =>
        item === existing
          ? { ...item, label: label || item.label, locales: { ...item.locales, [locale]: file } }
          : item,
      )
    : [...items, { sourceUrl, label, productId, mediaId, locales: { [locale]: file } }];
  return normalizeImageOverrides({ items: next });
}

/** Removes one language's replacement; drops the image entry when no language is left. */
export function removeImageSwap(overrides, { sourceKey, locale }) {
  const { items } = normalizeImageOverrides(overrides);
  const next = items.map((item) => {
    if (item.sourceKey !== sourceKey) return item;
    const locales = { ...item.locales };
    delete locales[locale];
    return { ...item, locales };
  });
  return normalizeImageOverrides({ items: next });
}

/** Throws when the stored value would be too large for the storefront to load comfortably. */
export function assertImageOverridesSize(overrides) {
  const bytes = new TextEncoder().encode(JSON.stringify(overrides)).length;
  if (bytes > MAX_IMAGE_OVERRIDES_BYTES) {
    throw new Error(
      "There are too many image replacements to save. Remove some before adding more.",
    );
  }
  return bytes;
}
