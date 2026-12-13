import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { imageKey } from "../app/utils/dynamic-images/image-key.js";
import {
  assertImageOverridesSize,
  isShopifyImageUrl,
  normalizeImageOverrides,
  removeImageSwap,
  setImageSwap,
} from "../app/utils/dynamic-images/image-overrides.js";
import { describeThemeImageKey } from "../app/utils/dynamic-images/theme-image-label.js";
import { extractEmbeddedImages } from "../app/utils/dynamic-images/theme-embedded-images.js";
import { uploadProblem } from "../app/utils/dynamic-images/upload-limits.js";
import { collectCandidates } from "../app/utils/translation-content.js";

const liquid = readFileSync(
  new URL("../extensions/app-embed/blocks/qorix-currency-converter-embed.liquid", import.meta.url),
  "utf8",
);

// The storefront copy of the swap script, with the Liquid map replaced by a test map.
function loadStorefrontSwap(replacements) {
  const block = liquid.match(/\{%- if qorix_image_overrides != blank -%\}\s*<script>([\s\S]*?)<\/script>/);
  assert.ok(block, "the storefront image swap script is in the embed block");
  const source = block[1].replace("{{ qorix_image_overrides | json }}", JSON.stringify(replacements));

  class Element {
    constructor(attributes) {
      this.attributes = { ...attributes };
    }
    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
    matches() {
      return true;
    }
    querySelectorAll() {
      return [];
    }
  }
  const elements = [];
  const context = {
    URL,
    WeakMap,
    Element,
    window: { location: { href: "https://shop.example/ar/products/shirt" } },
    MutationObserver: class {
      observe() {}
    },
    document: {
      documentElement: Object.assign(new Element({}), {
        querySelectorAll: () => elements,
      }),
    },
  };
  return {
    swap(attributes) {
      const element = new Element(attributes);
      elements.splice(0, elements.length, element);
      runInNewContext(source, context);
      return element.attributes;
    },
    imageKey: runInNewContext(
      `${source.match(/const sizeSuffix = [^\n]+/)[0]}\n${source.match(/const imageKey = [\s\S]*?\n {4}\};/)[0]}\nimageKey`,
      { URL },
    ),
  };
}

const KEY_CASES = [
  ["https://cdn.shopify.com/s/files/1/0712/3456/files/Red-Shirt.jpg?v=1712345678", "red-shirt.jpg"],
  ["//shop.example/cdn/shop/files/red-shirt.jpg?v=1712345678&width=600", "red-shirt.jpg"],
  ["/cdn/shop/products/red-shirt_600x.jpg?v=1", "red-shirt.jpg"],
  ["/cdn/shop/products/red-shirt_600x400_crop_center@2x.jpg", "red-shirt.jpg"],
  ["/cdn/shop/files/red-shirt_grande.png", "red-shirt.png"],
  ["shopify://shop_images/red%20shirt.webp", "red shirt.webp"],
  ["/cdn/shop/files/trust_965c85b7-ca37.png", "trust_965c85b7-ca37.png"],
  ["/cdn/shop/files/size_guide.jpg", "size_guide.jpg"],
];

test("admin, storefront and theme URLs for one file share an image key", () => {
  const storefront = loadStorefrontSwap({});
  for (const [url, key] of KEY_CASES) {
    assert.equal(imageKey(url), key, url);
    assert.equal(storefront.imageKey(url), key, `storefront copy: ${url}`);
  }
  assert.equal(imageKey(null), "");
});

test("the storefront swaps a replaced product image and keeps its rendition size", () => {
  const blue = "https://cdn.shopify.com/s/files/1/0712/3456/files/blue-shirt.jpg?v=9";
  const { swap } = loadStorefrontSwap({ "red-shirt.jpg": blue });

  const swapped = swap({
    src: "//shop.example/cdn/shop/files/red-shirt.jpg?v=1&width=600",
    srcset: "//shop.example/cdn/shop/files/red-shirt.jpg?v=1&width=300 300w, //shop.example/cdn/shop/files/red-shirt.jpg?v=1&width=600 600w",
  });
  assert.equal(swapped.src, `${blue}&width=600`);
  assert.equal(swapped.srcset, `${blue}&width=300 300w, ${blue}&width=600 600w`);

  assert.equal(swap({ src: "/cdn/shop/products/red-shirt_400x.jpg" }).src, `${blue}&width=400`);
  // Other images and images from other hosts are left alone.
  assert.equal(swap({ src: "/cdn/shop/files/green-shirt.jpg" }).src, "/cdn/shop/files/green-shirt.jpg");
  assert.equal(swap({ src: "https://images.example/red-shirt.jpg" }).src, "https://images.example/red-shirt.jpg");
});

const red = "https://cdn.shopify.com/s/files/1/1/files/red-shirt.jpg?v=1";
const blueFile = { fileId: "gid://shopify/MediaImage/20", url: "https://cdn.shopify.com/s/files/1/1/files/blue-shirt.jpg?v=2" };
const greenFile = { fileId: "gid://shopify/MediaImage/21", url: "https://cdn.shopify.com/s/files/1/1/files/green-shirt.jpg?v=3" };
const productImage = {
  sourceUrl: red,
  label: "Red shirt",
  productId: "gid://shopify/Product/1",
  mediaId: "gid://shopify/MediaImage/10",
};

test("image replacements rebuild the storefront lookup per language", () => {
  let overrides = setImageSwap(undefined, { ...productImage, locale: "ar", file: blueFile });
  overrides = setImageSwap(overrides, { ...productImage, locale: "pt-PT", file: greenFile });
  // A pasted storefront URL for the same file updates the same entry.
  overrides = setImageSwap(overrides, {
    sourceUrl: "https://shop.example/cdn/shop/files/red-shirt.jpg?v=1&width=600",
    label: "",
    locale: "hi",
    file: blueFile,
  });
  assert.deepEqual(overrides.byLocale, {
    ar: { "red-shirt.jpg": blueFile.url },
    "pt-PT": { "red-shirt.jpg": greenFile.url },
    hi: { "red-shirt.jpg": blueFile.url },
  });
  assert.equal(overrides.items.length, 1);
  assert.equal(overrides.items[0].label, "Red shirt");

  for (const locale of ["ar", "pt-PT", "hi"]) {
    overrides = removeImageSwap(overrides, { sourceKey: "red-shirt.jpg", locale });
  }
  assert.deepEqual(overrides, { byLocale: {}, items: [] });
});

test("only Shopify-hosted images can be replaced, and stored entries are validated", () => {
  assert.equal(isShopifyImageUrl("https://shop.example/cdn/shop/files/banner.webp?v=1"), true);
  assert.equal(isShopifyImageUrl(red), true);
  assert.equal(isShopifyImageUrl("http://shop.example/cdn/shop/files/banner.webp"), false);
  assert.equal(isShopifyImageUrl("https://images.example/banner.webp"), false);
  assert.equal(isShopifyImageUrl("https://shop.example/cdn/shop/files/notes.pdf"), false);

  const normalized = normalizeImageOverrides({
    byLocale: { ar: { "anything.jpg": "https://evil.example/x.jpg" } },
    items: [
      { ...productImage, locales: { ar: { fileId: "gid://shopify/MediaImage/20", url: "https://evil.example/x.jpg" } } },
      { ...productImage, locales: { "<script>": blueFile } },
      { sourceUrl: "https://images.example/red.jpg", locales: { ar: blueFile } },
      "not an item",
    ],
  });
  assert.deepEqual(normalized, { byLocale: {}, items: [] });

  const huge = {
    byLocale: {},
    items: Array.from({ length: 1500 }, (_, index) => ({
      sourceUrl: `https://cdn.shopify.com/s/files/1/1/files/image-${index}.jpg`,
      locales: { ar: blueFile, fr: greenFile },
    })),
  };
  assert.throws(() => assertImageOverridesSize(normalizeImageOverrides(huge)), /too many image replacements/);
});

test("theme image keys get readable names", () => {
  assert.deepEqual(describeThemeImageKey("section.index.json.hero_jVaWmY.image_1:1x44a4qo4pweg"), {
    group: "Home page",
    label: "Hero › Image 1",
  });
  assert.deepEqual(describeThemeImageKey("section.sections/header-group.json.header.logo:1j1xvxpgwrgm6"), {
    group: "Header",
    label: "Header › Logo",
  });
  assert.deepEqual(
    describeThemeImageKey("section.product.grid-1-column.json.main.trust_badge_NyBMd4.trust_badges_image:3fmp6hiau5vi0"),
    { group: "Product page (grid-1-column)", label: "Main › Trust badge › Trust badges image" },
  );
});

test("images inside section HTML are found once each, only when Shopify hosts them", () => {
  const images = extractEmbeddedImages([
    {
      key: "section.page.faqs.json.main.custom-content.content:1deaxtgtktrug",
      type: "HTML",
      value: '<div><img src="https://cdn.shopify.com/s/files/1/0561/files/faq.png?v=1&amp;width=600" alt=""><img src="//cdn.shopify.com/s/files/1/0561/files/faq_400x.png"></div>',
    },
    { key: "section.index.json.custom_html_Ab12Cd.html", type: "MULTI_LINE_TEXT_FIELD", value: '<img class="x" src="/cdn/shop/files/badge.webp">' },
    { key: "section.index.json.hero.text", type: "HTML", value: '<img src="https://images.example/outside.jpg">' },
    { key: "section.index.json.hero.heading", type: "SINGLE_LINE_TEXT_FIELD", value: '<img src="https://cdn.shopify.com/s/files/1/1/files/ignored.jpg">' },
  ], "shop.example");
  assert.deepEqual(images, [
    { url: "https://cdn.shopify.com/s/files/1/0561/files/faq.png?v=1&width=600", group: "Page (faqs)", label: "Main › Custom content › Content" },
    { url: "https://shop.example/cdn/shop/files/badge.webp", group: "Home page", label: "Custom html › Html" },
  ]);
});

test("AI translation never touches theme images", () => {
  const fields = collectCandidates([{
    resourceId: "gid://shopify/OnlineStoreTheme/1",
    translatableContent: [
      { key: "section.index.json.hero.image_1:abc", value: "shopify://shop_images/red.jpg", digest: "d1", type: "FILE_REFERENCE" },
      { key: "section.index.json.hero.heading:abc", value: "Summer sale", digest: "d2", type: "SINGLE_LINE_TEXT_FIELD" },
    ],
    translations: [],
  }]);
  assert.deepEqual(fields.map(({ key }) => key), ["section.index.json.hero.heading:abc"]);
});

test("uploads Shopify would refuse get a clear message before anything is sent", () => {
  const ok = { type: "image/jpeg", size: 2 * 1024 * 1024, width: 2048, height: 2048 };
  assert.equal(uploadProblem(ok), null);
  assert.equal(uploadProblem({ ...ok, width: 4472, height: 4472 }), null);
  assert.match(uploadProblem({ ...ok, type: "image/heic" }), /JPG, PNG, GIF or WebP/);
  assert.match(uploadProblem({ ...ok, size: 24.5 * 1024 * 1024 }), /24\.5 MB.*up to 20 MB/);
  assert.match(uploadProblem({ ...ok, width: 6000, height: 4000 }), /6000 × 4000 pixels \(24 megapixels\).*up to 20 megapixels/);
  assert.match(uploadProblem({ ...ok, width: 5000, height: 40 }), /too long and thin/);
  // The server only knows the type and size; the browser adds the pixel size.
  assert.equal(uploadProblem({ type: "image/png", size: 1000 }), null);
});
