import {
  useRouteLoaderData,
  useLoaderData,
  useFetcher,
} from "react-router";
import { Text } from "@shopify/polaris";
import { useEffect, useRef, useState } from "react";
import CustomSection from "../components/essentials/CustomSection";
import ActiveCurrencies from "../components/pages/currency/general/ActiveCurrencies.jsx";
import LocationDetection from "../components/pages/currency/general/LocationDetection.jsx";
import PriceDisplayFormat from "../components/pages/currency/general/PriceDisplayFormat.jsx";
import Behavior from "../components/pages/currency/design/Behavior.jsx";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import currencies from "../assets/data/currencies.json";
import { authenticate } from "../shopify.server";
import { defaultCurrencyDesign } from "../utils/default-settings";
import {
  ensureAppMetafields,
  getAppInstallationMetafields,
  saveAppMetafieldValues,
} from "../utils/metafields.server";

import { getDefaultCurrencyGeneral } from "../utils/currency-general.server";

export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const { metafieldMap } = await ensureAppMetafields(
    admin,
    ["currency_general", "currency_design", "settings_general"],
  );
  return {
    currencyGeneral:
      metafieldMap.currency_general || (await getDefaultCurrencyGeneral(admin)),
    currencyDesign: {
      ...defaultCurrencyDesign,
      ...metafieldMap.currency_design,
      behavior: {
        ...defaultCurrencyDesign.behavior,
        ...metafieldMap.currency_design?.behavior,
      },
    },
  };
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();

  try {
    const installation = await getAppInstallationMetafields(admin);
    const values = {};
    if (formData.has("generalSettings")) {
      const general = JSON.parse(formData.get("generalSettings"));
      if (!general || typeof general !== "object" || Array.isArray(general)) {
        throw new Error("Invalid currency settings.");
      }
      values.currency_general = general;
    }
    if (formData.has("designSettings")) {
      const submitted = JSON.parse(formData.get("designSettings"));
      const behavior = { ...defaultCurrencyDesign.behavior, ...installation.metafieldMap.currency_design?.behavior };
      for (const key of ["darkModeSupport", "showOriginalPriceOnHover"]) {
        if (typeof submitted?.behavior?.[key] !== "boolean") {
          throw new Error("Invalid currency behavior.");
        }
        behavior[key] = submitted.behavior[key];
      }
      values.currency_design = {
        ...defaultCurrencyDesign,
        ...installation.metafieldMap.currency_design,
        behavior,
      };
    }
    await saveAppMetafieldValues(admin, installation, values);
    return { success: true };
  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 400 });
  }
};

export default function Currency() {
  const shopify = useAppBridge();
  const { appName } = useRouteLoaderData("routes/app");
  const { currencyGeneral, currencyDesign } = useLoaderData();
  const fetcher = useFetcher();

  function showSaveBar() {
    shopify.saveBar.show("save-bar");
  }
  const [generalSettings, setGeneralSettings] = useState(currencyGeneral);
  const [designSettings, setDesignSettings] = useState(currencyDesign);
  const lastResponse = useRef();
  const isSaving = fetcher.state !== "idle";

  useEffect(() => {
    const result = fetcher.data;
    if (isSaving || !result || result === lastResponse.current) return;
    lastResponse.current = result;
    if (!result.success) {
      shopify.toast.show(result.error || "Currency settings could not be saved.", { isError: true });
      return;
    }
    setGeneralSettings(currencyGeneral);
    setDesignSettings(currencyDesign);
    shopify.saveBar.hide("save-bar");
    shopify.toast.show("Settings saved", { duration: 2000 });
  }, [currencyDesign, currencyGeneral, fetcher.data, isSaving, shopify]);

  const handleSave = () => {
    const values = {};
    if (generalSettings !== currencyGeneral) values.generalSettings = JSON.stringify(generalSettings);
    if (designSettings !== currencyDesign) values.designSettings = JSON.stringify(designSettings);
    fetcher.submit(values, { method: "post" });
  };

  const handleDiscard = () => {
    setGeneralSettings(currencyGeneral);
    setDesignSettings(currencyDesign);
    shopify.saveBar.hide("save-bar");
    shopify.toast.show("Changes discarded", { duration: 2000 });
  };
  const handleChange = (event) => {
    if (event.target === "general") {
      setGeneralSettings((prev) => ({
        ...prev,
        [event.subTarget]: event.value,
      }));
    } else if (event.target === "design") {
      setDesignSettings((prev) => ({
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
        <button disabled={isSaving} onClick={handleDiscard}>Discard</button>
      </SaveBar>
      <s-stack
        direction="inline"
        gap="base"
        alignItems="center"
        justifyContent="space-between"
        paddingBlockEnd="base"
      >
        <Text as="h2">Currency</Text>
      </s-stack>

      <s-section>
        <CustomSection padding="none">
          <ActiveCurrencies
            handleChange={handleChange}
            data={{ generalSettings, currencies }}
          />
          <s-stack paddingInlineEnd="large">
            <s-divider />
          </s-stack>
          <LocationDetection
            handleChange={handleChange}
            data={{ generalSettings, currencies }}
          />
          <s-stack paddingInlineEnd="large">
            <s-divider />
          </s-stack>
          <Behavior handleChange={handleChange} data={{ designSettings }} />
          <s-stack paddingInlineEnd="large">
            <s-divider />
          </s-stack>
          <PriceDisplayFormat
            handleChange={handleChange}
            data={{ generalSettings, currencies }}
          />
        </CustomSection>
      </s-section>
    </s-page>
  );
}
