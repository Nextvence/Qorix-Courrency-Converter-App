// First-load modal: asks the visitor for a country, language and currency once per browser session.
// sessionStorage is per tab, so a new tab or a new browser session shows it once again.
(() => {
  const shownKey = "qorixWelcomeModalShown";

  // "Côte d'Ivoire" is found by typing "cote".
  const fold = (text) => String(text).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

  /**
   * A searchable list: a button shows the choice and opens a search box over the options.
   * The search box keeps focus while arrow keys move through the options (aria-activedescendant).
   */
  function createPicker(root, { onOpen }) {
    const trigger = root.querySelector("[data-picker-trigger]");
    const display = root.querySelector("[data-picker-value]");
    const panel = root.querySelector("[data-picker-panel]");
    const search = root.querySelector("[data-picker-search]");
    const empty = root.querySelector("[data-picker-empty]");
    const options = Array.from(root.querySelectorAll('[role="option"]'), (element) => ({
      element,
      value: element.dataset.value,
      text: fold(`${element.textContent} ${element.dataset.search || ""} ${element.dataset.value}`),
    }));
    let selected = options.find(({ element }) => element.getAttribute("aria-selected") === "true") || null;
    let active = null;

    const shownOptions = () => options.filter(({ element }) => !element.hidden);

    function setActive(option) {
      active?.element.classList.remove("is-active");
      active = option || null;
      if (!active) {
        search.removeAttribute("aria-activedescendant");
        return;
      }
      active.element.classList.add("is-active");
      search.setAttribute("aria-activedescendant", active.element.id);
      active.element.scrollIntoView({ block: "nearest" });
    }

    function filter() {
      const query = fold(search.value.trim());
      for (const option of options) option.element.hidden = Boolean(query) && !option.text.includes(query);
      const shown = shownOptions();
      empty.hidden = shown.length > 0;
      setActive(shown.includes(selected) ? selected : shown[0]);
    }

    function select(value) {
      const option = options.find((candidate) => candidate.value === value);
      if (!option) return;
      selected?.element.setAttribute("aria-selected", "false");
      selected = option;
      option.element.setAttribute("aria-selected", "true");
      display.replaceChildren(...Array.from(option.element.childNodes, (node) => {
        const copy = node.cloneNode(true);
        if (copy.nodeType === Node.ELEMENT_NODE) copy.removeAttribute("loading");
        return copy;
      }));
    }

    function open() {
      onOpen(picker);
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      search.value = "";
      filter();
      search.focus({ preventScroll: true });
    }

    function close(focusTrigger = false) {
      if (panel.hidden) return;
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      setActive(null);
      if (focusTrigger) trigger.focus();
    }

    trigger.addEventListener("click", () => (panel.hidden ? open() : close(true)));
    search.addEventListener("input", filter);
    search.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const shown = shownOptions();
        if (!shown.length) return;
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive(shown[(shown.indexOf(active) + step + shown.length) % shown.length]);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (active) {
          select(active.value);
          close(true);
        }
      } else if (event.key === "Escape") {
        // Closes only this list, not the whole modal.
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === "Tab") {
        close();
      }
    });
    panel.addEventListener("click", (event) => {
      const element = event.target.closest('[role="option"]');
      if (!element) return;
      select(element.dataset.value);
      close(true);
    });

    const picker = {
      root,
      get value() {
        return selected?.value;
      },
      isOpen: () => !panel.hidden,
      select,
      close,
    };
    return picker;
  }

  function init() {
    const dialog = document.querySelector("[data-qorix-welcome-modal]");
    if (!dialog || typeof dialog.showModal !== "function") return;
    if (navigator.webdriver || /bot|crawl|spider|slurp|lighthouse|headless/i.test(navigator.userAgent)) return;
    try {
      if (sessionStorage.getItem(shownKey)) return;
    } catch {
      // Without session storage the modal could reappear on every page, so skip it.
      return;
    }

    const apply = dialog.querySelector("[data-welcome-apply]");
    const currentLanguage = dialog.dataset.currentLanguage;
    // Set by the currency switcher in the embed block when currencies are enabled.
    const currency = window.QorixCurrency;

    const pickers = {};
    const closeOthers = (opening) => {
      for (const picker of Object.values(pickers)) if (picker !== opening) picker.close();
    };
    for (const root of dialog.querySelectorAll("[data-welcome-picker]")) {
      pickers[root.dataset.welcomePicker] = createPicker(root, { onOpen: closeOthers });
    }
    const openPicker = () => Object.values(pickers).find((picker) => picker.isOpen());
    // What each field showed when the modal opened; Apply only acts on fields the visitor changed.
    const initial = {};

    // Wait until language auto-detection and currency detection have settled, so the modal
    // shows the visitor's actual selection and does not open on a page that is about to reload.
    Promise.all([
      currency?.ready,
      window.QorixStorefrontAnalytics?.privacyReady?.(),
    ])
      .catch(() => {})
      .then(() => new Promise((resolve) => setTimeout(resolve, 0)))
      .then(() => {
        if (window.QorixLanguageSwitching || dialog.open) return;
        try {
          sessionStorage.setItem(shownKey, "1");
        } catch {
          return;
        }
        if (pickers.currency && currency) pickers.currency.select(currency.get());
        for (const [name, picker] of Object.entries(pickers)) initial[name] = picker.value;
        dialog.showModal();
      });

    const changed = (name) => pickers[name]?.value && pickers[name].value !== initial[name];

    apply.addEventListener("click", () => {
      if (currency && changed("currency") && pickers.currency.value !== currency.get()) {
        currency.apply(pickers.currency.value);
      }
      dialog.close();

      const countryCode = changed("country") ? pickers.country.value : null;
      if (changed("language") && pickers.language.value !== currentLanguage) {
        document.dispatchEvent(new CustomEvent("qorix:select-language", {
          detail: { languageCode: pickers.language.value, currencyCode: currency?.get(), countryCode },
        }));
      } else if (countryCode) {
        switchCountry(countryCode, currency?.get());
      }
    });

    // Moves the visitor to the chosen country's market with Shopify's localization form,
    // keeping the language and the currency they picked.
    function switchCountry(countryCode, currencyCode) {
      const form = document.getElementById("QorixLanguageForm");
      const input = form?.querySelector('input[name="country_code"]');
      if (!input) return;
      input.value = countryCode;
      if (currencyCode) window.QorixCombinedSwitcher?.carryCurrency(form, currencyCode, currentLanguage);
      window.QorixLanguageSwitching = true;
      form.submit();
    }

    dialog.addEventListener("click", (event) => {
      // A click on the backdrop lands on the dialog element itself.
      if (event.target === dialog) {
        dialog.close();
        return;
      }
      const picker = openPicker();
      if (picker && !picker.root.contains(event.target)) picker.close();
    });
    // Escape with a list open closes the list, not the modal.
    dialog.addEventListener("cancel", (event) => {
      const picker = openPicker();
      if (!picker) return;
      event.preventDefault();
      picker.close(true);
    });
    dialog.addEventListener("close", () => closeOthers(null));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
