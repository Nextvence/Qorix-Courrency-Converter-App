import { useEffect, useState } from "react";
import { thumbnailUrl } from "./thumbnail";

const placeholder = {
  position: "absolute",
  inset: 0,
  display: "grid",
  placeItems: "center",
  alignContent: "center",
  gap: "2px",
  padding: "4px",
  textAlign: "center",
  fontSize: "11px",
  lineHeight: 1.25,
  color: "#616161",
};

/**
 * A cover-fit image preview that fills its parent. Images that fail to load, such as a
 * theme setting pointing at a file that isn't in the store, show "File missing".
 */
export default function Thumb({ url, alt = "", width = 200, dimmed = false, onMissing }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);

  if (!url || failed) {
    return (
      <span style={placeholder} title={url ? "This file isn't in your store, so it doesn't show on your storefront either." : undefined}>
        {url ? (
          <>
            <strong style={{ fontWeight: 600 }}>File missing</strong>
            <span>Not in your store</span>
          </>
        ) : (
          "No preview"
        )}
      </span>
    );
  }
  return (
    <img
      src={thumbnailUrl(url, width)}
      alt={alt}
      loading="lazy"
      onError={() => {
        setFailed(true);
        onMissing?.();
      }}
      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block", opacity: dimmed ? 0.55 : 1 }}
    />
  );
}
