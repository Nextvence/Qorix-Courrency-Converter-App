import { useCallback, useRef } from "react";

/**
 * A callback ref that reports a Polaris field's text as it's typed. Polaris fields don't
 * fire React's onInput, so the native listener is attached here.
 */
export default function useNativeInput(onInput) {
  const handler = useRef(onInput);
  handler.current = onInput;
  const attached = useRef(null);
  return useCallback((element) => {
    attached.current?.();
    attached.current = null;
    if (!element) return;
    const listener = (event) => handler.current(event.currentTarget.value || "");
    element.addEventListener("input", listener);
    attached.current = () => element.removeEventListener("input", listener);
  }, []);
}
