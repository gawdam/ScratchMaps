import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScratchAudioEngine } from './scratch-sound';
import { setSoundMuted } from './sound-settings';

type Param = {
  value: number;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
};

const createParam = (): Param => ({
  value: 0,
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
});

const created = { filters: [] as { frequency: Param }[], gains: [] as { gain: Param }[], oscillators: 0 };

class FakeAudioContext {
  sampleRate = 100;
  currentTime = 0;
  state = 'running';
  destination = {};
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  createBufferSource = () => ({ buffer: null, loop: false, connect: vi.fn(), start: vi.fn() });
  createBiquadFilter = () => {
    const filter = { type: '', frequency: createParam(), Q: createParam(), connect: vi.fn() };
    created.filters.push(filter);
    return filter;
  };
  createGain = () => {
    const gain = { gain: createParam(), connect: vi.fn() };
    created.gains.push(gain);
    return gain;
  };
  createOscillator = () => {
    created.oscillators += 1;
    return { type: '', frequency: createParam(), connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  };
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => Promise.resolve());
}

const targets = (param: Param) => param.setTargetAtTime.mock.calls.map((call) => Number(call[0]));

describe('ScratchAudioEngine', () => {
  beforeEach(() => {
    setSoundMuted(false);
    vi.useFakeTimers();
    created.filters.length = 0;
    created.gains.length = 0;
    created.oscillators = 0;
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });

  afterEach(() => {
    setSoundMuted(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is silent when audio is unavailable', () => {
    vi.stubGlobal('AudioContext', undefined);
    const engine = new ScratchAudioEngine();
    expect(() => {
      engine.tap();
      engine.updateScratch(1, true);
      engine.stopScratch();
    }).not.toThrow();
  });

  it('is louder and sharper on fresh foil than on cleared canvas', () => {
    const engine = new ScratchAudioEngine();
    engine.updateScratch(2, true);
    engine.updateScratch(2, false);
    const [fresh, cleared] = targets(created.gains[0]!.gain);
    expect(fresh).toBeGreaterThan(cleared!);
    const [freshFreq, clearedFreq] = targets(created.filters[0]!.frequency);
    expect(freshFreq).toBeGreaterThan(clearedFreq!);
  });

  it('raises pitch with speed and with smaller brushes', () => {
    const engine = new ScratchAudioEngine();
    engine.updateScratch(0.5, true, 36);
    engine.updateScratch(3, true, 36);
    engine.updateScratch(3, true, 18);
    const [slow, fast, small] = targets(created.filters[0]!.frequency);
    expect(fast).toBeGreaterThan(slow!);
    expect(small).toBeGreaterThan(fast!);
  });

  it('fades to silence when slow, stopped or idle', () => {
    const engine = new ScratchAudioEngine();
    engine.updateScratch(2, true);
    const gain = created.gains[0]!.gain;
    engine.updateScratch(0.01, true);
    expect(targets(gain).at(-1)).toBe(0.0001);
    engine.updateScratch(2, true);
    expect(targets(gain).at(-1)).toBeGreaterThan(0.001);
    vi.advanceTimersByTime(200);
    expect(targets(gain).at(-1)).toBe(0.0001);
  });

  it('plays a tap on pointer down', () => {
    new ScratchAudioEngine().tap();
    expect(created.oscillators).toBe(1);
  });

  it('immediately mutes active scratch and tap audio and resumes on unmute', () => {
    const engine = new ScratchAudioEngine();
    engine.updateScratch(2, true);
    engine.tap();
    const scrapeGain = created.gains[0]?.gain;
    const output = created.gains[1]?.gain;
    if (!scrapeGain || !output) throw new Error('Missing scratch audio gains.');
    setSoundMuted(true);
    expect(output?.setValueAtTime).toHaveBeenLastCalledWith(0, 0);
    expect(scrapeGain?.setTargetAtTime).toHaveBeenLastCalledWith(0.0001, 0, 0.03);
    const oscillatorCount = created.oscillators;
    engine.tap();
    engine.updateScratch(2, true);
    expect(created.oscillators).toBe(oscillatorCount);
    setSoundMuted(false);
    expect(output?.setValueAtTime).toHaveBeenLastCalledWith(1, 0);
    engine.updateScratch(2, true);
    expect(targets(scrapeGain).at(-1)).toBeGreaterThan(0.001);
    engine.dispose();
  });

  it('does not create an audio context while muted', () => {
    setSoundMuted(true);
    const engine = new ScratchAudioEngine();
    engine.tap();
    engine.updateScratch(2, true);
    expect(created.gains).toHaveLength(0);
    engine.dispose();
  });
});
