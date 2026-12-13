import { useState } from "react";
import Thumb from "./Thumb";

const tag = (dark) => ({
  position: "absolute",
  left: "4px",
  bottom: "4px",
  padding: "1px 6px",
  borderRadius: "6px",
  background: dark ? "#1a1a1a" : "rgba(255,255,255,.92)",
  color: dark ? "#fff" : "#303030",
  fontSize: "10px",
  fontWeight: 600,
  lineHeight: "16px",
});

/** Store images to pick from: theme images first, then collection and product images. */
export default function SourceGrid({ sources, replacedIds, disabled, onPick }) {
  // Images that don't load (a file missing from the store) can't be shown or replaced usefully.
  const [missing, setMissing] = useState(() => new Set());
  const hide = (id) => setMissing((previous) => (previous.has(id) ? previous : new Set(previous).add(id)));
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: "8px" }}>
      {sources.filter(({ id }) => !missing.has(id)).map((source) => {
        const replaced = replacedIds.has(source.id);
        const fromTheme = source.target.kind === "theme" || source.theme;
        return (
          <s-clickable
            key={source.id}
            border="base"
            borderRadius="base"
            overflow="hidden"
            accessibilityLabel={`${replaced ? "Change" : "Replace"} ${source.label || "image"}`}
            disabled={disabled || undefined}
            onClick={() => onPick(source)}
          >
            <div title={source.label} style={{ position: "relative", aspectRatio: "1 / 1", background: "#f7f7f7" }}>
              <Thumb url={source.url} dimmed={replaced} onMissing={() => hide(source.id)} />
              {(replaced || fromTheme) && <span style={tag(replaced)}>{replaced ? "Replaced" : "Theme"}</span>}
            </div>
          </s-clickable>
        );
      })}
    </div>
  );
}
