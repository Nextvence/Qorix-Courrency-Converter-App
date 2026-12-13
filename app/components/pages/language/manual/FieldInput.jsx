import { useCallback, useRef } from "react";

/**
 * A translation input. Polaris fields don't fire React's onInput, so a callback ref
 * attaches the native listener.
 */
export default function FieldInput({ field, value, languageLabel, disabled, onChange }) {
  const handler = useRef(onChange);
  handler.current = onChange;
  const detach = useRef(null);
  const ref = useCallback((element) => {
    detach.current?.();
    detach.current = null;
    if (!element) return;
    const listener = (event) => handler.current(event.currentTarget.value ?? "");
    element.addEventListener("input", listener);
    detach.current = () => element.removeEventListener("input", listener);
  }, []);

  const label = `${field.label} in ${languageLabel}`;
  const multiline = field.original.length > 90 || field.original.includes("\n");
  if (multiline) {
    return (
      <s-text-area
        ref={ref}
        label={label}
        labelAccessibilityVisibility="exclusive"
        value={value}
        rows={Math.min(8, Math.max(3, Math.ceil(field.original.length / 70)))}
        placeholder={field.optional ? "Optional — leave empty to keep the original" : undefined}
        disabled={disabled || undefined}
      />
    );
  }
  return (
    <s-text-field
      ref={ref}
      label={label}
      labelAccessibilityVisibility="exclusive"
      value={value}
      placeholder={field.optional ? "Optional — leave empty to keep the original" : undefined}
      disabled={disabled || undefined}
    />
  );
}
