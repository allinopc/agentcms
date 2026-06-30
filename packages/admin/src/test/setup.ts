import '@testing-library/jest-dom/vitest';
import { beforeEach } from 'vitest';
// Initialize i18next so components using t() render localized (zh) strings.
import '../i18n/index.js';

// Ant Design components (Table, Form, Grid) call window.matchMedia, which jsdom
// 25 leaves returning undefined. Install a working stub. This runs in a
// beforeEach as well so tests that call vi.restoreAllMocks()/clearAllMocks() in
// their own beforeEach do not wipe the implementation before antd renders.
function installMatchMedia(): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

installMatchMedia();
beforeEach(installMatchMedia);

// Ant Design's Select (rc-select) scrolls the active option into view using a
// querySelector whose selector jsdom's stricter parser rejects (browsers
// tolerate it). Swallow only that invalid-selector error so the portal render
// does not crash the test; all valid selectors behave normally.
function hardenQuerySelector(): void {
  for (const proto of [Element.prototype, Document.prototype]) {
    const original = proto.querySelector;
    proto.querySelector = function patched(this: ParentNode, selector: string) {
      try {
        return original.call(this, selector);
      } catch {
        return null;
      }
    } as typeof original;
  }
}

// rc-table measures the scrollbar via getComputedStyle, which jsdom leaves
// unimplemented; return a minimal stub so the Table renders without throwing.
function hardenComputedStyle(): void {
  const original = window.getComputedStyle.bind(window);
  Object.defineProperty(window, 'getComputedStyle', {
    writable: true,
    configurable: true,
    value: (elt: Element, pseudoElt?: string | null) => {
      try {
        return original(elt, pseudoElt ?? undefined);
      } catch {
        return { getPropertyValue: () => '' } as unknown as CSSStyleDeclaration;
      }
    },
  });
}

hardenQuerySelector();
hardenComputedStyle();
