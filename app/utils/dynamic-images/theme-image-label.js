// Readable names for theme image settings, from their translation keys.

const TEMPLATE_NAMES = {
  index: "Home page",
  product: "Product page",
  collection: "Collection page",
  "list-collections": "Collections list",
  page: "Page",
  blog: "Blog",
  article: "Blog post",
  cart: "Cart",
  search: "Search",
  "404": "404 page",
  password: "Password page",
};

export const humanize = (value) => {
  const text = String(value).replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// "hero_jVaWmY" -> "Hero"; the theme editor appends a random suffix to section and block ids.
export const withoutRandomSuffix = (id) => id.replace(/_[A-Za-z0-9]{6}$/, "");

// Older themes name blocks with generated IDs ("f5e88f1f-ff68-…", "1632107321cfdc5197"),
// which mean nothing to a merchant, so labels leave them out.
export const isGeneratedId = (part) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part) || /^\d{8,}[0-9a-f]*$/i.test(part);

/** The page a theme template or section group belongs to, without layout variants: "Product page", "Header". */
export function pageNameOf(template) {
  const base = String(template).replace(/^sections\//, "");
  if (template.startsWith("sections/")) return humanize(base.replace(/-group$/, ""));
  const [type] = base.split(".");
  return TEMPLATE_NAMES[type] || humanize(type);
}

/**
 * Turns a key such as "section.index.json.hero_jVaWmY.image_1:1x44a4qo4pweg" into
 * { group: "Home page", label: "Hero › Image 1" }.
 */
export function describeThemeImageKey(key) {
  const path = String(key).replace(/:[a-z0-9]+$/i, "");
  const match = path.match(/^section\.(.+?)\.json\.(.+)$/);
  if (!match) return { group: "Theme settings", label: humanize(path.split(".").pop() || path) };

  const [, template, rest] = match;
  const templateBase = template.replace(/^sections\//, "");
  const [type, ...variant] = templateBase.split(".");
  const group = template.startsWith("sections/")
    ? humanize(templateBase.replace(/-group$/, ""))
    : [TEMPLATE_NAMES[type] || humanize(type), variant.length ? `(${variant.join(".")})` : ""]
        .filter(Boolean)
        .join(" ");
  const parts = rest.split(".");
  const label = (parts.filter((part) => !isGeneratedId(part)).length ? parts.filter((part) => !isGeneratedId(part)) : parts)
    .map((part) => humanize(withoutRandomSuffix(part)))
    .join(" › ");
  return { group, label };
}
