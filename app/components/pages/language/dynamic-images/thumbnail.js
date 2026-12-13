/** A small Shopify CDN rendition for previews, so the admin doesn't load full-size images. */
export function thumbnailUrl(url, width = 160) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("width", String(width));
    return parsed.toString();
  } catch {
    return url;
  }
}
