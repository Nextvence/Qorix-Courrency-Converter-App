import isoCurrencies from "../assets/data/iso_currency.json";
import {
  defaultCurrencyDesign,
  defaultLanguageGeneral,
  defaultSettingsWidget,
} from "./default-settings";
import { defaultSettingsGeneral } from "./store-default.server";
import { getDefaultCurrencyGeneral } from "./currency-general.server";
import { adminQuery, userErrorMessage } from "./admin-graphql.server";
import { defaultImageOverrides } from "./dynamic-images/image-overrides.js";

const DEFAULT_APP_METAFIELD_KEYS = [
  "settings_general",
  "settings_widget",
  "currency_general",
  "currency_design",
  "language_general",
  "iso_currencies",
  "image_overrides",
];

const STATIC_DEFAULT_APP_METAFIELDS = {
  settings_widget: defaultSettingsWidget,
  currency_design: defaultCurrencyDesign,
  language_general: defaultLanguageGeneral,
  iso_currencies: isoCurrencies,
  image_overrides: defaultImageOverrides,
};

async function getDefaultMetafieldValue(admin, key) {
  if (key === "settings_general") {
    return await defaultSettingsGeneral(admin);
  }
  if (key === "currency_general") {
    return await getDefaultCurrencyGeneral(admin);
  }

  return STATIC_DEFAULT_APP_METAFIELDS[key];
}

export async function getAppInstallationMetafields(admin) {
  const response = await admin.graphql(
    `#graphql
    query AppMetafields {
      currentAppInstallation {
        id
        metafields(namespace: "currency_converter", first: 10) {
          edges {
            node {
              key
              value
              compareDigest
            }
          }
        }
      }
    }`,
  );

  const json = await response.json();
  const currentAppInstallationId = json.data.currentAppInstallation.id;
  const metafields = json.data.currentAppInstallation.metafields.edges;
  const metafieldMap = {};
  const metafieldDigests = {};

  metafields.forEach(({ node }) => {
    metafieldDigests[node.key] = node.compareDigest;
    try {
      metafieldMap[node.key] = JSON.parse(node.value);
    } catch (_error) {
      metafieldMap[node.key] = null;
    }
  });
  return { currentAppInstallationId, metafieldMap, metafieldDigests };
}

/** Saves related settings together against the values read for this installation. */
export async function saveAppMetafieldValues(
  admin,
  { currentAppInstallationId, metafieldDigests },
  values,
) {
  const metafields = Object.entries(values).map(([key, value]) => ({
    ownerId: currentAppInstallationId,
    namespace: "currency_converter",
    key,
    type: "json",
    value: JSON.stringify(value),
    compareDigest: metafieldDigests[key] ?? null,
  }));
  if (!metafields.length) return;

  const data = await adminQuery(
    admin,
    `#graphql
    mutation SaveAppMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message }
      }
    }
  `,
    { metafields },
  );
  if (!data?.metafieldsSet)
    throw new Error("Shopify could not save the settings.");
  const error = userErrorMessage(data.metafieldsSet.userErrors);
  if (error) throw new Error(error);
}

export async function ensureAppMetafields(
  admin,
  requiredKeys = DEFAULT_APP_METAFIELD_KEYS,
) {
  const { currentAppInstallationId, metafieldMap } =
    await getAppInstallationMetafields(admin);
  const missingMetafields = requiredKeys.filter(
    (key) => metafieldMap[key] == null,
  );

  if (missingMetafields.length) {
    const resolvedMetafields = await Promise.all(
      missingMetafields.map(async (key) => {
        const value = await getDefaultMetafieldValue(admin, key);

        if (typeof value === "undefined") {
          throw new Error(
            `No default app metafield configured for key "${key}"`,
          );
        }

        return { key, value };
      }),
    );

    const metafieldsToSet = resolvedMetafields.map(({ key, value }) => ({
      ownerId: currentAppInstallationId,
      namespace: "currency_converter",
      key,
      type: "json",
      value: JSON.stringify(value),
    }));

    await admin.graphql(
      `#graphql
      mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors {
            field
            message
          }
        }
      }`,
      { variables: { metafields: metafieldsToSet } },
    );

    resolvedMetafields.forEach(({ key, value }) => {
      metafieldMap[key] = value;
    });
  }

  return { currentAppInstallationId, metafieldMap };
}
