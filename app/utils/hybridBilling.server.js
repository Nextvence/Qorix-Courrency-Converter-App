// utils/hybridBilling.server.js
import prisma from "../db.server";
import { getShopifyActivePlan } from "./activeSubscribe.server";

const PLAN_NAMES = {
  FREE: "Free Plan",
  STANDARD: "Standard Plan",
  PRO: "Pro Plan",
};

function normalizePlanMode(planName) {
  const normalized = String(planName || "").trim().toLowerCase();

  if (normalized === PLAN_NAMES.PRO.toLowerCase() || normalized === "pro") {
    return "PRO";
  }

  if (
    normalized === PLAN_NAMES.STANDARD.toLowerCase() ||
    normalized === "standard" ||
    normalized === "basic"
  ) {
    return "STANDARD";
  }

  return "FREE";
}

function formatBillingResult(planName, status) {
  const hasActiveSubscription = status === "ACTIVE" && Boolean(planName);
  const mode = hasActiveSubscription ? normalizePlanMode(planName) : "FREE";
  const finalPlan = hasActiveSubscription ? planName : PLAN_NAMES.FREE;
  const finalStatus = hasActiveSubscription ? "ACTIVE" : "FREE";
  const isPaid = mode === "STANDARD" || mode === "PRO";

  return {
    mode,
    plan: finalPlan,
    planDisplayName: PLAN_NAMES[mode],
    status: finalStatus,
    hasActiveSubscription: Boolean(hasActiveSubscription),
    isPaid,
    isFree: mode === "FREE",
    isStandard: mode === "STANDARD",
    isPro: mode === "PRO",
  };
}

// In-memory cache for billing status: shop -> { data, timestamp }
// Cache for 60 seconds to prevent redundant DB/API calls between parent & child loaders
const billingMemoryCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

export async function getBillingMode(request, options = {}) {
  const { session } = await import("../shopify.server").then((m) =>
    m.authenticate.admin(request)
  );

  const shop = session.shop;
  const now = Date.now();

  // 0. Check in-memory cache
  if (!options.forceRefresh) {
    const cached = billingMemoryCache.get(shop);
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  // 1. DB (fast: ~2-5ms)
  const dbBilling = await prisma.shopBillingPolicy.findUnique({
    where: { shop },
  });

  // If DB already has an active subscription, return immediately without waiting on Shopify API
  // (Shopify webhooks keep this record updated in real-time)
  if (!options.forceRefresh && dbBilling && dbBilling.status === "ACTIVE" && dbBilling.plan) {
    const result = formatBillingResult(dbBilling.plan, dbBilling.status);
    billingMemoryCache.set(shop, { data: result, timestamp: now });
    return result;
  }

  // 2. Shopify (fallback when DB record is missing or not active)
  const shopify = await getShopifyActivePlan(request);

  // 3. Sync DB if record missing or changed
  if (
    shopify.activePlan &&
    (!dbBilling || dbBilling.plan !== shopify.activePlan || dbBilling.status !== shopify.activeStatus)
  ) {
    await prisma.shopBillingPolicy.upsert({
      where: { shop },
      update: {
        plan: shopify.activePlan,
        status: shopify.activeStatus || "FREE",
      },
      create: {
        shop,
        plan: shopify.activePlan,
        status: shopify.activeStatus || "FREE",
      },
    });
  }

  // 4. Return formatted decision
  const result = formatBillingResult(shopify.activePlan, shopify.activeStatus);
  billingMemoryCache.set(shop, { data: result, timestamp: now });
  return result;
}
