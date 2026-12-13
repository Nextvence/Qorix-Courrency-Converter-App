// Polled by the Language page while a translation is running.
import { authenticate } from "../shopify.server";
import { getTranslationStatuses } from "../utils/translation-jobs.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  return { translationStatuses: await getTranslationStatuses(session.shop) };
};
