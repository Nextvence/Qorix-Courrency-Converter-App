// The published theme's images. Their replacements are swapped on the storefront by URL,
// like product images, so the theme keeps laying the image out with the original's size and
// shape. Earlier versions stored them as native translations of the theme's image settings
// (FILE_REFERENCE content, shopify://shop_images/<file name>), which makes the theme lay out
// the new image instead; those are still read so they can be shown and removed.
import { adminQuery, userErrorMessage } from "../admin-graphql.server";
import { findImageFilesByName } from "./files.server";
import { SHOP_IMAGE_PREFIX, imageKey } from "./image-key.js";
import { describeThemeImageKey } from "./theme-image-label.js";
import { extractEmbeddedImages } from "./theme-embedded-images.js";

const MAIN_THEME_QUERY = `#graphql
  query MainTheme {
    themes(first: 1, roles: [MAIN]) { nodes { id name } }
  }`;

const THEME_CONTENT_QUERY = `#graphql
  query ThemeImages($id: ID!, $locale: String!) {
    translatableResource(resourceId: $id) {
      resourceId
      translatableContent { key value type }
      translations(locale: $locale) { key value }
    }
  }`;

const REMOVE_MUTATION = `#graphql
  mutation RemoveThemeImage($resourceId: ID!, $keys: [String!]!, $locales: [String!]!) {
    translationsRemove(resourceId: $resourceId, translationKeys: $keys, locales: $locales) {
      translations { key locale }
      userErrors { field message }
    }
  }`;

const shopImageName = (value) =>
  typeof value === "string" && value.startsWith(SHOP_IMAGE_PREFIX)
    ? value.slice(SHOP_IMAGE_PREFIX.length)
    : "";

async function getMainTheme(admin) {
  const data = await adminQuery(admin, MAIN_THEME_QUERY);
  const theme = data.themes.nodes[0];
  if (!theme) throw new Error("This store has no published theme.");
  return theme;
}

async function readThemeImageContent(admin, themeId, locale) {
  const data = await adminQuery(admin, THEME_CONTENT_QUERY, { id: themeId, locale });
  const resource = data.translatableResource;
  if (!resource) throw new Error("Shopify couldn't read the theme's content.");
  const translations = new Map(resource.translations.map(({ key, value }) => [key, value]));
  const fields = resource.translatableContent
    .filter(({ type, value }) => type === "FILE_REFERENCE" && shopImageName(value))
    .map(({ key, value }) => ({
      key,
      original: shopImageName(value),
      replacement: shopImageName(translations.get(key)) || null,
    }));
  return { resourceId: resource.resourceId, fields, content: resource.translatableContent };
}

/**
 * The published theme's images for this language:
 * - `fields`: image settings, with this language's replacement if one was saved the old,
 *   native way.
 * - `embedded`: Shopify-hosted <img> images inside section HTML, swapped on the storefront.
 * A setting whose file isn't in Shopify Files falls back to the storefront address, which
 * the admin shows as missing if it doesn't load (a theme copied from another store, say).
 */
export async function getThemeImageFields(admin, locale, { shopDomain } = {}) {
  const theme = await getMainTheme(admin);
  const { fields, content } = await readThemeImageContent(admin, theme.id, locale);
  const files = await findImageFilesByName(
    admin,
    fields.flatMap(({ original, replacement }) => [original, replacement]),
  );
  const fileFor = (name) => {
    if (!name) return null;
    const file = files[name.toLowerCase()];
    if (file) return { ...file, inFiles: true };
    const url = shopDomain ? `https://${shopDomain}/cdn/shop/files/${encodeURIComponent(name)}` : null;
    return { filename: name, url, inFiles: false };
  };
  return {
    themeName: theme.name,
    fields: fields.map(({ key, original, replacement }) => ({
      key,
      ...describeThemeImageKey(key),
      original: fileFor(original),
      replacement: fileFor(replacement),
    })),
    embedded: extractEmbeddedImages(content, shopDomain),
  };
}

/**
 * Removes native (old-style) theme image replacements for one language: the setting `keys`
 * the merchant removed, and every setting showing a file that now has a URL swap
 * (`swappedKeys`, image keys), since a native replacement would hide that swap.
 */
export async function removeNativeThemeImages(admin, locale, { keys = [], swappedKeys = [] }) {
  if (!keys.length && !swappedKeys.length) return;
  const theme = await getMainTheme(admin);
  const { resourceId, fields } = await readThemeImageContent(admin, theme.id, locale);
  const swapped = new Set(swappedKeys);
  const removes = fields
    .filter(({ key, original, replacement }) => replacement && (keys.includes(key) || swapped.has(imageKey(original))))
    .map(({ key }) => key);
  if (!removes.length) return;
  const data = await adminQuery(admin, REMOVE_MUTATION, { resourceId, keys: removes, locales: [locale] });
  const error = userErrorMessage(data.translationsRemove?.userErrors);
  if (error || !data.translationsRemove) throw new Error(error || "Shopify couldn't remove the theme images.");
}
