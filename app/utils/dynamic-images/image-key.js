// Identifies a Shopify-hosted image by its file name, so the admin's cdn.shopify.com URL,
// the storefront's /cdn/shop/files/... URL and a theme's shopify://shop_images/... value
// for the same file all map to the same key.
// Keep in sync with imageKey in extensions/app-embed/blocks/qorix-currency-converter-embed.liquid
// (tests/dynamic-images-key.test.js runs the same cases against both copies).

// Legacy Liquid size suffixes: red_600x.jpg, red_600x400_crop_center@2x.jpg, red_grande.jpg
const SIZE_SUFFIX =
  /_(?:\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+$)/i;

export function imageKey(url) {
  if (typeof url !== "string") return "";
  const path = url.trim().split(/[?#]/)[0];
  let name = path.slice(path.lastIndexOf("/") + 1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // Keep the raw name when it isn't valid percent-encoding.
  }
  return name.replace(SIZE_SUFFIX, "").toLowerCase();
}

/** The file name Shopify uses in theme settings, e.g. shopify://shop_images/<name>. */
export function shopImageFilename(url) {
  if (typeof url !== "string") return "";
  const path = url.trim().split(/[?#]/)[0];
  const name = path.slice(path.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export const SHOP_IMAGE_PREFIX = "shopify://shop_images/";
