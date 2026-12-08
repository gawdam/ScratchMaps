import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@devvit/web/client', () => ({ showToast: toast }));

import { SoundToggle } from './sound-toggle';
import { isSoundMuted, setSoundMuted } from './sound-settings';

afterEach(() => {
  setSoundMuted(false);
  localStorage.removeItem('scratchmaps-sound-muted');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps multiple controls in sync and responds to another screen changing the preference', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setSoundMuted(false);
  const parent = document.createElement('div');
  document.body.append(parent);
  const root = createRoot(parent);
  try {
    await act(async () => { root.render(<><SoundToggle /><SoundToggle /></>); });
    const buttons = parent.querySelectorAll<HTMLButtonElement>('.sound-toggle');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('false');
    await act(async () => { buttons[0]?.click(); });
    expect(isSoundMuted()).toBe(true);
    expect(localStorage.getItem('scratchmaps-sound-muted')).toBe('1');
    expect([...buttons].map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    expect(buttons[0]?.title).toBe('Turn sounds on');
    expect(buttons[0]?.querySelector('.sketch-icon-volume-x')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'scratchmaps-sound-muted', newValue: '0' }));
    });
    expect(isSoundMuted()).toBe(false);
    expect([...buttons].map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(buttons[1]?.querySelector('.sketch-icon-volume-2')).not.toBeNull();
  } finally {
    await act(async () => { root.unmount(); });
    parent.remove();
  }
});

it('keeps the toggle working and notifies the user if storage is unavailable', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setSoundMuted(false);
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Unavailable'); });
  const parent = document.createElement('div');
  document.body.append(parent);
  const root = createRoot(parent);
  try {
    await act(async () => { root.render(<SoundToggle />); });
    await act(async () => { parent.querySelector<HTMLButtonElement>('button')?.click(); });
    expect(isSoundMuted()).toBe(true);
    expect(parent.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
    expect(toast).toHaveBeenCalledWith('Sound preference could not be saved for other screens.');
  } finally {
    await act(async () => { root.unmount(); });
    parent.remove();
    storage.mockRestore();
    log.mockRestore();
  }
});
