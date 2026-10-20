import { useEffect } from "react";

export default function SupportBox({ isNavigating = false }) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    window.Tawk_API = window.Tawk_API || {};

    // Keep widget hidden by default to comply with "Don't distract merchants" policy
    // Chat opens on-demand when merchant clicks "Contact support"
    const prevOnLoad = window.Tawk_API.onLoad;
    window.Tawk_API.onLoad = function () {
      if (typeof prevOnLoad === "function") {
        try {
          prevOnLoad();
        } catch (_e) {}
      }
      try {
        window.Tawk_API.hideWidget?.();
      } catch (_e) {}
    };

    window.Tawk_API.onChatMinimized = function () {
      try {
        window.Tawk_API.hideWidget?.();
      } catch (_e) {}
    };

    const loadTawkScript = () => {
      if (document.getElementById("tawk-script")) return;

      window.Tawk_LoadStart = new Date();

      const script = document.createElement("script");
      script.id = "tawk-script";
      script.async = true;
      script.src = "https://embed.tawk.to/69e5c9279ea5eb1c37ed6b1c/1jmkpjhj3";
      script.charset = "UTF-8";
      script.setAttribute("crossorigin", "*");

      document.body.appendChild(script);
    };

    // Preload script quietly when idle without displaying floating bubble
    let timerId;
    if ("requestIdleCallback" in window) {
      const idleId = window.requestIdleCallback(
        () => {
          timerId = setTimeout(loadTawkScript, 2500);
        },
        { timeout: 5000 }
      );
      return () => {
        window.cancelIdleCallback(idleId);
        clearTimeout(timerId);
      };
    } else {
      timerId = setTimeout(loadTawkScript, 3000);
      return () => clearTimeout(timerId);
    }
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
