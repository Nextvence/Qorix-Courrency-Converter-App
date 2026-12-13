// Data and saves for the Language page's Dynamic images tab ("Images by language").
import { authenticate } from "../shopify.server";
import { getImageFile } from "../utils/dynamic-images/files.server";
import { imageKey } from "../utils/dynamic-images/image-key.js";
import { isGid, isLocale, isShopifyImageUrl } from "../utils/dynamic-images/image-overrides.js";
import {
  getMediaImages,
  readImageOverrides,
  saveImageSwaps,
  searchCollectionImages,
  searchProductImages,
} from "../utils/dynamic-images/product-images.server";
import { getThemeImageFields, removeNativeThemeImages } from "../utils/dynamic-images/theme-images.server";
import { getLocaleOverview } from "../utils/shop-locales.server";

const MAX_CHANGES = 200;

const errorMessage = (error) =>
  error?.accessDenied
    ? "The app needs updated permissions for this. Open the app again and approve them."
    : error?.message || "Something went wrong. Try again.";

/** Published languages other than the store's default, which is what images can be replaced for. */
async function getEditableLocales(admin) {
  const { shopLocales } = await getLocaleOverview(admin);
  return shopLocales
    .filter(({ published, primary }) => published && !primary)
    .map(({ locale, name }) => ({ value: locale, label: name }));
}

async function loadSources(admin, url) {
  const search = url.searchParams.get("search") || "";
  const after = url.searchParams.get("after") || null;
  // Collections come with the first page only; "Load more" pages through products.
  const [products, collections] = await Promise.all([
    searchProductImages(admin, { search, after }),
    after ? [] : searchCollectionImages(admin, { search }),
  ]);
  return {
    ok: true,
    view: "sources",
    images: [...collections, ...products.images],
    pageInfo: products.pageInfo,
    append: Boolean(after),
  };
}

async function loadSwaps(admin, url, shopDomain) {
  const locales = await getEditableLocales(admin);
  const requested = url.searchParams.get("locale");
  const locale = locales.find(({ value }) => value === requested)?.value || locales[0]?.value || null;
  if (!locale) return { ok: true, view: "swaps", locales, locale: null, swaps: [], themeSources: [] };

  const [theme, { overrides }] = await Promise.all([
    getThemeImageFields(admin, locale, { shopDomain }).catch((error) => ({
      error: errorMessage(error),
      fields: [],
      embedded: [],
    })),
    readImageOverrides(admin),
  ]);
  const themeLabel = (field) => `${field.group} › ${field.label}`;
  // Every replacement is swapped by URL, so the theme keeps the original image's size and shape.
  const themeTarget = (field) => ({ kind: "image", sourceUrl: field.original.url, label: themeLabel(field) });
  const swaps = [
    // Saved by an earlier version as a native theme translation. Removing it removes that
    // translation; changing it saves a URL swap instead.
    ...theme.fields
      .filter((field) => field.replacement && field.original?.url)
      .map((field) => ({
        id: `image:${imageKey(field.original.filename)}`,
        target: { kind: "theme", key: field.key },
        swapTarget: themeTarget(field),
        label: themeLabel(field),
        original: field.original,
        replacement: field.replacement,
      })),
    ...overrides.items
      .filter((item) => item.locales[locale])
      .map((item) => ({
        id: `image:${item.sourceKey}`,
        target: { kind: "image", sourceKey: item.sourceKey, sourceUrl: item.sourceUrl },
        label: item.label,
        original: { url: item.sourceUrl },
        replacement: item.locales[locale],
      })),
  ];
  // Image settings, then images inside section HTML. Settings pointing at a file that isn't in
  // the store (for example a theme copied from another store) show nothing to shoppers, so
  // they're left out.
  const themeSources = [
    ...theme.fields
      .filter((field) => field.original?.inFiles !== false && field.original?.url)
      .map((field) => ({
        id: `image:${imageKey(field.original.filename)}`,
        target: themeTarget(field),
        label: themeLabel(field),
        filename: field.original.filename,
        url: field.original.url,
        theme: true,
      })),
    ...theme.embedded.map((image) => ({
      id: `image:${imageKey(image.url)}`,
      target: { kind: "image", sourceUrl: image.url, label: themeLabel(image) },
      label: themeLabel(image),
      filename: imageKey(image.url),
      url: image.url,
      theme: true,
    })),
  ];
  return { ok: true, view: "swaps", locales, locale, swaps, themeSources, themeError: theme.error || null };
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const view = url.searchParams.get("view") === "sources" ? "sources" : "swaps";
  try {
    return view === "sources" ? await loadSources(admin, url) : await loadSwaps(admin, url, session.shop);
  } catch (error) {
    return { ok: false, view, error: errorMessage(error) };
  }
};

function parseChanges(value) {
  let changes;
  try {
    changes = JSON.parse(String(value || "[]"));
  } catch {
    changes = null;
  }
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) {
    throw new Error("Couldn't read the changes. Reload the page and try again.");
  }
  return changes.filter(
    (change) =>
      (change?.type === "set" || change?.type === "remove") &&
      (change.target?.kind === "theme" || change.target?.kind === "image"),
  );
}

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const locale = String(formData.get("locale") || "");

  try {
    const locales = await getEditableLocales(admin);
    if (!isLocale(locale) || !locales.some(({ value }) => value === locale)) {
      throw new Error("Choose one of the store's published languages.");
    }
    const changes = parseChanges(formData.get("changes"));

    // Look up every chosen replacement in Shopify Files rather than trusting the browser.
    const fileIds = [...new Set(changes.filter(({ type }) => type === "set").map(({ fileId }) => fileId))];
    if (!fileIds.every(isGid)) throw new Error("One of the chosen images isn't available in Shopify Files.");
    const files = new Map(
      await Promise.all(fileIds.map(async (id) => [id, await getImageFile(admin, id)])),
    );
    if ([...files.values()].some((file) => !file)) {
      throw new Error("One of the chosen images isn't available in Shopify Files.");
    }

    // Product images use the media's current URL from Shopify, not the one the browser sent.
    const mediaUrls = await getMediaImages(
      admin,
      changes.map(({ target }) => target.mediaId).filter(isGid),
    );

    // Theme images are swapped by URL like any other image; a "theme" change only removes a
    // replacement an earlier version saved as a native theme translation.
    const nativeRemoves = [];
    const images = { sets: [], removes: [] };
    for (const { type, target, fileId } of changes) {
      if (target.kind === "theme") {
        if (type === "set") throw new Error("This page changed since it loaded. Reload it and try again.");
        nativeRemoves.push(String(target.key || ""));
        continue;
      }
      if (type === "remove") {
        const sourceKey = imageKey(String(target.sourceKey || target.sourceUrl || ""));
        if (sourceKey) images.removes.push(sourceKey);
        continue;
      }
      const sourceUrl = isGid(target.mediaId) ? mediaUrls.get(target.mediaId) : target.sourceUrl;
      if (!isShopifyImageUrl(sourceUrl)) {
        throw new Error("Use an image hosted on your Shopify store, for example one from a product page.");
      }
      images.sets.push({
        sourceUrl,
        label: typeof target.label === "string" ? target.label : "",
        productId: isGid(target.productId) ? target.productId : undefined,
        mediaId: isGid(target.mediaId) ? target.mediaId : undefined,
        file: files.get(fileId),
      });
    }

    await saveImageSwaps(admin, locale, images);
    // A native replacement of the same file would hide its new URL swap, so it goes too.
    await removeNativeThemeImages(admin, locale, {
      keys: nativeRemoves,
      swappedKeys: images.sets.map(({ sourceUrl }) => imageKey(sourceUrl)),
    });
    return { ok: true, saved: changes.length };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
};
