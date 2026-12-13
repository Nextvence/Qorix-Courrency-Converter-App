const STORE_DEFAULT = "store-default";

export default function PublishedLanguageSelect({
  label,
  details,
  languageOptions,
  value,
  onChange,
}) {
  const selectedValue = value || STORE_DEFAULT;

  return (
    <s-select
      label={label}
      labelAccessibilityVisibility={details ? undefined : "exclusive"}
      details={details}
      value={selectedValue}
      disabled={!languageOptions.length}
      onChange={(event) => {
        const selected = event.currentTarget.value;
        onChange(selected === STORE_DEFAULT ? "" : selected);
      }}
    >
      {!languageOptions.length && (
        <s-option value={STORE_DEFAULT}>
          Published languages unavailable
        </s-option>
      )}
      {languageOptions.map(({ value: locale, label: name }) => (
        <s-option
          key={locale}
          value={locale || STORE_DEFAULT}
          selected={selectedValue === (locale || STORE_DEFAULT)}
        >
          {name}
        </s-option>
      ))}
    </s-select>
  );
}
