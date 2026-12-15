// Binds the Zustand theme state to a data-theme attribute on <html> so CSS
// variables kick in. Also restores theme from localStorage on first load.

import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAntennaStore } from '../store/antennaStore';

const STORAGE_KEY = 'gv.theme';

export function useTheme(): void {
  // ⚡ Bolt: Group multiple store selections into a single useShallow block
  const { theme, setTheme } = useAntennaStore(useShallow((s) => ({
    theme: s.theme,
    setTheme: s.setTheme,
  })));

  // Switch <html data-theme> as soon as the store changes, before React
  // re-renders: the SWR and polar charts read the theme's CSS variables
  // while they render, ahead of the effect below. Left to that effect, a
  // theme toggle drew the charts in the previous theme's colours. Declared
  // first so it is subscribed before the restore below can change the theme.
  useEffect(() => useAntennaStore.subscribe((s, prev) => {
    if (s.theme !== prev.theme) document.documentElement.dataset.theme = s.theme;
  }), []);

  // Restore on mount.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === 'dark' || stored === 'light') {
        setTheme(stored);
      }
    } catch {
      // Ignore localStorage access errors (e.g. strict privacy settings)
    }
  }, [setTheme]);

  // Apply + persist.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // Keep the mobile browser's toolbar colour in step with the app theme;
    // index.html only declares the dark one.
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (bg) {
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
    }
    try {
      if (theme === 'dark' || theme === 'light') {
        window.localStorage.setItem(STORAGE_KEY, theme);
      }
    } catch {
      // Ignore localStorage access errors
    }
  }, [theme]);
}
