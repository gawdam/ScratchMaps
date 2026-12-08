import './index.css';

import { context, navigateTo, requestExpandedMode, showToast } from '@devvit/web/client';
import { Button, PlopProvider, Tag, WordSticker } from '@plop-ui/react';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Trophy } from '@matita/icons';
import { installButtonClickSounds } from './ui-sound';
import { SoundToggle } from './sound-toggle';
import { matitaSvg } from './icon-svg';
import { GlobalLeaderboardDialog } from './global-leaderboard';
import { trpc } from './trpc';

installButtonClickSounds();

export const Splash = () => {
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [loadingDaily, setLoadingDaily] = useState(false);
  const openDaily = async () => {
    setLoadingDaily(true);
    try {
      const { postId } = await trpc.daily.latest.query();
      if (!postId) {
        showToast('No daily game has been posted yet.');
        return;
      }
      navigateTo(`https://www.reddit.com/comments/${postId.slice(3)}`);
    } catch (error) {
      console.error('Unable to find the latest daily game:', error);
      showToast('Could not open the daily game. Please try again.');
    } finally {
      setLoadingDaily(false);
    }
  };
  return (
    <PlopProvider surface="kraft" theme="light" haptics={false} toaster={false} className="splash-paper">
      <main className="splash-game">
        <SoundToggle />
        <button type="button" className="splash-leaderboard-button" aria-label="Open global leaderboard"
          onClick={() => setLeaderboardOpen(true)} dangerouslySetInnerHTML={{ __html: matitaSvg(Trophy, 'currentColor', 22) }} />
        {leaderboardOpen && <GlobalLeaderboardDialog onClose={() => setLeaderboardOpen(false)} />}
        <Tag tone="mint" tilt={-2}>A little geography game</Tag>
        <h1 className="splash-title"><WordSticker tone="mustard" size={54} tilt={-2}>Scratch Maps</WordSticker></h1>
        <p className="splash-description">
          {context?.username ? `Ready, ${context.username}? ` : 'Ready to explore? '}
          Scratch the map, follow the clues, and find the X!
        </p>
        <div className="splash-start">
          <Button variant="tomato" size="sm" className="splash-main-button splash-daily-button" buddy buddyMood="congrats"
            loading={loadingDaily} onClick={() => { void openDaily(); }}>
            Play Daily Game!
          </Button>
          <Button
            variant="tomato"
            size="sm"
            className="splash-main-button"
            onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
          >
            Play Free Wander!
          </Button>
          <Button variant="plain" size="sm" onClick={(event) => requestExpandedMode(event.nativeEvent, 'tutorial')}>
            Play Tutorial
          </Button>
        </div>
      </main>
    </PlopProvider>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
