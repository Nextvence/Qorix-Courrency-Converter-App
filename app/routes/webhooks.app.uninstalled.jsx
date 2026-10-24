import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  let webhookContext;
  try {
    webhookContext = await authenticate.webhook(request);
  } catch (authError) {
    console.error("[app/uninstalled] Authentication failed:", authError);
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const { shop, topic } = webhookContext;
    console.log(`Received ${topic} webhook for ${shop}`);

    if (shop) {
      // updateMany does not throw if no existing billing record matches
      await db.shopBillingPolicy.updateMany({
        where: { shop },
        data: {
          status: "UNINSTALLED",
        },
      });

      await db.session.deleteMany({ where: { shop } });
    }

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("[app/uninstalled] Error handling uninstall cleanup:", error);
    return new Response("OK", { status: 200 });
  }
};
