(() => {
  if (window.QorixStorefrontAnalytics) return;

  const visitorKey = "currencyConverterVisitorId";
  const pendingEvents = new Map();
  const trackedEvents = new Set();
  let visitorId;
  let loadingPrivacy;

  function getSessionValue(key) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function setSessionValue(key, value) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      /* Some browsers block storage. */
    }
  }

  function privacyReady() {
    if (window.Shopify?.customerPrivacy || !window.Shopify?.loadFeatures)
      return Promise.resolve();
    if (!loadingPrivacy) {
      loadingPrivacy = new Promise((resolve) => {
        const timeout = setTimeout(resolve, 1500);
        try {
          window.Shopify.loadFeatures(
            [{ name: "consent-tracking-api", version: "1.0" }],
            () => {
              clearTimeout(timeout);
              resolve();
            },
          );
        } catch {
          clearTimeout(timeout);
          resolve();
        }
      });
    }
    return loadingPrivacy;
  }

  const allowsAnalytics = () =>
    window.Shopify?.customerPrivacy?.analyticsProcessingAllowed?.() === true;
  const allowsPreferences = () =>
    window.Shopify?.customerPrivacy?.preferencesProcessingAllowed?.() === true;

  async function track(event) {
    try {
      await privacyReady();
      if (!allowsAnalytics() || window.Shopify?.designMode) return false;
      if (!visitorId) {
        visitorId =
          getSessionValue(visitorKey) ||
          window.crypto?.randomUUID?.() ||
          `visitor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        setSessionValue(visitorKey, visitorId);
      }
      const response = await fetch("/apps/currency-converter/analytics", {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ ...event, visitorId }),
      });
      return response.ok && (await response.json()).ok === true;
    } catch {
      return false;
    }
  }

  function trackOnce(key, event) {
    if (trackedEvents.has(key) || getSessionValue(key)) return;
    if (pendingEvents.has(key)) return pendingEvents.get(key);
    const pending = track(event)
      .then((saved) => {
        if (saved) {
          trackedEvents.add(key);
          setSessionValue(key, "true");
        }
      })
      .finally(() => pendingEvents.delete(key));
    pendingEvents.set(key, pending);
    return pending;
  }

  const trackView = () =>
    trackOnce(`qorixWidgetView:${new Date().toISOString().slice(0, 10)}`, {
      eventType: "widget_view",
    });

  window.QorixStorefrontAnalytics = {
    track,
    trackOnce,
    trackView,
    privacyReady,
    allowsAnalytics,
    allowsPreferences,
  };
})();
