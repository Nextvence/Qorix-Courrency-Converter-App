import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import CustomSection from "../../../essentials/CustomSection";
import useNativeChange from "../../../essentials/useNativeChange";
import useNativeInput from "../../../essentials/useNativeInput";
import { imageKey } from "../../../../utils/dynamic-images/image-key.js";
import ImagePickerModal from "./ImagePickerModal";
import SourceGrid from "./SourceGrid";
import SwapRow from "./SwapRow";

const ENDPOINT = "/app/dynamic-images";
const SEARCH_DELAY_MS = 300;
const IMAGE_EXTENSION = /\.(?:jpe?g|png|gif|webp|avif|svg|heic)$/i;

/** A pasted image address on the store, made absolute. Returns null when it isn't one. */
function parseStoreImageUrl(value) {
  const text = value.trim();
  if (!text) return null;
  try {
    const url = new URL(text.startsWith("//") ? `https:${text}` : text);
    const hosted = url.hostname === "cdn.shopify.com" || url.pathname.startsWith("/cdn/shop/");
    if (url.protocol !== "https:" || !hosted || !IMAGE_EXTENSION.test(imageKey(url.href))) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The Language page's "Dynamic images" tab: show shoppers a different image per language. */
export default function DynamicImages() {
  const shopify = useAppBridge();
  const swapsFetcher = useFetcher();
  const sourcesFetcher = useFetcher();
  const saveFetcher = useFetcher();

  const [locale, setLocale] = useState(null);
  // Unsaved changes for the selected language, by row id ("theme:<key>" or "image:<file key>").
  const [pending, setPending] = useState({});
  const [pickFor, setPickFor] = useState(null);
  const [search, setSearch] = useState("");
  const [pasted, setPasted] = useState("");
  const [productImages, setProductImages] = useState([]);
  const [status, setStatus] = useState(null);
  const lastSave = useRef(null);

  const data = swapsFetcher.data?.view === "swaps" ? swapsFetcher.data : null;
  const activeLocale = locale || data?.locale || null;
  const languageLabel = data?.locales?.find(({ value }) => value === activeLocale)?.label || "";
  const pendingCount = Object.keys(pending).length;
  const saving = saveFetcher.state !== "idle";

  const loadSwaps = () => {
    const params = new URLSearchParams();
    if (locale) params.set("locale", locale);
    swapsFetcher.load(`${ENDPOINT}?${params}`);
  };

  useEffect(() => {
    loadSwaps();
    // Reload only when the merchant picks another language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ view: "sources" });
      if (search.trim()) params.set("search", search.trim());
      sourcesFetcher.load(`${ENDPOINT}?${params}`);
    }, search ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
    // sourcesFetcher.load is stable for this purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    const result = sourcesFetcher.data;
    if (!result?.ok || result.view !== "sources") return;
    const images = result.images.map((image) => ({
      id: `image:${imageKey(image.sourceUrl)}`,
      target: image,
      label: image.label,
      url: image.sourceUrl,
    }));
    setProductImages((previous) => (result.append ? [...previous, ...images] : images));
  }, [sourcesFetcher.data]);

  useEffect(() => {
    const result = saveFetcher.data;
    if (saveFetcher.state !== "idle" || !result || lastSave.current === result) return;
    lastSave.current = result;
    if (result.ok) {
      setPending({});
      setStatus({ tone: "success", text: "Saved. Your store shows these images now." });
      loadSwaps();
    } else {
      setStatus({ tone: "critical", text: result.error });
      shopify.toast.show(result.error, { isError: true });
    }
    // loadSwaps only reads the current language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveFetcher.state, saveFetcher.data, shopify]);

  const languageSelect = useNativeChange((event) => setLocale(event.currentTarget.value));
  const searchField = useNativeInput(setSearch);
  const pasteField = useNativeInput(setPasted);

  // Saved replacements with this session's unsaved changes applied on top.
  const rows = useMemo(() => {
    const byId = new Map((data?.swaps || []).map((swap) => [swap.id, swap]));
    for (const change of Object.values(pending)) {
      if (change.type === "remove") byId.delete(change.id);
      else byId.set(change.id, { ...change, replacement: change.file, pending: true });
    }
    return [...byId.values()];
  }, [data, pending]);
  const replacedIds = useMemo(() => new Set(rows.map(({ id }) => id)), [rows]);

  const sources = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const theme = (data?.themeSources || []).filter(
      (source) => !needle || `${source.label} ${source.filename}`.toLowerCase().includes(needle),
    );
    // The same file can be a section image and a product image; show it once.
    const seen = new Set();
    return [...theme, ...productImages].filter(({ id }) => !seen.has(id) && seen.add(id));
  }, [data, productImages, search]);

  const changeStatus = () => setStatus(null);

  const handlePicked = (file) => {
    const source = pickFor;
    setPickFor(null);
    if (!source || !file?.id) return;
    changeStatus();
    setPending((previous) => ({
      ...previous,
      [source.id]: {
        type: "set",
        id: source.id,
        target: source.target,
        label: source.label,
        original: { url: source.url },
        file: { fileId: file.id, url: file.url, filename: file.filename },
      },
    }));
  };

  const handleRemove = (row) => {
    changeStatus();
    setPending((previous) => {
      const next = { ...previous };
      const wasSaved = (data?.swaps || []).some(({ id }) => id === row.id);
      if (wasSaved) next[row.id] = { type: "remove", id: row.id, target: row.target };
      else delete next[row.id];
      return next;
    });
  };

  const handleUsePasted = () => {
    const url = parseStoreImageUrl(pasted);
    if (!url) {
      shopify.toast.show("Paste the address of an image on your store, ending in .jpg, .png or .webp.", { isError: true });
      return;
    }
    // A theme image is replaced natively, so route it to its theme setting when it matches.
    const key = imageKey(url);
    const themeSource = (data?.themeSources || []).find((source) => imageKey(source.filename) === key);
    setPickFor(
      themeSource || {
        id: `image:${key}`,
        target: { kind: "image", sourceUrl: url, label: "" },
        label: "",
        url,
      },
    );
  };

  const handleSave = () => {
    setStatus(null);
    const changes = Object.values(pending).map(({ type, target, file }) => ({
      type,
      target,
      ...(type === "set" ? { fileId: file.fileId } : {}),
    }));
    saveFetcher.submit(
      { locale: activeLocale, changes: JSON.stringify(changes) },
      { method: "post", action: ENDPOINT },
    );
  };

  if (!swapsFetcher.data) {
    return (
      <CustomSection>
        <s-stack alignItems="center" padding="large">
          <s-spinner accessibilityLabel="Loading images" />
        </s-stack>
      </CustomSection>
    );
  }

  if (swapsFetcher.data && !swapsFetcher.data.ok) {
    return <s-banner tone="critical">{swapsFetcher.data.error}</s-banner>;
  }

  if (!data?.locales?.length) {
    return (
      <CustomSection>
        <s-stack gap="small">
          <s-heading>Publish a second language first</s-heading>
          <s-paragraph color="subdued">
            Images by language show shoppers a different picture when they browse in another
            language. Add and publish a language in the Translation tab, then come back here.
          </s-paragraph>
        </s-stack>
      </CustomSection>
    );
  }

  const loadingSwaps = swapsFetcher.state !== "idle";
  const sourcesPage = sourcesFetcher.data?.view === "sources" ? sourcesFetcher.data : null;

  return (
    <CustomSection>
      <s-stack gap="base">
        <s-stack gap="small-200">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-heading>Images by language</s-heading>
            <s-badge>{`${rows.length} ${rows.length === 1 ? "image" : "images"}`}</s-badge>
          </s-stack>
          <s-paragraph color="subdued">
            Show a different image to shoppers browsing in a language, like a banner with text in
            their language or a product photo that fits their market. Only the image file changes, so
            your theme lays it out exactly like the original. For the best result, use an image with
            the same shape as the original.
          </s-paragraph>
        </s-stack>

        <s-grid gridTemplateColumns="auto minmax(0, 280px)" gap="base" alignItems="center">
          <s-text type="strong">Language</s-text>
          <s-select
            ref={languageSelect}
            label="Language"
            labelAccessibilityVisibility="exclusive"
            value={activeLocale || ""}
            disabled={pendingCount > 0 || saving || undefined}
            details={pendingCount > 0 ? "Save or discard your changes to switch language." : undefined}
          >
            {data.locales.map(({ value, label }) => (
              <s-option key={value} value={value} selected={value === activeLocale || undefined}>
                {label}
              </s-option>
            ))}
          </s-select>
        </s-grid>

        {data.themeError && <s-banner tone="warning">{`Theme images couldn't be loaded: ${data.themeError}`}</s-banner>}

        {loadingSwaps ? (
          <s-stack alignItems="center">
            <s-spinner accessibilityLabel="Loading images" />
          </s-stack>
        ) : rows.length ? (
          <s-stack gap="small">
            {rows.map((row) => (
              <SwapRow
                key={row.id}
                row={row}
                disabled={saving}
                onChange={() =>
                  setPickFor({ id: row.id, target: row.swapTarget || row.target, label: row.label, url: row.original?.url })
                }
                onRemove={() => handleRemove(row)}
              />
            ))}
          </s-stack>
        ) : (
          <s-paragraph color="subdued">
            {`No images are replaced in ${languageLabel || "this language"} yet. Pick one below.`}
          </s-paragraph>
        )}

        <s-divider />

        <s-stack gap="small">
          <s-text type="strong">Add an image</s-text>
          <s-search-field
            ref={searchField}
            label="Search products and theme images"
            labelAccessibilityVisibility="exclusive"
            placeholder="Search products and theme images"
          />
          <SourceGrid sources={sources} replacedIds={replacedIds} disabled={saving} onPick={setPickFor} />
          {sourcesFetcher.state !== "idle" && (
            <s-stack alignItems="center">
              <s-spinner accessibilityLabel="Loading product images" />
            </s-stack>
          )}
          {sourcesFetcher.state === "idle" && !sources.length && (
            <s-paragraph color="subdued">No images match your search.</s-paragraph>
          )}
          {sourcesFetcher.state === "idle" && sourcesPage?.pageInfo?.hasNextPage && (
            <s-stack alignItems="center">
              <s-button
                onClick={() => {
                  const params = new URLSearchParams({ view: "sources", after: sourcesPage.pageInfo.endCursor });
                  if (search.trim()) params.set("search", search.trim());
                  sourcesFetcher.load(`${ENDPOINT}?${params}`);
                }}
              >
                Load more products
              </s-button>
            </s-stack>
          )}
          <s-grid gridTemplateColumns="1fr auto" gap="small" alignItems="center">
            <s-text-field
              ref={pasteField}
              label="Image URL"
              labelAccessibilityVisibility="exclusive"
              placeholder="Or paste the URL of any image on your store"
              autocomplete="off"
            />
            <s-button disabled={!pasted.trim() || saving || undefined} onClick={handleUsePasted}>
              Replace
            </s-button>
          </s-grid>
        </s-stack>

        <s-stack direction="inline" gap="small" alignItems="center">
          <s-button
            variant="primary"
            disabled={!pendingCount || saving || undefined}
            loading={saving || undefined}
            onClick={handleSave}
          >
            Save
          </s-button>
          {pendingCount > 0 && !saving && (
            <s-button variant="secondary" onClick={() => { setPending({}); setStatus(null); }}>
              Discard
            </s-button>
          )}
          {pendingCount > 0 && !saving ? (
            <s-text color="subdued">{`${pendingCount} unsaved ${pendingCount === 1 ? "change" : "changes"}`}</s-text>
          ) : (
            status && <s-text tone={status.tone}>{status.text}</s-text>
          )}
        </s-stack>
      </s-stack>

      <ImagePickerModal
        open={Boolean(pickFor)}
        heading={pickFor?.label ? `Replacement for ${pickFor.label}` : "Choose the replacement image"}
        onClose={() => setPickFor(null)}
        onSelect={handlePicked}
      />
    </CustomSection>
  );
}
