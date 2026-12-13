import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import CustomSection from "../../../essentials/CustomSection";
import useNativeChange from "../../../essentials/useNativeChange";
import useNativeInput from "../../../essentials/useNativeInput";
import { matchesStatus } from "../../../../utils/manual-translation-labels.js";
import { CONTENT_TYPES } from "../../../../utils/manual-translation-content.js";
import TranslationEditor, { fieldValue, isFieldEdited } from "./TranslationEditor";

const ENDPOINT = "/app/manual-translation";
const languageName = (language) => (language ? `${language.label}${language.published ? "" : " (unpublished)"}` : "");
const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "untranslated", label: "Untranslated" },
  { value: "outdated", label: "Outdated" },
];

function ItemRow({ item, active, onOpen }) {
  const translated = item.total ? (item.total - item.pending) / item.total : 1;
  const summary = [
    item.untranslated ? `${item.untranslated} untranslated` : null,
    item.outdated ? `${item.outdated} outdated` : null,
  ].filter(Boolean);
  return (
    <s-clickable
      border={active ? "large" : "base"}
      borderColor={active ? "strong" : undefined}
      borderRadius="base"
      padding="small"
      background={active ? "base" : "subdued"}
      accessibilityLabel={`${item.title}: ${summary.length ? summary.join(", ") : "translated"}`}
      onClick={onOpen}
    >
      <s-stack gap="small-200">
        <s-stack gap="small-500">
          <s-text type="strong">{item.title}</s-text>
          <s-text color="subdued">{item.kind}</s-text>
        </s-stack>
        <div style={{ height: "4px", borderRadius: "2px", background: "#e3e3e3", overflow: "hidden" }}>
          <div style={{ width: `${translated * 100}%`, height: "100%", background: "#29845a" }} />
        </div>
        <s-stack direction="inline" gap="small-200">
          {item.untranslated > 0 && <s-badge tone="caution">{`${item.untranslated} untranslated`}</s-badge>}
          {item.outdated > 0 && <s-badge tone="warning">{`${item.outdated} outdated`}</s-badge>}
          {!item.pending && <s-badge tone="success">Translated</s-badge>}
        </s-stack>
      </s-stack>
    </s-clickable>
  );
}

/** A pill-shaped filter, filled when selected. */
function FilterPill({ label, selected, disabled, onSelect }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
      style={{
        border: `1px solid ${selected ? "#303030" : "#8a8a8a"}`,
        background: selected ? "#303030" : "#fff",
        color: selected ? "#fff" : "#303030",
        borderRadius: "999px",
        padding: "4px 12px",
        fontSize: "13px",
        lineHeight: "20px",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled && !selected ? 0.5 : 1,
        transition: "background 0.15s ease, color 0.15s ease",
      }}
    >
      {label}
    </button>
  );
}

/** The editor's placeholder before an item is picked. */
function EmptyEditor({ languageLabel }) {
  return (
    <div style={{ minHeight: "240px", display: "grid", placeItems: "center", padding: "24px 16px", textAlign: "center" }}>
      <s-stack gap="small-200" alignItems="center">
        <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: "#eeecfb", display: "grid", placeItems: "center" }}>
          <s-icon type="edit" />
        </div>
        <s-text type="strong">Pick an item to see and edit its translation.</s-text>
        <div style={{ maxWidth: "340px" }}>
          <s-text color="subdued">
            {`The original shows next to each ${languageLabel || ""} translation. Nothing changes until you click Save.`}
          </s-text>
        </div>
      </s-stack>
    </div>
  );
}

/**
 * Manual translate › untranslated text: everything the automatic translation left
 * untranslated in one language, translated by hand.
 */
export default function TextTranslator() {
  const shopify = useAppBridge();
  const languagesFetcher = useFetcher();
  const listFetcher = useFetcher();
  const itemFetcher = useFetcher();
  const saveFetcher = useFetcher();
  const retranslateFetcher = useFetcher();

  const [locale, setLocale] = useState(null);
  const [contentType, setContentType] = useState("");
  const [market, setMarket] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [drafts, setDrafts] = useState({});
  const handledSave = useRef(null);
  const handledRetranslate = useRef(null);
  // What the next reload of the open item follows: a manual save or an AI retranslation.
  const savedBy = useRef(null);
  // Set by a save; when the reloaded item has nothing left, it leaves the list.
  const savedItemId = useRef(null);

  const locales = languagesFetcher.data?.ok ? languagesFetcher.data.locales : null;
  const activeLocale = locale || locales?.find(({ published }) => published)?.value || locales?.[0]?.value || null;
  const activeLanguage = locales?.find(({ value }) => value === activeLocale);
  const markets = languagesFetcher.data?.ok ? languagesFetcher.data.markets || [] : [];
  const activeMarket = markets.find(({ value }) => value === market) || null;
  const item = itemFetcher.data?.ok && itemFetcher.data.item?.id === openId ? itemFetcher.data.item : null;
  const listData = listFetcher.data?.ok && listFetcher.data.view === "items" ? listFetcher.data : null;
  const dirty = Object.keys(drafts).length > 0;
  const retranslating = retranslateFetcher.state !== "idle";
  const saving = saveFetcher.state !== "idle" || retranslating;

  useEffect(() => {
    languagesFetcher.load(`${ENDPOINT}?view=languages`);
    // Load the store's languages once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadList = (cursor = null) => {
    const params = new URLSearchParams({ view: "items", locale: activeLocale, status: statusFilter });
    if (contentType) params.set("type", contentType);
    if (market) params.set("market", market);
    if (cursor) params.set("cursor", cursor);
    listFetcher.load(`${ENDPOINT}?${params}`);
  };
  const loadItem = (id) => {
    const params = new URLSearchParams({ view: "item", id, locale: activeLocale });
    if (market) params.set("market", market);
    itemFetcher.load(`${ENDPOINT}?${params}`);
  };

  useEffect(() => {
    if (!activeLocale) return;
    setItems([]);
    setOpenId(null);
    loadList();
    // Start again when the language or a filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLocale, contentType, statusFilter, market]);

  useEffect(() => {
    if (!listData) return;
    setItems((previous) => (listData.append ? [...previous, ...listData.items] : listData.items));
    // A scan that found nothing yet keeps going on its own, so the list doesn't look empty too early.
    if (!listData.items.length && listData.cursor) loadList(listData.cursor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listData]);

  // Keep the list in step with the open item after it reloads. The list only shows what's
  // left, so an item translated by a save is removed and the next one opens.
  useEffect(() => {
    if (!item) return;
    const counted = item.sections.flatMap(({ fields }) => fields).filter(({ optional }) => !optional);
    const counts = {
      pending: counted.filter(({ status }) => status !== "translated").length,
      untranslated: counted.filter(({ status }) => status === "untranslated").length,
      outdated: counted.filter(({ status }) => status === "outdated").length,
    };
    const justSaved = savedItemId.current === item.id;
    savedItemId.current = null;
    const savedMessage = savedBy.current === "ai" ? "Translated again with AI" : "Translations saved";
    if (matchesStatus(counts, statusFilter) || !justSaved) {
      setItems((previous) => previous.map((entry) => (entry.id === item.id ? { ...entry, ...counts } : entry)));
      if (justSaved) shopify.toast.show(savedMessage);
      return;
    }
    const index = items.findIndex(({ id }) => id === item.id);
    const remaining = items.filter(({ id }) => id !== item.id);
    const next = remaining[Math.min(Math.max(index, 0), remaining.length - 1)];
    setItems(remaining);
    shopify.toast.show(
      `${savedMessage}. ${remaining.length ? `${remaining.length} left on the list.` : "Everything on the list is translated."}`,
    );
    if (next) {
      setOpenId(next.id);
      loadItem(next.id);
    } else {
      setOpenId(null);
      if (listData?.cursor) loadList(listData.cursor);
    }
    // Runs when the open item reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  useEffect(() => {
    const result = saveFetcher.data;
    if (saveFetcher.state !== "idle" || !result || handledSave.current === result) return;
    handledSave.current = result;
    if (result.ok) {
      setDrafts({});
      savedItemId.current = openId;
      savedBy.current = "manual";
      if (openId) loadItem(openId);
    } else {
      shopify.toast.show(result.error, { isError: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveFetcher.state, saveFetcher.data]);

  useEffect(() => {
    const result = retranslateFetcher.data;
    if (retranslateFetcher.state !== "idle" || !result || handledRetranslate.current === result) return;
    handledRetranslate.current = result;
    if (!result.ok) {
      shopify.toast.show(result.error, { isError: true });
      return;
    }
    if (result.failed) {
      shopify.toast.show(`AI couldn't translate ${result.failed} field${result.failed === 1 ? "" : "s"}. Type ${result.failed === 1 ? "it" : "them"} yourself.`, {
        isError: true,
      });
    }
    setDrafts({});
    savedItemId.current = openId;
    savedBy.current = "ai";
    if (openId) loadItem(openId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retranslateFetcher.state, retranslateFetcher.data]);

  const languageSelect = useNativeChange((event) => setLocale(event.currentTarget.value));
  const contentSelect = useNativeChange((event) => setContentType(event.currentTarget.value));
  const marketSelect = useNativeChange((event) => setMarket(event.currentTarget.value));
  const searchField = useNativeInput(setSearch);

  // Search narrows what's already loaded, like the list on screen.
  const query = search.trim().toLowerCase();
  const shownItems = useMemo(
    () => (query ? items.filter(({ title, kind }) => `${title} ${kind}`.toLowerCase().includes(query)) : items),
    [items, query],
  );

  const openItem = (id) => {
    if (id === openId) return;
    if (dirty) {
      shopify.toast.show("Save or discard your changes first.", { isError: true });
      return;
    }
    setOpenId(id);
    loadItem(id);
  };

  const save = () => {
    // { resourceId: { key: text | { segments } } }: a product's options are separate
    // Shopify resources, and HTML is saved as its translated sentences.
    const values = {};
    for (const section of item.sections) {
      for (const field of section.fields) {
        if (isFieldEdited(section.resourceId, field, drafts)) {
          (values[section.resourceId] ||= {})[field.key] = fieldValue(section.resourceId, field, drafts);
        }
      }
    }
    saveFetcher.submit(
      { intent: "save", id: openId, locale: activeLocale, market, values: JSON.stringify(values) },
      { method: "post", action: ENDPOINT },
    );
  };

  const retranslate = () => {
    if (!openId || dirty) return;
    retranslateFetcher.submit(
      { intent: "retranslate", id: openId, locale: activeLocale, market },
      { method: "post", action: ENDPOINT },
    );
  };

  const listLoading = listFetcher.state !== "idle";
  const listError = listFetcher.data && !listFetcher.data.ok ? listFetcher.data.error : null;
  const itemError = itemFetcher.data && !itemFetcher.data.ok ? itemFetcher.data.error : null;

  const locked = dirty || saving;
  const lockedNote = dirty ? "Save or discard your changes to switch." : undefined;
  const contentLabel = CONTENT_TYPES.find(({ value }) => value === contentType)?.label;
  const emptyMessage = query
    ? "Nothing on the list matches your search."
    : statusFilter === "outdated"
      ? `No outdated ${activeLanguage?.label || ""} translations${contentLabel ? ` in ${contentLabel.toLowerCase()}` : ""}.`
      : `Everything${contentLabel ? ` in ${contentLabel.toLowerCase()}` : ""} is translated into ${activeLanguage?.label || "this language"}.`;

  const filters = (
    <CustomSection>
      <s-stack gap="base">
        <s-stack gap="small-200">
          <s-heading>Untranslated text</s-heading>
          <s-paragraph color="subdued">
            Text the automatic translation couldn&apos;t handle. Type the translation yourself and save it.
          </s-paragraph>
        </s-stack>
        <s-query-container>
          <s-grid gridTemplateColumns="@container (inline-size > 640px) 1fr 1fr 1fr, 1fr" gap="base">
            <s-select
              ref={contentSelect}
              label="Content"
              value={contentType}
              disabled={locked || !locales?.length || undefined}
              details={lockedNote}
            >
              <s-option value="" selected={!contentType || undefined}>
                All content
              </s-option>
              {CONTENT_TYPES.map(({ value, label }) => (
                <s-option key={value} value={value} selected={value === contentType || undefined}>
                  {label}
                </s-option>
              ))}
            </s-select>
            <s-select
              ref={languageSelect}
              label="Language"
              value={activeLocale || ""}
              disabled={locked || !locales?.length || undefined}
              details={lockedNote}
            >
              {(locales || []).map((language) => (
                <s-option key={language.value} value={language.value} selected={language.value === activeLocale || undefined}>
                  {languageName(language)}
                </s-option>
              ))}
            </s-select>
            <s-select
              ref={marketSelect}
              label="Market"
              value={market}
              disabled={locked || !locales?.length || undefined}
              details={lockedNote}
            >
              <s-option value="" selected={!market || undefined}>
                All markets
              </s-option>
              {markets.map(({ value, label }) => (
                <s-option key={value} value={value} selected={value === market || undefined}>
                  {label}
                </s-option>
              ))}
            </s-select>
          </s-grid>
        </s-query-container>
        <s-search-field
          ref={searchField}
          label="Search"
          placeholder="Search this list"
          disabled={!locales?.length || undefined}
        />
        <div role="group" aria-label="Show" style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          {STATUS_FILTERS.map(({ value, label }) => (
            <FilterPill
              key={value}
              label={label}
              selected={statusFilter === value}
              disabled={locked || !locales?.length}
              onSelect={() => setStatusFilter(value)}
            />
          ))}
        </div>
      </s-stack>
    </CustomSection>
  );

  let body;
  if (languagesFetcher.data && !languagesFetcher.data.ok) {
    body = (
      <CustomSection>
        <s-banner tone="critical">{languagesFetcher.data.error}</s-banner>
      </CustomSection>
    );
  } else if (!locales) {
    body = (
      <CustomSection>
        <s-stack alignItems="center" padding="large">
          <s-spinner accessibilityLabel="Loading languages" />
        </s-stack>
      </CustomSection>
    );
  } else if (!locales.length) {
    body = (
      <CustomSection>
        <s-paragraph color="subdued">Add a language in the General tab first.</s-paragraph>
      </CustomSection>
    );
  } else {
    body = (
      <s-query-container>
        <s-grid gridTemplateColumns="@container (inline-size > 760px) 340px 1fr, 1fr" gap="base" alignItems="start">
          <CustomSection>
            {listData && items.length > 0 && (
              <div style={{ paddingBottom: "8px" }}>
                <s-text color="subdued">
                  {query
                    ? `${shownItems.length} of ${items.length}${listData.cursor ? "+" : ""} shown`
                    : `${items.length}${listData.cursor ? "+" : ""} left to translate`}
                </s-text>
              </div>
            )}
            {/* About five items tall; the rest scroll. */}
            <div style={{ display: "grid", gap: "8px", maxHeight: "560px", overflowY: "auto", paddingRight: "6px", scrollbarGutter: "stable" }}>
              {shownItems.map((entry) => (
                <ItemRow key={entry.id} item={entry} active={entry.id === openId} onOpen={() => openItem(entry.id)} />
              ))}
              {listError && <s-banner tone="critical">{listError}</s-banner>}
              {!listLoading && !shownItems.length && !listError && <s-paragraph color="subdued">{emptyMessage}</s-paragraph>}
              {listLoading && (
                <s-stack alignItems="center" padding="small">
                  <s-spinner accessibilityLabel="Finding untranslated text" />
                </s-stack>
              )}
              {!listLoading && listData?.cursor && (
                <s-button onClick={() => loadList(listData.cursor)}>Load more</s-button>
              )}
            </div>
          </CustomSection>

          <CustomSection>
            {itemError ? (
              <s-banner tone="critical">{itemError}</s-banner>
            ) : item ? (
              <TranslationEditor
                item={item}
                languageLabel={activeLanguage?.label || ""}
                marketLabel={activeMarket?.label || null}
                drafts={drafts}
                setDrafts={setDrafts}
                saving={saving}
                retranslating={retranslating}
                onSave={save}
                onRetranslate={retranslate}
                onDiscard={() => setDrafts({})}
              />
            ) : openId ? (
              <s-stack alignItems="center" padding="large">
                <s-spinner accessibilityLabel="Loading translations" />
              </s-stack>
            ) : (
              <EmptyEditor languageLabel={activeLanguage?.label} />
            )}
          </CustomSection>
        </s-grid>
      </s-query-container>
    );
  }

  return (
    <s-stack gap="base">
      {filters}
      {body}
    </s-stack>
  );
}
