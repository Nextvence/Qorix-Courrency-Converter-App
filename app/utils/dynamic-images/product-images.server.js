// Images swapped on the storefront: product images and any other Shopify-hosted image.
// Shopify can't translate product media, so the replacements live in the image_overrides
// app metafield and the embed's storefront script swaps the image URLs.
import { adminQuery } from "../admin-graphql.server";
import {
  getAppInstallationMetafields,
  saveAppMetafieldValues,
} from "../metafields.server";
import {
  IMAGE_OVERRIDES_KEY,
  assertImageOverridesSize,
  normalizeImageOverrides,
  removeImageSwap,
  setImageSwap,
} from "./image-overrides.js";

const SOURCE_PAGE_SIZE = 12;

const PRODUCT_IMAGE_SOURCES_QUERY = `#graphql
  query ProductImageSources($first: Int!, $after: String, $query: String) {
    products(first: $first, after: $after, query: $query, sortKey: UPDATED_AT, reverse: true) {
      nodes {
        id
        title
        media(first: 10) {
          nodes {
            id
            mediaContentType
            ... on MediaImage { image { url altText } }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

const COLLECTION_IMAGE_SOURCES_QUERY = `#graphql
  query CollectionImageSources($first: Int!, $query: String) {
    collections(first: $first, query: $query, sortKey: UPDATED_AT, reverse: true) {
      nodes {
        id
        title
        image { url altText }
      }
    }
  }`;

const MEDIA_IMAGES_QUERY = `#graphql
  query MediaImages($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on MediaImage {
        id
        image { url altText }
      }
    }
  }`;

const titleQuery = (search) => {
  const plain = String(search).replace(/[^\p{L}\p{N}\s'_-]/gu, " ").trim().slice(0, 100);
  return plain ? `title:*${plain.replace(/\s+/g, " ")}*` : null;
};

/** Collection images (shown by collection list sections) for the "Add an image" grid. */
export async function searchCollectionImages(admin, { search = "" } = {}) {
  const data = await adminQuery(admin, COLLECTION_IMAGE_SOURCES_QUERY, {
    first: 25,
    query: titleQuery(search),
  });
  return data.collections.nodes
    .filter((collection) => collection.image?.url)
    .map((collection) => ({
      kind: "image",
      sourceUrl: collection.image.url,
      label: collection.title,
      alt: collection.image.altText || "",
    }));
}

/** One page of product images for the "Add an image" grid. */
export async function searchProductImages(admin, { search = "", after = null } = {}) {
  const data = await adminQuery(admin, PRODUCT_IMAGE_SOURCES_QUERY, {
    first: SOURCE_PAGE_SIZE,
    after: after || null,
    query: titleQuery(search),
  });
  const images = data.products.nodes.flatMap((product) =>
    product.media.nodes
      .filter((media) => media.mediaContentType === "IMAGE" && media.image?.url)
      .map((media) => ({
        kind: "image",
        productId: product.id,
        mediaId: media.id,
        sourceUrl: media.image.url,
        label: product.title,
        alt: media.image.altText || "",
      })),
  );
  return { images, pageInfo: data.products.pageInfo };
}

/** Product media by ID with their current image URL; unknown IDs are left out. */
export async function getMediaImages(admin, mediaIds) {
  const ids = [...new Set(mediaIds)];
  if (!ids.length) return new Map();
  const data = await adminQuery(admin, MEDIA_IMAGES_QUERY, { ids });
  return new Map(
    data.nodes.filter((node) => node?.image?.url).map((node) => [node.id, node.image.url]),
  );
}

export async function readImageOverrides(admin) {
  const installation = await getAppInstallationMetafields(admin);
  return {
    installation,
    overrides: normalizeImageOverrides(installation.metafieldMap[IMAGE_OVERRIDES_KEY]),
  };
}

/**
 * Applies a batch of swaps for one language in a single metafield write.
 * `sets` are { sourceUrl, label, productId?, mediaId?, file }; `removes` are source keys.
 */
export async function saveImageSwaps(admin, locale, { sets = [], removes = [] }) {
  if (!sets.length && !removes.length) return;
  const { installation, overrides } = await readImageOverrides(admin);
  let next = overrides;
  for (const sourceKey of removes) next = removeImageSwap(next, { sourceKey, locale });
  for (const { file, ...source } of sets) {
    next = setImageSwap(next, { ...source, locale, file: { fileId: file.id, url: file.url } });
  }
  assertImageOverridesSize(next);
  await saveAppMetafieldValues(admin, installation, { [IMAGE_OVERRIDES_KEY]: next });
}
