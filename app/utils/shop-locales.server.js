import languages from "../assets/data/languages.json";
import {
  adminQuery,
  isShopifySessionError,
  userErrorMessage,
} from "./admin-graphql.server";

const KNOWN_LANGUAGE_CODES = new Map(
  languages.map(({ code }) => [code.toLowerCase(), code]),
);

// Language codes in app/assets/data/languages.json that Shopify only knows by a regional variant.
const PREFERRED_LOCALE_VARIANTS = {
  zh: ["zh-CN", "zh-TW"],
  pt: ["pt-PT", "pt-BR"],
  no: ["nb", "no"],
};

const LOCALE_OVERVIEW_QUERY = `#graphql
  query LocaleOverview {
    availableLocales {
      isoCode
      name
    }
    shopLocales {
      locale
      name
      primary
      published
    }
  }`;

const ENABLE_LOCALE_MUTATION = `#graphql
  mutation EnableLocale($locale: String!) {
    shopLocaleEnable(locale: $locale) {
      shopLocale {
        locale
        published
      }
      userErrors {
        field
        message
      }
    }
  }`;

const UPDATE_LOCALE_MUTATION = `#graphql
  mutation UpdateLocale($locale: String!, $shopLocale: ShopLocaleInput!) {
    shopLocaleUpdate(locale: $locale, shopLocale: $shopLocale) {
      shopLocale {
        locale
        published
      }
      userErrors {
        field
        message
      }
    }
  }`;

const WEB_PRESENCES_QUERY = `#graphql
  query LocaleWebPresences {
    webPresences(first: 250) {
      nodes {
        id
        defaultLocale {
          locale
        }
        alternateLocales {
          locale
        }
      }
    }
  }`;

/** Locales Shopify supports plus the ones enabled on this shop. */
export async function getLocaleOverview(admin) {
  const data = await adminQuery(admin, LOCALE_OVERVIEW_QUERY);
  const shopLocales = data.shopLocales || [];
  return {
    availableLocales: data.availableLocales || [],
    shopLocales,
    primaryLocale: shopLocales.find((shopLocale) => shopLocale.primary) || null,
  };
}

export function getPublishedLanguageOptions(shopLocales = []) {
  const primary = shopLocales.find(({ primary }) => primary);
  return [
    {
      value: "",
      label: primary ? `${primary.name} (Store default)` : "Store default",
    },
    ...shopLocales
      .filter(({ published, primary }) => published && !primary)
      .map(({ locale, name }) => ({ value: locale, label: name })),
  ];
}

// Older preferences stored the app's base language code instead of Shopify's locale.
export function getFallbackLanguageValue(options, savedCode) {
  const requested =
    typeof savedCode === "string" ? savedCode.toLowerCase() : "";
  const exact = options.find(({ value }) => value.toLowerCase() === requested);
  if (exact) return exact.value;
  return (
    options.find(
      ({ value }) =>
        value && languageCodeForLocale(value)?.toLowerCase() === requested,
    )?.value ?? ""
  );
}

/** Maps a Shopify locale (for example "zh-CN") to the app's language code ("zh"). */
export function languageCodeForLocale(locale) {
  const lower = String(locale || "").toLowerCase();
  const exact = KNOWN_LANGUAGE_CODES.get(lower);
  if (exact) return exact;
  for (const [code, variants] of Object.entries(PREFERRED_LOCALE_VARIANTS)) {
    if (variants.some((variant) => variant.toLowerCase() === lower))
      return code;
  }
  const subtags = lower.split("-");
  while (subtags.length > 1) {
    subtags.pop();
    const parent = KNOWN_LANGUAGE_CODES.get(subtags.join("-"));
    if (parent) return parent;
  }
  return null;
}

/** The store's locales that belong to an app language code, published ones first. */
export function shopLocalesForLanguage(languageCode, shopLocales) {
  return shopLocales
    .filter(
      (shopLocale) => languageCodeForLocale(shopLocale.locale) === languageCode,
    )
    .sort((a, b) => Number(b.published) - Number(a.published));
}

/**
 * Maps an app language code (for example "zh") to the locale Shopify uses ("zh-CN").
 * An enabled locale for the same app language wins over the default choice.
 */
export function resolveShopLocale(
  languageCode,
  availableLocales,
  shopLocales = [],
) {
  const enabled = shopLocalesForLanguage(languageCode, shopLocales)[0];
  if (enabled) return enabled.locale;

  // A dedicated locale such as pt-BR belongs to its own catalog entry.
  const matchingLocales = availableLocales.filter(
    ({ isoCode }) => languageCodeForLocale(isoCode) === languageCode,
  );
  const byLowerCase = new Map(
    matchingLocales.map(({ isoCode }) => [isoCode.toLowerCase(), isoCode]),
  );
  const candidates = [
    ...(PREFERRED_LOCALE_VARIANTS[languageCode] || []),
    languageCode,
  ];

  for (const candidate of candidates) {
    const match = byLowerCase.get(candidate.toLowerCase());
    if (match) return match;
  }

  const prefix = `${languageCode.toLowerCase()}-`;
  const regional = matchingLocales.find((locale) =>
    locale.isoCode.toLowerCase().startsWith(prefix),
  );
  return regional ? regional.isoCode : null;
}

export async function enableShopLocale(admin, locale) {
  const data = await adminQuery(admin, ENABLE_LOCALE_MUTATION, { locale });
  const message = userErrorMessage(data.shopLocaleEnable?.userErrors);
  if (message) throw new Error(`Couldn't enable ${locale}: ${message}`);
  return data.shopLocaleEnable.shopLocale;
}

async function getWebPresenceIdsFor(admin, locale) {
  try {
    const data = await adminQuery(admin, WEB_PRESENCES_QUERY);
    return (data.webPresences?.nodes || [])
      .filter((presence) => presence.defaultLocale?.locale !== locale)
      .map((presence) => presence.id);
  } catch (error) {
    if (isShopifySessionError(error)) throw error;
    // Without the markets scopes the locale is still published; the merchant can
    // assign it to markets in Settings > Markets.
    console.warn(`[translation] Couldn't read web presences: ${error.message}`);
    return null;
  }
}

/** Publishes a locale and makes it available on every market web presence. */
export async function publishShopLocale(admin, locale) {
  const marketWebPresenceIds = await getWebPresenceIdsFor(admin, locale);
  const shopLocale = { published: true };
  if (marketWebPresenceIds?.length)
    shopLocale.marketWebPresenceIds = marketWebPresenceIds;

  const data = await adminQuery(admin, UPDATE_LOCALE_MUTATION, {
    locale,
    shopLocale,
  });
  const message = userErrorMessage(data.shopLocaleUpdate?.userErrors);
  if (message) throw new Error(`Couldn't publish ${locale}: ${message}`);
  return data.shopLocaleUpdate.shopLocale;
}

/** Hides a locale from buyers. Its translations are kept for when it's turned on again. */
export async function unpublishShopLocale(admin, locale) {
  const data = await adminQuery(admin, UPDATE_LOCALE_MUTATION, {
    locale,
    shopLocale: { published: false },
  });
  const message = userErrorMessage(data.shopLocaleUpdate?.userErrors);
  if (message) throw new Error(`Couldn't unpublish ${locale}: ${message}`);
  return data.shopLocaleUpdate.shopLocale;
}
