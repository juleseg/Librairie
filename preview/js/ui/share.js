// Page « Partager » (étape 8) : membres de la librairie active, invitations par lien, quitter.
// Propriétaire : renommer, inviter, annuler une invitation, retirer un membre.
// Membre : voir les membres, quitter la librairie.
import { repo, INVITE_DAYS } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc, showMessage, showError, busy } from './dom.js';
import { inviteLink } from '../domain/sharing.js';

let ctxRef = null;
let lib = null;
let data = null;            // { members, invitations }
let ui = {};                // { rename, confirmRemove: userId, confirmLeave, created: { email, link } }

const linkFor = (token) => inviteLink(location, token);

function render() {
  const owner = lib.isOwner;
  app().innerHTML = `<div id="share">
    <button class="link back" data-action="home">${t('structure.back')}</button>
    <h1>${esc(t(owner ? 'share.titleOwner' : 'share.titleMember', { name: lib.name }))}</h1>
    <div id="msg" class="msg" role="alert" hidden></div>
    ${owner ? renameBlock() : `<p>${esc(t('share.memberHelp', { owner: lib.ownerName }))}</p>`}
    <h2>${t('share.members')}</h2>
    <ul class="members">${data.members.map(memberRow).join('')}</ul>
    ${owner ? inviteBlock() : leaveBlock()}
  </div>`;
  const root = app().querySelector('#share');
  root.onclick = onClick;
  root.onsubmit = onSubmit;
  if (ui.message) { showMessage(ui.message.kind, ui.message.text); ui.message = null; }
}

function renameBlock() {
  if (!ui.rename) return `<button class="link" data-action="rename">${t('share.rename')}</button>`;
  return `<form id="rename-form" class="inline" novalidate>
    <label>${t('structure.field.name')}<input name="name" maxlength="100" autocomplete="off" value="${esc(lib.name)}"></label>
    <div class="actions"><button type="submit">${t('structure.save')}</button>
    <button type="button" class="secondary" data-action="cancel">${t('structure.cancel')}</button></div></form>`;
}

function memberRow(m) {
  const role = t(m.role === 'owner' ? 'share.roleOwner' : 'share.roleMember');
  const me = m.isMe ? ` ${t('share.me')}` : '';
  const canRemove = lib.isOwner && !m.isMe && m.role !== 'owner';
  const confirm = ui.confirmRemove === m.userId
    ? `<div class="confirm"><p>${esc(t('share.confirmRemove', { name: m.name }))}</p>
        <div class="actions"><button class="danger" data-action="remove-yes" data-id="${m.userId}">${t('share.removeYes')}</button>
        <button class="secondary" data-action="cancel">${t('structure.cancel')}</button></div></div>` : '';
  return `<li class="member"><div class="member-row">
      <span class="member-text"><strong>${esc(m.name)}${esc(me)}</strong><span class="hint">${esc(m.email)}</span></span>
      <span class="badge${m.role === 'owner' ? ' owner' : ''}">${esc(role)}</span></div>
      ${canRemove && ui.confirmRemove !== m.userId ? `<button class="link danger-link" data-action="remove" data-id="${m.userId}">${t('share.remove')}</button>` : ''}
      ${confirm}</li>`;
}

function inviteBlock() {
  const created = ui.created ? `<div class="suggest invite-link" role="status">
      <span>${esc(t('share.linkReady', { email: ui.created.email }))}</span>
      <input id="link" readonly value="${esc(ui.created.link)}">
      <div class="actions">
        ${navigator.share ? `<button data-action="send" data-link="${esc(ui.created.link)}">${t('share.send')}</button>` : ''}
        <button class="secondary" data-action="copy" data-link="${esc(ui.created.link)}">${t('share.copy')}</button>
      </div>
      <span class="hint">${esc(t('share.linkHelp', { days: INVITE_DAYS }))}</span></div>` : '';
  const pending = data.invitations.length
    ? `<h2>${t('share.pending')}</h2><ul class="members">${data.invitations.map((i) => `<li class="member"><div class="member-row">
        <span class="member-text"><strong>${esc(i.email)}</strong><span class="hint">${esc(t('share.pendingSince', { date: new Date(i.created_at).toLocaleDateString(document.documentElement.lang) }))}</span></span></div>
        <div class="actions"><button class="secondary" data-action="copy" data-link="${esc(linkFor(i.token))}">${t('share.copy')}</button>
        <button class="secondary danger-text" data-action="revoke" data-id="${i.id}">${t('share.revoke')}</button></div></li>`).join('')}</ul>` : '';
  return `<h2>${t('share.invite')}</h2>
    <p class="hint">${esc(t('share.inviteHelp'))}</p>
    <form id="invite-form" novalidate>
      <label>${t('field.email')}<input name="email" type="email" inputmode="email" autocomplete="off" autocapitalize="none"></label>
      <button type="submit">${t('share.createLink')}</button>
    </form>
    ${created}
    ${pending}`;
}

function leaveBlock() {
  if (!ui.confirmLeave) return `<div class="spacer"></div><button class="secondary danger-text" data-action="leave">${t('share.leave')}</button>`;
  return `<div class="spacer"></div><div class="confirm"><p>${esc(t('share.confirmLeave', { name: lib.name }))}</p>
    <div class="actions"><button class="danger" data-action="leave-yes">${t('share.leaveYes')}</button>
    <button class="secondary" data-action="cancel">${t('structure.cancel')}</button></div></div>`;
}

function errText(code) {
  const key = `err.${code}`;
  return t(key) !== key ? t(key) : t('err.unknown');
}

async function reload() {
  const [members, invitations] = await Promise.all([
    repo.listMembers(lib.id),
    lib.isOwner ? repo.listInvitations(lib.id) : Promise.resolve([]),
  ]);
  data = { members, invitations };
}

async function load() {
  app().innerHTML = `<p>${t('common.loading')}</p>`;
  try {
    await reload();
    render();
  } catch (e) {
    app().innerHTML = `<button class="link back" id="home">${t('structure.back')}</button>
      <div class="msg error" role="alert">${esc(errText(e.code))}</div>
      <button id="retry">${t('common.retry')}</button>`;
    app().querySelector('#retry').onclick = load;
    app().querySelector('#home').onclick = () => ctxRef.openHome(lib);
  }
}

async function afterWrite(okKey, vars) {
  try { await reload(); } catch (e) { ui.message = { kind: 'error', text: errText(e.code) }; }
  if (okKey) ui.message = { kind: 'ok', text: t(okKey, vars) };
  render();
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    showMessage('ok', t('share.copied'));
  } catch {
    const input = app().querySelector('#link');
    if (input) { input.focus(); input.select(); }
    showMessage('ok', t('share.copyManual'));
  }
}

async function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  if (a === 'home') return ctxRef.openHome(lib);
  if (a === 'rename') { ui.rename = true; return render(); }
  if (a === 'cancel') { ui = { created: ui.created }; return render(); }
  if (a === 'remove') { ui.confirmRemove = b.dataset.id; return render(); }
  if (a === 'leave') { ui.confirmLeave = true; return render(); }
  if (a === 'copy') return copy(b.dataset.link);
  if (a === 'send') {
    try { await navigator.share({ title: t('app.title'), text: t('share.shareText', { name: lib.name }), url: b.dataset.link }); }
    catch { /* partage annulé : rien à faire */ }
    return;
  }
  if (a === 'remove-yes') {
    const m = data.members.find((x) => x.userId === b.dataset.id);
    return busy(b, async () => {
      await repo.removeMember(lib.id, b.dataset.id);
      ui = {};
      lib.memberCount = Math.max(1, lib.memberCount - 1);
      await afterWrite('share.removed', { name: m?.name ?? '' });
    });
  }
  if (a === 'revoke') {
    return busy(b, async () => {
      await repo.revokeInvitation(b.dataset.id);
      ui = {};
      await afterWrite('share.revoked');
    });
  }
  if (a === 'leave-yes') {
    return busy(b, async () => {
      await repo.leaveLibrary(lib.id);
      const personal = (ctxRef.libraries || []).find((l) => l.isPersonal);
      await ctxRef.reloadHome(personal?.id);
    });
  }
}

function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'rename-form') {
    const name = f.elements.name.value;
    return busy(f.querySelector('button'), async () => {
      await repo.renameLibrary(lib.id, name);
      lib.name = name.trim();
      ui = {};
      render();
      showMessage('ok', t('share.renamed'));
    });
  }
  if (f.id === 'invite-form') {
    const email = f.elements.email.value.trim();
    if (!email) return showError('bad_email');
    return busy(f.querySelector('button'), async () => {
      const token = await repo.createInvitation(lib.id, email);
      ui = { created: { email: email.toLowerCase(), link: linkFor(token) } };
      await afterWrite();
    });
  }
}

export function renderShare(ctx, library, { cached = false } = {}) {
  ctxRef = ctx;
  lib = library;
  if (cached && data) return render();
  ui = {};
  return load();
}
