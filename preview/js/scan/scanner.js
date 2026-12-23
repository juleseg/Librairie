// Lecture du code-barres ISBN (EAN-13) : caméra en direct ou photo, avec le même moteur.
// Moteur : BarcodeDetector natif s'il sait lire ean_13, sinon barcode-detector (ZXing en WebAssembly)
// figé dans vendor/, avec son fichier .wasm servi par le site (aucun CDN).
import { isbnFromCode } from '../books/isbn.js';

// Le code du livre d'abord, à chaque image ; les autres codes (QR code, étiquettes) une image sur quatre,
// pour ne pas ralentir la lecture.
const MAIN = ['ean_13'];
const OTHERS = ['qr_code', 'data_matrix', 'code_128', 'code_39'];
const INTERVAL_MS = 100;
const CONFIRM_MS = 1500;   // la 2e lecture identique doit arriver dans ce délai
const WASM_URL = new URL('../../vendor/zxing_reader.wasm', import.meta.url).href;

let detectorPromise = null;

// Les erreurs du navigateur (DOMException) ont un « code » en lecture seule : on les enveloppe.
const withCode = (code, cause) => Object.assign(new Error(code), { code, cause });

// Formats lus par le détecteur du navigateur, ou null s'il ne lit pas l'EAN-13.
async function nativeFormats() {
  try {
    if (!('BarcodeDetector' in globalThis)) return null;
    const formats = await globalThis.BarcodeDetector.getSupportedFormats();
    return formats.includes('ean_13') ? formats : null;
  } catch { return null; }
}

// { main, others } : others vaut null si le navigateur ne lit aucun autre code.
export function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const native = await nativeFormats();
      if (native) {
        const more = OTHERS.filter((f) => native.includes(f));
        return {
          main: new globalThis.BarcodeDetector({ formats: MAIN }),
          others: more.length ? new globalThis.BarcodeDetector({ formats: more }) : null,
        };
      }
      const { BarcodeDetector, prepareZXingModule } = await import('../../vendor/barcode-detector.js');
      await prepareZXingModule({
        overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? WASM_URL : prefix + path) },
        fireImmediately: true,
      });
      return { main: new BarcodeDetector({ formats: MAIN }), others: new BarcodeDetector({ formats: OTHERS }) };
    })().catch((e) => { detectorPromise = null; throw withCode('scanner_unavailable', e); });
  }
  return detectorPromise;
}

// Premier ISBN valide parmi les codes lus, toujours en 13 chiffres.
const firstIsbn = (codes) => (codes || []).map((c) => isbnFromCode(c.rawValue)).find(Boolean) || null;

// Partie de l'image visible à l'écran (la vidéo est recadrée par object-fit: cover), en pixels vidéo.
export function visibleRect(vw, vh, bw, bh) {
  if (!vw || !vh || !bw || !bh) return { x: 0, y: 0, w: vw, h: vh };
  const scale = Math.max(bw / vw, bh / vh);
  const w = Math.min(vw, bw / scale);
  const h = Math.min(vh, bh / scale);
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}

// ---- Flash et mise au point ----
// Android (Chrome) : flash et mise au point. iPhone (Safari) : flash seulement, la mise au point reste automatique.
// Chaque appel renvoie tout l'état dans un seul bloc : un réglage absent peut être remis à zéro par le navigateur.
const REFOCUS_MS = 3000;

export function cameraControls(track) {
  let torch = false;
  let locked = false;
  let point = null;
  let timer = null;
  let queue = Promise.resolve();
  const caps = () => { try { return track.getCapabilities?.() || {}; } catch { return {}; } };
  const modes = () => { const m = caps().focusMode; return Array.isArray(m) ? m : []; };
  const canTorch = () => { const v = caps().torch; return Array.isArray(v) ? v.includes(true) : !!v; };
  const canFocus = () => modes().includes('single-shot') || (modes().includes('manual') && !!caps().focusDistance);

  const settings = (hold) => {
    const set = {};
    if (canTorch()) set.torch = torch;
    if (canFocus()) {
      if (!hold) {
        if (modes().includes('continuous')) set.focusMode = 'continuous';
      } else if (modes().includes('single-shot')) {   // une mise au point, puis l'objectif ne bouge plus
        set.focusMode = 'single-shot';
        if (point) set.pointsOfInterest = [point];
      } else {
        const d = track.getSettings?.().focusDistance;
        if (d != null) { set.focusMode = 'manual'; set.focusDistance = d; }
      }
    }
    return set;
  };
  // Un réglage à la fois : deux appels qui se croisent s'annuleraient.
  const apply = (hold = locked) => {
    queue = queue.catch(() => {}).then(async () => {
      if (track.readyState === 'ended') return;
      const set = settings(hold);
      if (Object.keys(set).length) await track.applyConstraints({ advanced: [set] });
    });
    return queue;
  };

  return {
    can: () => ({ torch: canTorch(), focus: canFocus() }),
    apply: () => apply(),
    async setTorch(on) {
      const before = torch;
      torch = !!on;
      try { await apply(); } catch (e) { torch = before; throw e; }
    },
    async setLock(on) {
      clearTimeout(timer);
      const before = locked;
      locked = !!on;
      if (!locked) point = null;
      try { await apply(); } catch (e) { locked = before; throw e; }
    },
    // Mise au point sur un point de l'image (0 à 1). Sans verrou, l'automatique reprend après 3 secondes.
    async focusAt(x, y) {
      clearTimeout(timer);
      point = { x, y };
      await apply(true);
      if (!locked) timer = setTimeout(() => { point = null; apply().catch(() => {}); }, REFOCUS_MS);
    },
    stop: () => clearTimeout(timer),
  };
}

// ---- Caméra en direct ----

const cameraError = (e) => {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'camera_denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'camera_missing';
  if (name === 'NotReadableError' || name === 'AbortError') return 'camera_busy';
  return 'camera_unavailable';
};

// Démarre la caméra arrière dans <video> et appelle onIsbn(isbn) après 2 lectures identiques de suite.
// Renvoie { stop, controls } (flash et mise au point). La caméra est coupée dès la lecture réussie.
// continuous : la caméra reste allumée ; onIsbn est attendu (lecture suivante seulement après),
// et le même ISBN n'est pas relu avant 15 secondes (sauf si un autre livre a été lu entre-temps).
export async function startLiveScan(video, { onIsbn, onError, continuous = false }) {
  if (!navigator.mediaDevices?.getUserMedia) throw withCode('camera_unavailable');
  const { main, others } = await getDetector();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (e) {
    throw withCode(cameraError(e), e);
  }
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  await video.play().catch(() => {});

  let stopped = false;
  let last = null;
  let lastAt = 0;
  let turn = 0;
  const controls = cameraControls(stream.getVideoTracks()[0]);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let lastFired = null;
  let firedAt = 0;
  let timer = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    controls.stop();
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };

  // Seulement ce qui est visible à l'écran : moins de pixels à lire, donc plus rapide et plus précis.
  const frame = () => {
    const r = visibleRect(video.videoWidth, video.videoHeight, video.clientWidth, video.clientHeight);
    const w = Math.round(r.w); const h = Math.round(r.h);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, w, h);
    return canvas;
  };

  const tick = async () => {
    if (stopped) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        const img = frame();
        let isbn = firstIsbn(await main.detect(img));
        if (!isbn && others && ++turn % 4 === 0) isbn = firstIsbn(await others.detect(img));
        if (stopped) return;
        const now = Date.now();
        if (isbn && isbn === last && now - lastAt < CONFIRM_MS) {
          if (!continuous) { stop(); onIsbn(isbn); return; }
          if (isbn !== lastFired || Date.now() - firedAt > 15000) {
            lastFired = isbn; firedAt = Date.now();
            try { await onIsbn(isbn); } catch (e) { console.error('[scan]', e); }
            firedAt = Date.now();
            if (stopped) return;
          }
        }
        // Une image floue entre deux lectures n'annule plus la première ; un autre ISBN, si.
        if (isbn) { last = isbn; lastAt = Date.now(); }
      }
    } catch (e) {
      console.error('[scan]', e);
      stop();
      onError?.(withCode('scanner_unavailable', e));
      return;
    }
    timer = setTimeout(tick, INTERVAL_MS);
  };
  tick();
  return { stop, controls };
}

// ---- Photo ----

// Lit l'ISBN sur une photo (fichier image). Essaie l'image réduite (rapide), puis en taille réelle.
export async function readIsbnFromPhoto(file) {
  const { main, others } = await getDetector();
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch (e) { throw withCode('photo_unreadable', e); }
  try {
    for (const max of [1600, Infinity]) {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      let source = bitmap;
      if (scale < 1) {
        const c = document.createElement('canvas');
        c.width = Math.round(bitmap.width * scale);
        c.height = Math.round(bitmap.height * scale);
        c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
        source = c;
      }
      const isbn = firstIsbn(await main.detect(source)) || (others && firstIsbn(await others.detect(source)));
      if (isbn) return isbn;
      if (scale === 1) break;
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}
