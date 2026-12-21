// Envoi des codes à 6 chiffres. Sans SMTP réglé : le code s'affiche dans le journal (essais en local).
import nodemailer from 'nodemailer';
import { journal } from './journal.mjs';

const env = process.env;
const transport = env.SMTP_HOST
  ? nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 465),
    secure: Number(env.SMTP_PORT || 465) === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  })
  : null;

const SUBJECT = {
  'email-verification': 'Librairie : ton code de vérification / your verification code',
  'forget-password': 'Librairie : réinitialiser ton mot de passe / reset your password',
  'sign-in': 'Librairie : ton code de connexion / your sign-in code',
};

export async function sendCode(email, otp, type) {
  if (!transport) {
    console.log(`[mail] (pas de SMTP) code ${type} pour ${email} : ${otp}`);
    return;
  }
  const text = `Ton code : ${otp}\nIl est valable 15 minutes.\n\nYour code: ${otp}\nIt is valid for 15 minutes.\n\nSi tu n'as rien demandé, ignore ce message. / If you did not ask for it, ignore this message.`;
  try {
    await transport.sendMail({
      from: env.MAIL_FROM || env.SMTP_USER,
      to: email,
      subject: SUBJECT[type] || 'Librairie',
      text,
    });
  } catch (e) {
    journal('error', 'mail_echec', `E-mail de code (${type}) non envoyé : ${e.code || e.message}`, { user_email: email });
    throw e;
  }
}
