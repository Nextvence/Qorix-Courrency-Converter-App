import { useMemo, useState } from "react";
import Checkbox from "../../essentials/Checkbox";
import CustomGridSection from "../../essentials/CustomGridSection";
import CustomSection from "../../essentials/CustomSection";

export default function ActiveLanguages({ data, handleChange }) {
  const { languageSettings, languages } = data;
  const activeLanguages = languageSettings?.activeLanguages || [];
  const [searchQuery, setSearchQuery] = useState("");

  const filteredLanguages = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    if (!normalizedQuery) return languages;

    return languages.filter(
      (lang) =>
        lang.name.toLowerCase().includes(normalizedQuery) ||
        lang.code.toLowerCase().includes(normalizedQuery),
    );
  }, [languages, searchQuery]);

  const filteredCodes = useMemo(
    () => filteredLanguages.map((lang) => lang.code),
    [filteredLanguages],
  );

  const selectedFilteredCount = filteredCodes.filter((code) =>
    activeLanguages.includes(code),
  ).length;
  const isAllSelected =
    filteredCodes.length > 0 && selectedFilteredCount === filteredCodes.length;
  const isPartiallySelected =
    selectedFilteredCount > 0 && selectedFilteredCount < filteredCodes.length;

  const updateActiveLanguages = (nextActiveLanguages) => {
    handleChange({
      subTarget: "activeLanguages",
      value: nextActiveLanguages,
    });
  };

  const handleToggleLanguage = (code) => {
    const isSelected = activeLanguages.includes(code);
    const nextActiveLanguages = isSelected
      ? activeLanguages.filter((item) => item !== code)
      : [...activeLanguages, code];

    updateActiveLanguages(nextActiveLanguages);
  };

  const handleSelectAll = () => {
    if (isAllSelected) {
      const nextActiveLanguages = activeLanguages.filter(
        (code) => !filteredCodes.includes(code),
      );
      updateActiveLanguages(nextActiveLanguages);
      return;
    }

    const nextActiveLanguages = Array.from(
      new Set([...activeLanguages, ...filteredCodes]),
    );
    updateActiveLanguages(nextActiveLanguages);
  };

  const columnCount = 3;
  const columnSize = Math.ceil(filteredLanguages.length / columnCount);
  const columns = Array.from({ length: columnCount }, (_, index) =>
    filteredLanguages.slice(index * columnSize, (index + 1) * columnSize),
  ).filter((column) => column.length > 0);

  return (
    <CustomGridSection
      heading="Active languages"
      description="Select the languages your storefront supports. Translations are handled automatically."
    >
      <CustomSection>
        <s-stack gap="base">
          <s-query-container>
            <s-grid
              gridTemplateColumns="@container (inline-size > 320px) 1fr auto, 1fr"
              gap="base"
              alignItems="center"
            >
              <s-search-field
                label="Search language"
                labelAccessibilityVisibility="exclusive"
                placeholder="Search language..."
                value={searchQuery}
                onInput={(event) => setSearchQuery(event.target.value)}
              />
              <s-checkbox
                label="Select all"
                checked={isAllSelected}
                indeterminate={isPartiallySelected}
                onChange={handleSelectAll}
              />
            </s-grid>
          </s-query-container>

          <s-stack direction="inline" gap="small" alignItems="center">
            <s-badge tone="success">{activeLanguages.length} active</s-badge>
            <s-badge tone="info">of {languages.length}</s-badge>
          </s-stack>

          <CustomSection padding="base">
            {filteredLanguages.length === 0 ? (
              <s-paragraph color="subdued">
                No languages found matching &ldquo;{searchQuery}&rdquo;.
              </s-paragraph>
            ) : (
              <s-query-container>
                <s-grid
                  gridTemplateColumns="@container (inline-size > 380px) 'repeat(3, 1fr)', 1fr"
                  gap="small"
                >
                  {columns.map((columnLanguages, colIndex) => (
                    <s-grid-item key={colIndex}>
                      <s-stack gap="small">
                        {columnLanguages.map((lang) => (
                          <Checkbox
                            key={lang.code}
                            label={lang.name}
                            flag={lang.flag}
                            checked={activeLanguages.includes(lang.code)}
                            onChange={() => handleToggleLanguage(lang.code)}
                          />
                        ))}
                      </s-stack>
                    </s-grid-item>
                  ))}
                </s-grid>
              </s-query-container>
            )}
          </CustomSection>
        </s-stack>
      </CustomSection>
    </CustomGridSection>
  );
}
