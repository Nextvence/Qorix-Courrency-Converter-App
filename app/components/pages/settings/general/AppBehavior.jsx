import CustomGridSection from "../../../essentials/CustomGridSection";
import CustomSection from "../../../essentials/CustomSection";
import exchangeFrequency from "../../../../assets/data/exchange_frequency.json";
import { useRouteLoaderData } from "react-router";
import paidPlan from "../../../essentials/paidPlan";
import useNativeChange from "../../../essentials/useNativeChange";
export default function AppBehavior({ data, handleChange }) {
  const { appBehavior } = data.generalSettings;
  const exchangeRateFrequency = appBehavior.exchangeRateFrequency;
  const { billing } = useRouteLoaderData("routes/app");
  const updateBehavior = (name, value) => {
    handleChange({
      target: "general",
      subTarget: "appBehavior",
      value: {
        ...appBehavior,
        [name]: value,
      },
    });
  };
  const currencyToggle = useNativeChange((event) =>
    updateBehavior("enableCurrency", event.currentTarget.checked),
  );
  const languageToggle = useNativeChange((event) =>
    updateBehavior("enableLanguage", event.currentTarget.checked),
  );
  return (
    <CustomGridSection
      heading="App behavior"
      description="Master controls for how the app runs on your storefront"
      isFreePlan={billing?.isFree}
    >
      <CustomSection>
        <s-stack gap="small">
          <s-switch
            label="Enable currency conversion"
            details="Shows the currency switcher widget to your visitors"
            checked={appBehavior.enableCurrency !== false || undefined}
            ref={currencyToggle}
          />
          <s-switch
            label="Enable language translation"
            details="Shows the language switcher widget to your visitors"
            checked={appBehavior.enableLanguage !== false || undefined}
            ref={languageToggle}
          />

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              border: "1px solid",
              borderColor: billing?.isFree ? "#E0E0E0" : "transparent",
              padding: billing?.isFree ? "4px 8px" : "0px",
              borderRadius: billing?.isFree ? "10px" : "0px",
            }}
          >
            <s-switch
              label="Remember visitor preference"
              disabled={billing?.isFree}
              details="Remembers a visitor’s currency and language choices across sessions"
              checked={Boolean(appBehavior.enableVisitorPreference)}
              onChange={(event) =>
                updateBehavior(
                  "enableVisitorPreference",
                  event.currentTarget.checked,
                )
              }
            />
            {billing?.isFree && paidPlan(false)}
          </div>
        </s-stack>

        <s-stack gap="small" paddingBlockStart="base">
          <s-stack>
            <s-heading>
              Exchange rate update frequency{" "}
              {billing?.isFree && paidPlan(false)}
            </s-heading>
            <s-paragraph color="subdued">
              How often currency rates are automatically refreshed
            </s-paragraph>
          </s-stack>
          <s-select
            value={exchangeRateFrequency}
            onChange={(event) =>
              updateBehavior("exchangeRateFrequency", event.target.value)
            }
          >
            {exchangeFrequency.map((item) => (
              <s-option
                key={item.value}
                value={item.value}
                defaultSelected={exchangeRateFrequency === item.value}
                disabled={
                  (billing?.isFree &&
                    paidPlan(false) &&
                    item.value === "6_hours") ||
                  (billing?.isFree &&
                    paidPlan(false) &&
                    item.value === "12_hours")
                }
              >
                {item.label}
              </s-option>
            ))}
          </s-select>
        </s-stack>
      </CustomSection>
    </CustomGridSection>
  );
}
