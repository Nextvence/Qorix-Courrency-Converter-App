import assert from "node:assert/strict";
import test from "node:test";
import { fieldLabel, matchesStatus, plainText, resourceTitle, themeGroupDescription, themeGroupId } from "../app/utils/manual-translation-labels.js";
import { hasMarkup, htmlTexts, rebuildHtml } from "../app/utils/html-segments.js";
import { isEditableText } from "../app/utils/translation-content.js";

test("the editor shows text fields and web addresses, not images, links or codes", () => {
  const field = (key, type, value) => ({ key, type, value, digest: "d" });
  assert.equal(isEditableText(field("title", "SINGLE_LINE_TEXT_FIELD", "Red shirt")), true);
  assert.equal(isEditableText(field("body_html", "HTML", "<p>Soft cotton</p>")), true);
  assert.equal(isEditableText(field("handle", "URI", "red-shirt")), true);
  assert.equal(isEditableText(field("handle", "URI", "")), false);
  assert.equal(isEditableText(field("section.index.json.hero.image:abc", "FILE_REFERENCE", "shopify://shop_images/a.jpg")), false);
  assert.equal(isEditableText(field("section.index.json.hero.link:abc", "URL", "/collections/all")), false);
  assert.equal(isEditableText(field("general.accent", "SINGLE_LINE_TEXT_FIELD", "#ff0000")), false);
  assert.equal(isEditableText({ key: "title", type: "SINGLE_LINE_TEXT_FIELD", value: "No digest" }), false);
});

test("theme items are sections described by what and where they are, not by file names", () => {
  const key = "section.product.grid-2-columns.json.image_with_text_n33U47.text:1nfa";
  assert.equal(themeGroupId(key), "product.grid-2-columns.json.image_with_text_n33U47");
  assert.equal(themeGroupDescription(key), "Image with text · Product page");
  assert.equal(fieldLabel(key, { theme: true }), "Text");
  assert.equal(fieldLabel("section.product.grid-mix-columns.json.icon_box_Ab12Cd.iconbox_Xy34Zw.description:1a", { theme: true }), "Iconbox › Description");
  assert.equal(themeGroupDescription("section.sections/header-group.json.announcement.text:abc"), "Announcement · Header");
  assert.equal(themeGroupDescription("section.page.about-us.json.custom-content.f5e88f1f-ff68-4d03-b686-0cb9fe62fab1.title:1abc"), "Custom content · Page");
  assert.equal(fieldLabel("section.page.about-us.json.custom-content.f5e88f1f-ff68-4d03-b686-0cb9fe62fab1.title:1abc", { theme: true }), "Title");
  assert.equal(themeGroupId("shopify.checkout.general.cart"), "Checkout and system text");
  assert.equal(fieldLabel("shopify.checkout.general.cart", { theme: true }), "Checkout › General › Cart");
  assert.equal(fieldLabel("body_html"), "Description");
  assert.equal(fieldLabel("handle"), "Web address");
  assert.equal(plainText("<p>This piece features a cord collar,<br/> button-front closure &amp; two front pockets in durable cotton</p>", 50),
    "This piece features a cord collar, button-front…");
});

test("HTML is translated as sentences and saved back into the original markup", () => {
  const html = '<p>Two front pockets<br/> in organic cotton.</p><p class="note">Read <a href="/pages/care">care tips</a> &amp; more.</p><style>.a{color:red}</style>';
  assert.equal(hasMarkup(html), true);
  assert.equal(hasMarkup("Plain text, no tags"), false);
  assert.deepEqual(htmlTexts(html), ["Two front pockets\nin organic cotton.", "Read", "care tips", "& more."]);
  assert.equal(
    rebuildHtml(html, ["দুটি সামনের পকেট\nজৈব তুলায়।", "পড়ুন", "যত্নের টিপস", "& আরও <b>"]),
    '<p>দুটি সামনের পকেট<br/>জৈব তুলায়।</p><p class="note">পড়ুন <a href="/pages/care">যত্নের টিপস</a> &amp; আরও &lt;b&gt;</p><style>.a{color:red}</style>',
  );
  assert.throws(() => rebuildHtml(html, ["only one"]), /changed since the page loaded/);
});

test("list titles come from the item's own content", () => {
  assert.equal(resourceTitle([{ key: "body_html", value: "<p>x</p>" }, { key: "title", value: "Red shirt" }], "fallback"), "Red shirt");
  assert.equal(resourceTitle([{ key: "body", value: "<p>Refund   policy</p> text" }], "fallback"), "Refund policy text");
  assert.equal(resourceTitle([], "Product 1"), "Product 1");
});

test("the list's status filter keeps items with that kind of missing translation", () => {
  const counts = { pending: 3, untranslated: 3, outdated: 0 };
  assert.equal(matchesStatus(counts, "all"), true);
  assert.equal(matchesStatus(counts, "untranslated"), true);
  assert.equal(matchesStatus(counts, "outdated"), false);
  assert.equal(matchesStatus({ pending: 1, untranslated: 0, outdated: 1 }, "outdated"), true);
  assert.equal(matchesStatus({ pending: 0, untranslated: 0, outdated: 0 }, "all"), false);
});

test("theme text is split into the Content menu's theme areas by key", async () => {
  const { themeArea, CONTENT_TYPES, isContentType } = await import("../app/utils/manual-translation-content.js");
  assert.equal(themeArea("section.sections/footer-group.json.footer_m9NzUG.email_signup_crihX7.label:r7nsgb9ylyzk"), "THEME_HEADER_FOOTER");
  assert.equal(themeArea("section.sections/header-group.json.header_announcements_9jGBFp.announcement_BxgCk9.text:pmx"), "THEME_HEADER_FOOTER");
  assert.equal(themeArea("section.sections/overlay-group.json.cart_drawer.heading:1a"), "THEME_POPUPS");
  assert.equal(themeArea("section.index.json.hero_jVaWmY.button_H9gpTf.label:22sy"), "THEME_TEXT");
  assert.equal(themeArea("section.page.contact.json.main.text:2a"), "THEME_TEXT");
  assert.equal(themeArea("section.index.json.custom_liquid_Ab12.title:3b"), "THEME_CODE");
  assert.equal(themeArea("products.product.add_to_cart"), "THEME_CODE");
  assert.equal(themeArea("shopify.checkout.general.cart"), "THEME_SYSTEM");
  assert.equal(themeArea("actions.add_to_cart"), "THEME_SYSTEM");
  assert.equal(themeGroupDescription("products.product.add_to_cart"), "Custom Liquid & theme code");
  assert.equal(new Set(CONTENT_TYPES.map(({ value }) => value)).size, CONTENT_TYPES.length);
  assert.equal(isContentType("EMAIL_TEMPLATE"), true);
  assert.equal(isContentType("CUSTOMER"), false);
});
