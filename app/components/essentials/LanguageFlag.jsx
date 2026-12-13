import * as Flags from "country-flag-icons/react/3x2";

const VIEW_BOX_OVERRIDES = {
  BQ_SE: "0 0 900 600",
  ES_CT: "0 0 810 540",
};

export default function LanguageFlag({ flag }) {
  const Flag = flag ? Flags[flag] : null;
  const viewBox = VIEW_BOX_OVERRIDES[flag];

  return (
    <span
      aria-hidden="true"
      style={{
        width: "20px",
        height: "16px",
        flexShrink: 0,
        display: "grid",
        placeItems: "center",
      }}
    >
      {Flag ? (
        <Flag
          width="20"
          height="14"
          style={{ display: "block" }}
          {...(viewBox ? { viewBox } : {})}
        />
      ) : (
        <s-icon type="globe" size="small" color="subdued" />
      )}
    </span>
  );
}
