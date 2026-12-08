const storageKey = 'scratchmaps-sound-muted';
const listeners = new Set<() => void>();

const readMuted = (): boolean => {
  try {
    return localStorage.getItem(storageKey) === '1';
  } catch (error) {
    console.warn('Unable to read the sound preference:', error);
    return false;
  }
};

let muted = readMuted();

export const isSoundMuted = (): boolean => muted;

export const subscribeSound = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const notify = () => { for (const listener of listeners) listener(); };

export const setSoundMuted = (value: boolean): boolean => {
  muted = value;
  notify();
  try {
    localStorage.setItem(storageKey, value ? '1' : '0');
    return true;
  } catch (error) {
    console.warn('Unable to save the sound preference:', error);
    return false;
  }
};

window.addEventListener('storage', (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  const next = event.key === null ? false : event.newValue === '1';
  if (muted === next) return;
  muted = next;
  notify();
});
