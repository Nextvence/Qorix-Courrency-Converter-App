export const defaultSettingsWidget = {
  widgetType: "combined",
  displayMode: "currency_code",
  flagStyle: "2d_flag",
  position: "bottom_left",
  customSelector: "",
  offsetFromEdge: { horizontal: 0, vertical: 0 },
  size: { horizontal: 48, vertical: 48 },
  themeCustomisation: {
    backgroundColor: "#ffffff",
    hoverBackground: "#e7e7e7",
    textColor: "#303030",
    borderColor: "#B8B8B8",
    hoverColor: "#202020",
    borderRadius: 8,
    shadow: "subtle",
  },
  visibility: { enableOnDesktop: true, enableOnMobile: true, showModalOnFirstLoad: false },
};

const positions = [
  "top_left", "top_center", "top_right",
  "middle_left", "middle_right",
  "bottom_left", "bottom_center", "bottom_right",
];
const colorKeys = ["backgroundColor", "hoverBackground", "textColor", "hoverColor", "borderColor"];
const hexColor = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const choice = (value, options, fallback) => options.includes(value) ? value : fallback;

function pixels(value, max, fallback) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  return Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : fallback;
}

export function normalizeWidgetSettings(settings) {
  const defaults = defaultSettingsWidget;
  const theme = settings?.themeCustomisation;
  const offsets = settings?.offsetFromEdge;
  const visibility = settings?.visibility;
  return {
    widgetType: choice(settings?.widgetType, ["combined", "separate"], defaults.widgetType),
    displayMode: choice(settings?.displayMode, ["currency_code", "currency_name"], defaults.displayMode),
    flagStyle: choice(settings?.flagStyle, ["2d_flag", "3d_flag", "no_flag"], defaults.flagStyle),
    position: choice(settings?.position, positions, defaults.position),
    customSelector: typeof settings?.customSelector === "string" ? settings.customSelector.trim() : "",
    offsetFromEdge: {
      horizontal: pixels(offsets?.horizontal, 200, defaults.offsetFromEdge.horizontal),
      vertical: pixels(offsets?.vertical, 200, defaults.offsetFromEdge.vertical),
    },
    size: {
      horizontal: pixels(settings?.size?.horizontal, 200, defaults.size.horizontal),
      vertical: pixels(settings?.size?.vertical, 200, defaults.size.vertical),
    },
    themeCustomisation: {
      ...Object.fromEntries(colorKeys.map((key) => [
        key,
        typeof theme?.[key] === "string" && hexColor.test(theme[key]) ? theme[key] : defaults.themeCustomisation[key],
      ])),
      borderRadius: pixels(theme?.borderRadius, 40, defaults.themeCustomisation.borderRadius),
      shadow: choice(theme?.shadow, ["none", "subtle", "strong"], defaults.themeCustomisation.shadow),
    },
    visibility: {
      enableOnDesktop: visibility?.enableOnDesktop !== false,
      enableOnMobile: visibility?.enableOnMobile !== false,
      showModalOnFirstLoad: visibility?.showModalOnFirstLoad === true,
    },
  };
}
