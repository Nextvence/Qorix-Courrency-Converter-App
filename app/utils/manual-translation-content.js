// What the manual translation editor's Content menu offers. Most entries are Shopify
// translatable resource types; the theme is one huge resource, so its text is split
// into areas by key (header and footer, pop-ups, the theme's own wording, ...).
// Shared by the editor (client) and the scan (server).

/** Theme areas, each a slice of the published theme's text. */
export const THEME_AREAS = {
  THEME_TEXT: "Theme text",
  THEME_HEADER_FOOTER: "Theme header & footer",
  THEME_POPUPS: "Theme cart drawer & pop-ups",
  THEME_CODE: "Custom Liquid & theme code",
  THEME_SYSTEM: "Theme buttons & system text",
};

/** The Content menu, in the order it's shown. */
export const CONTENT_TYPES = [
  { value: "PRODUCT", label: "Products" },
  { value: "COLLECTION", label: "Collections" },
  { value: "PAGE", label: "Pages" },
  { value: "ARTICLE", label: "Blog posts" },
  { value: "BLOG", label: "Blogs" },
  { value: "MENU", label: "Menus" },
  { value: "LINK", label: "Menu links" },
  { value: "SHOP_POLICY", label: "Policies" },
  { value: "SHOP", label: "Store" },
  { value: "FILTER", label: "Filters" },
  { value: "MEDIA_IMAGE", label: "Image alt text" },
  { value: "METAOBJECT", label: "Metaobjects" },
  { value: "METAFIELD", label: "Metafields" },
  { value: "SELLING_PLAN", label: "Subscriptions" },
  { value: "SELLING_PLAN_GROUP", label: "Subscription plans" },
  { value: "THEME_TEXT", label: THEME_AREAS.THEME_TEXT, themeArea: true },
  { value: "THEME_HEADER_FOOTER", label: THEME_AREAS.THEME_HEADER_FOOTER, themeArea: true },
  { value: "THEME_POPUPS", label: THEME_AREAS.THEME_POPUPS, themeArea: true },
  { value: "THEME_CODE", label: THEME_AREAS.THEME_CODE, themeArea: true },
  { value: "ONLINE_STORE_THEME_APP_EMBED", label: "App embeds" },
  { value: "THEME_SYSTEM", label: THEME_AREAS.THEME_SYSTEM, themeArea: true },
  { value: "DELIVERY_METHOD_DEFINITION", label: "Shipping methods" },
  { value: "PACKING_SLIP_TEMPLATE", label: "Packing slip" },
  { value: "EMAIL_TEMPLATE", label: "Notifications" },
];

export const isContentType = (value) => CONTENT_TYPES.some((type) => type.value === value);
export const isThemeArea = (value) => Object.hasOwn(THEME_AREAS, value);

// Locale file text Shopify and its checkout provide, and the theme's buttons and accessibility labels.
const SYSTEM_PREFIXES = new Set(["shopify", "customer_accounts", "accessibility", "actions"]);

/**
 * The theme area a theme translation key belongs to:
 * - section.<template>.json.*           sections on a page template -> Theme text
 * - section.sections/header|footer-group -> header and footer
 * - other section groups, static sections -> cart drawer and pop-ups
 * - custom Liquid sections and the theme's own locale strings -> theme code
 * - Shopify's system text, buttons, accessibility labels -> buttons and system text
 */
export function themeArea(key) {
  const plain = String(key).replace(/:[a-z0-9]+$/i, "");
  if (plain.startsWith("section.")) {
    if (/custom[-_]liquid/i.test(plain)) return "THEME_CODE";
    if (plain.startsWith("section.sections/")) {
      return /^section\.sections\/(header|footer)-group\.json\./.test(plain) ? "THEME_HEADER_FOOTER" : "THEME_POPUPS";
    }
    return plain.includes(".json.") ? "THEME_TEXT" : "THEME_POPUPS";
  }
  return SYSTEM_PREFIXES.has(plain.split(".")[0]) ? "THEME_SYSTEM" : "THEME_CODE";
}
