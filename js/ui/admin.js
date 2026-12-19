// Page d'administration : livres signalés introuvables (ISBN scannés), avec nouvelle recherche
// dans chaque catalogue pour voir lesquels sont à jour. Réservée aux comptes de private.admins.
import { repo } from '../data/repo.js';
import { t, getLang } from '../i18n.js';
import { esc } from './dom.js';
import { askAll, order } from '../books/sources.js';
import { S, go, errText, toast, toastError, ICON } from './lib.js';

const $ = (s) => document.querySelector(s);
let rows = null;          // liste chargée, ou null
let loadError = null;
const checks = {};        // isbn → { running } | { results, errors }

const date = (d) => (d ? new Date(d).toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

async function load() {
  try { rows = await repo.missingReports(); loadError = null; } catch (e) { rows = []; loadError = e.code || 'unknown'; }
  if (S.view === 'admin') adminView();
}

function checkBlock(isbn) {
  const c = checks[isbn];
  if (!c) return '';
  if (c.running) return `<div class="ck"><span class="spin" aria-hidden="true"></span>${t('admin.checking')}</div>`;
  return `<ul class="ck">${order(isbn).map((n) => {
    const b = c.results[n];
    const state = c.errors[n] ? `<span class="ko">${esc(t('admin.unreachable'))}</span>`
      : b ? `<span class="okk">✓</span> ${esc(b.title)}${b.authors?.length ? ` · ${esc(b.authors.join(', '))}` : ''}${b.cover_url ? ` · ${t('admin.hasCover')}` : ''}`
        : `<span class="ko">${t('admin.absent')}</span>`;
    return `<li><b>${t(`source.${n}`)}</b> ${state}</li>`;
  }).join('')}</ul>`;
}

export function adminView() {
  $('#lh').innerHTML = `<button type="button" class="ib" id="b-back" aria-label="${esc(t('lib.back'))}">${ICON.back}</button><h1>${t('admin.title')}</h1>`;
  const lm = $('#lm');
  if (rows === null) { lm.innerHTML = `<p class="hint pad"><span class="spin" aria-hidden="true"></span></p>`; load(); return; }
  const open = rows.filter((r) => !r.resolved);
  const head = `<p class="hint pad">${t('admin.help')}</p><p class="hint pad">${t('admin.sources')}</p>`;
  if (loadError) { lm.innerHTML = `${head}<p class="err pad">${esc(errText(loadError))}</p>`; return; }
  if (!rows.length) { lm.innerHTML = `${head}<p class="pad">${t('admin.empty')}</p>`; return; }
  lm.innerHTML = `${head}<div class="pad"><b>${esc(t('admin.count', { n: open.length, total: rows.length }))}</b></div>
    <ul class="adm">${rows.map((r) => `<li class="${r.resolved ? 'done' : ''}">
      <div class="l1"><b class="mono">${r.isbn}</b>${r.resolved ? `<span class="pill">${t('admin.resolved')}</span>` : ''}</div>
      <div class="hint">${esc(t(r.reports === 1 ? 'admin.reports.one' : 'admin.reports.other', { n: r.reports, date: date(r.lastAt) }))}</div>
      ${r.notes.length ? `<div>${r.notes.map((n) => `« ${esc(n)} »`).join('<br>')}</div>` : ''}
      <div class="hint">${r.bookTitle ? esc(t('admin.inBase', { title: r.bookTitle, source: t(`source.${r.bookSource}`) })) : t('admin.notInBase')}</div>
      ${checkBlock(r.isbn)}
      <div class="row2"><button type="button" class="btn alt sm" data-recheck="${r.isbn}">${t('admin.recheck')}</button>
        <button type="button" class="btn alt sm" data-resolve="${r.isbn}" data-to="${r.resolved ? '0' : '1'}">${t(r.resolved ? 'admin.reopen' : 'admin.markResolved')}</button>
        <a class="btn alt sm" href="https://www.google.com/search?q=${r.isbn}" target="_blank" rel="noopener noreferrer">${t('admin.web')}</a></div>
    </li>`).join('')}</ul>`;
}

export function adminClick(tg) {
  const d = tg.dataset;
  if (d.recheck) {
    checks[d.recheck] = { running: true };
    adminView();
    askAll(d.recheck).then((r) => { checks[d.recheck] = r; if (S.view === 'admin') adminView(); });
    return true;
  }
  if (d.resolve) {
    tg.disabled = true;
    repo.resolveMissing(d.resolve, d.to === '1').then(() => { toast(t('admin.saved')); load(); }, (e) => { tg.disabled = false; toastError(e); });
    return true;
  }
  if (tg.id === 'b-back' && S.view === 'admin') { rows = null; go('house'); return true; }
  return false;
}
