import { useEffect, useRef } from "react";

export default function useNativeChange(onChange) {
  const ref = useRef(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // React 18 delegates change events for built-in form elements.
    element.addEventListener("change", onChange);
    return () => element.removeEventListener("change", onChange);
  }, [onChange]);
  return ref;
}
