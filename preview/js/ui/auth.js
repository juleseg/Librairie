import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc, busy, showError, showMessage } from './dom.js';
import { ssoAvailable, startSso } from '../sso.js';

const PENDING = 'pendingEmail';
const getPending = () => { try { return sessionStorage.getItem(PENDING) || ''; } catch { return ''; } };
const setPending = (v) => { try { sessionStorage.setItem(PENDING, v); } catch { /* ignoré */ } };

const msgBox = '<div id="msg" class="msg" role="alert" hidden></div>';
const emailField = (v = '') => `<label>${t('field.email')}<input name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" required value="${esc(v)}"></label>`;
// Champ mot de passe avec bouton « œil » pour l'afficher ou le masquer.
const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path stroke="currentColor" stroke-width="2" d="M3 3l18 18"/></svg>';
const passField = (label, auto) => `<label>${label}<span class="pw"><input name="password" type="password" autocomplete="${auto}" autocapitalize="none" spellcheck="false" minlength="8" required><button type="button" class="pw-eye" aria-label="${esc(t('field.showPassword'))}" aria-pressed="false">${EYE}</button></span></label>`;
document.addEventListener('click', (ev) => {
  const b = ev.target.closest?.('.pw-eye');
  if (!b) return;
  ev.preventDefault();
  const input = b.parentElement.querySelector('input');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.setAttribute('aria-pressed', String(show));
  b.setAttribute('aria-label', t(show ? 'field.hidePassword' : 'field.showPassword'));
  b.innerHTML = show ? EYE_OFF : EYE;
  input.focus({ preventScroll: true });
});
const codeField = () => `<label>${t('field.code')}<input class="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>`;
const isCode = (c) => /^\d{6}$/.test(c);
// Lien d'invitation ouvert avant la connexion (étape 8) : on le rappelle sur l'écran de connexion.
const hasInvite = () => { try { return !!localStorage.getItem('pendingInvite'); } catch { return false; } };

// ctx.onLoggedIn() est appelé quand la session est ouverte ; ctx.go(nom, données) change d'écran.
// ssoError : clé de traduction d'un échec au retour du dashboard nuagepean.
export function renderLogin(ctx, { notice = '', ssoError = '' } = {}) {
  app().innerHTML = `<h1>${t('login.title')}</h1>${msgBox}
    <div class="stack sso" id="sso" hidden><button type="button" class="sso-btn" id="ssoBtn">${t('sso.button')}</button>
    <p class="sso-or">${t('sso.or')}</p></div>
    <form id="f">${emailField(getPending())}${passField(t('field.password'), 'current-password')}
    <button type="submit">${t('login.submit')}</button></form>
    <div class="stack"><button class="secondary" id="toSignup">${t('login.toSignup')}</button>
    <button class="link" id="forgot">${t('login.forgot')}</button>
    <a class="aboutlink" href="about.html">${t('about.link')}</a></div>`;
  if (ssoError) showMessage('error', t(ssoError));
  else if (notice) showMessage('ok', notice);
  else if (hasInvite()) showMessage('ok', t('invite.loginHint'));
  // Bouton « Se connecter avec nuagepean » : seulement si le serveur a un client déclaré dans le dashboard.
  const sso = app().querySelector('#sso');
  ssoAvailable().then((on) => { if (on && sso.isConnected) sso.hidden = false; });
  const ssoBtn = app().querySelector('#ssoBtn');
  ssoBtn.onclick = () => busy(ssoBtn, startSso);
  const f = app().querySelector('#f');
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const email = f.email.value.trim();
    busy(f.querySelector('button'), async () => {
      try {
        await repo.signIn(email, f.password.value);
        await ctx.onLoggedIn();
      } catch (e) {
        if (e.code === 'email_not_verified') {
          setPending(email);
          try { await repo.resendCode(email); } catch { /* l'écran code permet de renvoyer */ }
          ctx.go('verify', { email });
          return;
        }
        throw e;
      }
    });
  };
  app().querySelector('#toSignup').onclick = () => ctx.go('signup');
  app().querySelector('#forgot').onclick = () => ctx.go('forgot');
}

export function renderSignup(ctx) {
  app().innerHTML = `<h1>${t('signup.title')}</h1><p>${t('signup.hint')}</p>${msgBox}
    <form id="f">${emailField()}${passField(t('field.password'), 'new-password')}
    <button type="submit">${t('signup.submit')}</button></form>
    <div class="stack"><button class="secondary" id="toLogin">${t('signup.toLogin')}</button></div>`;
  if (hasInvite()) showMessage('ok', t('invite.signupHint'));
  const f = app().querySelector('#f');
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const email = f.email.value.trim();
    if (f.password.value.length < 8) { showError('weak_password'); return; }
    busy(f.querySelector('button'), async () => {
      await repo.signUp(email, f.password.value);
      setPending(email);
      ctx.go('verify', { email, password: f.password.value });
    });
  };
  app().querySelector('#toLogin').onclick = () => ctx.go('login');
}

// Écran « code à 6 chiffres » (vérification de l'e-mail après inscription).
export function renderVerify(ctx, { email, password }) {
  email = email || getPending();
  app().innerHTML = `<h1>${t('verify.title')}</h1><p>${t('verify.hint', { email: esc(email) })}</p>${msgBox}
    <form id="f">${codeField()}<button type="submit">${t('verify.submit')}</button></form>
    <div class="stack"><button class="secondary" id="resend">${t('verify.resend')}</button>
    <button class="link" id="back">${t('verify.back')}</button></div>`;
  const f = app().querySelector('#f');
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const code = f.code.value.trim();
    if (!isCode(code)) { showError('bad_code'); return; }
    busy(f.querySelector('button'), async () => {
      await repo.verifyEmail(email, code);
      // La connexion automatique après vérification est activée ; sinon on se connecte nous-mêmes.
      if (!(await repo.hasSession())) {
        if (!password) { ctx.go('login'); return; }
        await repo.signIn(email, password);
      }
      await ctx.onLoggedIn();
    });
  };
  const resend = app().querySelector('#resend');
  resend.onclick = () => busy(resend, async () => {
    await repo.resendCode(email);
    showMessage('ok', t('verify.resent'));
  });
  app().querySelector('#back').onclick = () => ctx.go('login');
}

export function renderForgot(ctx) {
  app().innerHTML = `<h1>${t('forgot.title')}</h1><p>${t('forgot.hint')}</p>${msgBox}
    <form id="f">${emailField(getPending())}<button type="submit">${t('forgot.submit')}</button></form>
    <div class="stack"><button class="link" id="back">${t('verify.back')}</button></div>`;
  const f = app().querySelector('#f');
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const email = f.email.value.trim();
    busy(f.querySelector('button'), async () => {
      await repo.sendResetCode(email);
      ctx.go('reset', { email });
    });
  };
  app().querySelector('#back').onclick = () => ctx.go('login');
}

export function renderReset(ctx, { email }) {
  app().innerHTML = `<h1>${t('reset.title')}</h1><p>${t('reset.hint', { email: esc(email) })}</p>${msgBox}
    <form id="f">${codeField()}${passField(t('field.newPassword'), 'new-password')}
    <button type="submit">${t('reset.submit')}</button></form>
    <div class="stack"><button class="link" id="back">${t('verify.back')}</button></div>`;
  const f = app().querySelector('#f');
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const code = f.code.value.trim();
    if (!isCode(code)) { showError('bad_code'); return; }
    if (f.password.value.length < 8) { showError('weak_password'); return; }
    busy(f.querySelector('button'), async () => {
      await repo.resetPassword(email, code, f.password.value);
      ctx.go('login', { notice: t('reset.done') });
    });
  };
  app().querySelector('#back').onclick = () => ctx.go('login');
}
