import "server-only";

import { resolveMx } from "node:dns/promises";

import { FOURNISSEURS, type Fournisseur } from "@/config/messagerie";

/**
 * Cette adresse est-elle hébergée chez Microsoft 365 ?
 *
 * ── Pourquoi le demander ───────────────────────────────────────────────────
 *
 * `estMicrosoft()` ne reconnaît que les domaines de Microsoft lui-même
 * (outlook.com, hotmail.fr…). Or une entreprise sous Microsoft 365 écrit depuis
 * SON domaine : `contact@menuiserie-durand.fr` ne dit pas chez qui il est
 * hébergé. Sans cette question, la personne saisit son mot de passe, Microsoft
 * le refuse — il n'en accepte plus aucun — et elle conclut que notre produit
 * est cassé.
 *
 * Deux signes, du plus sûr au plus large :
 *   1. les serveurs qu'elle a saisis sont ceux de Microsoft ;
 *   2. le courrier de son domaine est reçu par Microsoft (son enregistrement MX).
 *
 * ⚠️  Un « non » ne prouve rien : un domaine peut faire filtrer son courrier par
 *     un tiers avant Microsoft, et son MX ne le montre pas. Un « oui », lui, est
 *     sûr. La question ne BLOQUE donc que sur un oui ; sur un non, la tentative
 *     suit son cours, et c'est le refus de Microsoft qui parlera.
 */

const SERVEURS_MICROSOFT = /(^|\.)(office365\.com|outlook\.com|outlook\.office\.com)$/i;
// Les deux formes du MX d'un domaine sous Microsoft 365. Celle des boîtes
// personnelles (`olc.protection…`) n'en est pas : elles ne se relient pas.
const MX_MICROSOFT = /\.(mail\.protection\.outlook\.com|mx\.microsoft)$/i;

export type ResoudreMx = (domaine: string) => Promise<Array<{ exchange: string }>>;

/** Le relevé MX, borné : une résolution qui traîne ne doit pas retenir le formulaire. */
const mxBorne: ResoudreMx = (domaine) =>
  Promise.race([
    resolveMx(domaine),
    new Promise<Array<{ exchange: string }>>((_, rejeter) => setTimeout(() => rejeter(new Error("délai")), 2500)),
  ]);

export async function chezMicrosoft365(
  adresse: string,
  serveurs: readonly string[] = [],
  resoudre: ResoudreMx = mxBorne,
): Promise<boolean> {
  if (serveurs.some((s) => SERVEURS_MICROSOFT.test(s.trim()))) return true;
  const domaine = adresse.split("@")[1]?.trim().toLowerCase();
  if (!domaine || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domaine)) return false;
  try {
    const mx = await resoudre(domaine);
    return mx.some((m) => MX_MICROSOFT.test(m.exchange.replace(/\.$/, "")));
  } catch {
    // Domaine sans MX, résolveur muet : on ne sait pas — donc on ne bloque pas.
    return false;
  }
}


/**
 * Chez qui ce domaine reçoit-il son courrier — parmi les hébergeurs dont on
 * connaît les serveurs ?
 *
 * ── Pourquoi le demander ───────────────────────────────────────────────────
 *
 * `contact@menuiserie-durand.fr` ne dit pas chez qui il est hébergé, et la
 * personne doit choisir son hébergeur ou taper le nom de ses serveurs. Un nom
 * faux est refusé en un instant — le mot de passe n'est même pas essayé — avec
 * un message qui ne dit pas lequel serait le bon (12/10/2026 : le propriétaire,
 * chez Hostinger, deux refus de suite). Le MX du domaine, lui, le sait.
 *
 * ⚠️  Seulement les hébergeurs où le MX désigne SANS AMBIGUÏTÉ les serveurs de
 *     la boîte. OVH n'y est pas : ses trois offres (MX Plan, E-mail Pro,
 *     Exchange) partagent des MX et pas leurs serveurs — un indice faux serait
 *     pire que pas d'indice. Comme plus haut : un « non » ne prouve rien.
 */
const MX_DES_HEBERGEURS: readonly { motif: RegExp; id: string }[] = [
  { motif: /(^|\.)hostinger\.com$/i, id: "hostinger" }, // mx1.hostinger.com, mx2.hostinger.com
  { motif: /(^|\.)mail\.gandi\.net$/i, id: "gandi" }, // spool.mail.gandi.net, fb.mail.gandi.net
  { motif: /(^|\.)ionos\.fr$/i, id: "ionos" }, // mx00.ionos.fr, mx01.ionos.fr
  { motif: /(^|\.)infomaniak\.(ch|com)$/i, id: "infomaniak" }, // mta-gw.infomaniak.ch
  { motif: /(^|\.)google(mail)?\.com$/i, id: "gmail" }, // aspmx.l.google.com, smtp.google.com
];

export async function hebergeurDuDomaine(adresse: string, resoudre: ResoudreMx = mxBorne): Promise<Fournisseur | null> {
  const domaine = adresse.split("@")[1]?.trim().toLowerCase();
  if (!domaine || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domaine)) return null;
  try {
    const mx = (await resoudre(domaine)).map((m) => m.exchange.replace(/\.$/, ""));
    // TOUS les MX doivent désigner le même hébergeur : un domaine qui fait
    // passer son courrier par deux maisons ne se devine pas.
    const ids = new Set(mx.map((hote) => MX_DES_HEBERGEURS.find((h) => h.motif.test(hote))?.id ?? null));
    if (mx.length === 0 || ids.size !== 1) return null;
    const [id] = ids;
    return FOURNISSEURS.find((f) => f.id === id) ?? null;
  } catch {
    return null;
  }
}

/**
 * Ce qu'on ajoute au refus quand les serveurs saisis ne sont pas ceux de
 * l'hébergeur du domaine — ou `null` s'il n'y a rien d'utile à dire.
 *
 * Un indice, pas une correction : on ne remplace jamais ce que la personne a
 * saisi. Et rien n'est dit quand elle a DÉJÀ les bons serveurs — le refus vient
 * alors d'ailleurs (son mot de passe), et parler de serveurs l'égarerait.
 */
export function indiceDHebergeur(
  hebergeur: Fournisseur | null,
  saisis: { imap: string; smtp: string; entrant: boolean; sortant: boolean },
): string | null {
  if (!hebergeur || !hebergeur.imap) return null;
  const meme = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();
  const receptionJuste = !saisis.entrant || meme(saisis.imap, hebergeur.imap);
  const envoiJuste = !saisis.sortant || meme(saisis.smtp, hebergeur.smtp);
  if (receptionJuste && envoiJuste) return null;
  return (
    `Le courrier de ce domaine est hébergé chez ${hebergeur.libelle} : choisissez « ${hebergeur.libelle} » sous ` +
    `« Votre hébergeur » — réception ${hebergeur.imap}, port ${hebergeur.imapPort} ; envoi ${hebergeur.smtp}, port ${hebergeur.smtpPort}.`
  );
}
