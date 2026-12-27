// Onglet « Scanner » : la caméra s'allume toute seule et lit les codes-barres à la suite.
// Livre déjà là : on montre où il est rangé. Nouveau livre : il est ajouté tout de suite (à ranger plus tard,
// ou directement sur l'étagère choisie avec « Je range une étagère »), avec Ranger / Annuler juste en dessous.
import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { esc } from './dom.js';
import { cover } from './cover.js';
import { normalizeIsbn } from '../books/isbn.js';
import { lookupBook } from '../books/lookup.js';
import { startLiveScan, readIsbnFromPhoto, visibleRect } from '../scan/scanner.js';
import { L, S, render, mini, where, shelfPath, authorsText, errText, openPicker, openManual, closeSheet, toast, toastError } from './lib.js';

let live = null;          // { stop, controls } quand la caméra tourne
let torch = false;        // flash allumé : gardé si l'écran est redessiné, éteint en quittant l'onglet
let locked = false;       // mise au point verrouillée : gardée jusqu'à la fermeture de l'appli
let starting = false;
let camError = null;      // code d'erreur de la caméra
let actx = null;          // son des scans
let result = null;        // { kind: 'own' | 'added' | 'searching' | 'notfound' | 'error', copyId, isbn, code }
const $ = (s) => document.querySelector(s);

function stopLive() {
  live?.stop();
  live = null;
}

export function stopScan() {
  stopLive();
  torch = false;
}

const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 5 14h6l-1 8 8-12h-6z"/></svg>';
const FOCUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="3"/></svg>';
const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

export function scanView() {
  stopLive();   // la vue est redessinée : la caméra repart sur la nouvelle balise vidéo
  $('#lh').innerHTML = `<h1>${t('lib.tab.scan')}</h1>`;
  const target = S.target && L.place(S.target)
    ? `<button type="button" class="chip on" id="b-target"><span>${esc(t('lib.target.on', { place: shelfPath(S.target) }))}</span><span class="x" aria-label="${esc(t('lib.target.stop'))}">✕</span></button>`
    : `<button type="button" class="chip" id="b-target"><span>${t('lib.target.off')}</span></button>`;
  $('#lm').innerHTML = `<div class="cam" id="cam"><video id="video" playsinline muted></video><div class="frm" aria-hidden="true"></div><div class="flash" id="flash"></div>
      <p class="camerr" id="camerr" ${camError ? '' : 'hidden'}>${camError ? esc(errText(camError)) : ''}</p>
      <div class="focusring" id="focusring" aria-hidden="true"></div><div class="camtools" id="camtools"></div></div>
    <p class="hint camhint" id="camhint" hidden>${t('scan.tapFocus')}</p>
    <div id="res">${resultCard()}</div>
    ${target}
    <form class="isbn" id="f-isbn" novalidate><input id="isbn" inputmode="numeric" autocomplete="off" placeholder="${esc(t('lib.isbn.ph'))}" aria-label="${esc(t('lib.isbn.ph'))}"><button type="button" class="btn alt" id="b-isbnx" aria-label="${esc(t('scan.addX'))}" hidden>X</button><button type="submit" class="btn alt">OK</button></form>
    <div class="links"><label class="lnk">${t('lib.photo')}<input type="file" id="photo" accept="image/*" capture="environment" hidden></label></div>`;
  $('#photo').addEventListener('change', onPhoto);
  $('#cam').addEventListener('click', onCamTap);
  // Le clavier à chiffres n'a pas de X : on le propose quand il ne manque que lui (ISBN-10 en …X).
  $('#isbn').addEventListener('input', (e) => { $('#b-isbnx').hidden = !normalizeIsbn(`${e.target.value}X`); });
  startCamera();
}

async function startCamera() {
  if (live || starting) return;
  const video = $('#video');
  if (!video) return;
  starting = true;
  try {
    live = await startLiveScan(video, {
      continuous: true,
      onIsbn: (isbn) => handleIsbn(isbn),
      onError: (e) => showCamError(e.code),
    });
    // L'utilisateur a quitté l'onglet pendant le démarrage.
    if (S.view !== 'scan' || !$('#video')) stopScan();
    camError = null;
    $('#camerr')?.setAttribute('hidden', '');
    if (live && $('#video') === video) await startControls(live);
  } catch (e) {
    showCamError(e.code || 'camera_unavailable');
  } finally { starting = false; }
  // L'écran a été redessiné pendant le démarrage : la caméra repart sur la nouvelle balise vidéo.
  if (S.view === 'scan' && $('#video') && $('#video') !== video) { stopLive(); startCamera(); }
}

// Flash et mise au point : boutons affichés seulement si cet appareil les permet.
// Certains téléphones ne l'annoncent qu'un instant après l'ouverture de la caméra.
async function startControls(cam) {
  const restore = async () => {
    const can = cam.controls.can();
    try {
      if (torch && can.torch) await cam.controls.setTorch(true);
      if (locked && can.focus) await cam.controls.setLock(true);
    } catch (e) { torch = false; locked = false; console.warn('[scan]', e); }
    if (live === cam) drawTools();
  };
  const first = JSON.stringify(cam.controls.can());
  for (const ms of [500, 1500]) {
    setTimeout(() => {
      if (live !== cam || JSON.stringify(cam.controls.can()) === first) return;
      restore();
    }, ms);
  }
  await restore();
}

function drawTools() {
  const box = $('#camtools');
  if (!box) return;
  const can = live ? live.controls.can() : {};
  box.innerHTML = (can.torch ? `<button type="button" id="b-torch" aria-pressed="${torch}">${BOLT}${t('scan.torch')}</button>` : '')
    + (can.focus ? `<button type="button" id="b-lock" aria-pressed="${locked}">${locked ? LOCK : FOCUS}${t(locked ? 'scan.focusLocked' : 'scan.focusAuto')}</button>` : '');
  $('#camhint').hidden = !can.focus;
}

// Toucher l'image : mise au point à cet endroit.
async function onCamTap(e) {
  if (e.target.closest('button') || !live?.controls.can().focus) return;
  const video = $('#video');
  const box = video.getBoundingClientRect();
  const px = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
  const py = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
  const ring = $('#focusring');
  ring.style.left = `${px * 100}%`;
  ring.style.top = `${py * 100}%`;
  ring.classList.remove('on'); void ring.offsetWidth; ring.classList.add('on');
  const r = visibleRect(video.videoWidth, video.videoHeight, box.width, box.height);
  try {
    await live.controls.focusAt((r.x + px * r.w) / video.videoWidth, (r.y + py * r.h) / video.videoHeight);
  } catch (err) { console.warn('[scan]', err); toast(t('scan.focusFail')); }
}

// Au retour dans l'appli, le téléphone a pu éteindre le flash ou relâcher la mise au point.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && live && (torch || locked)) live.controls.apply().catch(() => {});
});

function showCamError(code) {
  camError = code;
  const box = $('#camerr');
  if (box) { box.textContent = errText(code); box.hidden = false; }
  const tools = $('#camtools');
  if (tools) { tools.innerHTML = ''; $('#camhint').hidden = true; }
}

function feedback(kind) {
  const fl = $('#flash');
  if (fl) { fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on'); }
  try { navigator.vibrate?.(kind === 'own' ? [40, 70, 40] : [60]); } catch { /* facultatif */ }
  try {
    actx ??= new (window.AudioContext || window.webkitAudioContext)();
    const a = actx;
    const t0 = a.currentTime;
    (kind === 'own' ? [520, 390] : kind === 'added' ? [880, 1320] : [300]).forEach((f, i) => {
      const o = a.createOscillator(); const g = a.createGain();
      o.frequency.value = f; o.connect(g); g.connect(a.destination);
      const s = t0 + i * 0.12;
      g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.2, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.11);
      o.start(s); o.stop(s + 0.12);
    });
  } catch { /* son facultatif */ }
}

function showResult(r) {
  result = r;
  const box = $('#res');
  if (box) box.innerHTML = resultCard();
}

// Un ISBN lu (caméra, photo ou saisie).
async function handleIsbn(raw) {
  const isbn = normalizeIsbn(raw);
  if (!isbn) { showResult({ kind: 'error', code: 'bad_isbn' }); return; }
  const own = L.findByIsbn(isbn);
  if (own) { feedback('own'); showResult({ kind: 'own', copyId: own.copyId }); return; }
  showResult({ kind: 'searching', isbn });
  let found;
  try { found = await lookupBook(isbn); } catch (e) { feedback('error'); showResult({ kind: 'error', code: e.code || 'network_lookup', isbn }); return; }
  if (!found.book) { feedback('error'); showResult({ kind: 'notfound', isbn, code: found.apiError }); return; }
  await addBook(found.book);
}

async function addBook(draft) {
  try {
    const book = draft.id ? draft : await repo.saveBook(draft);
    // Même fiche déjà dans la librairie (ISBN différent mais fiche commune) : pas de doublon.
    const dup = L.items.find((i) => i.book.id === book.id);
    if (dup) { feedback('own'); showResult({ kind: 'own', copyId: dup.copyId }); return; }
    const shelfId = S.target && L.place(S.target) ? S.target : null;
    const it = await L.addBook(book, shelfId);
    feedback('added');
    showResult({ kind: 'added', copyId: it.copyId });
  } catch (e) {
    feedback('error');
    showResult({ kind: 'error', code: e.code || 'unknown' });
  }
}

function resultCard() {
  const r = result;
  if (!r) return '';
  if (r.kind === 'searching') return `<div class="res slim"><span class="spin" aria-hidden="true"></span>${esc(t('scan.searching', { isbn: r.isbn }))}</div>`;
  if (r.kind === 'error') return `<div class="res slim err">${esc(errText(r.code === 'network' ? 'network_lookup' : r.code))}</div>`;
  if (r.kind === 'notfound') {
    const why = r.code ? errText(r.code === 'network' ? 'network_lookup' : `${r.code}_lookup`) : t('lib.notFound', { isbn: r.isbn });
    return `<div class="res"><div class="full"><b>${esc(t('lib.notFound.title'))}</b><span class="hint">${esc(why)}</span>
      <div class="row2"><button type="button" class="btn" data-manual="${esc(r.isbn)}">${t('scan.manualTitle')}</button>
      ${r.reported ? `<span class="pill ok">${t('lib.reported')}</span>` : `<button type="button" class="btn alt" data-report="${esc(r.isbn)}">${t('lib.report')}</button>`}</div></div></div>`;
  }
  const it = L.item(r.copyId);
  if (!it) return '';
  const b = it.book;
  const p = L.place(it.shelfId);
  let pill; let act;
  if (r.kind === 'own' && it.loan) {
    // Livre prêté qu'on a de nouveau en main : on le marque rendu et on montre sa place.
    pill = `<span class="pill">${t('loan.pill')}</span>`;
    act = `<div class="where">${esc(where(it))}</div>${p ? `<div class="hint">${esc(t('loan.placeKept', { place: shelfPath(p.shelf.id) }))}</div>` : ''}
      ${it.loan.mine ? `<button type="button" class="btn" data-giveback="${it.copyId}">${t('loan.returned')}</button>` : ''}`;
  } else if (r.kind === 'own') {
    pill = `<span class="pill">${t('lib.own')}</span>`;
    act = p
      ? `<div class="where">${esc(where(it))}</div>${mini(p.cabinet, it.copyId)}<button type="button" class="btn" data-see="${it.copyId}">${t('lib.see')}</button>`
      : `<div class="where">${t('lib.notPlaced')}</div><button type="button" class="btn" data-place="${it.copyId}">${t('lib.place')}</button>`;
  } else if (p) {
    pill = `<span class="pill ok">${t('lib.added')}</span>`;
    act = `<div class="where">${esc(where(it))}</div>${mini(p.cabinet, it.copyId)}<button type="button" class="btn alt" data-undoadd="${it.copyId}">${t('lib.undoAdd')}</button>`;
  } else {
    pill = `<span class="pill ok">${t('lib.addedLater')}</span>`;
    act = `<div class="row2"><button type="button" class="btn" data-place="${it.copyId}">${t('lib.placeNow')}</button><button type="button" class="btn alt" data-undoadd="${it.copyId}">${t('lib.undoAdd')}</button></div>`;
  }
  return `<div class="res"><div class="c">${cover(b, 'md')}</div><div class="txt">${pill}<h3>${esc(b.title)}</h3><div class="au">${esc(authorsText(b))}</div></div><div class="full">${act}</div></div>`;
}

async function onPhoto(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  showResult({ kind: 'searching', isbn: '…' });
  try {
    const isbn = await readIsbnFromPhoto(file);
    if (!isbn) { feedback('error'); showResult({ kind: 'error', code: 'photo_no_code' }); return; }
    await handleIsbn(isbn);
  } catch (err) { showResult({ kind: 'error', code: err.code || 'photo_unreadable' }); }
}

// Clics propres à l'onglet Scanner. Renvoie true si le clic est traité ici.
export function scanClick(tg) {
  const d = tg.dataset;
  if (tg.id === 'b-torch' || tg.id === 'b-lock') {
    if (!live) return true;
    const isTorch = tg.id === 'b-torch';
    const on = !(isTorch ? torch : locked);
    (isTorch ? live.controls.setTorch(on) : live.controls.setLock(on)).then(() => {
      if (isTorch) torch = on; else locked = on;
      drawTools();
    }, (e) => { console.warn('[scan]', e); toast(t(isTorch ? 'scan.torchFail' : 'scan.focusFail')); });
    return true;
  }
  if (tg.id === 'b-isbnx') {
    $('#isbn').value += 'X';
    tg.hidden = true;
    scanSubmit($('#f-isbn'));
    return true;
  }
  if (tg.id === 'b-target') {
    if (S.target) { S.target = null; render(); return true; }
    openPicker(t('lib.target.pick'), (shelfId) => { S.target = shelfId; closeSheet(); render(); });
    return true;
  }
  if (d.manual) { openManual(d.manual, addBook); return true; }
  if (d.report) {
    tg.disabled = true;
    repo.reportMissing(d.report).then(() => {
      if (result?.kind === 'notfound' && result.isbn === d.report) showResult({ ...result, reported: true });
      toast(t('lib.reported.toast'));
    }, (err) => { tg.disabled = false; toastError(err); });
    return true;
  }
  if (d.undoadd) {
    const it = L.item(d.undoadd);
    L.remove(d.undoadd).then(() => { result = null; if (S.view === 'scan') showResult(null); toast(t('lib.addUndone', { title: it.book.title })); }, toastError);
    return true;
  }
  return false;
}

export function scanSubmit(form) {
  if (form.id !== 'f-isbn') return false;
  const input = $('#isbn');
  const v = input.value;
  input.value = '';
  $('#b-isbnx').hidden = true;
  input.blur();
  handleIsbn(v);
  return true;
}

