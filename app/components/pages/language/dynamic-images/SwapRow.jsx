import Thumb from "./Thumb";

const frame = {
  position: "relative",
  width: "96px",
  height: "64px",
  borderRadius: "8px",
  border: "1px solid #e3e3e3",
  background: "#f7f7f7",
  overflow: "hidden",
  flex: "none",
};

function Preview({ image, label }) {
  return (
    <div style={frame}>
      <Thumb url={image?.url} alt={label} />
    </div>
  );
}

/** One replaced image: original → replacement for the selected language, on one line. */
export default function SwapRow({ row, disabled, onChange, onRemove }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
      <Preview image={row.original} label={`Original: ${row.label || "image"}`} />
      <s-icon type="arrow-right" color="subdued" />
      {/* s-clickable fills its container unless given a size, which pushed the replacement onto its own line. */}
      <s-clickable
        inlineSize="96px"
        borderRadius="base"
        accessibilityLabel={`Change the replacement for ${row.label || "this image"}`}
        disabled={disabled || undefined}
        onClick={onChange}
      >
        <Preview image={row.replacement} label={`Replacement: ${row.label || "image"}`} />
      </s-clickable>
      <div style={{ flex: "1 1 auto", minWidth: 0 }}>
        <s-stack gap="small-500">
          {row.label && <s-text color="subdued">{row.label}</s-text>}
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-button variant="tertiary" tone="critical" disabled={disabled || undefined} onClick={onRemove}>
              Remove
            </s-button>
            {row.pending && <s-badge tone="caution">Not saved</s-badge>}
          </s-stack>
        </s-stack>
      </div>
    </div>
  );
}
