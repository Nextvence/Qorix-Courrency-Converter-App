import { boundary } from "@shopify/shopify-app-react-router/server";
import SetupGuide from "../components/pages/dashboard/SetupGuide.jsx";
import AppEmbedStatus from "../components/essentials/AppEmbedStatus.jsx";
import Analytics from "../components/essentials/Analytics.jsx";
import FAQ from "../components/pages/dashboard/FAQ.jsx";
import Help from "../components/pages/dashboard/Help.jsx";
import {
  redirect,
  useFetcher,
  useLoaderData,
  useRouteLoaderData,
} from "react-router";
import { useNavigation } from "react-router";
import { useRevalidator } from "react-router";
import Loader from "../components/essentials/Loader.jsx";

import { authenticate } from "../shopify.server";
import { getEmbedStatusForShop } from "../utils/embed.server";
import { ensureAppMetafields } from "../utils/metafields.server";
import { useEffect, useRef, useState } from "react";
import { getBillingMode } from "../utils/hybridBilling.server";
import ReviewWidget from "../components/essentials/reviewModel.jsx";
import { Text } from "@shopify/polaris";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";

const DASHBOARD_COMBINED_QUERY = `#graphql
query DashboardCombinedData {
  shop {
    myshopifyDomain
    name
    primaryDomain {
      host
    }
    url
    currencyCode
    currencyFormats {
      moneyFormat
      moneyInEmailsFormat
      moneyWithCurrencyFormat
      moneyWithCurrencyInEmailsFormat
    }
  }
  currentAppInstallation {
    id
    metafields(namespace: "currency_converter", first: 10) {
      edges {
        node {
          key
          value
        }
      }
    }
  }
  themes(first: 1, roles: [MAIN]) {
    edges {
      node {
        id
      }
    }
  }
}`;

export const loader = async ({ request }) => {
  const { getAnalyticsSummary } = await import("../utils/analytics.server");
  const { admin } = await authenticate.admin(request);

  // Parallel Phase 1: Fast Billing check + Consolidated GraphQL query
  const [billing, response] = await Promise.all([
    getBillingMode(request),
    admin.graphql(DASHBOARD_COMBINED_QUERY),
  ]);

  if (billing.status !== "ACTIVE") {
    const { search } = new URL(request.url);
    return redirect(`/app/manage-plan${search}`);
  }

  const json = await response.json();
  const shopData = json?.data?.shop;
  const shopDomain = shopData?.url;
  const mainThemeId = json?.data?.themes?.edges?.[0]?.node?.id || null;

  // 1. Resolve Metafields from combined query (with fallback if missing)
  const metafieldEdges =
    json?.data?.currentAppInstallation?.metafields?.edges || [];
  const metafieldMap = {};
  metafieldEdges.forEach(({ node }) => {
    try {
      metafieldMap[node.key] = JSON.parse(node.value);
    } catch (_error) {
      metafieldMap[node.key] = null;
    }
  });

  let finalMetafieldMap = metafieldMap;
  if (
    metafieldMap.settings_general == null ||
    metafieldMap.currency_general == null
  ) {
    const ensured = await ensureAppMetafields(admin, [
      "settings_general",
      "currency_general",
    ]);
    finalMetafieldMap = { ...metafieldMap, ...ensured.metafieldMap };
  }

  // 2. Parallel Phase 2: Embed Status + Analytics execute simultaneously
  const currentWeekStart = new Date();
  currentWeekStart.setHours(0, 0, 0, 0);
  currentWeekStart.setDate(currentWeekStart.getDate() - 6);
  const previousWeekStart = new Date(currentWeekStart);
  previousWeekStart.setDate(previousWeekStart.getDate() - 7);

  const fallbackAnalytics = {
    sessionsThisWeek: 0,
    currencySwitches: 0,
    currencySwitchesThisWeek: 0,
    currencySwitchesPreviousWeek: 0,
    manualSwitches: 0,
    autoSwitches: 0,
    topCurrency: null,
    lastSwitchAt: null,
    lastSwitchCurrency: null,
    lastSwitchSource: null,
  };

  const [status, analytics] = await Promise.all([
    getEmbedStatusForShop(
      admin,
      "qorix-currency-converter-embed",
      mainThemeId,
    ),
    getAnalyticsSummary({
      shop: shopDomain,
      currentWeekStart,
      previousWeekStart,
    }).catch((err) => {
      console.error("Analytics loader fallback triggered:", err);
      return fallbackAnalytics;
    }),
  ]);

  return {
    activePlan: billing.hasActiveSubscription
      ? { name: billing.planDisplayName }
      : null,

    billingMode: billing.mode,
    billingPlan: billing.plan,
    billingPlanDisplayName: billing.planDisplayName,
    billingStatus: billing.status,
    shop: shopData,
    embedStatus: status,
    currencyFormats: shopData,
    analytics: analytics || fallbackAnalytics,
    featureStatus: {
      enableCurrency: Boolean(
        finalMetafieldMap.settings_general?.appBehavior?.enableCurrency,
      ),
      activeCurrenciesCount:
        finalMetafieldMap.currency_general?.activeCurrencies?.length || 0,
      locationDetection: Boolean(
        finalMetafieldMap.currency_general?.locationDetection,
      ),
    },
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const actionType = formData.get("actionType");

  if (actionType !== "toggle_currency_status") {
    return Response.json({ ok: false }, { status: 400 });
  }

  const { currentAppInstallationId, metafieldMap } = await ensureAppMetafields(
    admin,
    ["settings_general"],
  );
  const nextEnabled = formData.get("enableCurrency") === "true";
  const currentSettingsGeneral = metafieldMap.settings_general || {};
  const updatedSettingsGeneral = {
    ...currentSettingsGeneral,
    appBehavior: {
      ...(currentSettingsGeneral.appBehavior || {}),
      enableCurrency: nextEnabled,
    },
  };

  const response = await admin.graphql(
    `#graphql
    mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        metafields: [
          {
            ownerId: currentAppInstallationId,
            namespace: "currency_converter",
            key: "settings_general",
            type: "json",
            value: JSON.stringify(updatedSettingsGeneral),
          },
        ],
      },
    },
  );

  const result = await response.json();
  const userErrors = result?.data?.metafieldsSet?.userErrors || [];

  if (userErrors.length) {
    return Response.json({ ok: false, userErrors }, { status: 400 });
  }

  return Response.json({ ok: true, enableCurrency: nextEnabled });
};

export default function Index() {
  const navigation = useNavigation();
  const isLoading = navigation.state === "loading";

  if (isLoading) {
    return <Loader />;
  }

  const { appName, apiKey } = useRouteLoaderData("routes/app");
  const loaderData = useLoaderData();
  const revalidator = useRevalidator();
  const toggleFetcher = useFetcher();
  const shopify = useAppBridge();

  const [isAppEnabled, setIsAppEnabled] = useState(
    loaderData.embedStatus == "ENABLED",
  );
  const activationUrl = `https://${loaderData?.shop?.myshopifyDomain}/admin/themes/current/editor?context=apps&template=index&activateAppId=${apiKey}/qorix-currency-converter-embed`;

  const savedEnableCurrency = Boolean(loaderData.featureStatus?.enableCurrency);
  const [currentEnableCurrency, setCurrentEnableCurrency] =
    useState(savedEnableCurrency);

  useEffect(() => {
    setCurrentEnableCurrency(Boolean(loaderData.featureStatus?.enableCurrency));
  }, [loaderData.featureStatus?.enableCurrency]);

  useEffect(() => {
    setIsAppEnabled(loaderData.embedStatus == "ENABLED");
  }, [loaderData.embedStatus]);

  // handle setup guide data start
  const setupGuideHandle = (event) => {
    setIsAppEnabled(event?.isAppEnabled);
  };
  // handle setup guide data end

  // const handleVerifyEmbedStatus = () => {
  //   revalidator.revalidate();
  // };

  const isVerifyingEmbedStatus = revalidator.state === "loading";
  const isTogglingCurrencyStatus = toggleFetcher.state !== "idle";

  const handleToggleCurrencyStatus = () => {
    const nextValue = !currentEnableCurrency;
    setCurrentEnableCurrency(nextValue);
    if (nextValue !== savedEnableCurrency) {
      shopify.saveBar.show("save-bar");
    } else {
      shopify.saveBar.hide("save-bar");
    }
  };

  const handleSave = () => {
    toggleFetcher.submit(
      {
        actionType: "toggle_currency_status",
        enableCurrency: String(currentEnableCurrency),
      },
      { method: "post" },
    );
    shopify.saveBar.hide("save-bar");
  };

  const handleDiscard = () => {
    setCurrentEnableCurrency(savedEnableCurrency);
    shopify.saveBar.hide("save-bar");
  };

  const prevToggleDataRef = useRef();
  useEffect(() => {
    if (
      toggleFetcher.state === "idle" &&
      toggleFetcher.data &&
      toggleFetcher.data !== prevToggleDataRef.current
    ) {
      prevToggleDataRef.current = toggleFetcher.data;
      if (toggleFetcher.data.ok) {
        shopify.toast.show(
          toggleFetcher.data.enableCurrency
            ? "Currency conversion on"
            : "Currency conversion off",
          { duration: 2000 },
        );
        shopify.saveBar.hide("save-bar");
      }
    }
  }, [toggleFetcher.state, toggleFetcher.data, shopify]);
  const planName = loaderData?.billingPlanDisplayName || "Free Plan";
  return (
    <s-page heading={`${appName}`}>
      <SaveBar id="save-bar">
        <button
          variant="primary"
          onClick={handleSave}
          loading={isTogglingCurrencyStatus ? "" : undefined}
        >
          Save
        </button>
        <button onClick={handleDiscard}>Discard</button>
      </SaveBar>
      <s-stack
        direction="inline"
        alignItems="center"
        justifyContent="space-between"
        gap="base"
        paddingBlockEnd="base"
      >
        <Text as="h2">Welcome, {loaderData?.shop?.name}</Text>
        <s-stack
          direction="inline"
          gap="small"
          alignItems="center"
          justifyContent="space-between"
        >
          <s-badge tone="success" size="large">
            Your Plan: {planName}
          </s-badge>
          <s-button
            variant="primary"
            icon="store"
            href={`https://${loaderData?.shop?.primaryDomain?.host}`}
            target="_blank"
          >
            View store
          </s-button>
          {/* <s-button variant="secondary">Your plan: Free</s-button> */}
        </s-stack>
      </s-stack>

      {/* <s-banner heading={isAppEnabled ? "App embed status success" : "App embed status"} tone={isAppEnabled? "success" : "warning"} dismissible={isAppEnabled}>
        <s-stack direction="inline" gap="small">
          Allow the app to display popups on your storefront{" "}
          <s-badge tone={isAppEnabled ? "success" : "warning"}>
            {isAppEnabled ? "Enabled" : "Setup required"}
          </s-badge>
        </s-stack>
       <br/>
        <s-stack direction="inline" gap="small">
          <s-button
            variant="secondary"
            disabled={isAppEnabled}
            href={!isAppEnabled ? activationUrl : undefined}
            target={!isAppEnabled ? "_blank" : undefined}
          >
            {isAppEnabled ? "Enabled" : "Enable now"}
          </s-button>
          {!isAppEnabled && (
            <s-button
              variant="tertiary"
              onClick={handleVerifyEmbedStatus}
              loading={isVerifyingEmbedStatus ? "true" : undefined}
            >
              Verify status
            </s-button>
          )}
        </s-stack>
      </s-banner> */}
      <s-section>
        <s-stack direction="inline" gap="base" paddingBlockEnd="small">
          <div
            style={{
              fontSize: "15px",
              fontWeight: "600",
            }}
          >
            App Embed Status
          </div>

          <s-badge tone={isAppEnabled ? "success" : "warning"}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <span
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  backgroundColor: isAppEnabled ? "#08d657dc" : "#c58906dc",
                }}
              ></span>{" "}
              {isAppEnabled ? "Active" : "Inactive"}
            </div>
          </s-badge>
        </s-stack>
        <s-divider />
        {isAppEnabled ? (
          <s-paragraph>
            Qorix Currency Converter is active and running on your online store.
          </s-paragraph>
        ) : (
          <s-paragraph>
            Qorix Currency Converter is currently inactive. Enable the app embed
            in your theme editor to show the widget
          </s-paragraph>
        )}
        {!isAppEnabled && (
          <s-button
            variant="primary"
            disabled={isAppEnabled}
            href={!isAppEnabled ? activationUrl : undefined}
            target={!isAppEnabled ? "_blank" : undefined}
          >
            {isAppEnabled ? "App embed is active" : "Activate app embed"}
          </s-button>
        )}
      </s-section>

      {/* setup guide section start */}
      <SetupGuide
        data={{ loaderData, apiKey }}
        handleUpdate={setupGuideHandle}
      />
      {/* setup guide section end */}

      {/* app embed status section start */}
      {/* <AppEmbedStatus
        isAppEnabled={isAppEnabled}
        activationUrl={activationUrl}
        onVerify={handleVerifyEmbedStatus}
        isVerifying={isVerifyingEmbedStatus}             
      /> */}
      {/* app embed status section end */}
      <ReviewWidget />
      {/* analytics section start */}
      <p style={{ marginBlock: "16px" }}></p>
      <Analytics
        data={{
          analytics: loaderData.analytics,
          featureStatus: {
            ...loaderData.featureStatus,
            enableCurrency: currentEnableCurrency,
          },
        }}
        onToggleCurrencyStatus={handleToggleCurrencyStatus}
        isTogglingCurrencyStatus={isTogglingCurrencyStatus}
      />
      {/* analytics section end */}

      {/* faq section start */}
      <FAQ data={{ appName }} />
      {/* faq section end */}

      {/* help section start */}
      <Help data={{ appName }} />
      {/* help section end */}
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
