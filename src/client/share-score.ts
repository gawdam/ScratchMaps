import { showToast } from '@devvit/web/client';
import type { ScorePopupInput } from './score-popup';
import { trpc } from './trpc';
import type { ShareScore } from '../shared/share-score';

export const showShareScore = (parent: HTMLElement, score: ScorePopupInput, daily: boolean): void => {
  const dialog = document.createElement('dialog');
  dialog.className = 'share-score-dialog';
  dialog.setAttribute('aria-labelledby', 'share-score-title');
  dialog.innerHTML = `
    <form class="share-score-form">
      <h2 id="share-score-title">Comment on this post</h2>
      <p>Your comment will be posted from your Reddit account.</p>
      <textarea id="share-score-message" name="message" aria-label="What clues did you use?" placeholder="What clues did you use?" maxlength="2500" required></textarea>
      <fieldset>
        <legend>Include in your comment</legend>
        <label><input type="checkbox" name="shareScore" checked /> Score</label>
        <label><input type="checkbox" name="shareMultiplier" checked /> Multiplier</label>
        <label><input type="checkbox" name="shareTime" ${score.timeTaken === undefined ? 'disabled' : 'checked'} /> Time${score.timeTaken === undefined ? ' (unavailable)' : ''}</label>
      </fieldset>
      <p class="share-score-error" role="alert" hidden></p>
      <div class="share-score-actions">
        <button type="button" class="share-score-cancel">Cancel</button>
        <button type="submit">Post comment</button>
      </div>
    </form>`;
  parent.append(dialog);
  const form = dialog.querySelector<HTMLFormElement>('form');
  const message = dialog.querySelector<HTMLTextAreaElement>('[name="message"]');
  const scoreChoice = dialog.querySelector<HTMLInputElement>('[name="shareScore"]');
  const multiplierChoice = dialog.querySelector<HTMLInputElement>('[name="shareMultiplier"]');
  const timeChoice = dialog.querySelector<HTMLInputElement>('[name="shareTime"]');
  const submit = dialog.querySelector<HTMLButtonElement>('[type="submit"]');
  const cancel = dialog.querySelector<HTMLButtonElement>('.share-score-cancel');
  const error = dialog.querySelector<HTMLElement>('.share-score-error');
  if (!form || !message || !scoreChoice || !multiplierChoice || !timeChoice || !submit || !cancel || !error) {
    dialog.remove();
    throw new Error('Unable to create the comment form.');
  }
  let pending = false;
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('cancel', (event) => { if (pending) event.preventDefault(); });
  cancel.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (pending) return;
    if (!message.value.trim()) {
      error.textContent = 'Please write a comment before posting.';
      error.hidden = false;
      message.focus();
      return;
    }
    const result: ShareScore['result'] = daily ? { mode: 'daily' } : {
      mode: 'regular', score: score.final, multiplier: score.multiplier,
      ...(score.timeTaken === undefined ? {} : { timeTaken: score.timeTaken }),
    };
    pending = true;
    submit.disabled = true;
    cancel.disabled = true;
    error.hidden = true;
    void trpc.shareScore.mutate({
      message: message.value.trim(), shareScore: scoreChoice.checked,
      shareMultiplier: multiplierChoice.checked, shareTime: timeChoice.checked, result,
    }).then(() => {
      dialog.close();
      showToast('Comment posted.');
    }).catch((failure: unknown) => {
      console.error('Unable to post score comment:', failure);
      error.textContent = 'Could not post your comment. Please try again.';
      error.hidden = false;
    }).finally(() => {
      pending = false;
      submit.disabled = false;
      cancel.disabled = false;
    });
  });
  dialog.showModal();
  message.focus();
};
