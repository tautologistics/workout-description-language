/**
 * The settings page: what an account can choose about itself (DEC-065). The handle
 * used to be changed from the builder's account menu, and that now leads here.
 */
import {
  beginGoogleSignIn, canShare, currentUser, refreshAuth, shareByDefault, sharesByDefault, signOut, updateHandle,
} from '../shared/pocketbase.js';
import { OTHERS_SEE, publicPage } from '../shared/share.js';

const el = (id) => document.getElementById(id);

function draw() {
  const user = currentUser();
  el('signed-out').hidden = !!user;
  el('settings').hidden = !user;
  if (!user) return;
  el('who').textContent = `Signed in as ${[user.name, user.email].filter(Boolean).join(', ') || 'yourself'}. Only you can see this page.`;
  if (document.activeElement !== el('handle')) el('handle').value = user.handle ?? '';
  // Not until the server has the setting to keep.
  el('sharing').hidden = !canShare();
  el('share').value = sharesByDefault() ? 'yes' : '';
  el('share-about').textContent = `You can change it for each session. ${OTHERS_SEE} Sessions you have saved already stay as they are, and one saved without a connection is yours alone until you change that.`;
  el('page').href = publicPage(user.handle ?? '');
}

el('handle-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const was = currentUser().handle;
  el('handle-save').disabled = true;
  try {
    const now = await updateHandle(el('handle').value);
    el('handle').value = now;
    el('handle-said').textContent = now === was ? 'That is your handle already.' : `Saved. You are @${now} now.`;
  } catch (err) { el('handle-said').textContent = err.message; }
  el('handle-save').disabled = false;
  draw();
});
el('handle').addEventListener('input', () => { el('handle-said').textContent = ''; });

el('share').addEventListener('change', async () => {
  const on = !!el('share').value;
  el('share').disabled = true;
  try {
    await shareByDefault(on);
    el('share-said').textContent = on ? 'Saved. New sessions will be public.' : 'Saved. New sessions will be yours alone.';
  } catch (err) { el('share-said').textContent = `It could not be saved: ${err.message}`; }
  el('share').disabled = false;
  draw();
});

el('sign-in').addEventListener('click', async () => {
  try { await beginGoogleSignIn(location.href); }
  catch (e) { el('sign-in-said').textContent = `Sign-in could not start: ${e.message}`; }
});
el('sign-out').addEventListener('click', signOut);
addEventListener('wdl-auth-change', draw);

draw();
refreshAuth().then(draw);
