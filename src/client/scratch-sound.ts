type ScratchAudio = Pick<HTMLAudioElement, 'play' | 'pause' | 'currentTime' | 'loop'>;

export const createScratchSound = (audio: ScratchAudio) => {
  audio.loop = true;
  let playing = false;
  let failed = false;
  let playbackId = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pause = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!playing) return;
    playing = false;
    playbackId += 1;
    audio.pause();
    audio.currentTime = 0;
  };

  return {
    scratch: () => {
      if (failed) return;
      if (!playing) {
        playing = true;
        const currentPlayback = ++playbackId;
        void audio.play().catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          if (currentPlayback === playbackId) {
            failed = true;
            pause();
          }
          console.error('Unable to play scratch sound:', error);
        });
      }
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(pause, 160);
    },
    stop: () => {
      pause();
      failed = false;
    },
  };
};
