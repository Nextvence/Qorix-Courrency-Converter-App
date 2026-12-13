(() => {
  const currencyParameter = "qorix_currency";
  const handoffKey = "qorixCurrencyAfterLanguage";
  const validCurrency = (code) => typeof code === "string" && /^[A-Z]{3}$/.test(code);
  let openWidget;
  let panelId = 0;

  function carryCurrency(form, currency, language) {
    if (!validCurrency(currency)) return;

    try {
      sessionStorage.setItem(handoffKey, JSON.stringify({ currency, language, expiresAt: Date.now() + 120000 }));
    } catch {
      // The return path can also carry the selection when session storage is unavailable.
    }

    const returnTo = form.querySelector('[name="return_to"]');
    if (!returnTo) return;
    try {
      const url = new URL(returnTo.value || window.location.href, window.location.origin);
      if (url.origin !== window.location.origin || url.pathname.startsWith("//")) return;
      url.searchParams.set(currencyParameter, currency);
      returnTo.value = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      // A malformed return path should not prevent a native locale change.
    }
  }

  function consumeCurrency(language) {
    let stored;
    try {
      const raw = sessionStorage.getItem(handoffKey);
      sessionStorage.removeItem(handoffKey);
      stored = JSON.parse(raw);
    } catch {
      // Fall back to the localization form's return path.
    }

    const url = new URL(window.location.href);
    const requested = url.searchParams.get(currencyParameter);
    if (requested !== null) {
      url.searchParams.delete(currencyParameter);
      try { window.history.replaceState(window.history.state, "", url.href); }
      catch { /* History may be unavailable in embedded previews. */ }
    }
    if (stored?.language === language && stored.expiresAt > Date.now() && validCurrency(stored.currency)) {
      return stored.currency;
    }
    return validCurrency(requested) ? requested : null;
  }

  function positionPanel(trigger, panel) {
    const padding = 8;
    const gap = 6;
    const anchor = trigger.getBoundingClientRect();
    const above = Math.max(0, anchor.top - padding - gap);
    const below = Math.max(0, window.innerHeight - anchor.bottom - padding - gap);
    const aboveTrigger = panel.scrollHeight > below && above > below;

    panel.style.maxHeight = `${Math.max(80, aboveTrigger ? above : below)}px`;
    panel.style.top = aboveTrigger ? "auto" : `calc(100% + ${gap}px)`;
    panel.style.bottom = aboveTrigger ? `calc(100% + ${gap}px)` : "auto";
    panel.style.left = "0";
    const bounds = panel.getBoundingClientRect();
    const offset = Math.max(padding - bounds.left, Math.min(0, window.innerWidth - padding - bounds.right));
    panel.style.left = `${offset}px`;
  }

  function mount(widget, { currencyReady, getCurrency, applyCurrency, applyLanguage }) {
    const toggle = widget.querySelector("[data-combined-toggle]");
    const panel = widget.querySelector("[data-combined-panel]");
    const apply = panel.querySelector("[data-combined-apply]");
    const currentLanguage = widget.dataset.currentLanguage;
    panel.id = `qorix-combined-panel-${++panelId}`;
    toggle.setAttribute("aria-controls", panel.id);

    const fields = Array.from(panel.querySelectorAll("[data-combined-field]"), (element) => {
      const type = element.dataset.combinedField;
      const button = element.querySelector(".currency-widget__button");
      const dropdown = element.querySelector(".currency-widget__dropdown");
      const options = Array.from(element.querySelectorAll("li"), (option) => ({
        element: option,
        value: type === "currency" ? option.dataset.currency.toUpperCase() : option.dataset.languageCode,
        label: type === "currency" ? option.dataset.name : option.querySelector("span").textContent.trim(),
        image: option.querySelector("img")?.getAttribute("src"),
      }));
      dropdown.id = `${panel.id}-${type}`;
      button.setAttribute("aria-controls", dropdown.id);
      return { type, button, dropdown, search: dropdown.querySelector("[data-combined-search]"), options, draft: null };
    });
    const currency = fields.find(({ type }) => type === "currency");
    const language = fields.find(({ type }) => type === "language");
    let applying = false;

    function paintField(field) {
      const value = field.draft ?? (field.type === "currency" ? getCurrency() : currentLanguage);
      for (const option of field.options) {
        const selected = option.value === value;
        option.element.classList.toggle("active", selected);
        option.element.querySelector("button").setAttribute("aria-pressed", String(selected));
        if (selected) {
          field.button.querySelector(".currency-widget__button-content span").textContent = option.label;
          const image = field.button.querySelector("img");
          if (image) {
            image.hidden = !option.image;
            if (option.image) image.setAttribute("src", option.image);
          }
        }
      }
    }

    function setOpenField(openField) {
      for (const field of fields) {
        const open = field === openField;
        field.dropdown.hidden = !open;
        field.dropdown.inert = !open;
        field.dropdown.classList.toggle("active", open);
        field.button.classList.toggle("active", open);
        field.button.setAttribute("aria-expanded", String(open));
        if (open) {
          field.search.value = "";
          for (const option of field.options) option.element.hidden = false;
          const anchor = field.button.getBoundingClientRect();
          const above = anchor.top - 12;
          const below = window.innerHeight - anchor.bottom - 12;
          const openAbove = field.dropdown.offsetHeight > below && above > below;
          field.dropdown.style.top = openAbove ? "auto" : "calc(100% + 4px)";
          field.dropdown.style.bottom = openAbove ? "calc(100% + 4px)" : "auto";
          field.dropdown.querySelector("ul").style.maxHeight = `${Math.max(40, Math.min(155, (openAbove ? above : below) - field.search.offsetHeight))}px`;
          field.search.focus({ preventScroll: true });
        }
      }
    }

    function close(returnFocus = false) {
      panel.hidden = true;
      panel.inert = true;
      toggle.setAttribute("aria-expanded", "false");
      setOpenField(null);
      if (openWidget === close) openWidget = undefined;
      if (returnFocus) toggle.focus();
    }

    toggle.addEventListener("click", () => {
      if (!panel.hidden) return close();
      openWidget?.();
      openWidget = close;
      fields.forEach((field) => {
        field.draft = null;
        paintField(field);
      });
      panel.hidden = false;
      panel.inert = false;
      toggle.setAttribute("aria-expanded", "true");
      positionPanel(toggle, panel);
    });

    for (const field of fields) {
      field.button.addEventListener("click", () => setOpenField(field.dropdown.hidden ? field : null));
      field.search.addEventListener("input", () => {
        const query = field.search.value.trim().toLowerCase();
        for (const option of field.options) {
          option.element.hidden = !`${option.label} ${option.value}`.toLowerCase().includes(query);
        }
      });
      field.search.addEventListener("keydown", (event) => {
        if (event.key === "Enter") event.preventDefault();
        if (event.key === "ArrowDown") {
          event.preventDefault();
          field.options.find(({ element }) => !element.hidden)?.element.querySelector("button").focus();
        }
      });
      for (const option of field.options) {
        option.element.querySelector("button").addEventListener("click", () => {
          field.draft = option.value;
          setOpenField(null);
          paintField(field);
          field.button.focus();
        });
      }
    }

    currencyReady.then(() => {
      if (!panel.hidden) paintField(currency);
    }).catch(() => {});

    apply.addEventListener("click", async () => {
      if (applying) return;
      const selectedCurrency = currency.draft;
      const selectedLanguage = language.draft;
      applying = true;
      apply.disabled = true;
      try {
        if (selectedCurrency) {
          await currencyReady;
          if (selectedCurrency !== getCurrency()) applyCurrency(selectedCurrency);
        }
        close(true);
        if (selectedLanguage && selectedLanguage !== currentLanguage) applyLanguage(selectedLanguage, getCurrency());
      } catch (error) {
        console.warn("Could not apply storefront localization:", error);
      } finally {
        applying = false;
        apply.disabled = false;
      }
    });

    document.addEventListener("click", (event) => {
      if (!panel.hidden && !widget.contains(event.target)) close();
    });
    widget.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || panel.hidden) return;
      event.preventDefault();
      const field = fields.find(({ dropdown }) => !dropdown.hidden);
      if (field) {
        setOpenField(null);
        field.button.focus();
      } else {
        close(true);
      }
    });
    window.addEventListener("resize", () => {
      if (!panel.hidden) positionPanel(toggle, panel);
    });
  }

  window.QorixCombinedSwitcher = { mount, carryCurrency, consumeCurrency };
})();
