import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock('./trpc', () => ({ trpc: { shareScore: { mutate: post } } }));
vi.mock('@devvit/web/client', () => ({ showToast: toast }));

import { showShareScore } from './share-score';

const score = { distanceKm: 20, final: 7500, base: 5000, hintCost: 0, multiplier: 1.5, timeTaken: 30 };
const showModalDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true, value() { this.open = false; this.dispatchEvent(new Event('close')); },
  });
});
afterAll(() => {
  if (showModalDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showModalDescriptor);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});
beforeEach(() => { post.mockReset(); toast.mockReset(); });

describe('sharing a score', () => {
  it('posts the user message and checked fields once, then confirms success', async () => {
    let finish = () => {};
    post.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const parent = document.createElement('div');
    document.body.append(parent);
    try {
      showShareScore(parent, score, true);
      const dialog = parent.querySelector<HTMLDialogElement>('dialog');
      const form = dialog?.querySelector<HTMLFormElement>('form');
      const message = dialog?.querySelector<HTMLTextAreaElement>('textarea');
      if (!dialog || !form || !message) throw new Error('Missing comment form.');
      expect(dialog.open).toBe(true);
      expect(dialog.querySelector('h2')?.textContent).toBe('Comment on this post');
      expect(message.placeholder).toBe('What clues did you use?');
      expect(message.getAttribute('aria-label')).toBe('What clues did you use?');
      expect(dialog.querySelector('label[for="share-score-message"]')).toBeNull();
      expect([...dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map((input) => input.checked))
        .toEqual([true, true, true]);
      message.value = '  Mountains and rivers  ';
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect(post).toHaveBeenCalledOnce();
      expect(post).toHaveBeenCalledWith({
        message: 'Mountains and rivers', shareScore: true, shareMultiplier: true, shareTime: true,
        result: { mode: 'daily' },
      });
      expect(dialog.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(true);
      finish();
      await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('Comment posted.'));
      expect(parent.querySelector('dialog')).toBeNull();
    } finally {
      parent.remove();
    }
  });

  it('sends only selected options for regular games and prevents blank comments', async () => {
    post.mockResolvedValue(undefined);
    const parent = document.createElement('div');
    document.body.append(parent);
    try {
      showShareScore(parent, score, false);
      const form = parent.querySelector<HTMLFormElement>('form');
      const message = parent.querySelector<HTMLTextAreaElement>('textarea');
      const scoreChoice = parent.querySelector<HTMLInputElement>('[name="shareScore"]');
      const timeChoice = parent.querySelector<HTMLInputElement>('[name="shareTime"]');
      if (!form || !message || !scoreChoice || !timeChoice) throw new Error('Missing comment fields.');
      message.value = '   ';
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect(parent.querySelector('[role="alert"]')?.textContent).toBe('Please write a comment before posting.');
      expect(post).not.toHaveBeenCalled();
      message.value = 'Coastline';
      scoreChoice.checked = false;
      timeChoice.checked = false;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect(post).toHaveBeenCalledWith({
        message: 'Coastline', shareScore: false, shareMultiplier: true, shareTime: false,
        result: { mode: 'regular', score: 7500, multiplier: 1.5, timeTaken: 30 },
      });
      await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    } finally {
      parent.remove();
    }
  });

  it('keeps the form open with an error when posting fails', async () => {
    post.mockRejectedValue(new Error('Unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const parent = document.createElement('div');
    document.body.append(parent);
    try {
      showShareScore(parent, score, true);
      const form = parent.querySelector<HTMLFormElement>('form');
      const message = parent.querySelector<HTMLTextAreaElement>('textarea');
      if (!form || !message) throw new Error('Missing comment fields.');
      message.value = 'Clues';
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(parent.querySelector('[role="alert"]')?.textContent)
        .toBe('Could not post your comment. Please try again.'));
      expect(parent.querySelector<HTMLDialogElement>('dialog')?.open).toBe(true);
      expect(parent.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(false);
      expect(toast).not.toHaveBeenCalled();
      parent.querySelector<HTMLButtonElement>('.share-score-cancel')?.click();
      expect(parent.querySelector('dialog')).toBeNull();
    } finally {
      log.mockRestore();
      parent.remove();
    }
  });
});
