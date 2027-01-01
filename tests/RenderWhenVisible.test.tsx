import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import { RenderWhenVisible } from '../src/components/UI/RenderWhenVisible';

// jsdom has no layout: give elements positions from a table. An element not in
// the table sits far below the fold.
const positions = new Map<Element, { top: number; height: number }>();
function placeAt(el: Element, top: number, height = 100) {
  positions.set(el, { top, height });
}

let frames: FrameRequestCallback[] = [];
function flushFrames() {
  const pending = frames;
  frames = [];
  for (const cb of pending) cb(0);
}

beforeEach(() => {
  positions.clear();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const { top, height } = positions.get(this) ?? { top: 5000, height: 100 };
    return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  // Queue animation frames; tests run them with flushFrames()
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderInSidebar() {
  // The sidebar is the scroll container, 800 px tall on screen
  const sidebar = document.createElement('div');
  sidebar.style.overflowY = 'auto';
  document.body.appendChild(sidebar);
  placeAt(sidebar, 0, 800);
  const view = render(<RenderWhenVisible placeholderHeight={278}><p>chart</p></RenderWhenVisible>, { container: sidebar });
  return { ...view, placeholder: sidebar.firstElementChild as HTMLElement };
}

describe('RenderWhenVisible', () => {
  it('renders straight away when the section starts near the visible area', () => {
    const sidebar = document.createElement('div');
    sidebar.style.overflowY = 'auto';
    document.body.appendChild(sidebar);
    placeAt(sidebar, 0, 800);
    // Placeholders not in the table sit at 5000 px; this one is placed on render
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      const top = this === sidebar ? 0 : 300;
      const height = this === sidebar ? 800 : 100;
      return { top, bottom: top + height } as DOMRect;
    });
    render(<RenderWhenVisible placeholderHeight={100}><p>chart</p></RenderWhenVisible>, { container: sidebar });
    expect(screen.getByText('chart')).toBeTruthy();
  });

  it('shows a placeholder of the given height until the section scrolls near, then keeps it', () => {
    const { container, placeholder } = renderInSidebar();

    expect(screen.queryByText('chart')).toBeNull();
    expect(placeholder.style.minHeight).toBe('278px');
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');

    // Scrolled a little: still more than 400 px below the bottom edge
    placeAt(placeholder, 1500);
    act(() => { fireEvent.scroll(container); flushFrames(); });
    expect(screen.queryByText('chart')).toBeNull();

    // Within 400 px of the bottom edge
    placeAt(placeholder, 1100);
    act(() => { fireEvent.scroll(container); flushFrames(); });
    expect(screen.getByText('chart')).toBeTruthy();
  });

  it('renders a section that was jumped past in one go', () => {
    const { container, placeholder } = renderInSidebar();
    expect(screen.queryByText('chart')).toBeNull();

    placeAt(placeholder, -2000);
    act(() => { fireEvent.scroll(container); flushFrames(); });
    expect(screen.getByText('chart')).toBeTruthy();
  });

  it('checks again when the window is resized', () => {
    const { container, placeholder } = renderInSidebar();
    expect(screen.queryByText('chart')).toBeNull();

    placeAt(container, 0, 3000); // e.g. rotated to a taller layout
    placeAt(placeholder, 2900);
    act(() => { fireEvent(window, new Event('resize')); flushFrames(); });
    expect(screen.getByText('chart')).toBeTruthy();
  });
});
