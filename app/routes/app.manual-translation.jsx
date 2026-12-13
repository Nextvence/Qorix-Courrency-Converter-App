// Data and saves for the Language page's Manual translate › untranslated text editor.
import { authenticate } from "../shopify.server";
import { isContentType } from "../utils/manual-translation-content.js";
import {
  STATUS_FILTERS,
  getEditableLanguages,
  getItem,
  getMarkets,
  listUntranslated,
  retranslateItem,
  saveItem,
} from "../utils/manual-translation.server";

const errorMessage = (error) =>
  error?.accessDenied
    ? "The app needs updated permissions for this. Open the app again and approve them."
    : error?.message || "Something went wrong. Try again.";

async function checkedLocale(admin, shop, locale) {
  const locales = await getEditableLanguages(admin, shop);
  if (!locales.some(({ value }) => value === locale)) {
    throw new Error("Choose one of the store's languages.");
  }
}

/** The market to edit, or null for translations every market shares. */
async function checkedMarket(admin, marketId) {
  if (!marketId) return null;
  const markets = await getMarkets(admin);
  if (!markets.some(({ value }) => value === marketId)) throw new Error("Choose one of the store's markets.");
  return marketId;
}

/** Markets are optional: a store that can't list them still edits translations for all markets. */
async function marketsOrNone(admin) {
  try {
    return await getMarkets(admin);
  } catch (error) {
    console.warn(`[manual-translation] Couldn't list markets: ${error.message}`);
    return [];
  }
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const view = url.searchParams.get("view") || "languages";
  const locale = url.searchParams.get("locale") || "";
  try {
    if (view === "languages") {
      const [locales, markets] = await Promise.all([getEditableLanguages(admin, session.shop), marketsOrNone(admin)]);
      return { ok: true, view, locales, markets };
    }
    const [, marketId] = await Promise.all([
      checkedLocale(admin, session.shop, locale),
      checkedMarket(admin, url.searchParams.get("market") || null),
    ]);
    if (view === "items") {
      const cursor = url.searchParams.get("cursor") || null;
      const type = url.searchParams.get("type") || null;
      const status = url.searchParams.get("status") || "all";
      if (type && !isContentType(type)) throw new Error("Choose one of the content types.");
      if (!STATUS_FILTERS.includes(status)) throw new Error("Choose one of the filters.");
      return {
        ok: true,
        view,
        locale,
        type,
        status,
        append: Boolean(cursor),
        ...(await listUntranslated(admin, { shop: session.shop, locale, marketId, cursor, type, status })),
      };
    }
    if (view === "item") {
      return { ok: true, view, locale, item: await getItem(admin, { id: url.searchParams.get("id") || "", locale, marketId }) };
    }
    throw new Error("Unknown view.");
  } catch (error) {
    return { ok: false, view, error: errorMessage(error) };
  }
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "save");
  const locale = String(formData.get("locale") || "");
  const id = String(formData.get("id") || "");
  try {
    const [, marketId] = await Promise.all([
      checkedLocale(admin, session.shop, locale),
      checkedMarket(admin, String(formData.get("market") || "") || null),
    ]);
    if (intent === "retranslate") {
      return { ok: true, intent, ...(await retranslateItem(admin, { shop: session.shop, id, locale, marketId })) };
    }
    const values = JSON.parse(String(formData.get("values") || "{}"));
    if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Couldn't read the changes.");
    return { ok: true, intent, ...(await saveItem(admin, { shop: session.shop, id, locale, marketId, values })) };
  } catch (error) {
    return { ok: false, intent, error: errorMessage(error) };
  }
};
