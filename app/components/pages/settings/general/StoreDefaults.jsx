import CustomGridSection from "../../../essentials/CustomGridSection";
import CustomSection from "../../../essentials/CustomSection";
import PublishedLanguageSelect from "../../../essentials/PublishedLanguageSelect";
import currencies from "../../../../assets/data/currencies.json";
export default function StoreDefaults({ data, onFallbackLanguageChange }) {
  const { storeDefaultCurrency, languageOptions, fallbackLanguage } = data;
  const currency = currencies[storeDefaultCurrency];

  return (
    <CustomGridSection
      heading="Store defaults"
      description="Base language and currency your store is built on"
    >
      <CustomSection>
        <s-stack gap="base">
          <s-stack gap="base">
            <s-stack>
              <s-heading>Default language</s-heading>
              <s-paragraph color="subdued">
                Used when automatic language detection finds no match
              </s-paragraph>
            </s-stack>
            <PublishedLanguageSelect
              label="Default language"
              value={fallbackLanguage}
              languageOptions={languageOptions}
              onChange={onFallbackLanguageChange}
            />
          </s-stack>

          <s-stack gap="base">
            <s-stack>
              <s-heading>Base currency</s-heading>
              <s-paragraph color="subdued">
                All prices convert from this currency
              </s-paragraph>
            </s-stack>
            <s-select
              label="Base currency"
              labelAccessibilityVisibility="exclusive"
              value={storeDefaultCurrency}
            >
              <s-option value={storeDefaultCurrency} selected>
                {currency
                  ? `(${currency.symbol}) ${currency.name}`
                  : storeDefaultCurrency?.toUpperCase()}{" "}
                (Store default)
              </s-option>
            </s-select>
          </s-stack>
        </s-stack>
      </CustomSection>
    </CustomGridSection>
  );
}
