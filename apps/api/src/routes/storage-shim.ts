// A page with an opaque origin has no `localStorage`: reading the property throws. Much code reads
// it without a thought (React Native's AsyncStorage does on the web), so each page of a published
// Storybook gets one that lives in memory, for as long as the page.

/** Replaces a storage only where the browser's own throws. */
const script = `(function () {
  function memoryStorage() {
    var items = new Map();
    return {
      get length() { return items.size; },
      key: function (index) { return Array.from(items.keys())[index] ?? null; },
      getItem: function (key) { return items.get(String(key)) ?? null; },
      setItem: function (key, value) { items.set(String(key), String(value)); },
      removeItem: function (key) { items.delete(String(key)); },
      clear: function () { items.clear(); }
    };
  }
  ['localStorage', 'sessionStorage'].forEach(function (name) {
    try {
      window[name].getItem('targus');
    } catch (error) {
      Object.defineProperty(window, name, { configurable: true, value: memoryStorage() });
    }
  });
})();`;

// The attributes are bounded so that a hostile page cannot make the search slow.
const openingHead = /<head(?:\s[^>]{0,500})?>/i;
const doctype = /<!doctype[^>]{0,500}>/i;

/**
 * `html` with the shim first in its head, before any script of the page. Without a `<head>` tag,
 * which HTML may leave out, it goes after the doctype, which must stay first.
 */
export function withStorageShim(html: string): string {
  const before = openingHead.exec(html) ?? doctype.exec(html);
  const at = before === null ? 0 : before.index + before[0].length;
  return `${html.slice(0, at)}<script>${script}</script>${html.slice(at)}`;
}
