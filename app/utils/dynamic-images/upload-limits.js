// What Shopify Files accepts for an image, checked in the browser before uploading (so the
// merchant gets a clear message instead of a failed upload) and again on the server.
// https://shopify.dev/docs/apps/build/product-merchandising/products-and-collections/manage-media

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
// 20 megapixels, for example 4472 × 4472.
export const MAX_UPLOAD_PIXELS = 20_000_000;
const MAX_ASPECT_RATIO = 100;
export const UPLOAD_MIME_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

const megabytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
const megapixels = (pixels) => `${(pixels / 1_000_000).toFixed(1).replace(/\.0$/, "")} megapixels`;

/**
 * Why Shopify would refuse this image, as a message for the merchant, or null when it's fine.
 * `width` and `height` are optional: they're only known once the browser has read the image.
 */
export function uploadProblem({ type, size, width, height }) {
  if (!UPLOAD_MIME_TYPES.includes(type)) {
    return "This file type isn't supported. Upload a JPG, PNG, GIF or WebP image.";
  }
  if (size > MAX_UPLOAD_BYTES) {
    return `This image is ${megabytes(size)}. Shopify accepts images up to 20 MB, so compress it or save it at a smaller size, then upload it again.`;
  }
  if (width > 0 && height > 0) {
    if (width * height > MAX_UPLOAD_PIXELS) {
      return `This image is ${width} × ${height} pixels (${megapixels(width * height)}). Shopify accepts images up to 20 megapixels, like 4472 × 4472 pixels, so resize it and upload it again.`;
    }
    if (Math.max(width / height, height / width) > MAX_ASPECT_RATIO) {
      return `This image is ${width} × ${height} pixels, which is too long and thin for Shopify. Crop it so one side is at most 100 times the other, then upload it again.`;
    }
  }
  return null;
}
