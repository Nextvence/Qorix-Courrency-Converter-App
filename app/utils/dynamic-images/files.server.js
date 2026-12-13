// Shopify Files: list images for the picker and upload new ones.
import { adminQuery, userErrorMessage } from "../admin-graphql.server";
import { shopImageFilename } from "./image-key.js";
import { uploadProblem } from "./upload-limits.js";

const PAGE_SIZE = 30;
const READY_POLL_MS = 1000;
const READY_POLL_TRIES = 20;

const IMAGE_FILES_QUERY = `#graphql
  query ImageFiles($first: Int!, $after: String, $query: String) {
    files(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
      nodes {
        id
        alt
        fileStatus
        ... on MediaImage { image { url width height } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

const IMAGE_FILE_QUERY = `#graphql
  query ImageFile($id: ID!) {
    node(id: $id) {
      ... on MediaImage {
        id
        alt
        fileStatus
        image { url width height }
      }
    }
  }`;

const STAGED_UPLOAD_MUTATION = `#graphql
  mutation StagedUpload($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } }
      userErrors { field message }
    }
  }`;

const FILE_CREATE_MUTATION = `#graphql
  mutation CreateImageFile($files: [FileCreateInput!]!) {
    fileCreate(files: $files) {
      files {
        id
        alt
        fileStatus
        ... on MediaImage { image { url width height } }
      }
      userErrors { field message }
    }
  }`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toImageFile(node) {
  if (!node?.id || !node.image?.url) return null;
  return {
    id: node.id,
    alt: node.alt || "",
    url: node.image.url,
    filename: shopImageFilename(node.image.url),
  };
}

// Search syntax values are quoted so file names with spaces or colons still match.
const quote = (value) => `'${String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export async function listImageFiles(admin, { search = "", after = null } = {}) {
  const terms = ["media_type:IMAGE", "status:READY"];
  // A plain term searches file names and alt text; strip search-syntax characters.
  const plain = String(search).replace(/[^\p{L}\p{N}\s._-]/gu, " ").trim().slice(0, 100);
  if (plain) terms.push(plain);
  const data = await adminQuery(admin, IMAGE_FILES_QUERY, {
    first: PAGE_SIZE,
    after: after || null,
    query: terms.join(" AND "),
  });
  return {
    files: data.files.nodes.map(toImageFile).filter(Boolean),
    pageInfo: data.files.pageInfo,
  };
}

/** Finds files by exact file name, for theme image thumbnails. Returns { lowercased name: file }. */
export async function findImageFilesByName(admin, filenames) {
  const unique = [...new Set(filenames.filter(Boolean))];
  const found = {};
  for (let index = 0; index < unique.length; index += 25) {
    const batch = unique.slice(index, index + 25);
    const data = await adminQuery(admin, IMAGE_FILES_QUERY, {
      first: 50,
      after: null,
      query: batch.map((name) => `filename:${quote(name)}`).join(" OR "),
    });
    for (const file of data.files.nodes.map(toImageFile).filter(Boolean)) {
      found[file.filename.toLowerCase()] ||= file;
    }
  }
  return found;
}

/** Reads a ready image file; returns null if it doesn't exist or isn't an image. */
export async function getImageFile(admin, id) {
  const data = await adminQuery(admin, IMAGE_FILE_QUERY, { id });
  if (data.node?.fileStatus !== "READY") return null;
  return toImageFile(data.node);
}

async function waitUntilReady(admin, id) {
  for (let attempt = 0; attempt < READY_POLL_TRIES; attempt += 1) {
    const data = await adminQuery(admin, IMAGE_FILE_QUERY, { id });
    if (data.node?.fileStatus === "FAILED") {
      throw new Error(
        "Shopify couldn't process this image. Check that it's a JPG, PNG, GIF or WebP under 20 MB and 20 megapixels (like 4472 × 4472 pixels), then upload it again.",
      );
    }
    const file = data.node?.fileStatus === "READY" ? toImageFile(data.node) : null;
    if (file) return file;
    await sleep(READY_POLL_MS);
  }
  throw new Error("Shopify is still processing the image. Try again in a moment.");
}

/** Uploads an image to Shopify Files through a staged upload and waits until it's ready. */
export async function uploadImageFile(admin, file) {
  if (!file || typeof file.arrayBuffer !== "function") throw new Error("Choose an image to upload.");
  const problem = uploadProblem({ type: file.type, size: file.size });
  if (problem) throw new Error(problem);

  const filename = String(file.name || "image").slice(0, 200);
  const staged = await adminQuery(admin, STAGED_UPLOAD_MUTATION, {
    input: [{
      resource: "IMAGE",
      filename,
      mimeType: file.type,
      fileSize: String(file.size),
      httpMethod: "POST",
    }],
  });
  const stagedError = userErrorMessage(staged.stagedUploadsCreate?.userErrors);
  const target = staged.stagedUploadsCreate?.stagedTargets?.[0];
  if (stagedError || !target) throw new Error(stagedError || "Shopify couldn't prepare the upload.");

  const form = new FormData();
  for (const { name, value } of target.parameters) form.append(name, value);
  form.append("file", new Blob([await file.arrayBuffer()], { type: file.type }), filename);
  const upload = await fetch(target.url, { method: "POST", body: form });
  if (!upload.ok) throw new Error("The image upload to Shopify failed. Try again.");

  const created = await adminQuery(admin, FILE_CREATE_MUTATION, {
    files: [{ originalSource: target.resourceUrl, contentType: "IMAGE", alt: "" }],
  });
  const createError = userErrorMessage(created.fileCreate?.userErrors);
  const id = created.fileCreate?.files?.[0]?.id;
  if (createError || !id) throw new Error(createError || "Shopify couldn't save the image.");
  return waitUntilReady(admin, id);
}
