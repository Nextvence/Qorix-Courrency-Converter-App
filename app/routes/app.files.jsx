// Shopify Files for the Dynamic images picker: list images and upload new ones.
import { authenticate } from "../shopify.server";
import { listImageFiles, uploadImageFile } from "../utils/dynamic-images/files.server";

const errorMessage = (error) =>
  error?.accessDenied
    ? "The app needs permission to use Shopify Files. Open the app again and approve the updated permissions."
    : error?.message || "Something went wrong. Try again.";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const url = new URL(request.url);
  try {
    const { files, pageInfo } = await listImageFiles(admin, {
      search: url.searchParams.get("search") || "",
      after: url.searchParams.get("after") || null,
    });
    return { ok: true, files, pageInfo, append: Boolean(url.searchParams.get("after")) };
  } catch (error) {
    return { ok: false, error: errorMessage(error), files: [], pageInfo: null };
  }
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  try {
    const formData = await request.formData();
    const file = await uploadImageFile(admin, formData.get("file"));
    return { ok: true, file };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
};
