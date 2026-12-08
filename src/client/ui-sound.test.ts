import { afterEach, expect, it, vi } from 'vitest';
import { setSoundMuted } from './sound-settings';
import { installButtonClickSounds, playChime, playClick, playLineDraw, playStamp } from './ui-sound';

const created = { gains: [] as { gain: { setValueAtTime: ReturnType<typeof vi.fn> } }[], oscillators: 0 };
class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  createGain = () => {
    const gain = {
      value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
    const node = { gain, connect: vi.fn() };
    created.gains.push(node);
    return node;
  };
  createOscillator = () => {
    created.oscillators += 1;
    return {
      type: '', frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(), start: vi.fn(), stop: vi.fn(),
    };
  };
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  createBufferSource = () => ({ buffer: null, connect: vi.fn(), start: vi.fn() });
  createBiquadFilter = () => ({ type: '', frequency: { value: 0 }, Q: { value: 0 }, connect: vi.fn() });
  resume = vi.fn(() => Promise.resolve());
}

afterEach(() => { setSoundMuted(false); vi.unstubAllGlobals(); });

it('mutes existing UI audio, suppresses new sounds and restores sound when enabled', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  setSoundMuted(false);
  playClick();
  const output = created.gains[0]?.gain;
  expect(output).toBeDefined();
  expect(created.oscillators).toBe(1);
  setSoundMuted(true);
  expect(output?.setValueAtTime).toHaveBeenLastCalledWith(0, 0);
  playClick();
  playStamp();
  playLineDraw(0.2);
  playChime();
  expect(created.oscillators).toBe(1);
  setSoundMuted(false);
  expect(output?.setValueAtTime).toHaveBeenLastCalledWith(1, 0);
  playClick();
  expect(created.oscillators).toBe(2);
  installButtonClickSounds();
  const button = document.createElement('button');
  button.setAttribute('data-sound-toggle', '');
  document.body.append(button);
  try {
    button.click();
    expect(created.oscillators).toBe(2);
    button.removeAttribute('data-sound-toggle');
    button.click();
    expect(created.oscillators).toBe(3);
  } finally {
    button.remove();
  }
});
