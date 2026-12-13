import { Text } from "@shopify/polaris";

const numberFormat = new Intl.NumberFormat("en-US");

function SwitchTrend({ current = 0, previous = 0 }) {
  let label = "No switches yet";
  let tone = "subdued";
  let icon;

  if (previous > 0) {
    const change = Math.round(((current - previous) / previous) * 100);
    label = change
      ? `${change > 0 ? "+" : ""}${change}% vs last week`
      : "No change vs last week";
    tone = change > 0 ? "success" : change < 0 ? "critical" : "subdued";
    icon = change > 0 ? "arrow-up" : change < 0 ? "arrow-down" : undefined;
  } else if (current > 0) {
    label = `${numberFormat.format(current)} ${current === 1 ? "switch" : "switches"} this week`;
  }

  return (
    <s-stack direction="inline" alignItems="center" gap="small-500">
      {icon && <s-icon type={icon} tone={tone} />}
      <s-paragraph
        color={tone === "subdued" ? "subdued" : undefined}
        tone={tone !== "subdued" ? tone : undefined}
      >
        {label}
      </s-paragraph>
    </s-stack>
  );
}

export default function Analytics({
  data,
  onToggleFeature,
  isSavingFeatureStatus = false,
}) {
  const analytics = data?.analytics || {};
  const featureStatus = data?.featureStatus || {};
  const languageCount = featureStatus.publishedLanguagesCount;
  return (
    <s-stack paddingBlockEnd="base">
      <s-query-container>
        <s-grid
          gap="base"
          gridTemplateColumns="@container (inline-size > 500px) '4fr 2.5fr 2.5fr 2.5fr', '1fr'"
        >
          <s-grid-item>
            <s-box>
              <s-section>
                <s-heading>Feature status</s-heading>

                <s-stack gap="base" paddingBlockStart="small-100">
                  <s-grid gridTemplateColumns="50px 1fr auto" gap="small">
                    <s-stack
                      alignItems="center"
                      justifyContent="center"
                      background="subdued"
                      borderRadius="base"
                    >
                      <s-icon type="currency-convert" />
                    </s-stack>
                    <s-stack>
                      <s-heading fontSize="large">
                        Currency conversion
                      </s-heading>
                      <s-paragraph color="subdued" fontSize="small-100">
                        {featureStatus.activeCurrenciesCount || 0} currencies •{" "}
                        {featureStatus.locationDetection
                          ? "Auto detect on"
                          : "Auto detect off"}
                      </s-paragraph>
                    </s-stack>
                    <s-switch
                      label="Currency conversion"
                      labelAccessibilityVisibility="exclusive"
                      checked={featureStatus.enableCurrency}
                      disabled={isSavingFeatureStatus}
                      onChange={(event) =>
                        onToggleFeature(
                          "enableCurrency",
                          event.currentTarget.checked,
                        )
                      }
                    />
                  </s-grid>

                  <s-divider color="strong"></s-divider>

                  <s-grid gridTemplateColumns="50px 1fr auto" gap="small">
                    <s-stack
                      alignItems="center"
                      justifyContent="center"
                      background="subdued"
                      borderRadius="base"
                    >
                      <s-icon type="language-translate" />
                    </s-stack>
                    <s-stack>
                      <s-heading>Language translation</s-heading>
                      <s-paragraph color="subdued" fontSize="small-100">
                        {languageCount == null
                          ? "Published languages unavailable"
                          : `${languageCount} published ${languageCount === 1 ? "language" : "languages"}`}
                      </s-paragraph>
                    </s-stack>
                    <s-switch
                      label="Language translation"
                      labelAccessibilityVisibility="exclusive"
                      checked={featureStatus.enableLanguage}
                      disabled={isSavingFeatureStatus}
                      onChange={(event) =>
                        onToggleFeature(
                          "enableLanguage",
                          event.currentTarget.checked,
                        )
                      }
                    />
                  </s-grid>
                </s-stack>
              </s-section>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box>
              <s-section>
                <s-stack
                  direction="inline"
                  gap="small"
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <s-heading>Sessions this week</s-heading>
                  <s-icon type="eye-check-mark" />
                </s-stack>
                <Text as="h2">
                  {numberFormat.format(analytics.sessionsThisWeek || 0)}
                </Text>
                <s-paragraph color="subdued">
                  Storefront sessions with widget activity.
                </s-paragraph>
              </s-section>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box>
              <s-section>
                <s-stack
                  direction="inline"
                  gap="small"
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <s-heading>Currency switches</s-heading>
                  <s-icon type="language-translate" />
                </s-stack>
                <Text as="h2">
                  {numberFormat.format(analytics.currencySwitches || 0)}
                </Text>
                <SwitchTrend
                  current={analytics.currencySwitchesThisWeek}
                  previous={analytics.currencySwitchesPreviousWeek}
                />
              </s-section>
            </s-box>
          </s-grid-item>

          <s-grid-item>
            <s-box>
              <s-section>
                <s-stack
                  direction="inline"
                  gap="small"
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <s-heading>Language switches</s-heading>
                  <s-icon type="language-translate" />
                </s-stack>
                <Text as="h2">
                  {numberFormat.format(analytics.languageSwitches || 0)}
                </Text>
                <SwitchTrend
                  current={analytics.languageSwitchesThisWeek}
                  previous={analytics.languageSwitchesPreviousWeek}
                />
              </s-section>
            </s-box>
          </s-grid-item>
        </s-grid>
      </s-query-container>
    </s-stack>
  );
}
