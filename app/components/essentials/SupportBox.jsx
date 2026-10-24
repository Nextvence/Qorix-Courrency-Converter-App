import { useEffect } from "react";

export default function SupportBox({ isNavigating = false }) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    window.Tawk_API = window.Tawk_API || {};

    // Ensure widget remains hidden when minimized or hidden
    window.Tawk_API.onChatMinimized = function () {
      try {
        window.Tawk_API.hideWidget?.();
      } catch (_e) {}
    };

    window.Tawk_API.onChatHidden = function () {
      try {
        window.Tawk_API.hideWidget?.();
      } catch (_e) {}
    };

    window.Tawk_API.onChatEnded = function () {
      try {
        window.Tawk_API.hideWidget?.();
      } catch (_e) {}
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (isNavigating) {
      try {
        if (
          window.Tawk_API &&
          typeof window.Tawk_API.hideWidget === "function"
        ) {
          window.Tawk_API.hideWidget();
        }
      } catch (e) {
        // ignore
      }
    }
  }, [isNavigating]);

  return null;
}
