// Lecture du code-barres ISBN (EAN-13) : caméra en direct ou photo, avec le même moteur.
// Moteur : BarcodeDetector natif s'il sait lire ean_13, sinon barcode-detector (ZXing en WebAssembly)
// figé dans vendor/, avec son fichier .wasm servi par le site (aucun CDN).
import { isIsbn13 } from '../books/isbn.js';

const FORMATS = ['ean_13'];
const INTERVAL_MS = 150;
const WASM_URL = new URL('../../vendor/zxing_reader.wasm', import.meta.url).href;

let detectorPromise = null;

// Les erreurs du navigateur (DOMException) ont un « code » en lecture seule : on les enveloppe.
const withCode = (code, cause) => Object.assign(new Error(code), { code, cause });

async function nativeSupported() {
  try {
    if (!('BarcodeDetector' in globalThis)) return false;
    const formats = await globalThis.BarcodeDetector.getSupportedFormats();
    return formats.includes('ean_13');
  } catch { return false; }
}

export function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if (await nativeSupported()) return new globalThis.BarcodeDetector({ formats: FORMATS });
      const { BarcodeDetector, prepareZXingModule } = await import('../../vendor/barcode-detector.js');
      await prepareZXingModule({
        overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? WASM_URL : prefix + path) },
        fireImmediately: true,
      });
      return new BarcodeDetector({ formats: FORMATS });
    })().catch((e) => { detectorPromise = null; throw withCode('scanner_unavailable', e); });
  }
  return detectorPromise;
}

// Premier ISBN valide (978/979 + clé de contrôle) parmi les codes lus.
const firstIsbn = (codes) => (codes || []).map((c) => c.rawValue).find(isIsbn13) || null;

// ---- Caméra en direct ----

const cameraError = (e) => {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'camera_denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'camera_missing';
  if (name === 'NotReadableError' || name === 'AbortError') return 'camera_busy';
  return 'camera_unavailable';
};

// Démarre la caméra arrière dans <video> et appelle onIsbn(isbn) après 2 lectures identiques de suite.
// Renvoie { stop }. La caméra est coupée dès la lecture réussie.
// continuous : la caméra reste allumée ; onIsbn est attendu (lecture suivante seulement après),
// et le même ISBN n'est pas relu avant 15 secondes (sauf si un autre livre a été lu entre-temps).
export async function startLiveScan(video, { onIsbn, onError, continuous = false }) {
  if (!navigator.mediaDevices?.getUserMedia) throw withCode('camera_unavailable');
  const detector = await getDetector();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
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
  let lastFired = null;
  let firedAt = 0;
  let timer = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };

  const tick = async () => {
    if (stopped) return;
    try {
      if (video.readyState >= 2) {
        const isbn = firstIsbn(await detector.detect(video));
        if (isbn && isbn === last) {
          if (!continuous) { stop(); onIsbn(isbn); return; }
          if (isbn !== lastFired || Date.now() - firedAt > 15000) {
            lastFired = isbn; firedAt = Date.now();
            try { await onIsbn(isbn); } catch (e) { console.error('[scan]', e); }
            firedAt = Date.now();
            if (stopped) return;
          }
        }
        last = isbn;   // une lecture différente (ou aucune) remet le compteur à zéro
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
  return { stop };
}

// ---- Photo ----

// Lit l'ISBN sur une photo (fichier image). Essaie l'image réduite (rapide), puis en taille réelle.
export async function readIsbnFromPhoto(file) {
  const detector = await getDetector();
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
      const isbn = firstIsbn(await detector.detect(source));
      if (isbn) return isbn;
      if (scale === 1) break;
    }
    return null;
  } finally {
    bitmap.close?.();
  }
}
