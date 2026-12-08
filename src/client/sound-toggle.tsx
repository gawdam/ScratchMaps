import { showToast } from '@devvit/web/client';
import { Volume2, VolumeX } from '@matita/icons';
import { useSyncExternalStore } from 'react';
import { matitaSvg } from './icon-svg';
import { isSoundMuted, setSoundMuted, subscribeSound } from './sound-settings';

export const SoundToggle = () => {
  const muted = useSyncExternalStore(subscribeSound, isSoundMuted, () => false);
  return <button type="button" className="sound-toggle" data-sound-toggle aria-label="Mute sounds"
    aria-pressed={muted} title={muted ? 'Turn sounds on' : 'Turn sounds off'}
    onClick={() => {
      if (!setSoundMuted(!muted)) showToast('Sound preference could not be saved for other screens.');
    }}
    dangerouslySetInnerHTML={{ __html: matitaSvg(muted ? VolumeX : Volume2, 'currentColor', 20) }} />;
};
