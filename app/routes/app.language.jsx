import { useEffect, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useRouteLoaderData,
} from "react-router";
import { SaveBar, useAppBridge } from "@shopify/app-bridge-react";
import { Text } from "@shopify/polaris";
import CustomSection from "../components/essentials/CustomSection";
import ActiveLanguages from "../components/pages/language/ActiveLanguages";
import TranslationSettings from "../components/pages/language/TranslationSettings";
import languages from "../assets/data/languages.json";
import { authenticate } from "../shopify.server";
import { defaultLanguageGeneral } from "../utils/default-settings";
import { ensureAppMetafields } from "../utils/metafields.server";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const { currentAppInstallationId, metafieldMap } = await ensureAppMetafields(
    admin,
    ["language_general"],
  );

  return {
    currentAppInstallationId,
    languageGeneral: metafieldMap.language_general || defaultLanguageGeneral,
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();

  const currentAppInstallationId = formData.get("currentAppInstallationId");
  const languageSettings = formData.get("languageSettings");

  if (!languageSettings || !currentAppInstallationId) return null;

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
            key: "language_general",
            type: "json",
            value: languageSettings,
          },
        ],
      },
    },
  );

  return await response.json();
};

export default function Language() {
  const shopify = useAppBridge();
  const { appName } = useRouteLoaderData("routes/app");
  const { currentAppInstallationId, languageGeneral } = useLoaderData();
  const fetcher = useFetcher();

  const [languageSettings, setLanguageSettings] = useState(languageGeneral);

  useEffect(() => {
    setLanguageSettings(languageGeneral);
  }, [languageGeneral]);

  const handleSave = () => {
    fetcher.submit(
      {
        languageSettings: JSON.stringify(languageSettings),
        currentAppInstallationId,
      },
      { method: "post" },
    );
    shopify.saveBar.hide("save-bar");
    shopify.toast.show("Settings saved", { duration: 2000 });
  };

  const handleDiscard = () => {
    setLanguageSettings(languageGeneral);
    shopify.saveBar.hide("save-bar");
    shopify.toast.show("Changes discarded", { duration: 2000 });
  };

  const handleChange = ({ subTarget, value }) => {
    setLanguageSettings((prev) => {
      const updated = {
        ...prev,
        [subTarget]: value,
      };

      if (
        subTarget === "activeLanguages" &&
        updated.fallbackLanguage &&
        updated.fallbackLanguage !== "en" &&
        !value.includes(updated.fallbackLanguage)
      ) {
        updated.fallbackLanguage = "en";
      }

      return updated;
    });

    shopify.saveBar.show("save-bar");
  };

  return (
    <s-page heading={`${appName}`}>
      <SaveBar id="save-bar">
        <button variant="primary" onClick={handleSave}>
          Save
        </button>
        <button onClick={handleDiscard}>Discard</button>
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
            data={{ languageSettings, languages }}
          />
        </CustomSection>
      </s-section>
    </s-page>
  );
}
