import { useEffect, useMemo, useRef, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useRouteLoaderData,
  useSearchParams,
} from "react-router";
import { SaveBar, useAppBridge } from "@shopify/app-bridge-react";
import { Text } from "@shopify/polaris";
import CustomSection from "../components/essentials/CustomSection";
import TabButton from "../components/essentials/TabButton";
import ActiveLanguages from "../components/pages/language/ActiveLanguages";
import TranslationSettings from "../components/pages/language/TranslationSettings";
import TranslationStatus from "../components/pages/language/TranslationStatus";
import ManualTranslate from "../components/pages/language/manual/ManualTranslate";
import languages from "../assets/data/languages.json";
import { authenticate } from "../shopify.server";
import { defaultLanguageGeneral } from "../utils/default-settings";
import { LANGUAGE_FLAGS } from "../utils/language-flags";
import {
  ensureAppMetafields,
  getAppInstallationMetafields,
  saveAppMetafieldValues,
} from "../utils/metafields.server";
import {
  getFallbackLanguageValue,
  getLocaleOverview,
  getPublishedLanguageOptions,
} from "../utils/shop-locales.server";
import {
  getActiveLanguageCodes,
  getTranslationStatuses,
  requestTranslation,
  sanitizeLanguageCodes,
  syncActiveLanguages,
  translateLanguages,
} from "../utils/translation-jobs.server";

const STATUS_POLL_INTERVAL_MS = 4000;
const ACTIVE_JOB_STATUSES = ["pending", "running"];

/**
 * The languages the page shows as active: saved in the app or live in Shopify.
 * Falls back to the saved list if Shopify's languages can't be read right now.
 */
async function readActiveLanguages(admin, shop, savedCodes) {
  const statuses = await getTranslationStatuses(shop);
  let overview = null;
  try {
    overview = await getLocaleOverview(admin);
  } catch (error) {
    console.warn(`[language] Couldn't read store languages: ${error.message}`);
  }
  return {
    overview,
    statuses,
    activeCodes: getActiveLanguageCodes({ savedCodes, overview, statuses }),
  };
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const { metafieldMap } = await ensureAppMetafields(admin, [
    "language_general",
  ]);
  const savedGeneral = metafieldMap.language_general || defaultLanguageGeneral;
  const { activeCodes, statuses, overview } = await readActiveLanguages(
    admin,
    session.shop,
    savedGeneral.activeLanguages,
  );

  const languageOptions = getPublishedLanguageOptions(overview?.shopLocales);
  return {
    languageOptions,
    languageGeneral: {
      ...savedGeneral,
      activeLanguages: activeCodes,
      fallbackLanguage: overview
        ? getFallbackLanguageValue(
            languageOptions,
            savedGeneral.fallbackLanguage,
          )
        : savedGeneral.fallbackLanguage,
    },
    translationStatuses: statuses,
  };
};

// Switching tabs only changes ?tab= and ?view=, which don't need the page data again.
export const shouldRevalidate = ({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}) => {
  if (formMethod || currentUrl.pathname !== nextUrl.pathname)
    return defaultShouldRevalidate;
  const withoutTab = (url) => {
    const params = new URLSearchParams(url.search);
    params.delete("tab");
    params.delete("view");
    return params.toString();
  };
  return withoutTab(currentUrl) === withoutTab(nextUrl)
    ? false
    : defaultShouldRevalidate;
};

function parseSettings(value) {
  try {
    const parsed = JSON.parse(String(value || ""));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent") || "save";

  if (intent === "translate") {
    try {
      const result = await requestTranslation({
        admin,
        shop: session.shop,
        languageCode: String(formData.get("languageCode") || ""),
      });
      return { intent, ok: !result.error, error: result.error || null };
    } catch (error) {
      return { intent, ok: false, error: error.message };
    }
  }

  if (intent === "translate_all") {
    try {
      const { metafieldMap } = await getAppInstallationMetafields(admin);
      const { overview, activeCodes } = await readActiveLanguages(
        admin,
        session.shop,
        metafieldMap.language_general?.activeLanguages,
      );
      const { errors } = await translateLanguages({
        admin,
        shop: session.shop,
        codes: activeCodes,
        overview: overview || undefined,
      });
      return {
        intent,
        ok: errors.length === 0,
        error: errors.join(" ") || null,
      };
    } catch (error) {
      return { intent, ok: false, error: error.message };
    }
  }

  const languageSettings = parseSettings(formData.get("languageSettings"));
  if (!languageSettings) {
    return {
      intent,
      ok: false,
      error: "Settings couldn't be read. Try again.",
    };
  }

  // "Previous" is what the page showed: saved languages plus the ones live in Shopify.
  const installation = await getAppInstallationMetafields(admin);
  const { metafieldMap } = installation;
  const { overview, activeCodes: previousCodes } = await readActiveLanguages(
    admin,
    session.shop,
    metafieldMap.language_general?.activeLanguages,
  );
  const previousSettings =
    metafieldMap.language_general || defaultLanguageGeneral;
  const nextSettings = {
    ...previousSettings,
    activeLanguages: sanitizeLanguageCodes(languageSettings.activeLanguages),
    autoDetectLanguage:
      typeof languageSettings.autoDetectLanguage === "boolean"
        ? languageSettings.autoDetectLanguage
        : previousSettings.autoDetectLanguage,
    flags: LANGUAGE_FLAGS,
  };
  if (formData.has("fallbackLanguage")) {
    const fallback = formData.get("fallbackLanguage");
    if (
      !overview ||
      !getPublishedLanguageOptions(overview.shopLocales).some(
        ({ value }) => value === fallback,
      )
    ) {
      return {
        intent,
        ok: false,
        error: "Choose a language published on your store.",
      };
    }
    nextSettings.fallbackLanguage = fallback;
  }

  try {
    await saveAppMetafieldValues(admin, installation, {
      language_general: nextSettings,
    });
  } catch (error) {
    return { intent, ok: false, error: error.message };
  }

  try {
    const { errors } = await syncActiveLanguages({
      admin,
      shop: session.shop,
      previousCodes,
      nextCodes: nextSettings.activeLanguages,
      overview: overview || undefined,
    });
    return { intent, ok: errors.length === 0, error: errors.join(" ") || null };
  } catch (error) {
    return {
      intent,
      ok: false,
      error: `Settings saved, but languages couldn't be updated on Shopify: ${error.message}`,
    };
  }
};

export default function Language() {
  const shopify = useAppBridge();
  const { appName } = useRouteLoaderData("routes/app");
  const { languageOptions, languageGeneral, translationStatuses } =
    useLoaderData();
  const fetcher = useFetcher();
  const translateFetcher = useFetcher();
  const statusFetcher = useFetcher();
  const [searchParams, setSearchParams] = useSearchParams();
  // ?tab=manual opens Manual translate; ?view=images its Images view. The older
  // ?tab=images link still opens the images.
  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "manual" || tabParam === "images" ? "manual" : "translation";
  const manualView =
    tabParam === "images" || searchParams.get("view") === "images"
      ? "images"
      : "text";
  const showTab = (tab, view = null) =>
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("view");
        if (tab === "manual") {
          next.set("tab", "manual");
          if (view === "images") next.set("view", "images");
        } else next.delete("tab");
        return next;
      },
      { replace: true, preventScrollReset: true },
    );

  const [languageSettings, setLanguageSettings] = useState(languageGeneral);
  const [statuses, setStatuses] = useState(translationStatuses);
  const lastSave = useRef();

  useEffect(() => {
    setLanguageSettings(languageGeneral);
  }, [languageGeneral]);

  useEffect(() => {
    setStatuses(translationStatuses);
  }, [translationStatuses]);

  useEffect(() => {
    if (statusFetcher.data?.translationStatuses) {
      setStatuses(statusFetcher.data.translationStatuses);
    }
  }, [statusFetcher.data]);

  useEffect(() => {
    const result = fetcher.data;
    if (fetcher.state !== "idle" || !result || result === lastSave.current)
      return;
    lastSave.current = result;
    if (!result.ok) {
      shopify.toast.show(result.error, { isError: true, duration: 5000 });
    } else {
      shopify.saveBar.hide("save-bar");
      shopify.toast.show("Settings saved", { duration: 2000 });
    }
  }, [fetcher.data, fetcher.state, shopify]);

  useEffect(() => {
    if (translateFetcher.data?.ok === false && translateFetcher.data.error) {
      shopify.toast.show(translateFetcher.data.error, {
        isError: true,
        duration: 5000,
      });
    }
  }, [translateFetcher.data, shopify]);

  const savedActiveLanguages = useMemo(
    () => languageGeneral?.activeLanguages || [],
    [languageGeneral],
  );
  const hasActiveJob = savedActiveLanguages.some((code) =>
    ACTIVE_JOB_STATUSES.includes(statuses?.[code]?.status),
  );

  // Poll the queue while a translation is running so progress stays current.
  const loadStatusRef = useRef(statusFetcher.load);
  loadStatusRef.current = statusFetcher.load;
  useEffect(() => {
    if (!hasActiveJob) return undefined;
    const interval = setInterval(() => {
      loadStatusRef.current("/app/translation-status");
    }, STATUS_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [hasActiveJob]);

  // Translations fixed in Manual translate change the counts, so refresh them on the way back.
  const previousTab = useRef(activeTab);
  useEffect(() => {
    if (activeTab === "translation" && previousTab.current !== "translation") {
      loadStatusRef.current("/app/translation-status");
    }
    previousTab.current = activeTab;
  }, [activeTab]);

  const isDirty =
    JSON.stringify(languageSettings) !== JSON.stringify(languageGeneral);

  const handleSave = () => {
    fetcher.submit(
      {
        intent: "save",
        languageSettings: JSON.stringify(languageSettings),
        ...(languageSettings.fallbackLanguage !==
        languageGeneral.fallbackLanguage
          ? { fallbackLanguage: languageSettings.fallbackLanguage }
          : {}),
      },
      { method: "post" },
    );
  };

  const handleDiscard = () => {
    setLanguageSettings(languageGeneral);
    shopify.saveBar.hide("save-bar");
    shopify.toast.show("Changes discarded", { duration: 2000 });
  };

  const handleTranslate = (languageCode) => {
    translateFetcher.submit(
      { intent: "translate", languageCode },
      { method: "post" },
    );
  };

  const handleTranslateAll = () => {
    translateFetcher.submit({ intent: "translate_all" }, { method: "post" });
  };

  const handleChange = ({ subTarget, value }) => {
    setLanguageSettings((prev) => {
      const updated = {
        ...prev,
        [subTarget]: value,
      };

      return updated;
    });

    shopify.saveBar.show("save-bar");
  };

  const isTranslateSubmitting = translateFetcher.state !== "idle";
  const isSaving = fetcher.state !== "idle";
  const submittingLanguageCode = isTranslateSubmitting
    ? translateFetcher.formData?.get("languageCode") || null
    : null;
  const isTranslatingAll =
    isTranslateSubmitting &&
    translateFetcher.formData?.get("intent") === "translate_all";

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
        <Text as="h2">Language</Text>
      </s-stack>

      <s-section>
        <s-query-container>
          <s-grid
            gridTemplateColumns="@container (inline-size > 400px) 180px 180px, 1fr 1fr"
            gap="small"
          >
            <TabButton
              onClick={() => showTab("translation")}
              isActive={activeTab === "translation"}
            >
              General
            </TabButton>
            <TabButton
              onClick={() => showTab("manual")}
              isActive={activeTab === "manual"}
            >
              Manual translate
            </TabButton>
          </s-grid>
        </s-query-container>
        <s-stack paddingBlock="base"></s-stack>

        {activeTab === "manual" && (
          <ManualTranslate
            view={manualView}
            onViewChange={(view) => showTab("manual", view)}
          />
        )}

        {activeTab === "translation" && (
          <CustomSection padding="none">
            <ActiveLanguages
              handleChange={handleChange}
              data={{ languageSettings, languages }}
            />
            <s-stack paddingInline="large">
              <s-divider />
            </s-stack>
            <TranslationSettings
              handleChange={handleChange}
              data={{ languageSettings, languageOptions }}
            />
            <s-stack paddingInline="large">
              <s-divider />
            </s-stack>
            <TranslationStatus
              onTranslate={handleTranslate}
              onTranslateAll={handleTranslateAll}
              data={{
                activeLanguages: savedActiveLanguages,
                languages,
                statuses: statuses || {},
                submittingLanguageCode,
                isTranslateSubmitting,
                isTranslatingAll,
                isDirty,
              }}
            />
          </CustomSection>
        )}
      </s-section>
    </s-page>
  );
}
