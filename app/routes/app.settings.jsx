import { useRouteLoaderData, useLoaderData, useFetcher } from "react-router";
import { Text } from "@shopify/polaris";
import { useEffect, useState, useRef } from "react";
import TabButton from "../components/essentials/TabButton";
import CustomSection from "../components/essentials/CustomSection";
import StoreDefaults from "../components/pages/settings/general/StoreDefaults.jsx";
import AppBehavior from "../components/pages/settings/general/AppBehavior.jsx";
import ExchangeRates from "../components/pages/settings/general/ExchangeRates.jsx";
import WidgetPreview from "../components/pages/settings/widget/WidgetPreview.jsx";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  defaultCurrencyDesign,
  defaultCurrencyGeneral,
  defaultLanguageGeneral,
  defaultSettingsWidget,
} from "../utils/default-settings";
import { defaultSettingsGeneral } from "../utils/store-default.server";
import { normalizeWidgetSettings } from "../utils/widget-settings";
import {
  ensureAppMetafields,
  getAppInstallationMetafields,
  saveAppMetafieldValues,
} from "../utils/metafields.server";
import { getCurrencyFormats } from "../utils/currency.server";
import {
  getFallbackLanguageValue,
  getLocaleOverview,
  getPublishedLanguageOptions,
} from "../utils/shop-locales.server";
import exchangeFrequency from "../assets/data/exchange_frequency.json";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const [currencyFormats, { metafieldMap }, localeOverview] = await Promise.all(
    [
      getCurrencyFormats(admin),
      ensureAppMetafields(admin, [
        "settings_general",
        "settings_widget",
        "language_general",
        "currency_design",
      ]),
      getLocaleOverview(admin).catch((error) => {
        console.warn("Could not load published languages:", error.message);
        return null;
      }),
    ],
  );
  const languageOptions = localeOverview
    ? getPublishedLanguageOptions(localeOverview.shopLocales)
    : [];
  const response = await admin.graphql(
    `#graphql
        query ShopAndAppMetafields {
            shop {
                myshopifyDomain
                name
                primaryDomain {
                    host
                }
            }
        }`,
  );
  const json = await response.json();
  const shop = json.data.shop;

  return {
    shop,
    languageOptions,
    previewLocale: localeOverview?.primaryLocale ?? null,
    designBehavior: metafieldMap.currency_design?.behavior,
    fallbackLanguage: getFallbackLanguageValue(
      languageOptions,
      metafieldMap.language_general?.fallbackLanguage,
    ),
    settingsGeneral:
      metafieldMap.settings_general || (await defaultSettingsGeneral(admin)),
    settingsWidget: normalizeWidgetSettings(metafieldMap.settings_widget),
    exchangeMeta: metafieldMap.exchange_meta || null,
    currencyFormats,
  };
};

const behaviorBooleans = [
  "enableCurrency",
  "enableLanguage",
  "enableVisitorPreference",
  "enableWidgetOnAllPages",
];

function parseSettingsObject(value) {
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("Invalid settings.");
  return parsed;
}

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const actionType = formData.get("actionType") || "save";

  try {
    const installation = await getAppInstallationMetafields(admin);
    const { metafieldMap } = installation;
    const values = {};

    if (actionType === "reset_all_settings") {
      Object.assign(values, {
        settings_general: await defaultSettingsGeneral(admin),
        settings_widget: defaultSettingsWidget,
        currency_general: defaultCurrencyGeneral,
        currency_design: defaultCurrencyDesign,
        language_general: defaultLanguageGeneral,
      });
    } else if (actionType === "clear_visitor_preferences") {
      const savedGeneral =
        metafieldMap.settings_general || (await defaultSettingsGeneral(admin));
      values.settings_general = {
        ...savedGeneral,
        appBehavior: {
          ...savedGeneral.appBehavior,
          visitorPreferenceVersion:
            (Number(savedGeneral.appBehavior?.visitorPreferenceVersion) || 1) +
            1,
        },
      };
    } else if (actionType === "save") {
      if (formData.has("appBehavior")) {
        const savedGeneral =
          metafieldMap.settings_general ||
          (await defaultSettingsGeneral(admin));
        const submitted = parseSettingsObject(formData.get("appBehavior"));
        const behavior = { ...savedGeneral.appBehavior };
        for (const key of behaviorBooleans) {
          if (!(key in submitted)) continue;
          if (typeof submitted[key] !== "boolean")
            throw new Error("Invalid feature setting.");
          behavior[key] = submitted[key];
        }
        if ("exchangeRateFrequency" in submitted) {
          if (
            !exchangeFrequency.some(
              ({ value }) => value === submitted.exchangeRateFrequency,
            )
          ) {
            throw new Error("Invalid exchange rate frequency.");
          }
          behavior.exchangeRateFrequency = submitted.exchangeRateFrequency;
        }
        values.settings_general = { ...savedGeneral, appBehavior: behavior };
      }
      if (formData.has("widgetSettings"))
        values.settings_widget = normalizeWidgetSettings(
          parseSettingsObject(formData.get("widgetSettings")),
        );
      if (formData.has("fallbackLanguage")) {
        const fallbackLanguage = formData.get("fallbackLanguage");
        const { shopLocales } = await getLocaleOverview(admin);
        if (
          !getPublishedLanguageOptions(shopLocales).some(
            ({ value }) => value === fallbackLanguage,
          )
        ) {
          throw new Error("Choose a language published on your store.");
        }
        values.language_general = {
          ...(metafieldMap.language_general || defaultLanguageGeneral),
          fallbackLanguage,
        };
      }
    } else {
      return Response.json(
        { actionType, success: false, error: "Unknown settings action." },
        { status: 400 },
      );
    }

    await saveAppMetafieldValues(admin, installation, values);
    return { actionType, success: true };
  } catch (error) {
    console.error("Settings save failed:", error);
    return Response.json(
      {
        actionType,
        success: false,
        error: error.message || "Settings could not be saved.",
      },
      { status: 400 },
    );
  }
};

export default function Settings() {
  const { appName } = useRouteLoaderData("routes/app");
  const loaderData = useLoaderData();
  const {
    shop,
    settingsGeneral,
    settingsWidget,
    languageOptions,
    previewLocale,
    designBehavior,
    fallbackLanguage: savedFallbackLanguage,
    exchangeMeta,
    currencyFormats,
  } = loaderData;
  const fetcher = useFetcher();
  const [activeTab, setActiveTab] = useState("general");
  const shopify = useAppBridge();
  function showSaveBar() {
    shopify.saveBar.show("save-bar");
  }

  const [generalSettings, setGeneralSettings] = useState(settingsGeneral);
  const [widgetSettings, setWidgetSettings] = useState(settingsWidget);
  const [fallbackLanguage, setFallbackLanguage] = useState(
    savedFallbackLanguage,
  );
  const lastResponse = useRef();
  const isSaving = fetcher.state !== "idle";

  const handleSave = () => {
    const values = { actionType: "save" };
    const behaviorChanges = {};
    for (const key of [...behaviorBooleans, "exchangeRateFrequency"]) {
      if (
        generalSettings.appBehavior?.[key] !==
        settingsGeneral.appBehavior?.[key]
      ) {
        behaviorChanges[key] = generalSettings.appBehavior[key];
      }
    }
    if (Object.keys(behaviorChanges).length)
      values.appBehavior = JSON.stringify(behaviorChanges);
    if (JSON.stringify(widgetSettings) !== JSON.stringify(settingsWidget))
      values.widgetSettings = JSON.stringify(widgetSettings);
    if (fallbackLanguage !== savedFallbackLanguage)
      values.fallbackLanguage = fallbackLanguage;
    fetcher.submit(values, { method: "post" });
  };

  const handleClearVisitorPreferences = () => {
    fetcher.submit(
      { actionType: "clear_visitor_preferences" },
      { method: "post" },
    );
  };

  const handleResetAllSettings = () => {
    fetcher.submit({ actionType: "reset_all_settings" }, { method: "post" });
  };

  useEffect(() => {
    const result = fetcher.data;
    if (fetcher.state !== "idle" || !result || result === lastResponse.current)
      return;
    lastResponse.current = result;
    if (!result.success) {
      shopify.toast.show(result.error || "Settings could not be saved.", {
        isError: true,
      });
      return;
    }
    if (result.actionType === "clear_visitor_preferences") {
      shopify.toast.show("Visitor preferences cleared", { duration: 2000 });
      return;
    }
    setGeneralSettings(settingsGeneral);
    setWidgetSettings(settingsWidget);
    setFallbackLanguage(savedFallbackLanguage);
    shopify.saveBar.hide("save-bar");
    shopify.toast.show(
      result.actionType === "reset_all_settings"
        ? "All settings reset to default"
        : "Settings saved",
      { duration: 2000 },
    );
  }, [
    fetcher.data,
    fetcher.state,
    savedFallbackLanguage,
    settingsGeneral,
    settingsWidget,
    shopify,
  ]);

  const handleDiscard = () => {
    setGeneralSettings(settingsGeneral);
    setWidgetSettings(settingsWidget);
    setFallbackLanguage(savedFallbackLanguage);
    shopify.saveBar.hide("save-bar");
    shopify.toast.show("Changes discarded", { duration: 2000 });
  };
  const handleFallbackLanguageChange = (language) => {
    setFallbackLanguage(language);
    showSaveBar();
  };
  const handleChange = (event) => {
    if (event.target === "general") {
      setGeneralSettings((prev) => ({
        ...prev,
        [event.subTarget]: event.value,
      }));
    } else if (event.target === "widget") {
      setWidgetSettings((prev) => ({
        ...prev,
        [event.subTarget]: event.value,
      }));
    } else {
      console.log(
        "Something went wrong with the assigned target:",
        event.target,
      );
    }

    // Let the user know changes have been made and need saving
    showSaveBar();
  };
  const storeDefaultCurrency =
    currencyFormats?.shop?.currencyCode?.toLowerCase();
  return (
    <s-page heading={`${appName}`}>
      <SaveBar id="save-bar">
        <button
          variant="primary"
          disabled={isSaving}
          loading={isSaving ? "" : undefined}
          onClick={handleSave}
        >
          Save
        </button>
        <button disabled={isSaving} onClick={handleDiscard}>
          Discard
        </button>
      </SaveBar>
      <s-stack
        direction="inline"
        gap="base"
        alignItems="center"
        justifyContent="space-between"
        paddingBlockEnd="base"
      >
        <Text as="h2">Settings</Text>
        <s-button
          variant="primary"
          icon="store"
          href={`https://${shop?.primaryDomain?.host}`}
          target="_blank"
        >
          View store
        </s-button>
      </s-stack>

      <s-section>
        <s-query-container>
          <s-grid
            gridTemplateColumns="@container (inline-size > 400px) 180px 180px, 1fr 1fr"
            gap="small"
          >
            <TabButton
              onClick={() => setActiveTab("general")}
              isActive={activeTab === "general"}
            >
              General
            </TabButton>
            <TabButton
              onClick={() => setActiveTab("widget")}
              isActive={activeTab === "widget"}
            >
              Widget preview
            </TabButton>
          </s-grid>
        </s-query-container>
        {/* this is for empty space start */}
        <s-stack paddingBlock="large"></s-stack>
        {/* this is for empty space end */}

        {/* general section start */}
        {activeTab === "general" && (
          <CustomSection padding="none">
            <StoreDefaults
              data={{ storeDefaultCurrency, languageOptions, fallbackLanguage }}
              onFallbackLanguageChange={handleFallbackLanguageChange}
            />
            <s-stack paddingInlineEnd="large">
              <s-divider />
            </s-stack>
            <AppBehavior
              data={{ generalSettings }}
              handleChange={handleChange}
            />
            <s-stack paddingInlineEnd="large">
              <s-divider />
            </s-stack>
            <ExchangeRates
              data={{ generalSettings, exchangeMeta }}
              handleChange={handleChange}
            />
            {/* <s-stack paddingInlineEnd="large">
              <s-divider />
            </s-stack> */}

            {/* <s-stack padding="large">
              <CustomSection>

              </CustomSection>
            </s-stack> */}
          </CustomSection>
        )}
        {/* general section end */}

        {/* widget preview section start */}
        {activeTab === "widget" && (
          <CustomSection>
            <WidgetPreview
              data={{
                generalSettings,
                widgetSettings,
                designBehavior,
                previewLocale,
                storeDefaultCurrency,
                hasPublishedLanguages: languageOptions.length > 1,
              }}
              handleChange={handleChange}
            />
          </CustomSection>
        )}
        {/* widget preview section end */}
      </s-section>
      {activeTab === "general" && (
        <s-banner heading="Danger Zone" tone="warning">
          <s-stack gap="base">
            {/* <div
              style={{
                background: "#FF4C6E",
                color: "#fff",
                padding: "8px",
                borderRadius: "8px",
                textAlign: "center",
              }}
            >
              Danger Zone
            </div> */}

            <CustomSection>
              <s-query-container>
                <s-grid
                  gridTemplateColumns="@container (inline-size > 560px) 1fr auto, 1fr"
                  gap="base"
                  alignItems="center"
                >
                  <s-stack gap="small">
                    <s-heading>
                      <b>Reset all settings</b>
                    </s-heading>
                    <s-paragraph color="subdued">
                      Restores all currency, language, and widget settings to
                      their defaults. Your active language and currency
                      selections will be cleared.
                    </s-paragraph>
                  </s-stack>
                  <s-button
                    variant="primary"
                    tone="critical"
                    disabled={isSaving}
                    onClick={handleResetAllSettings}
                  >
                    Reset settings
                  </s-button>
                </s-grid>
              </s-query-container>
            </CustomSection>

            <CustomSection>
              <s-query-container>
                <s-grid
                  gridTemplateColumns="@container (inline-size > 560px) 1fr auto, 1fr"
                  gap="base"
                  alignItems="center"
                >
                  <s-stack gap="small">
                    <s-heading>
                      <b>Clear visitor preference cookies</b>
                    </s-heading>
                    <s-paragraph color="subdued">
                      Removes all saved currency and language preferences from
                      visitor browsers on next page load.
                    </s-paragraph>
                  </s-stack>
                  <s-button
                    variant="primary"
                    tone="critical"
                    disabled={isSaving}
                    onClick={handleClearVisitorPreferences}
                  >
                    Clear cookies
                  </s-button>
                </s-grid>
              </s-query-container>
            </CustomSection>

            {/*<CustomSection>
                  <s-query-container>
                      <s-grid gridTemplateColumns="@container (inline-size > 560px) 1fr auto, 1fr" gap="base" alignItems="center">
                          <s-stack gap="small">
                              <s-heading>Uninstall app data</s-heading>
                              <s-paragraph color="subdued">
                                  This action is currently disabled to prevent app-breaking metafield deletion.
                              </s-paragraph>
                          </s-stack>
                          <s-button variant="primary" disabled>
                              Coming soon
                          </s-button>
                      </s-grid>
                  </s-query-container>
              </CustomSection>*/}

            <s-stack>
              <div
                style={{
                  display: "flex",
                  flexWrap: "nowrap",
                  gap: "6px",
                  background: "#FFF7EB",
                  borderRadius: "8px",
                  overflow: "hidden",
                  padding: "8px",
                }}
              >
                <s-icon type="alert-triangle" tone="warning" />
                <s-paragraph tone="warning">
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    Please proceed with caution.
                    <div>
                      Actions are permanent and cannot be undone. Double-check
                      before proceeding, especially when deleting data.
                    </div>
                  </div>
                </s-paragraph>
              </div>
            </s-stack>
          </s-stack>
        </s-banner>
      )}
    </s-page>
  );
}
