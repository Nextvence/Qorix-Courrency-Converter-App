import assert from "node:assert/strict";
import test from "node:test";
import { defaultSettingsWidget, normalizeWidgetSettings } from "../app/utils/widget-settings.js";

test("widget settings preserve saved choices and fill fields missing from older settings", () => {
  const settings = normalizeWidgetSettings({
    position: "bottom_right",
    displayMode: "currency_name",
    flagStyle: "no_flag",
    customSelector: "  .theme-header  ",
    offsetFromEdge: { horizontal: 0, vertical: "16" },
    themeCustomisation: { borderRadius: 0, backgroundColor: "#AABBCC", shadow: "none" },
    visibility: { enableOnMobile: false },
  });
  assert.equal(settings.position, "bottom_right");
  assert.equal(settings.displayMode, "currency_name");
  assert.equal(settings.flagStyle, "no_flag");
  assert.equal(settings.customSelector, ".theme-header");
  assert.deepEqual(settings.offsetFromEdge, { horizontal: 0, vertical: 16 });
  assert.deepEqual(settings.themeCustomisation, {
    ...defaultSettingsWidget.themeCustomisation,
    borderRadius: 0, backgroundColor: "#AABBCC", shadow: "none",
  });
  assert.deepEqual(settings.visibility, { enableOnDesktop: true, enableOnMobile: false, showModalOnFirstLoad: false });
  assert.deepEqual(normalizeWidgetSettings(JSON.parse(JSON.stringify(settings))), settings);
});

test("widget appearance accepts bounded offsets and valid CSS colors", () => {
  const settings = normalizeWidgetSettings({
    position: "unknown",
    offsetFromEdge: { horizontal: -15, vertical: 999 },
    themeCustomisation: { backgroundColor: "#fff; color:red", borderRadius: 500 },
  });
  assert.equal(settings.position, defaultSettingsWidget.position);
  assert.equal(settings.themeCustomisation.backgroundColor, defaultSettingsWidget.themeCustomisation.backgroundColor);
  assert.equal(settings.themeCustomisation.borderRadius, 40);
  assert.deepEqual(settings.offsetFromEdge, { horizontal: 0, vertical: 200 });
});
