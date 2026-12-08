import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import { useEffect, useRef, useState } from 'react';
import { trpc } from './trpc';
import { LeaderboardTable } from './leaderboard';

type GlobalLeaderboard = Awaited<ReturnType<typeof trpc.globalLeaderboard.query>>;

export const GlobalLeaderboardDialog = ({ onClose }: { onClose: () => void }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [board, setBoard] = useState<GlobalLeaderboard | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void trpc.globalLeaderboard.query().then((value) => {
      if (active) setBoard(value);
    }).catch((failure: unknown) => {
      if (!active) return;
      console.error('Unable to load global leaderboard:', failure);
      setError(true);
    });
    return () => { active = false; };
  }, []);

  return <dialog ref={dialog} className="global-leaderboard-dialog" aria-labelledby="global-leaderboard-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <section className="global-leaderboard score-paper">
      <button type="button" className="global-leaderboard-close" aria-label="Close leaderboard" onClick={onClose}>×</button>
      <h2 id="global-leaderboard-title">Global leaderboard</h2>
      <p className="global-leaderboard-note">This community · new daily games only</p>
      {board ? board.top.length ? <LeaderboardTable kind="global" top={board.top} own={board.own} />
        : <p>No daily games recorded yet.</p>
        : <p role={error ? 'alert' : 'status'}>{error ? 'Could not load the leaderboard. Close and reopen to retry.' : 'Loading leaderboard...'}</p>}
    </section>
  </dialog>;
};
