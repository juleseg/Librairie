// Notifications sur le téléphone (Web Push, 0.13.0). Seulement sur le serveur (TrueNAS) :
// le service de comptes envoie chaque nouvelle notification de l'onglet Amis aux appareils abonnés.
// Android : marche dans Chrome et dans l'appli installée. iPhone : seulement dans l'appli installée (iOS 16.4+).
import { ON_SERVER } from './config.js';
import { repo } from './data/repo.js';
import { getLang } from './i18n.js';

const DISMISS = 'librairie.push.dismissed';

export const pushSupported = () => ON_SERVER && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function currentSub() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

// 'unsupported' | 'denied' | 'on' | 'off'
export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  try { return (await currentSub()) ? 'on' : 'off'; } catch { return 'off'; }
}

const b64 = (s) => {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const save = (sub) => {
  const j = sub.toJSON();
  return repo.savePushSubscription({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, lang: getLang() });
};

// Demande l'autorisation puis abonne cet appareil. Renvoie le nouvel état.
export async function enablePush() {
  if (!pushSupported()) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const key = await repo.pushPublicKey();
  if (!key) throw Object.assign(new Error('push_unavailable'), { code: 'push_unavailable' });
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
  await save(sub);
  localStorage.removeItem(DISMISS);
  return 'on';
}

export async function disablePush() {
  const sub = pushSupported() ? await currentSub().catch(() => null) : null;
  if (!sub) return 'off';
  await repo.deletePushSubscription(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
  return 'off';
}

// À chaque ouverture : l'abonnement de cet appareil suit le compte connecté (et la langue).
export async function refreshPush() {
  if ((await pushState()) !== 'on') return;
  const sub = await currentSub().catch(() => null);
  if (sub) save(sub).catch(() => {});
}

// Déconnexion : ce téléphone ne reçoit plus les notifications de ce compte.
export async function forgetPush() {
  const sub = pushSupported() ? await currentSub().catch(() => null) : null;
  if (sub) await repo.deletePushSubscription(sub.endpoint).catch(() => {});
}

export const pushDismissed = () => localStorage.getItem(DISMISS) === '1';
export const dismissPush = () => localStorage.setItem(DISMISS, '1');

// Clic sur une notification alors que l'appli est ouverte : le service worker demande d'aller dans Amis.
export function onPushOpen(fn) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'open-friends') fn(); });
  }
}
