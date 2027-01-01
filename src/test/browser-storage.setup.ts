import { afterAll } from 'vitest';

/**
 * Vitest 2 exposes the actual JSDOM instance as globalThis.jsdom but aliases
 * window to the Node global. Node 26 already defines localStorage, so Vitest
 * skips installing the DOM accessor; the Node accessor returns undefined
 * without a storage file. Bind both stores to this test's actual DOM.
 */
const dom = (globalThis as typeof globalThis & {
  jsdom?: { window: Pick<Window, 'localStorage' | 'sessionStorage'> };
}).jsdom;

if (dom) {
  const keys = ['localStorage', 'sessionStorage'] as const;
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of keys) {
    Object.defineProperty(globalThis, key, {
      configurable: true, writable: true, value: dom.window[key],
    });
  }
  afterAll(() => {
    keys.forEach((key, i) => {
      const descriptor = previous[i];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  });
}
