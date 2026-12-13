import { authenticate } from "../shopify.server";
import db from "../db.server";
import prisma from "../db.server";
import { cancelShopTranslations } from "../utils/translation-jobs.server";

export const action = async ({ request }) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  try {
    await cancelShopTranslations(shop);
  } catch (error) {
    console.error(`Couldn't cancel translations for ${shop}:`, error);
  }

  await prisma.shopBillingPolicy.update({
    where: { shop },
    data: {
      status: "UNINSTALLED",
    },
  });

  console.log(`Received ${topic} webhook for ${shop}`);

  if (session) {
    await db.session.deleteMany({ where: { shop } });
  }

  return new Response();
};
