import { useMemo } from "react";
import CustomGridSection from "../../essentials/CustomGridSection";
import CustomSection from "../../essentials/CustomSection";

const DEFAULT_LANGUAGE = { code: "en", name: "English", flag: "US" };

export default function TranslationSettings({ data, handleChange }) {
  const { languageSettings, languages } = data;
  const activeLanguages = languageSettings?.activeLanguages || [];
  const autoDetectLanguage = Boolean(languageSettings?.autoDetectLanguage);
  const fallbackLanguage = languageSettings?.fallbackLanguage || "en";

  const fallbackOptions = useMemo(() => {
    const activeSet = new Set(activeLanguages);
    const activeItems = languages.filter(
      (lang) => lang.code !== DEFAULT_LANGUAGE.code && activeSet.has(lang.code),
    );
    return [DEFAULT_LANGUAGE, ...activeItems];
  }, [activeLanguages, languages]);

  const handleAutoDetectChange = () => {
    handleChange({
      subTarget: "autoDetectLanguage",
      value: !autoDetectLanguage,
    });
  };

  const handleFallbackChange = (event) => {
    handleChange({
      subTarget: "fallbackLanguage",
      value: event.target.value,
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
          <s-select
            label="Default / fallback language"
            details="Shown to visitors whose browser language isn't in your active list"
            value={fallbackLanguage}
            onChange={handleFallbackChange}
          >
            {fallbackOptions.map((lang) => (
              <s-option
                key={lang.code}
                value={lang.code}
                selected={fallbackLanguage === lang.code}
              >
                {lang.name}
              </s-option>
            ))}
          </s-select>
        </s-stack>
      </CustomSection>
    </CustomGridSection>
  );
}
