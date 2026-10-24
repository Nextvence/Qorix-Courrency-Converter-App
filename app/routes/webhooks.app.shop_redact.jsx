

import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  let webhookContext;
  try {
    webhookContext = await authenticate.webhook(request);
  } catch (authError) {
    console.error("[shop/redact] Authentication failed:", authError);
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const { payload, shop } = webhookContext;
    const targetShop = shop || payload?.shop_domain;

    console.log("[shop/redact] Processing data deletion for shop:", targetShop);

    if (targetShop) {
      await Promise.allSettled([
        db.analyticsEvent.deleteMany({ where: { shop: targetShop } }),
        db.shopBillingPolicy.deleteMany({ where: { shop: targetShop } }),
        db.review.deleteMany({ where: { shop: targetShop } }),
        db.session.deleteMany({ where: { shop: targetShop } }),
      ]);
      console.log("[shop/redact] Data deletion completed for shop:", targetShop);
    }

    return new Response("OK", {
      status: 200,
      statusText: "OK",
    });
  } catch (error) {
    console.error("[shop/redact] Error cleaning shop records:", error);
    return new Response("OK", { status: 200 });
  }
};
