import { LANGUAGE_FLAGS } from "./language-flags";

export { defaultSettingsWidget } from "./widget-settings";

export const defaultCurrencyGeneral = {
  activeCurrencies: ["usd", "eur", "bdt"],
  locationDetection: false,
  priceDisplayFormat: "without_currency_code",
  restrictedAutoSwitch: {
    isEnabled: false,
    restrictedCurrencies: ["jpy", "cny", "inr", "bdt"],
  },
  fallBackCurrency: "usd",
};

export const defaultCurrencyDesign = {
  displayMode: "currency_code",
  flagStyle: "2d_flag",
  behavior: {
    darkModeSupport: false,
    showCurrencyNameOnHover: true,
    showOriginalPriceOnHover: false,
  },
};

// activeLanguages starts empty: a language only counts as active once the app has
// enabled it on Shopify, so the list never shows languages the storefront lacks.
export const defaultLanguageGeneral = {
  activeLanguages: [],
  autoDetectLanguage: true,
  fallbackLanguage: "",
  flags: LANGUAGE_FLAGS,
};
