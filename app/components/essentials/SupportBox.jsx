import { useEffect } from "react";

export default function SupportBox({ isNavigating = false }) {
  useEffect(() => {
    if (typeof window === "undefined") return;

    window.Tawk_API = window.Tawk_API || {};
    window.Tawk_LoadStart = new Date();

    if (!document.getElementById("tawk-script")) {
      const script = document.createElement("script");
      script.id = "tawk-script";
      script.async = true;
      script.src = "https://embed.tawk.to/69e5c9279ea5eb1c37ed6b1c/1jmkpjhj3";
      script.charset = "UTF-8";
      script.setAttribute("crossorigin", "*");

      document.body.appendChild(script);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const hideTawk = () => {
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
    };

    const showTawk = () => {
      try {
        if (
          window.Tawk_API &&
          typeof window.Tawk_API.showWidget === "function"
        ) {
          window.Tawk_API.showWidget();
        }
      } catch (e) {
        // ignore
      }
    };

    if (isNavigating) {
      hideTawk();
    } else {
      showTawk();
    }

    return () => {
      hideTawk();
    };
  }, [isNavigating]);

  return null;
}
