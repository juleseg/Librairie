// Page « Rangement » : arbre repliable Pièce > Armoire > Étagère de la librairie active.
// Aucun accès direct aux données : tout passe par js/data/repo.js.
import { repo, SHELF_WIDTH } from '../data/repo.js';
import { t, getLang } from '../i18n.js';
import { app, esc, showMessage, showError, clearMessage, busy } from './dom.js';

const CHILD = { room: 'cabinet', cabinet: 'shelf' };
const expanded = new Set();   // identifiants dépliés (conservés d'un affichage à l'autre)
let ui = { form: null, confirm: null };   // form : { mode, kind, id | parentId } ; confirm : id à supprimer
let tree = null;
let lib = null;
let ctxRef = null;

function plural(key, n) {
  const one = getLang() === 'fr' ? n < 2 : n === 1;
  return t(`${key}.${one ? 'one' : 'other'}`, { n });
}

function find(id) {
  for (const r of tree.rooms) {
    if (r.id === id) return { kind: 'room', node: r };
    for (const c of r.cabinets) {
      if (c.id === id) return { kind: 'cabinet', node: c };
      for (const s of c.shelves) if (s.id === id) return { kind: 'shelf', node: s };
    }
  }
  return null;
}

function childCount(kind, n) {
  if (kind === 'room') return n.cabinets.length;
  if (kind === 'cabinet') return n.shelves.length;
  return n.books;
}

function meta(kind, n) {
  if (kind === 'room') return plural('structure.count.cabinets', n.cabinets.length);
  if (kind === 'cabinet') return plural('structure.count.shelves', n.shelves.length);
  return `${n.width} cm · ${plural('structure.count.books', n.books)}`;
}

function formHtml({ kind, mode, id = '', parentId = '', name = '', width = SHELF_WIDTH.default }) {
  const widthField = kind === 'shelf'
    ? `<label>${t('structure.field.width')}
         <input name="width" inputmode="decimal" autocomplete="off" value="${esc(width)}"></label>` : '';
  return `<form class="inline" novalidate data-kind="${kind}" data-mode="${mode}" data-id="${esc(id)}" data-parent="${esc(parentId)}">
    <label>${t('structure.field.name')}
      <input name="name" maxlength="100" autocomplete="off" value="${esc(name)}" placeholder="${esc(t(`structure.placeholder.${kind}`))}"></label>
    ${widthField}
    <div class="actions">
      <button type="submit">${t(mode === 'add' ? 'structure.create' : 'structure.save')}</button>
      <button type="button" class="secondary" data-action="cancel">${t('structure.cancel')}</button>
    </div></form>`;
}

function addRow(kind, parentId, forceOpen = false) {
  const f = ui.form;
  if (forceOpen || (f && f.mode === 'add' && f.kind === kind && f.parentId === parentId)) {
    return `<div class="add">${formHtml({ kind, mode: 'add', parentId })}</div>`;
  }
  return `<div class="add"><button class="secondary" data-action="add" data-kind="${kind}" data-parent="${esc(parentId)}">+ ${t(`structure.add.${kind}`)}</button></div>`;
}

function actions(kind, n) {
  if (ui.confirm === n.id) {
    return `<div class="confirm" role="alertdialog"><p>${esc(t('structure.confirmDelete', { name: n.name }))}</p>
      <div class="actions"><button class="danger" data-action="confirm-delete" data-id="${n.id}">${t('structure.confirmYes')}</button>
      <button class="secondary" data-action="cancel">${t('structure.cancel')}</button></div></div>`;
  }
  const f = ui.form;
  if (f && f.mode === 'edit' && f.id === n.id) {
    return formHtml({ kind, mode: 'edit', id: n.id, name: n.name, width: n.width });
  }
  return `<div class="actions">
    <button class="secondary" data-action="edit" data-id="${n.id}">${t(kind === 'shelf' ? 'structure.edit' : 'structure.rename')}</button>
    <button class="secondary danger-text" data-action="delete" data-id="${n.id}">${t('structure.delete')}</button></div>`;
}

function node(kind, n, children = '') {
  const open = expanded.has(n.id);
  return `<li class="node">
    <button class="toggle" data-action="toggle" data-id="${n.id}" aria-expanded="${open}">
      <span class="chev" aria-hidden="true">${open ? '▾' : '▸'}</span>
      <span class="name">${esc(n.name)}</span><span class="meta">${esc(meta(kind, n))}</span>
    </button>
    ${open ? `<div class="panel">${actions(kind, n)}${children}</div>` : ''}
  </li>`;
}

const shelfNode = (s) => node('shelf', s);
const cabinetNode = (c) => node('cabinet', c,
  `<ul class="tree">${c.shelves.map(shelfNode).join('')}</ul>${addRow('shelf', c.id)}`);
const roomNode = (r) => node('room', r,
  `<ul class="tree">${r.cabinets.map(cabinetNode).join('')}</ul>${addRow('cabinet', r.id)}`);

function render() {
  const empty = tree.rooms.length === 0;
  app().innerHTML = `<div id="structure">
    <button class="link back" data-action="back">${t('structure.back')}</button>
    <h1>${t('structure.title')}</h1>
    <p>${esc(lib.name)}</p>
    <div id="msg" class="msg" role="alert" hidden></div>
    ${empty ? `<div class="empty"><strong>${t('structure.emptyTitle')}</strong><br>${t('structure.emptyHelp')}</div>` : ''}
    <ul class="tree">${tree.rooms.map(roomNode).join('')}</ul>
    ${addRow('room', lib.id, empty)}
  </div>`;
  const root = app().querySelector('#structure');
  root.onclick = onClick;
  root.onsubmit = onSubmit;
}

async function reload() {
  tree = await repo.loadStructure(lib.id);
  render();
}

// Après une erreur qui montre que l'écran n'est plus à jour, on recharge puis on affiche l'erreur.
async function reloadThenFail(e) {
  if (['not_empty', 'not_found'].includes(e.code)) { try { await reload(); } catch { /* l'erreur d'origine prime */ } }
  throw e;
}

function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const { action, id, kind, parent } = b.dataset;
  if (action === 'back') return ctxRef.openHome(lib);
  if (action === 'toggle') {
    if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
    return render();
  }
  if (action === 'add') { ui = { form: { mode: 'add', kind, parentId: parent }, confirm: null }; return render(); }
  if (action === 'edit') { ui = { form: { mode: 'edit', id }, confirm: null }; return render(); }
  if (action === 'cancel') { ui = { form: null, confirm: null }; return render(); }
  if (action === 'delete') {
    const hit = find(id);
    if (!hit) return;
    clearMessage();
    // Refus clair à l'écran ; la base refuse aussi (migration 20261203080000).
    if (childCount(hit.kind, hit.node) > 0) {
      return showMessage('error', t(`structure.notEmpty.${hit.kind}`, { name: hit.node.name }));
    }
    ui = { form: null, confirm: id };
    return render();
  }
  if (action === 'confirm-delete') {
    const hit = find(id);
    if (!hit) return;
    return busy(b, async () => {
      try { await repo.deleteNode(hit.kind, id); } catch (err) { await reloadThenFail(err); }
      expanded.delete(id);
      ui = { form: null, confirm: null };
      await reload();
    });
  }
}

async function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const { kind, mode, id, parent } = f.dataset;
  const values = { name: f.elements.name.value, width: f.elements.width?.value };
  await busy(f.querySelector('button[type=submit]'), async () => {
    if (mode === 'add') {
      const newId = await repo.createNode(kind, parent, values);
      expanded.add(parent);
      if (CHILD[kind]) expanded.add(newId);   // on voit tout de suite quoi ajouter dedans
    } else {
      try { await repo.updateNode(kind, id, values); } catch (err) { await reloadThenFail(err); }
    }
    ui = { form: null, confirm: null };
    await reload();
  });
}

export async function renderStructure(ctx, library, { cached = false } = {}) {
  ctxRef = ctx;
  lib = library;
  if (cached && tree) return render();
  ui = { form: null, confirm: null };
  app().innerHTML = `<p>${t('common.loading')}</p>`;
  try {
    tree = await repo.loadStructure(lib.id);
    render();
  } catch (e) {
    console.error(e);
    const key = `err.${e.code}`;
    app().innerHTML = `<div class="msg error" role="alert">${esc(t(key) !== key ? t(key) : t('err.unknown'))}</div>
      <div class="stack"><button id="retry">${t('common.retry')}</button>
      <button class="secondary" id="back">${t('structure.back')}</button></div>`;
    app().querySelector('#retry').onclick = () => renderStructure(ctx, library);
    app().querySelector('#back').onclick = () => ctx.openHome(library);
  }
}
