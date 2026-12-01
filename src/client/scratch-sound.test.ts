import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScratchSound } from './scratch-sound';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('scratch sound', () => {
  it('loops while scratching, pauses when idle, and resumes on movement', () => {
    vi.useFakeTimers();
    const audio = { loop: false, currentTime: 3, play: vi.fn().mockResolvedValue(undefined), pause: vi.fn() };
    const sound = createScratchSound(audio);
    expect(audio.loop).toBe(true);

    sound.scratch();
    vi.advanceTimersByTime(100);
    sound.scratch();
    expect(audio.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(159);
    expect(audio.pause).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(audio.currentTime).toBe(0);

    sound.scratch();
    expect(audio.play).toHaveBeenCalledTimes(2);
    sound.stop();
    expect(audio.pause).toHaveBeenCalledTimes(2);
    vi.runAllTimers();
    expect(audio.pause).toHaveBeenCalledTimes(2);
  });

  it('reports playback errors once per gesture and allows a later retry', async () => {
    vi.useFakeTimers();
    const error = new Error('Playback blocked');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const audio = { loop: false, currentTime: 0, play: vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined), pause: vi.fn() };
    const sound = createScratchSound(audio);
    sound.scratch();
    await Promise.resolve();
    expect(log).toHaveBeenCalledWith('Unable to play scratch sound:', error);
    sound.scratch();
    expect(audio.play).toHaveBeenCalledTimes(1);
    sound.stop();
    sound.scratch();
    expect(audio.play).toHaveBeenCalledTimes(2);
    sound.stop();
  });
});
