import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// index.html carries a static copy of the app's first frame so the loading
// message paints before the script chunks arrive. React replaces it on mount,
// so it must match what App.tsx renders or the swap would visibly jump.
const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
const app = readFileSync(resolve(__dirname, '../src/App.tsx'), 'utf8');

describe('index.html first-frame placeholder', () => {
  const root = new DOMParser().parseFromString(html, 'text/html').getElementById('root');

  it('mirrors the live scene layout React renders first', () => {
    expect(root?.querySelector(':scope > main.app-shell > section.app-viewport > section.scene-pane')).not.toBeNull();
    expect(root?.querySelector('main.app-shell > aside.app-controls')).not.toBeNull();
    expect(root?.querySelector('.scene-pane-title')?.textContent).toBe('Radiation Pattern');
    expect(root?.querySelector('.scene-pane-subtitle')?.textContent).toBe('Live view');
    expect(app).toContain('<ScenePane title="Radiation Pattern" subtitle="Live view"');
  });

  it('shows the same loading message as LiveAntennaScene', () => {
    const overlay = root?.querySelector('.loading-overlay[role="status"][aria-live="polite"]');
    expect(overlay?.querySelector('.spinner[aria-hidden="true"]')).not.toBeNull();
    const text = overlay?.textContent?.trim();
    expect(text).toBe('Loading NEC-2 WebAssembly…');
    expect(app).toContain(`<div className="spinner" aria-hidden="true" /> ${text}`);
  });

  it('uses no inline style attributes, which the CSP blocks', () => {
    expect(root?.querySelector('[style]')).toBeNull();
  });
});
