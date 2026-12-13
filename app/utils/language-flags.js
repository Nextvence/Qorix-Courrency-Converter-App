import languages from "../assets/data/languages.json";

const toFlagCode = (flag) => String(flag).split("_")[0].toLowerCase();

// Country flag for each language, keyed by the app's language code and by the
// regional locale codes Shopify uses. The storefront widget reads this map from
// the language_general app metafield.
export const LANGUAGE_FLAGS = {
  en: "us",
  ...Object.fromEntries(
    languages
      .filter(({ flag }) => flag)
      .map(({ code, flag }) => [code, toFlagCode(flag)]),
  ),
  "zh-CN": "cn",
  "zh-TW": "tw",
  "pt-PT": "pt",
  "pt-BR": "br",
  nb: "no",
};
