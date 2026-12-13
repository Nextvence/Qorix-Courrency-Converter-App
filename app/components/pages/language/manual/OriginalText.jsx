import { useAppBridge } from "@shopify/app-bridge-react";

const box = {
  background: "#f3f3f3",
  borderRadius: "8px",
  padding: "8px 40px 8px 10px",
  fontSize: "13px",
  lineHeight: 1.45,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  maxHeight: "180px",
  overflow: "auto",
  color: "#303030",
};

/** Copies text, falling back to a hidden text area where the Clipboard API is blocked (some embedded frames). */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    area.remove();
    return copied;
  }
}

/** The original text, with a copy button at its top right for pasting into a translator. */
export default function OriginalText({ text, label }) {
  const shopify = useAppBridge();
  const handleCopy = async () => {
    const copied = await copyText(text);
    shopify.toast.show(copied ? "Copied to clipboard" : "Couldn't copy. Select the text and copy it instead.", {
      isError: !copied,
    });
  };

  return (
    <div style={{ position: "relative" }}>
      <div style={box}>{text}</div>
      <div style={{ position: "absolute", top: "4px", right: "4px" }}>
        <s-button
          variant="tertiary"
          icon="clipboard"
          accessibilityLabel={`Copy ${label || "the original text"}`}
          onClick={handleCopy}
        />
      </div>
    </div>
  );
}
