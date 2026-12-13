import { useEffect, useRef, useState } from "react";
import * as Flags from "country-flag-icons/react/3x2";
import CustomSection from "../../../essentials/CustomSection";
import isoCurrencies from "../../../../assets/data/iso_currency.json";
import { LANGUAGE_FLAGS } from "../../../../utils/language-flags";
import { normalizeWidgetSettings } from "../../../../utils/widget-settings";
import storefrontStyle from "virtual:qorix-storefront-style";
import Position from "./components/Position";
import OffsetFromEdge from "./components/OffsetFromEdge";
import ThemeCustomisation from "./components/ThemeCustomisation";
import DisplayMode from "./components/DisplayMode";
import FlagStyle from "./components/FlagStyle";
import Visibility from "./components/Visibility";

const deviceFrames = {
  desktop: {
    width: 1920,
    height: 1080,
    zoom: 0.55,
    screen: { top: "3%", left: "2.7%", width: "94.7%", height: "56%" },
  },
  mobile: {
    width: 390,
    height: 844,
    zoom: 0.7,
    screen: {
      top: "2.25%",
      left: "4.7%",
      width: "90%",
      height: "94.5%",
      borderRadius: 22,
    },
  },
};

const shadows = {
  none: "none",
  subtle: "0 2px 8px rgba(0, 0, 0, 0.15)",
  strong: "0 4px 16px rgba(0, 0, 0, 0.25)",
};

function PreviewFlag({ flag, style, combined }) {
  const Flag = Flags[flag?.toUpperCase()];
  if (style === "no_flag" || !flag) return null;
  const size = combined ? { width: 16, height: 11 } : { width: 24, height: 16 };
  if (style === "3d_flag") {
    return (
      <img
        src={`https://flags.sifatahmed.info/${flag}/flag.gif`}
        alt=""
        {...size}
      />
    );
  }
  return Flag ? (
    <Flag aria-hidden="true" style={{ ...size, flex: "none" }} />
  ) : null;
}

function Chevron() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      style={{ color: "inherit" }}
    >
      <path
        d="M4 6l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function getLocaleName(locale) {
  if (!locale?.locale) return "English";
  try {
    const name = new Intl.DisplayNames([locale.locale], {
      type: "language",
    }).of(locale.locale);
    return name.charAt(0).toLocaleUpperCase(locale.locale) + name.slice(1);
  } catch {
    return locale.name;
  }
}

export default function WidgetPreview({ data, handleChange }) {
  const [device, setDevice] = useState("desktop");
  const [screenSize, setScreenSize] = useState({ width: 0, height: 0 });
  const screenRef = useRef(null);
  const frame = deviceFrames[device];
  const widget = normalizeWidgetSettings(data.widgetSettings);
  const { themeCustomisation: theme, offsetFromEdge: offset, size } = widget;
  const appBehavior = data.generalSettings?.appBehavior;
  const currency =
    isoCurrencies[data.storeDefaultCurrency] || isoCurrencies.usd;
  const languageCode = data.previewLocale?.locale || "en";
  const language = getLocaleName(data.previewLocale);
  const languageFlag =
    LANGUAGE_FLAGS[languageCode] ?? LANGUAGE_FLAGS[languageCode.split("-")[0]];
  const currencyLabel =
    widget.displayMode === "currency_name"
      ? currency.name
      : currency.currencyCode;
  const languageLabel =
    widget.displayMode === "currency_name"
      ? language
      : languageCode.toUpperCase();
  const showCurrency = appBehavior?.enableCurrency !== false;
  const showLanguage =
    appBehavior?.enableLanguage !== false && data.hasPublishedLanguages;
  const combined = showCurrency && showLanguage;
  const visible =
    device === "desktop"
      ? widget.visibility.enableOnDesktop
      : widget.visibility.enableOnMobile;

  useEffect(() => {
    const screen = screenRef.current;
    const measure = () =>
      setScreenSize({ width: screen.clientWidth, height: screen.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(screen);
    measure();
    return () => observer.disconnect();
  }, [device]);

  const previewStyle = {
    position: "absolute",
    "--horizontal": `${(offset.horizontal * screenSize.width) / frame.width}px`,
    "--vertical": `${(offset.vertical * screenSize.height) / frame.height}px`,
    "--w-size-scale": size.vertical / 48,
    "--w-bg": theme.backgroundColor,
    "--w-bg-hover": theme.hoverBackground,
    "--w-text-color": theme.textColor,
    "--w-hover-color": theme.hoverColor,
    "--w-border-color": theme.borderColor,
    "--w-border-radius": `${theme.borderRadius}px`,
    "--w-shadow": shadows[theme.shadow],
  };

  return (
    <s-query-container>
      <s-grid
        gridTemplateColumns="@container (inline-size > 675px) 6fr 1fr 9fr, 1fr"
        gap="@container (inline-size < 675px) small"
      >
        <s-grid-item>
          <CustomSection>
            <s-stack gap="base">
              <DisplayMode data={data} handleChange={handleChange} />
              <s-divider />
              <FlagStyle data={data} handleChange={handleChange} />
              <s-divider />
              <Position data={data} handleChange={handleChange} />
              <s-divider />
              <OffsetFromEdge data={data} handleChange={handleChange} />
              <s-divider />
              <ThemeCustomisation data={data} handleChange={handleChange} />
              <s-divider />
              <Visibility data={data} handleChange={handleChange} />
            </s-stack>
          </CustomSection>
        </s-grid-item>
        <s-grid-item />
        <s-grid-item>
          <div style={{ position: "sticky", top: "40px" }}>
            <CustomSection>
              <s-grid gridTemplateColumns="auto 1fr" alignItems="center">
                <s-text>Preview</s-text>
                <s-stack alignItems="end">
                  <s-button-group gap="none">
                    {Object.keys(deviceFrames).map((name) => (
                      <s-button
                        key={name}
                        slot="secondary-actions"
                        icon={name}
                        onClick={() => setDevice(name)}
                      >
                        <span
                          style={{ fontWeight: device === name ? 600 : 400 }}
                        >
                          {name === "desktop" ? "Desktop" : "Mobile"}
                        </span>
                      </s-button>
                    ))}
                  </s-button-group>
                </s-stack>
              </s-grid>
              <s-stack paddingBlock="large">
                <style>{storefrontStyle}</style>
                <div
                  style={{
                    width: "100%",
                    position: "relative",
                    maxWidth: device === "mobile" ? 250 : undefined,
                    margin: "0 auto",
                  }}
                >
                  <img
                    src={`/${device}.png`}
                    alt=""
                    style={{ display: "block", width: "100%" }}
                  />
                  <div
                    key={device}
                    ref={screenRef}
                    style={{
                      position: "absolute",
                      overflow: "hidden",
                      ...frame.screen,
                    }}
                  >
                    <img
                      src={`/${device}-preview.jpg`}
                      alt=""
                      style={{ display: "block", width: "100%" }}
                    />
                    {visible && (showCurrency || showLanguage) && (
                      <div
                        data-currency-converter-root=""
                        data-qorix-dark-mode={
                          data.designBehavior?.darkModeSupport ? "" : undefined
                        }
                        className={`floating-widget ${widget.position}`}
                        style={previewStyle}
                      >
                        {combined ? (
                          <div
                            data-qorix-combined=""
                            style={{ zoom: frame.zoom }}
                          >
                            <div className="qorix-combined-trigger">
                              <span className="qorix-combined-summary">
                                <PreviewFlag
                                  flag={languageFlag}
                                  style={widget.flagStyle}
                                  combined
                                />
                                <span lang={languageCode}>{language}</span>
                              </span>
                              <span data-combined-currency="">
                                {currencyLabel}
                              </span>
                              <Chevron />
                            </div>
                          </div>
                        ) : (
                          <div
                            data-currency-converter-widget=""
                            style={{ zoom: frame.zoom }}
                          >
                            <div className="currency-widget__button">
                              <span className="currency-widget__button-content">
                                <PreviewFlag
                                  flag={
                                    showCurrency
                                      ? currency.stateCode
                                      : languageFlag
                                  }
                                  style={widget.flagStyle}
                                />
                                {showCurrency ? currencyLabel : languageLabel}
                              </span>
                              <Chevron />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </s-stack>
            </CustomSection>
          </div>
        </s-grid-item>
      </s-grid>
    </s-query-container>
  );
}
