import displayModeOptions from "../../../../../assets/data/display_mode_options.json";
import useNativeChange from "../../../../essentials/useNativeChange";

export default function DisplayMode({ data, handleChange }) {
  const displayMode = data?.widgetSettings?.displayMode || "currency_code";

  const handleDisplayModeChange = (e) => {
    handleChange({
      target: "widget",
      subTarget: "displayMode",
      value: e.currentTarget.value,
    });
  };
  const field = useNativeChange(handleDisplayModeChange);

  return (
    <div style={{ display: "grid", gap: "12px" }}>
      <div style={{ display: "grid", gap: "3px" }}>
        <s-heading>Display mode</s-heading>
        <s-paragraph color="subdued">
          Select whether to show currency code or full currency name.
        </s-paragraph>
      </div>
      <s-select ref={field} value={displayMode}>
        {displayModeOptions?.map((option) => (
          <s-option
            key={option.value}
            value={option.value}
            selected={displayMode === option.value || undefined}
          >
            {option.label}
          </s-option>
        ))}
      </s-select>
    </div>
  );
}
