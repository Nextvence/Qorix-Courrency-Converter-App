import CustomGridSection from "../../essentials/CustomGridSection";
import CustomSection from "../../essentials/CustomSection";
import PublishedLanguageSelect from "../../essentials/PublishedLanguageSelect";

export default function TranslationSettings({ data, handleChange }) {
  const { languageSettings, languageOptions } = data;
  const autoDetectLanguage = Boolean(languageSettings?.autoDetectLanguage);
  const fallbackLanguage = languageSettings?.fallbackLanguage ?? "";

  const handleAutoDetectChange = () => {
    handleChange({
      subTarget: "autoDetectLanguage",
      value: !autoDetectLanguage,
    });
  };

  const handleFallbackChange = (value) => {
    handleChange({
      subTarget: "fallbackLanguage",
      value,
    });
  };

  return (
    <CustomGridSection
      heading="Translation settings"
      description="Control how language switching behaves for your visitors."
    >
      <CustomSection>
        <s-stack gap="base">
          <s-switch
            label="Auto-detect browser language"
            details="Automatically switch to visitor's browser language if it's in your active list"
            checked={autoDetectLanguage}
            onChange={handleAutoDetectChange}
          />
          <PublishedLanguageSelect
            label="Default / fallback language"
            details="Used when automatic language detection finds no match"
            value={fallbackLanguage}
            languageOptions={languageOptions}
            onChange={handleFallbackChange}
          />
        </s-stack>
      </CustomSection>
    </CustomGridSection>
  );
}
