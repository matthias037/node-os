import type { GenreCanal } from "@/config/connecteurs";
import type { EtatAgenda } from "@/lib/agenda/etat";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import type { EtatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import type { Canal } from "@/lib/connecteurs/depot";
import { envoiSuspendu, type CleDeBranchement, type EtatDeBranchement } from "@/lib/connecteurs/vue-densemble";
import type { EtatDesContacts } from "@/lib/contacts/etat";
import type { EtatDesDossiers } from "@/lib/dossiers/etat";
import type { EtatDuRangement } from "@/lib/rangement/etat";

/**
 * L'écran des connecteurs, rangé par LOGICIEL.
 *
 * « Dans connecteurs, au lieu de dire pour quoi connecter, mets directement les
 * logiciels à connecter » (Matthias, 23/10/2026). On ne choisit plus « votre
 * agenda » puis un fournisseur : on touche Google, Outlook, Slack… et le
 * panneau dit tout ce que NØDE OS fait avec lui.
 *
 * Les fonctions restent celles d'avant (`vue-densemble.ts`), avec leurs
 * panneaux et leurs preuves : ce module ne fait que les regrouper sous le
 * logiciel qui les porte, et dire l'état de chacun en un mot.
 *
 * ⚠️  Lu par le navigateur : aucun import serveur (types seulement).
 */

export type LogicielId =
  | "google"
  | "microsoft"
  | "apple"
  | "teams"
  | "slack"
  | "discord"
  | "google_chat"
  | "whatsapp"
  | "automatisations";

export interface DefinitionLogiciel {
  id: LogicielId;
  nom: string;
  /** Ce qu'il fait, en quelques mots — sous le nom, sur la tuile. */
  accroche: string;
  /** Le service de salon ou d'automatisation, quand le logiciel en est un. */
  genre?: GenreCanal;
}

export const LOGICIELS: Record<LogicielId, DefinitionLogiciel> = {
  google: { id: "google", nom: "Google", accroche: "Agenda, contacts, Drive" },
  microsoft: { id: "microsoft", nom: "Outlook", accroche: "Agenda, contacts, OneDrive" },
  apple: { id: "apple", nom: "Apple Calendrier", accroche: "Votre agenda" },
  teams: { id: "teams", nom: "Teams", accroche: "Messages à l'équipe", genre: "teams" },
  slack: { id: "slack", nom: "Slack", accroche: "Messages à l'équipe", genre: "slack" },
  discord: { id: "discord", nom: "Discord", accroche: "Messages à l'équipe", genre: "discord" },
  google_chat: { id: "google_chat", nom: "Google Chat", accroche: "Messages à l'équipe", genre: "google_chat" },
  whatsapp: { id: "whatsapp", nom: "WhatsApp", accroche: "Messages à l'équipe", genre: "whatsapp" },
  automatisations: { id: "automatisations", nom: "Zapier · Make · n8n", accroche: "Vos autres logiciels", genre: "webhook" },
};

export interface TuileLogiciel {
  id: LogicielId;
  etat: EtatDeBranchement;
  /** Les fonctions de ce logiciel ouvertes à cette personne, dans l'ordre du panneau. */
  fonctions: CleDeBranchement[];
}

export interface EntreeLogiciels {
  agenda: EtatAgenda;
  comptes: EtatsDesComptes;
  canaux: readonly Canal[];
  contacts?: EtatDesContacts;
  rangement?: EtatDuRangement;
  rendezvous?: EtatDesRendezVous;
  dossiers?: EtatDesDossiers;
  estDirigeant: boolean;
  whatsappOuvert?: boolean;
}

/** Ce qu'un compte Google ou Microsoft porte pour cette personne. */
function fonctionsDuCompte(f: Fournisseur, o: EntreeLogiciels): CleDeBranchement[] {
  const fonctions: CleDeBranchement[] = ["agenda"];
  if (o.rendezvous?.fournisseurs.includes(f)) fonctions.push("rendezvous");
  if (o.contacts && (o.contacts.fournisseurs.includes(f) || o.contacts.enAttente.some((c) => c.fournisseur === f))) fonctions.push("contacts");
  if (o.dossiers?.fournisseurs.includes(f)) fonctions.push("dossiers");
  // Le rangement est à l'entreprise : seul le Dirigeant le règle.
  if (o.estDirigeant && o.rangement?.fournisseurs.includes(f)) fonctions.push("documents");
  return fonctions;
}

/**
 * L'état d'un compte Google ou Microsoft, en un mot.
 *
 * ⚠️  Ce qui demande un geste passe devant ce qui va bien : une liaison rompue,
 *     ou un stockage rompu, donne « À vérifier » même si l'agenda tourne.
 */
export function etatDuCompte(f: Fournisseur, o: EntreeLogiciels): EtatDeBranchement {
  const c = o.comptes[f];
  const rangementRompu = o.estDirigeant && (o.rangement?.comptes[f]?.rompue === true || (o.rangement?.rangement?.fournisseur === f && o.rangement.rangement.rompue));
  if (c.compte?.rompue || rangementRompu) return { ton: "attention", libelle: "À vérifier" };
  const aTrier = (o.contacts?.enAttente ?? []).filter((x) => x.fournisseur === f).reduce((n, x) => n + x.nombre, 0);
  if (aTrier > 0) return { ton: "info", libelle: `${aTrier} à trier` };
  if (c.compte) return { ton: "ok", libelle: "Relié" };
  return { ton: "neutre", libelle: "À relier" };
}

/** L'agenda par lien d'abonnement — le seul chemin chez Apple. */
export function etatDuLienAgenda(agenda: EtatAgenda): EtatDeBranchement {
  if (agenda.abonnement?.actif && agenda.liens) return { ton: "ok", libelle: "Lien actif" };
  return { ton: "neutre", libelle: "À brancher" };
}

const s = (n: number) => (n > 1 ? "s" : "");

/** L'état des canaux d'UN service (Slack, Teams…), en un mot. */
export function etatDuService(canaux: readonly Canal[], genre: GenreCanal): EtatDeBranchement {
  const siens = canaux.filter((c) => c.genre === genre);
  if (siens.length === 0) return { ton: "neutre", libelle: "À brancher" };
  const aVoir = siens.filter((c) => (c.actif ? c.echecsDeSuite > 0 || envoiSuspendu(c) : c.coupeMotif !== null)).length;
  if (aVoir > 0) return { ton: "attention", libelle: `${aVoir} à vérifier` };
  const actifs = siens.filter((c) => c.actif).length;
  if (actifs === 0) return { ton: "neutre", libelle: siens.length > 1 ? "Coupés" : "Coupé" };
  return { ton: "ok", libelle: `${actifs} branché${s(actifs)}` };
}

/** Les services de salon, dans l'ordre des tuiles. */
const SALONS: readonly LogicielId[] = ["teams", "slack", "discord", "google_chat"];

/**
 * Les tuiles de cette personne.
 *
 * Google, Outlook et Apple pour tous : l'agenda par lien fonctionne partout,
 * sans rien relier. Les salons et les automatisations valent pour toute
 * l'entreprise : ils ne sont montrés qu'au Dirigeant — un salarié n'y aurait
 * qu'un cadenas. WhatsApp seulement là où il est ouvert à l'espace.
 */
export function tuilesLogiciels(o: EntreeLogiciels): TuileLogiciel[] {
  const tuiles: TuileLogiciel[] = FOURNISSEURS.map((f) => ({ id: f, etat: etatDuCompte(f, o), fonctions: fonctionsDuCompte(f, o) }));
  tuiles.push({ id: "apple", etat: etatDuLienAgenda(o.agenda), fonctions: ["agenda"] });
  if (!o.estDirigeant) return tuiles;
  const services: LogicielId[] = [...SALONS, ...(o.whatsappOuvert ? (["whatsapp"] as const) : []), "automatisations"];
  for (const id of services) {
    const genre = LOGICIELS[id].genre!;
    tuiles.push({ id, etat: etatDuService(o.canaux, genre), fonctions: [genre === "webhook" ? "automatisations" : "salons"] });
  }
  return tuiles;
}

/**
 * Le logiciel ouvert à l'arrivée.
 *
 * Qui revient de chez Google ou Microsoft revient sur SA tuile : c'est son
 * panneau qui dit ce qui s'est passé. Sinon, un carnet de contacts qui attend
 * passe devant — c'est la seule chose qui expire. Sinon, rien n'est ouvert :
 * l'écran s'ouvre sur les tuiles seules.
 */
export function logicielInitial(o: { retours: Partial<Record<Fournisseur, string>>; contacts?: EtatDesContacts }): LogicielId | null {
  const revenu = FOURNISSEURS.find((f) => o.retours[f]);
  if (revenu) return revenu;
  const carnet = o.contacts?.enAttente[0];
  return carnet ? carnet.fournisseur : null;
}
