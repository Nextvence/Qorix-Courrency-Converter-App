// Images placed inside a theme section's HTML content (custom content, custom HTML and
// rich text blocks) rather than in an image setting. Shopify can't translate those as
// images, so they are swapped on the storefront like product images.
import { imageKey } from "./image-key.js";
import { describeThemeImageKey } from "./theme-image-label.js";

const HTML_TYPES = new Set(["HTML", "MULTI_LINE_TEXT_FIELD", "INLINE_RICH_TEXT", "RICH_TEXT_FIELD"]);
const IMG_SRC = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
const IMAGE_EXTENSION = /\.(?:jpe?g|png|gif|webp|avif)$/i;

/** An absolute https URL for a Shopify-hosted image, or null. */
function shopifyImageUrl(raw, shopDomain) {
  const value = String(raw).trim().replace(/&amp;/g, "&");
  let url;
  try {
    url = new URL(value.startsWith("//") ? `https:${value}` : value, `https://${shopDomain}`);
  } catch {
    return null;
  }
  const hosted = url.hostname === "cdn.shopify.com" || url.pathname.startsWith("/cdn/shop/");
  if (!hosted || !IMAGE_EXTENSION.test(imageKey(url.href))) return null;
  url.protocol = "https:";
  return url.href;
}

/** Shopify-hosted <img> images in the theme's HTML content, one per image file. */
export function extractEmbeddedImages(translatableContent, shopDomain = "shop.invalid") {
  const images = new Map();
  for (const { key, type, value } of translatableContent) {
    if (!HTML_TYPES.has(type) || typeof value !== "string" || !value.includes("<img")) continue;
    for (const [, src] of value.matchAll(IMG_SRC)) {
      const url = shopifyImageUrl(src, shopDomain);
      if (!url || images.has(imageKey(url))) continue;
      const { group, label } = describeThemeImageKey(key);
      images.set(imageKey(url), { url, group, label });
    }
  }
  return [...images.values()];
}
