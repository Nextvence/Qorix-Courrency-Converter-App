export function openTawkChat() {
  if (typeof window === "undefined") return;

  window.Tawk_API = window.Tawk_API || {};

  // Ensure widget remains completely hidden if minimized, closed or ended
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

  // If Tawk is already loaded, show and maximize immediately
  if (typeof window.Tawk_API.maximize === "function") {
    try {
      window.Tawk_API.showWidget?.();
      window.Tawk_API.maximize();
    } catch (e) {
      console.error("Error maximizing Tawk chat:", e);
    }
    return;
  }

  // If script has not loaded yet, register onLoad handler and inject script immediately
  const prevOnLoad = window.Tawk_API.onLoad;

  window.Tawk_API.onLoad = function () {
    if (typeof prevOnLoad === "function") {
      try {
        prevOnLoad();
      } catch (_e) {}
    }
    try {
      window.Tawk_API.showWidget?.();
      window.Tawk_API.maximize?.();
    } catch (e) {
      console.error("Error opening Tawk chat on load:", e);
    }
  };

  if (!document.getElementById("tawk-script")) {
    const script = document.createElement("script");
    script.id = "tawk-script";
    script.async = true;
    script.src = "https://embed.tawk.to/69e5c9279ea5eb1c37ed6b1c/1jmkpjhj3";
    script.charset = "UTF-8";
    script.setAttribute("crossorigin", "*");
    document.body.appendChild(script);
  }
}