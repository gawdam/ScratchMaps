import { afterEach, describe, expect, it, vi } from 'vitest';

let requestExpandedModeMock: ReturnType<typeof vi.fn>;
let navigateToMock: ReturnType<typeof vi.fn>;
let showToastMock: ReturnType<typeof vi.fn>;
const globalQuery = vi.hoisted(() => vi.fn());
const latestDailyQuery = vi.hoisted(() => vi.fn());
vi.mock('./trpc', () => ({ trpc: { globalLeaderboard: { query: globalQuery }, daily: { latest: { query: latestDailyQuery } } } }));

vi.mock('@devvit/web/client', () => {
  requestExpandedModeMock = vi.fn();
  navigateToMock = vi.fn();
  showToastMock = vi.fn();

  return {
    // used in the footer
    navigateTo: navigateToMock,
    showToast: showToastMock,
    // used in the greeting
    context: {
      username: 'test-user',
    },
    requestExpandedMode: requestExpandedModeMock,
  };
});

afterEach(() => {
  requestExpandedModeMock?.mockReset();
  navigateToMock?.mockReset();
  showToastMock?.mockReset();
  latestDailyQuery.mockReset();
});

describe('Splash', () => {
  it('launches the chosen mode and navigates to the latest daily post', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    latestDailyQuery.mockResolvedValue({ postId: 't3_daily' });

    // `src/splash.tsx` renders immediately on import (createRoot(...).render(...))
    await import('./splash');

    // Let React commit the initial render.
    await new Promise((r) => setTimeout(r, 0));

    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.splash-start button'));
    const [daily, free, tutorial] = buttons;
    expect(buttons).toHaveLength(3);
    expect(free?.textContent).toContain('Play Free Wander!');
    expect(daily?.textContent).toContain('Play Daily Game!');
    expect(tutorial?.textContent).toContain('Play Tutorial');
    expect(free).toBeDefined();
    expect(daily?.disabled).toBe(false);
    expect(tutorial).toBeDefined();
    await vi.waitFor(() => expect(daily?.querySelector('.Sticker_buddyCast svg')).not.toBeNull());
    expect(free?.querySelector('.Sticker_buddyCast')).toBeNull();
    free?.click();
    expect(requestExpandedModeMock).toHaveBeenCalledWith(expect.any(MouseEvent), 'game');
    daily?.click();
    expect(requestExpandedModeMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('https://www.reddit.com/comments/daily'));
    tutorial?.click();
    expect(requestExpandedModeMock).toHaveBeenLastCalledWith(expect.any(MouseEvent), 'tutorial');

    expect(buttons.some((b) => /docs|devvit|discord/i.test(b.textContent ?? ''))).toBe(false);
    expect(document.querySelector('.sound-toggle')?.getAttribute('aria-label')).toBe('Mute sounds');
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('reports an unavailable daily post or lookup failure and allows retrying', async () => {
    const daily = document.querySelector<HTMLButtonElement>('.splash-daily-button');
    latestDailyQuery.mockResolvedValueOnce({ postId: null });
    daily?.click();
    await vi.waitFor(() => expect(showToastMock).toHaveBeenCalledWith('No daily game has been posted yet.'));
    await vi.waitFor(() => expect(daily?.getAttribute('aria-busy')).toBeNull());
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      latestDailyQuery.mockRejectedValueOnce(new Error('Unavailable'));
      daily?.click();
      await vi.waitFor(() => expect(showToastMock).toHaveBeenCalledWith('Could not open the daily game. Please try again.'));
      await vi.waitFor(() => expect(daily?.getAttribute('aria-busy')).toBeNull());
      latestDailyQuery.mockResolvedValueOnce({ postId: 't3_newer' });
      daily?.click();
      await vi.waitFor(() => expect(navigateToMock).toHaveBeenCalledWith('https://www.reddit.com/comments/newer'));
      expect(latestDailyQuery).toHaveBeenCalledTimes(3);
    } finally {
      log.mockRestore();
    }
  });

  it('opens and closes the global daily leaderboard', async () => {
    globalQuery.mockResolvedValue({
      top: [{ rank: 1, username: 'test-user', score: 12345, games: 3, isOwn: true }],
      own: { rank: 1, username: 'test-user', score: 12345, games: 3, isOwn: true },
    });
    const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    } });
    try {
      document.querySelector<HTMLButtonElement>('[aria-label="Open global leaderboard"]')?.click();
      await vi.waitFor(() => expect(document.querySelector('.global-leaderboard-dialog')).not.toBeNull());
      await vi.waitFor(() => expect(document.querySelector('.global-leaderboard tbody')?.textContent).toContain('12,345'));
      expect([...document.querySelectorAll('.global-leaderboard th')].map((cell) => cell.textContent)).toEqual(['Rank', 'Player', 'Score', 'Games']);
      expect([...document.querySelectorAll('.global-leaderboard td')].map((cell) => cell.textContent)).toEqual(['#1', 'u/test-user', '12,345', '3']);
      document.querySelector<HTMLButtonElement>('[aria-label="Close leaderboard"]')?.click();
      await vi.waitFor(() => expect(document.querySelector('.global-leaderboard-dialog')).toBeNull());
      globalQuery.mockResolvedValue({ top: [], own: null });
      document.querySelector<HTMLButtonElement>('[aria-label="Open global leaderboard"]')?.click();
      await vi.waitFor(() => expect(document.querySelector('.global-leaderboard')?.textContent).toContain('No daily games recorded yet.'));
      document.querySelector<HTMLDialogElement>('.global-leaderboard-dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
      await vi.waitFor(() => expect(document.querySelector('.global-leaderboard-dialog')).toBeNull());
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        globalQuery.mockRejectedValue(new Error('Unavailable'));
        document.querySelector<HTMLButtonElement>('[aria-label="Open global leaderboard"]')?.click();
        await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('Could not load the leaderboard'));
        document.querySelector<HTMLButtonElement>('[aria-label="Close leaderboard"]')?.click();
        await vi.waitFor(() => expect(document.querySelector('.global-leaderboard-dialog')).toBeNull());
      } finally {
        log.mockRestore();
      }
    } finally {
      if (original) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', original);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    }
  });
});
