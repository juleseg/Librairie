// Notifications sur le téléphone (Web Push, 0.13.0).
// Au démarrage : crée la paire de clés VAPID si besoin (rangée dans private.vapid).
// Ensuite : écoute « librairie_push » (déclencheur sur public.notifications) et envoie chaque nouvelle
// notification aux appareils abonnés de son destinataire, si ses réglages du dashboard le permettent
// (notifs.mjs). Un abonnement expiré (404, 410) est effacé.
import pg from 'pg';
import * as webpush from 'web-push';
import { journal } from './journal.mjs';

const TEXT = {
  fr: {
    friend_request: (n) => `${n} t'a demandé en ami.`,
    friend_accepted: (n) => `${n} a accepté ta demande d'ami.`,
    borrow_request: (n, b) => `${n} aimerait t'emprunter « ${b} ».`,
    borrow_accepted: (n, b) => `${n} accepte de te prêter « ${b} ».`,
    borrow_declined: (n, b) => `${n} ne peut pas te prêter « ${b} » pour l'instant.`,
    return_request: (n, b) => `${n} aimerait récupérer « ${b} ».`,
    loan_new: (n, b) => `${n} t'a prêté « ${b} ».`,
    loan_returned: (n, b) => `${n} a bien récupéré « ${b} ».`,
    shared_with_you: (n, b, w) => (w ? `${n} partage « ${w} » avec toi.` : `${n} partage toute sa maison avec toi.`),
    link_accepted: (n, b, w) => (w ? `${n} a accepté ton invitation : vous rangez « ${w} » ensemble.` : `${n} a accepté ton invitation.`),
    lent_your_book: (n, b, w) => `${n} a prêté ton livre « ${b} » à ${w}.`,
    book_found: (n, b) => `Bonne nouvelle : « ${b} » a été retrouvé. S'il n'était pas déjà chez toi, il t'attend dans « À ranger ».`,
    announcement: () => 'Message de Librairie',
    someone: 'Quelqu\'un', book: 'un livre',
  },
  en: {
    friend_request: (n) => `${n} sent you a friend request.`,
    friend_accepted: (n) => `${n} accepted your friend request.`,
    borrow_request: (n, b) => `${n} would like to borrow “${b}”.`,
    borrow_accepted: (n, b) => `${n} agrees to lend you “${b}”.`,
    borrow_declined: (n, b) => `${n} can't lend you “${b}” right now.`,
    return_request: (n, b) => `${n} would like “${b}” back.`,
    loan_new: (n, b) => `${n} lent you “${b}”.`,
    loan_returned: (n, b) => `${n} got “${b}” back.`,
    shared_with_you: (n, b, w) => (w ? `${n} shares “${w}” with you.` : `${n} shares their whole home with you.`),
    link_accepted: (n, b, w) => (w ? `${n} accepted your invitation: you now shelve “${w}” together.` : `${n} accepted your invitation.`),
    lent_your_book: (n, b, w) => `${n} lent your book “${b}” to ${w}.`,
    book_found: (n, b) => `Good news: “${b}” was found. If you didn't already have it, it's waiting in “To shelve”.`,
    announcement: () => 'Message from Librairie',
    someone: 'Someone', book: 'a book',
  },
};

export function compose(n, lang) {
  const T = TEXT[lang] || TEXT.fr;
  const line = (T[n.kind] || T.announcement)(n.actor_name || T.someone, n.book_title || T.book, n.message || '');
  if (n.kind === 'announcement') return { title: line, body: n.message || '' };
  // Partage, livre prêté par une autre : le message est déjà dans la phrase.
  if (['shared_with_you', 'link_accepted', 'lent_your_book', 'book_found'].includes(n.kind)) return { title: 'Librairie', body: line };
  return { title: 'Librairie', body: n.message ? `${line}\n« ${n.message} »` : line };
}

// Texte donné au dashboard, qui peut l'envoyer par e-mail : ni le petit mot écrit par un ami, ni le nom d'une
// personne hors de l'appli (privé, 0.25.0). Seule une annonce porte son message.
export function forDashboard(n, lang) {
  const T = TEXT[lang] || TEXT.fr;
  if (n.kind === 'announcement') return { titre: lang === 'en' ? 'New message' : 'Nouveau message', texte: n.message || '' };
  if (n.kind === 'lent_your_book') {
    const [who, book] = [n.actor_name || T.someone, n.book_title || T.book];
    return { titre: lang === 'en' ? `${who} lent your book “${book}”.` : `${who} a prêté ton livre « ${book} ».`, texte: '' };
  }
  const shared = ['shared_with_you', 'link_accepted'].includes(n.kind);
  return { titre: compose({ ...n, message: shared ? n.message : '' }, lang).body, texte: '' };
}

async function ensureKeys(pool) {
  const { rows } = await pool.query('select public_key, private_key from private.vapid where id');
  if (rows[0]) return rows[0];
  const k = webpush.generateVAPIDKeys();
  await pool.query('insert into private.vapid (public_key, private_key) values ($1, $2) on conflict do nothing', [k.publicKey, k.privateKey]);
  return (await pool.query('select public_key, private_key from private.vapid where id')).rows[0];
}

export async function deliver(pool, id, send, notifs = null) {
  const { rows: [n] } = await pool.query(
    `select n.user_id, n.kind, n.message, private.display_name(n.actor) as actor_name, b.title as book_title,
            coalesce((select a."accountId" from neon_auth.account a
                       where a."providerId" = 'nuagepean' and a."userId" = n.user_id order by a."createdAt" limit 1),
                     case when u."emailVerified" then u.email end) as compte
       from public.notifications n
       join neon_auth."user" u on u.id = n.user_id
       left join public.books b on b.id = n.book_id
      where n.id = $1`, [id]);
  if (!n) return;
  const { rows: subs } = await pool.query('select endpoint, p256dh, auth, lang from public.push_subscriptions where user_id = $1', [n.user_id]);
  // Demandé même sans appareil abonné : la personne a peut-être choisi l'e-mail, que le dashboard envoie.
  if (notifs && !(await notifs.ask({ kind: n.kind, compte: n.compte, ...forDashboard(n, subs[0]?.lang) }))) return;
  await Promise.all(subs.map(async (s) => {
    const payload = JSON.stringify({ ...compose(n, s.lang), tag: `${n.kind}:${id}`, url: './?tab=friends' });
    try {
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'normal' });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await pool.query('delete from public.push_subscriptions where endpoint = $1', [s.endpoint]);
      } else {
        console.warn(`[push] envoi refusé (${e.statusCode || e.message})`);
        journal('warn', 'push_echec', `Notification sur le téléphone non envoyée (${e.statusCode || e.message})`, { details: { kind: n.kind } });
      }
    }
  }));
}

export async function startPush({ databaseUrl, pool, publicUrl, notifs = null, send = webpush.sendNotification }) {
  const keys = await ensureKeys(pool);
  webpush.setVapidDetails(publicUrl, keys.public_key, keys.private_key);
  const listen = async () => {
    const client = new pg.Client({ connectionString: databaseUrl });
    client.on('notification', (m) => { deliver(pool, m.payload, send, notifs).catch((e) => console.warn('[push]', e.message)); });
    client.on('error', (e) => {
      console.warn(`[push] connexion perdue (${e.message}), nouvel essai dans 5 s`);
      client.end().catch(() => {});
      setTimeout(() => listen().catch(() => {}), 5000);
    });
    try {
      await client.connect();
      await client.query('listen librairie_push');
      console.log('[push] prêt');
    } catch (e) {
      client.emit('error', e);
    }
  };
  await listen();
}
