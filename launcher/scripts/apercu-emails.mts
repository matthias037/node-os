/**
 * Envoie un spécimen de chaque e-mail de la plateforme, pour en juger la forme
 * dans un vrai client de messagerie.
 *
 *   cd launcher
 *   SMTP_PASSWORD='…' npx tsx --conditions=react-server scripts/apercu-emails.mts
 *
 * ── Pourquoi `--conditions=react-server` ────────────────────────────────────
 *
 * Les modules d'e-mail commencent par `import "server-only"`, qui LÈVE une
 * exception hors d'un contexte serveur — c'est tout son rôle : empêcher qu'un
 * fichier manipulant des secrets parte dans le paquet du navigateur. Cette
 * condition de résolution est celle que Next pose côté serveur ; elle fait
 * pointer `server-only` vers son module vide.
 *
 * ── Pourquoi ce script n'a pas de gabarit à lui ─────────────────────────────
 *
 * Il appelle les MÊMES fonctions que l'application. Recopier le HTML ici
 * donnerait un aperçu qui cesserait de ressembler aux vrais messages au premier
 * correctif — c'est-à-dire un aperçu qui ment.
 *
 * ⚠️  Il ENVOIE réellement. Le destinataire est la boîte de la plateforme
 *     elle-même (`MAIL_FROM`), jamais un paramètre : un script d'aperçu qui
 *     accepte une adresse arbitraire est un relais de courrier.
 */

import { envoyerInvitation } from "@/lib/mail/invitation";
import { envoyerReinitialisation } from "@/lib/mail/reinitialisation";
import { envoyerCodeVerification } from "@/lib/mail/code-verification";
import { diagnosticMail } from "@/lib/mail/mailer";

/** Adresse nue de `MAIL_FROM`, qui peut valoir `NØDE OS <a@b.fr>`. */
function destinataire(): string {
  const brut = process.env.MAIL_FROM ?? "";
  const entreChevrons = brut.match(/<([^>]+)>/);
  return (entreChevrons ? entreChevrons[1] : brut).trim();
}

const cible = destinataire();
if (!cible) {
  console.error("MAIL_FROM absent : impossible de savoir où envoyer les spécimens.");
  process.exit(1);
}

const etat = diagnosticMail();
console.log(`  configuration : ${etat.ok ? "OK" : "PROBLÈME"} — ${etat.detail}`);
if (!etat.ok) process.exit(1);
console.log(`  destinataire  : ${cible}\n`);

// Dans une heure : les gabarits affichent une échéance, elle doit être lisible.
const dans1h = new Date(Date.now() + 60 * 60 * 1000);
const dans14j = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

const envois: [string, () => Promise<boolean>][] = [
  [
    "1/3 — invitation à rejoindre un espace",
    () =>
      envoyerInvitation({
        destinataire: cible,
        entreprise: "NODE-TECH",
        invitePar: "Matthias Vandewalle",
        lien: "https://node-tech.eu/register?invitation=SPECIMEN-aucun-compte-ne-sera-cree",
        expiresAt: dans14j,
      }),
  ],
  [
    "2/3 — réinitialisation de mot de passe",
    () =>
      envoyerReinitialisation({
        destinataire: cible,
        prenom: "Matthias",
        entreprise: "NODE-TECH",
        lien: "https://node-tech.eu/reinitialiser?jeton=SPECIMEN-ce-lien-ne-fonctionne-pas",
        expireLe: dans1h,
      }),
  ],
  ["3/3 — code de vérification d'adresse", () => envoyerCodeVerification(cible, "314071")],
];

for (const [titre, envoyer] of envois) {
  const parti = await envoyer();
  console.log(`  ${parti ? "✓" : "✘"} ${titre}`);
  if (!parti) process.exitCode = 1;
}

console.log(`\n  Les trois spécimens portent des liens factices : aucun n'ouvre quoi que ce soit.`);
