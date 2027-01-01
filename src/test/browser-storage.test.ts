// @vitest-environment jsdom
import { expect, it } from 'vitest';

it('uses the browser origin storage for preferences, never Node Web Storage', () => {
  const dom = (globalThis as typeof globalThis & {
    jsdom: { window: Pick<Window, 'localStorage' | 'sessionStorage'> };
  }).jsdom;
  const key = 'resonance.test.browser-storage';
  expect(localStorage).toBe(dom.window.localStorage);
  expect(sessionStorage).toBe(dom.window.sessionStorage);
  try {
    localStorage.setItem(key, 'browser');
    expect(dom.window.localStorage.getItem(key)).toBe('browser');
    sessionStorage.setItem(key, 'session');
    expect(dom.window.sessionStorage.getItem(key)).toBe('session');
    expect(dom.window.localStorage.getItem(key)).toBe('browser');
  } finally {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
});
