const storageKey = 'scratchmaps-tutorial-complete';

export const isTutorialComplete = (): boolean => {
  try {
    return localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
};

export const markTutorialComplete = () => {
  try {
    localStorage.setItem(storageKey, '1');
  } catch {
    // Storage can be unavailable inside the embedded view; the tutorial will simply show again.
  }
};
