import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../extensions/app-embed/assets/qorix-combined-switcher.js', import.meta.url), 'utf8');

function loadSwitcher(href, storage = new Map()) {
  const location = new URL(href);
  const window = {
    location,
    history: { replaceState: (_state, _title, url) => { location.href = url; } },
  };
  const sessionStorage = storage && {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  runInNewContext(script, { window, URL, sessionStorage });
  return { location, switcher: window.QorixCombinedSwitcher };
}

test('the combined selection carries currency across a locale change and cleans the return URL', () => {
  const storage = new Map();
  const { switcher } = loadSwitcher('https://shop.example/products/shirt', storage);
  const returnTo = { value: '/products/shirt?variant=42#photos' };

  switcher.carryCurrency({ querySelector: () => returnTo }, 'BDT', 'bn');
  assert.equal(returnTo.value, '/products/shirt?variant=42&qorix_currency=BDT#photos');

  const destination = loadSwitcher(`https://shop.example/bn${returnTo.value}`, storage);
  assert.equal(destination.switcher.consumeCurrency('bn'), 'BDT');
  assert.equal(destination.location.href, 'https://shop.example/bn/products/shirt?variant=42#photos');
  assert.equal(destination.switcher.consumeCurrency('bn'), null);
});

test('the form can carry a selection without shared storage and leaves external return paths alone', () => {
  const { switcher } = loadSwitcher('https://shop.example/products/shirt', null);
  const returnTo = { value: 'https://external.example/products/shirt' };
  switcher.carryCurrency({ querySelector: () => returnTo }, 'EUR', 'fr');
  assert.equal(returnTo.value, 'https://external.example/products/shirt');

  returnTo.value = '/products/shirt';
  switcher.carryCurrency({ querySelector: () => returnTo }, 'EUR', 'fr');
  const destination = loadSwitcher(`https://shop.example/fr${returnTo.value}`, null);
  assert.equal(destination.switcher.consumeCurrency('fr'), 'EUR');
  assert.equal(destination.location.search, '');
  assert.equal(loadSwitcher('https://shop.example/?qorix_currency=invalid', null).switcher.consumeCurrency('fr'), null);
});
