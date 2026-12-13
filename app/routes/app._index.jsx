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
import { useRevalidator } from "react-router";

import { authenticate } from "../shopify.server";
import { getEmbedStatusForShop } from "../utils/embed.server";
import { getCurrencyFormats } from "../utils/currency.server";
import {
  ensureAppMetafields,
  getAppInstallationMetafields,
  saveAppMetafieldValues,
} from "../utils/metafields.server";
import { defaultSettingsGeneral } from "../utils/store-default.server";
import { getLocaleOverview } from "../utils/shop-locales.server";
import { useEffect, useRef, useState } from "react";
import { getBillingMode } from "../utils/hybridBilling.server";
import ReviewWidget from "../components/essentials/reviewModel.jsx";
import { Text } from "@shopify/polaris";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";

export const loader = async ({ request }) => {
  const { getAnalyticsSummary } = await import("../utils/analytics.server");
  const { admin, session } = await authenticate.admin(request);
  const billing = await getBillingMode(request);

  const { metafieldMap } = await ensureAppMetafields(admin, [
    "settings_general",
    "currency_general",
  ]);
  const response = await admin.graphql(
    `#graphql
    query ShopShow {
      shop {
        myshopifyDomain
        name
        primaryDomain {
          host
        }
      }
    }`,
  );

  if (billing.status !== "ACTIVE") {
    const { search } = new URL(request.url);
    return redirect(`/app/manage-plan${search}`);
  }
  const status = await getEmbedStatusForShop(
    admin,
    "qorix-currency-converter-embed",
  );
  const currencyFormats = await getCurrencyFormats(admin);
  const json = await response.json();
  const localeOverview = await getLocaleOverview(admin).catch((error) => {
    console.warn("Could not load published languages:", error.message);
    return null;
  });

  const currentWeekStart = new Date();
  currentWeekStart.setHours(0, 0, 0, 0);
  currentWeekStart.setDate(currentWeekStart.getDate() - 6);
  const previousWeekStart = new Date(currentWeekStart);
  previousWeekStart.setDate(previousWeekStart.getDate() - 7);
  let analytics = {
    sessionsThisWeek: 0,
    currencySwitches: 0,
    currencySwitchesThisWeek: 0,
    currencySwitchesPreviousWeek: 0,
    languageSwitches: 0,
    languageSwitchesThisWeek: 0,
    languageSwitchesPreviousWeek: 0,
    manualSwitches: 0,
    autoSwitches: 0,
    topCurrency: null,
    lastSwitchAt: null,
    lastSwitchCurrency: null,
    lastSwitchSource: null,
  };

  try {
    analytics = await getAnalyticsSummary({
      shop: session.shop,
      currentWeekStart,
      previousWeekStart,
    });
  } catch (error) {
    console.error("Analytics loader fallback triggered:", error);
  }

  return {
    activePlan: billing.hasActiveSubscription
      ? { name: billing.planDisplayName }
      : null,

    billingMode: billing.mode,
    billingPlan: billing.plan,
    billingPlanDisplayName: billing.planDisplayName,
    billingStatus: billing.status,
    shop: json.data.shop,
    embedStatus: status,
    currencyFormats: currencyFormats.shop,
    analytics,
    featureStatus: {
      enableCurrency:
        metafieldMap.settings_general?.appBehavior?.enableCurrency !== false,
      enableLanguage:
        metafieldMap.settings_general?.appBehavior?.enableLanguage !== false,
      publishedLanguagesCount:
        localeOverview?.shopLocales.filter(
          ({ primary, published }) => primary || published,
        ).length ?? null,
      activeCurrenciesCount:
        metafieldMap.currency_general?.activeCurrencies?.length || 0,
      locationDetection: Boolean(
        metafieldMap.currency_general?.locationDetection,
      ),
    },
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const actionType = formData.get("actionType");

  if (
    actionType !== "save_feature_status" &&
    actionType !== "toggle_currency_status"
  ) {
    return Response.json({ ok: false }, { status: 400 });
  }

  const changes = {};
  for (const key of ["enableCurrency", "enableLanguage"]) {
    if (!formData.has(key)) continue;
    const value = formData.get(key);
    if (value !== "true" && value !== "false") {
      return Response.json(
        { ok: false, error: "Invalid feature setting." },
        { status: 400 },
      );
    }
    changes[key] = value === "true";
  }
  try {
    const installation = await getAppInstallationMetafields(admin);
    const current =
      installation.metafieldMap.settings_general ||
      (await defaultSettingsGeneral(admin));
    await saveAppMetafieldValues(admin, installation, {
      settings_general: {
        ...current,
        appBehavior: { ...current.appBehavior, ...changes },
      },
    });
    return { ok: true, ...changes };
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error: error.message || "Feature settings could not be saved.",
      },
      { status: 400 },
    );
  }
};

export default function Index() {
  const { appName, apiKey } = useRouteLoaderData("routes/app");
  const loaderData = useLoaderData();
  const revalidator = useRevalidator();
  const toggleFetcher = useFetcher();
  const shopify = useAppBridge();

  const [isAppEnabled, setIsAppEnabled] = useState(
    loaderData.embedStatus == "ENABLED",
  );
  const activationUrl = `https://${loaderData?.shop?.myshopifyDomain}/admin/themes/current/editor?context=apps&template=index&activateAppId=${apiKey}/qorix-currency-converter-embed`;

  const [featureChanges, setFeatureChanges] = useState({});
  const featureStatus = { ...loaderData.featureStatus, ...featureChanges };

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
  const isSavingFeatureStatus = toggleFetcher.state !== "idle";

  const handleToggleFeature = (key, checked) => {
    const next = { ...featureChanges };
    if (checked === loaderData.featureStatus[key]) delete next[key];
    else next[key] = checked;
    setFeatureChanges(next);
    if (Object.keys(next).length) shopify.saveBar.show("save-bar");
    else shopify.saveBar.hide("save-bar");
  };

  const handleSave = () => {
    toggleFetcher.submit(
      {
        actionType: "save_feature_status",
        ...Object.fromEntries(
          Object.entries(featureChanges).map(([key, value]) => [
            key,
            String(value),
          ]),
        ),
      },
      { method: "post" },
    );
  };

  const handleDiscard = () => {
    setFeatureChanges({});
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
        setFeatureChanges({});
        shopify.toast.show("Feature settings saved", { duration: 2000 });
        shopify.saveBar.hide("save-bar");
      } else {
        shopify.toast.show(
          toggleFetcher.data.error || "Feature settings could not be saved.",
          { isError: true },
        );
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
          disabled={isSavingFeatureStatus}
          loading={isSavingFeatureStatus ? "" : undefined}
        >
          Save
        </button>
        <button disabled={isSavingFeatureStatus} onClick={handleDiscard}>
          Discard
        </button>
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
          featureStatus,
        }}
        onToggleFeature={handleToggleFeature}
        isSavingFeatureStatus={isSavingFeatureStatus}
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
