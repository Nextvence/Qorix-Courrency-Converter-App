import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { UPLOAD_MIME_TYPES, uploadProblem } from "../../../../utils/dynamic-images/upload-limits.js";
import { thumbnailUrl } from "./thumbnail";

const SEARCH_DELAY_MS = 300;
const ACCEPT = UPLOAD_MIME_TYPES.join(",");

/** The image's pixel size, read in the browser; null when the browser can't open it. */
function readImageSize(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const done = (size) => {
      URL.revokeObjectURL(url);
      resolve(size);
    };
    image.onload = () => done({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => done(null);
    image.src = url;
  });
}

/** Picks an image from Shopify Files, or uploads a new one and picks it. */
export default function ImagePickerModal({ open, heading, onClose, onSelect }) {
  const modal = useRef(null);
  const search = useRef(null);
  const fileInput = useRef(null);
  const listFetcher = useFetcher();
  const uploadFetcher = useFetcher();
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState([]);
  // Why the chosen file can't be uploaded, shown in the dialog next to the upload button.
  const [uploadError, setUploadError] = useState(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // The modal can also close itself (close button, Escape, backdrop).
  useEffect(() => {
    const element = modal.current;
    if (!element) return;
    const handleHide = () => onCloseRef.current();
    element.addEventListener("hide", handleHide);
    return () => element.removeEventListener("hide", handleHide);
  }, []);

  useEffect(() => {
    if (open) modal.current?.showOverlay?.();
    else modal.current?.hideOverlay?.();
    setUploadError(null);
  }, [open]);

  useEffect(() => {
    const element = search.current;
    if (!element) return;
    const handleInput = (event) => setQuery(event.currentTarget.value || "");
    element.addEventListener("input", handleInput);
    return () => element.removeEventListener("input", handleInput);
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      listFetcher.load(`/app/files?search=${encodeURIComponent(query)}`);
    }, query ? SEARCH_DELAY_MS : 0);
    return () => clearTimeout(timer);
    // listFetcher.load is stable for the purpose of this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query]);

  useEffect(() => {
    const data = listFetcher.data;
    if (!data?.ok) return;
    setFiles((previous) => (data.append ? [...previous, ...data.files] : data.files));
  }, [listFetcher.data]);

  useEffect(() => {
    const data = uploadFetcher.data;
    if (uploadFetcher.state !== "idle" || !data) return;
    if (data.ok) onSelect(data.file);
    else setUploadError(data.error);
    // Only react to a finished upload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadFetcher.state, uploadFetcher.data]);

  const handleUpload = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setUploadError(null);
    // Checked before sending, so a file Shopify would refuse never starts a slow upload.
    const size = UPLOAD_MIME_TYPES.includes(file.type) ? await readImageSize(file) : null;
    const problem = uploadProblem({ type: file.type, size: file.size, ...size });
    if (problem) {
      setUploadError(problem);
      return;
    }
    const formData = new FormData();
    formData.append("file", file);
    uploadFetcher.submit(formData, {
      method: "post",
      encType: "multipart/form-data",
      action: "/app/files",
    });
  };

  const isLoading = listFetcher.state !== "idle";
  const isUploading = uploadFetcher.state !== "idle";
  const pageInfo = listFetcher.data?.pageInfo;
  const loadError = listFetcher.data && !listFetcher.data.ok ? listFetcher.data.error : null;

  return (
    <s-modal ref={modal} id="dynamic-image-picker" heading={heading || "Choose image"} size="large">
      <s-stack gap="base">
        <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="end">
          <s-search-field
            ref={search}
            label="Search files"
            labelAccessibilityVisibility="exclusive"
            placeholder="Search by file name"
          />
          <s-button
            icon="upload"
            loading={isUploading || undefined}
            disabled={isUploading || undefined}
            onClick={() => fileInput.current?.click()}
          >
            Upload image
          </s-button>
        </s-grid>
        <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={handleUpload} />
        {uploadError && (
          <s-banner tone="warning" heading="This image can't be uploaded">
            {uploadError}
          </s-banner>
        )}
        {!uploadError && !isUploading && (
          <s-text color="subdued">JPG, PNG, GIF or WebP, up to 20 MB and 20 megapixels.</s-text>
        )}

        {loadError && <s-banner tone="critical">{loadError}</s-banner>}

        {!loadError && !files.length && !isLoading && (
          <s-paragraph color="subdued">
            No images found. Upload one to use it here.
          </s-paragraph>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))", gap: "10px" }}>
          {files.map((file) => (
            <s-clickable
              key={file.id}
              border="base"
              borderRadius="base"
              padding="small-200"
              accessibilityLabel={`Use ${file.filename}`}
              onClick={() => onSelect(file)}
            >
              <s-stack gap="small-200">
                <s-image src={thumbnailUrl(file.url, 240)} alt={file.alt} aspectRatio="1/1" objectFit="contain" loading="lazy" />
                <s-text color="subdued">
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "12px" }}>
                    {file.filename}
                  </span>
                </s-text>
              </s-stack>
            </s-clickable>
          ))}
        </div>

        {isLoading && (
          <s-stack alignItems="center">
            <s-spinner accessibilityLabel="Loading images" />
          </s-stack>
        )}
        {!isLoading && pageInfo?.hasNextPage && (
          <s-stack alignItems="center">
            <s-button
              onClick={() =>
                listFetcher.load(
                  `/app/files?search=${encodeURIComponent(query)}&after=${encodeURIComponent(pageInfo.endCursor)}`,
                )
              }
            >
              Load more
            </s-button>
          </s-stack>
        )}
      </s-stack>
      <s-button slot="secondary-actions" onClick={onClose}>
        Cancel
      </s-button>
    </s-modal>
  );
}
