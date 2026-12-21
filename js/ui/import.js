// Importer ses livres depuis un export (0.14.0, demande de Biboune) : Goodreads, The StoryGraph
// ou un tableur CSV (titre, auteur, ISBN). Les livres arrivent dans « À ranger ».
// Chaque ISBN est cherché comme au scan (catalogue de la base, BnF, Open Library, Google Books) ;
// sans résultat ou sans ISBN, la fiche est faite avec le titre et l'auteur du fichier.
import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { esc } from './dom.js';
import { lookupBook } from '../books/lookup.js';
import { readExport } from '../books/importfile.js';
import { normalize } from '../domain/books.js';
import { L, go, openSheet, closeSheet, toast, errText } from './lib.js';

const MAX = 2000;
const PARALLEL = 3;
let st = null;   // { file, kind, books, ownedOnly, hasOwned, running, stop, done, added, already, failed }

const $ = (sel) => document.querySelector(sel);
const chosen = () => (st.ownedOnly && st.hasOwned ? st.books.filter((b) => b.owned) : st.books).slice(0, MAX);

export function openImport() {
  if (st?.running) return show();
  st = null;
  show();
}

function show() {
  let body;
  if (!st) {
    body = `<p class="hint">${t('import.help')}</p>
      <ul class="imp-how"><li>${t('import.how.goodreads')}</li><li>${t('import.how.storygraph')}</li><li>${t('import.how.other')}</li></ul>
      <label class="btn wide">${t('import.choose')}<input type="file" id="imp-file" accept=".csv,text/csv,text/plain,.txt" hidden></label>`;
  } else if (st.error) {
    body = `<p class="err">${esc(st.error)}</p>
      <label class="btn alt wide">${t('import.other')}<input type="file" id="imp-file" accept=".csv,text/csv,text/plain,.txt" hidden></label>`;
  } else if (!st.running && !st.done) {
    const n = chosen().length;
    const owned = st.books.filter((b) => b.owned).length;
    body = `<p><b>${esc(st.file)}</b><br>${esc(t(`import.kind.${st.kind}`))} · ${esc(t('import.found', { n: st.books.length }))}${st.hasOwned ? ` · ${esc(t('import.owned', { n: owned }))}` : ''}</p>
      ${st.hasOwned ? `<div class="tg"><div>${t('import.ownedOnly')}<small>${t('import.ownedOnlyHelp')}</small></div>
        <button type="button" class="sw" role="switch" id="imp-owned" aria-checked="${st.ownedOnly}" aria-label="${esc(t('import.ownedOnly'))}"></button></div>` : ''}
      ${st.books.length > MAX ? `<p class="hint">${esc(t('import.max', { n: MAX }))}</p>` : ''}
      <p class="hint">${t('import.where')}</p>
      <button type="button" class="btn wide" id="imp-go"${n ? '' : ' disabled'}>${esc(t('import.go', { n }))}</button>
      <label class="lnk">${t('import.other')}<input type="file" id="imp-file" accept=".csv,text/csv,text/plain,.txt" hidden></label>`;
  } else {
    const total = st.todo.length;
    const doneN = st.added + st.already + st.failed.length;
    const pct = total ? Math.round((doneN / total) * 100) : 100;
    body = `<div class="imp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
      <p>${esc(t('import.progress', { done: doneN, total }))}</p>
      <p class="hint">${esc(t('import.added', { n: st.added }))}${st.already ? ` · ${esc(t('import.already', { n: st.already }))}` : ''}${st.failed.length ? ` · ${esc(t('import.failed', { n: st.failed.length }))}` : ''}</p>
      ${st.done && st.failed.length ? `<details><summary>${t('import.failedList')}</summary><ul class="imp-how">${st.failed.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></details>` : ''}
      ${st.running ? `<button type="button" class="btn alt wide" id="imp-stop">${t('import.stop')}</button>`
    : `<button type="button" class="btn wide" id="imp-see">${t('import.see')}</button>`}`;
  }
  openSheet(`<h2>${t('import.title')}</h2>${body}`);
}

// Le panneau peut avoir été fermé pendant l'import : on ne le redessine que s'il est encore ouvert.
const refresh = () => { if ($('#imp-stop') || $('#imp-see')) show(); };

export function importChange(el) {
  if (el.id !== 'imp-file') return false;
  const file = el.files?.[0];
  if (!file) return true;
  file.text().then((text) => {
    const r = readExport(text);
    if (!r.books.length) st = { error: t(r.kind === 'unknown' ? 'import.unknown' : 'import.empty') };
    else st = { file: file.name, kind: r.kind, books: r.books, hasOwned: r.hasOwned, ownedOnly: r.hasOwned && r.books.some((b) => b.owned) };
    show();
  }, () => { st = { error: t('import.unreadable') }; show(); });
  return true;
}

export function importClick(tg) {
  if (tg.id === 'imp-owned') { st.ownedOnly = !st.ownedOnly; show(); return true; }
  if (tg.id === 'imp-go') { run(); return true; }
  if (tg.id === 'imp-stop') { st.stop = true; tg.disabled = true; return true; }
  if (tg.id === 'imp-see') { closeSheet(); st = null; go('house'); return true; }
  return false;
}

async function run() {
  Object.assign(st, { todo: chosen(), running: true, done: false, stop: false, added: 0, already: 0, failed: [] });
  show();
  let next = 0;
  const worker = async () => {
    while (!st.stop && next < st.todo.length) {
      const b = st.todo[next++];
      try {
        if (await importOne(b)) st.added++; else st.already++;
      } catch (e) {
        st.failed.push(`${b.title || b.isbn} : ${errText(e?.code || 'unknown')}`);
      }
      refresh();
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  Object.assign(st, { running: false, done: true });
  if ($('#imp-stop')) show(); else toast(t('import.doneToast', { n: st.added }));
}

// true = ajouté, false = déjà dans la bibliothèque.
async function importOne(b) {
  if (b.isbn && L.findByIsbn(b.isbn)) return false;
  const key = normalize(b.title);
  if (!b.isbn && key && L.items.some((i) => normalize(i.book.title) === key)) return false;
  let book = null;
  if (b.isbn) {
    const found = await lookupBook(b.isbn).catch(() => ({ book: null }));
    if (found.book) book = found.book.id ? found.book : await repo.saveBook(found.book);
  }
  if (!book) {
    if (!b.title) throw Object.assign(new Error('not_found'), { code: 'import_notitle' });
    book = await repo.saveBook({ isbn: b.isbn, title: b.title, authors: b.authors, source: 'manual' });
  }
  if (L.items.some((i) => i.book.id === book.id)) return false;
  await L.addBook(book, null);
  return true;
}
