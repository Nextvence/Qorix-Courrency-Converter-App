// Store content the translation worker covers, in the order it runs: text that
// shows on every page first, then catalogue content, then the rest.
// Shared by the worker (server) and the progress UI (client).
export const TRANSLATION_STEPS = [
  { type: "SHOP", label: "Store details" },
  { type: "MENU", label: "Menus" },
  { type: "LINK", label: "Menu links" },
  { type: "ONLINE_STORE_THEME", label: "Theme content", mainThemeOnly: true },
  { type: "COLLECTION", label: "Collections" },
  { type: "PRODUCT", label: "Products" },
  { type: "PRODUCT_OPTION", label: "Product options" },
  { type: "PRODUCT_OPTION_VALUE", label: "Product option values" },
  { type: "SELLING_PLAN_GROUP", label: "Subscription plans" },
  { type: "SELLING_PLAN", label: "Subscription options" },
  { type: "FILTER", label: "Filters" },
  { type: "PAGE", label: "Pages" },
  { type: "BLOG", label: "Blogs" },
  { type: "ARTICLE", label: "Blog posts" },
  { type: "METAOBJECT", label: "Custom content" },
  // Deprecated in Admin API 2026-04 but still served. When moving to a newer
  // version, read metafields through their owners (Metafield.translatable) instead.
  { type: "METAFIELD", label: "Custom fields" },
  { type: "MEDIA_IMAGE", label: "Image descriptions" },
  { type: "SHOP_POLICY", label: "Policies" },
  { type: "DELIVERY_METHOD_DEFINITION", label: "Shipping methods" },
];
