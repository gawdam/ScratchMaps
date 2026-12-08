import { expect, it, vi } from 'vitest';

it('restores a saved sound setting on a newly opened screen', async () => {
  localStorage.setItem('scratchmaps-sound-muted', '1');
  try {
    const settings = await import('./sound-settings');
    expect(settings.isSoundMuted()).toBe(true);
    const listener = vi.fn();
    const unsubscribe = settings.subscribeSound(listener);
    expect(settings.setSoundMuted(false)).toBe(true);
    expect(localStorage.getItem('scratchmaps-sound-muted')).toBe('0');
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  } finally {
    localStorage.removeItem('scratchmaps-sound-muted');
  }
});
