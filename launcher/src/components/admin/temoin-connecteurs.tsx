"use client";

import { CONTACTS_AVEC_CARNET, CONTACTS_DEUX_CARNETS, CONTACTS_OUTLOOK_A_APPROUVER } from "@/components/admin/temoin-contacts";
import { BlocDesRendezVous, type VueDesRendezVous } from "@/components/apps/vos-rendez-vous";
import { Connecteurs } from "@/components/ia/connecteurs";
import { InvitationWhatsApp, type InvitationOuverte } from "@/components/ia/connecteurs-canaux";
import { evenementsOuverts, genreDeCanal, sourcesOuvertes } from "@/config/connecteurs";
import type { EtatAgenda } from "@/lib/agenda/etat";
import { liensAgenda } from "@/lib/agenda/liens";
import type { Canal } from "@/lib/connecteurs/depot";
import type { EtatCompteAgenda } from "@/lib/agenda/etat-comptes";
import type { RendezVous } from "@/lib/agenda/rendezvous";
import type { CompteDeRendezVous, EtatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import type { CompteDeDossiers, EtatDesDossiers } from "@/lib/dossiers/etat";
import type { EtatDuRangement } from "@/lib/rangement/etat";

/**
 * L'écran des connecteurs, sur la planche de charte.
 *
 * ── Pourquoi un témoin ──────────────────────────────────────────────────────
 *
 * L'écran réel demande une session, une base et un canal relié à un vrai salon.
 * Celui-ci est inventé : il montre d'un coup tous les états que l'écran sait
 * dire — un agenda déjà lu, un salon en service, une automatisation dont le
 * dernier envoi a été refusé, un canal coupé d'office avec son motif — puis le
 * même écran tel qu'un salarié le voit, agenda non encore créé.
 *
 * Trois états du compte Microsoft 365 y figurent aussi : relié et à jour chez
 * le Dirigeant, à relier chez le salarié (avec l'accord de l'administrateur dit
 * AVANT le clic), et — troisième colonne — ce que l'écran dit quand cela casse :
 * une liaison que Microsoft ne reconnaît plus.
 *
 * Depuis la refonte du 07/10/2026, l'écran ne montre qu'un panneau à la fois :
 * le même écran du Dirigeant figure donc quatre fois, ouvert sur chacun de ses
 * panneaux (agenda, salons, automatisations, contacts).
 *
 * L'import des contacts y est montré dans ses trois états : un carnet déjà lu
 * qui attend son choix (Dirigeant), Outlook à faire approuver d'abord
 * (salarié), les deux carnets ouverts (troisième rangée) — et son absence, là
 * où il est fermé : pas de tuile, et « Pas encore » en parle à sa place.
 *
 * Le rangement des documents (Google Drive, OneDrive) y est montré
 * dans ses cinq états : rien de relié, le stockage relié qui attend son
 * réglage, en service avec sa preuve, arrêté d'office (stockage plein,
 * documents non rangés), et ce qu'en voit un salarié — rien, sinon que c'est
 * au Dirigeant.
 *
 * L'affichage des rendez-vous y est montré dans ses quatre moments : rien de
 * demandé (les garanties sont à l'écran), un clic suffit (agenda Outlook déjà
 * relié), en service avec sa preuve, et à vérifier — puis le bloc de l'accueil
 * lui-même, sur des rendez-vous inventés : une journée chargée lue dans deux
 * agendas, un agenda muet, la lecture en cours, et l'échec.
 *
 * ⚠️  RIEN N'EST LU NI ÉCRIT. Les boutons appellent les vraies routes, qui
 *     refusent faute de session : le refus s'affiche, et c'est sans conséquence.
 *     Les liens « Ajouter à… » portent un lien d'agenda factice, qui ne répond pas.
 */

const LIEN = "https://atelier-durand.node-os.fr/api/agenda/EXEMPLE-DE-LIEN.ne-repond-pas/agenda.ics";

const AGENDA_RELIE: EtatAgenda = {
  abonnement: {
    version: 1,
    actif: true,
    sources: ["relances", "taches", "conges"],
    derniereLectureLe: "2026-10-06T10:02:00.000Z",
    dernierLecteur: "Google Agenda",
    lectures: 37,
  },
  liens: liensAgenda(LIEN, "NØDE OS — Atelier Durand"),
  ouvertes: sourcesOuvertes({ plan: "starter", estDirigeant: true, ecransRetires: [] }),
};

const AGENDA_A_CREER: EtatAgenda = {
  abonnement: null,
  liens: null,
  // Le Dirigeant a retiré l'écran des projets à ce salarié : la source « tâches » part avec lui.
  ouvertes: sourcesOuvertes({ plan: "starter", estDirigeant: false, ecransRetires: ["gantt/taches"] }),
};

const LIEN_D_APPROBATION = "https://node-os.fr/api/microsoft365/approbation?e=m365a.EXEMPLE.ne-mene-nulle-part";

const ferme = (fournisseur: EtatCompteAgenda["fournisseur"]): EtatCompteAgenda => ({
  fournisseur,
  ouvert: false,
  compte: null,
  agendaAccorde: false,
  miroir: null,
  enEssai: false,
  approuveLe: null,
  lienDApprobation: null,
});

/** Relié, approuvé, et la dernière passe a écrit quelque chose. L'espace éprouve encore la liaison. */
const MICROSOFT_RELIE: EtatCompteAgenda = {
  fournisseur: "microsoft",
  ouvert: true,
  compte: {
    id: "00000000-0000-4000-8000-0000000000a1",
    compte: "paul.durand@atelier-durand.fr",
    nom: "Paul Durand",
    relieLe: "2026-10-06T09:41:00.000Z",
    portees: ["openid", "profile", "email", "https://graph.microsoft.com/Calendars.ReadWrite"],
    rompue: false,
    erreur: null,
    personnel: false,
  },
  agendaAccorde: true,
  miroir: {
    compteId: "00000000-0000-4000-8000-0000000000a1",
    actif: true,
    sources: ["relances", "taches", "conges"],
    arretMotif: null,
    dernierePasseLe: "2026-10-06T12:15:00.000Z",
    dernierSuccesLe: "2026-10-06T12:15:00.000Z",
    dernierDetail: "14 échéances à jour dans votre calendrier (2 ajoutées, 1 retirée).",
    echecsDeSuite: 0,
    aJour: 14,
  },
  enEssai: true,
  approuveLe: "2026-10-06T09:38:00.000Z",
  lienDApprobation: LIEN_D_APPROBATION,
};

/** Ouvert à l'espace, pas encore relié, pas encore approuvé : ce qu'un salarié lit avant de cliquer. */
const MICROSOFT_A_RELIER: EtatCompteAgenda = { ...ferme("microsoft"), ouvert: true, lienDApprobation: LIEN_D_APPROBATION };

/** Microsoft a refusé le renouvellement : la personne doit relier de nouveau. */
const MICROSOFT_ROMPU: EtatCompteAgenda = {
  ...MICROSOFT_RELIE,
  enEssai: false,
  compte: {
    ...MICROSOFT_RELIE.compte!,
    rompue: true,
    erreur:
      "Microsoft ne reconnaît plus cette liaison : mot de passe changé, accès retiré, ou trois mois sans usage. Reliez de nouveau votre compte.",
  },
};

/** Le calendrier a été supprimé dans Outlook : le miroir s'est arrêté de lui-même, et le dit. */
const MICROSOFT_ARRETE: EtatCompteAgenda = {
  ...MICROSOFT_RELIE,
  enEssai: false,
  miroir: {
    ...MICROSOFT_RELIE.miroir!,
    actif: false,
    arretMotif:
      "Le calendrier « NØDE OS » a été supprimé de votre Outlook : la mise à jour s'est arrêtée. Rallumez-la pour le recréer.",
    aJour: 0,
  },
};

/** Google, à relier, dans un espace qui éprouve la liaison : l'avertissement sur l'écran de Google s'y lit. */
const GOOGLE_A_RELIER: EtatCompteAgenda = { ...ferme("google"), ouvert: true, enEssai: true };

/** Google, relié et à jour. */
const GOOGLE_RELIE: EtatCompteAgenda = {
  fournisseur: "google",
  ouvert: true,
  compte: {
    id: "00000000-0000-4000-8000-0000000000b1",
    compte: "paul.durand@gmail.com",
    nom: "Paul Durand",
    relieLe: "2026-10-07T08:12:00.000Z",
    portees: ["openid", "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/calendar.app.created"],
    rompue: false,
    erreur: null,
    personnel: false,
  },
  agendaAccorde: true,
  miroir: {
    compteId: "00000000-0000-4000-8000-0000000000b1",
    actif: true,
    sources: ["relances", "conges"],
    arretMotif: null,
    dernierePasseLe: "2026-10-07T08:20:00.000Z",
    dernierSuccesLe: "2026-10-07T08:20:00.000Z",
    dernierDetail: "6 échéances à jour dans votre calendrier.",
    echecsDeSuite: 0,
    aJour: 6,
  },
  enEssai: false,
  approuveLe: null,
  lienDApprobation: null,
};

const CANAUX: Canal[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    genre: "slack",
    libelle: "#ventes",
    apercu: "hooks.slack.com · …89xy",
    evenements: ["piste_creee", "affaire_gagnee"],
    actif: true,
    coupeMotif: null,
    creeLe: "2026-10-01T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-06T12:14:00.000Z",
    dernierSuccesLe: "2026-10-06T12:14:00.000Z",
    dernierDetail: "Slack a bien reçu le message.",
    echecsDeSuite: 0,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    genre: "discord",
    libelle: "Salon de l'atelier",
    apercu: "discord.com · …Qz4t",
    evenements: ["commande_validee"],
    actif: false,
    coupeMotif: "Discord ne connaît plus cette adresse : le webhook a été supprimé.",
    creeLe: "2026-09-12T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-03T16:40:00.000Z",
    dernierSuccesLe: "2026-09-30T09:10:00.000Z",
    dernierDetail: "Discord ne connaît plus cette adresse : le webhook a été supprimé.",
    echecsDeSuite: 1,
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    genre: "webhook",
    libelle: "Tableur des encaissements",
    apercu: "hook.eu2.make.com · …mnop",
    evenements: ["facture_emise", "paiement_recu"],
    actif: true,
    coupeMotif: null,
    creeLe: "2026-09-20T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-06T11:52:00.000Z",
    dernierSuccesLe: "2026-10-05T17:03:00.000Z",
    dernierDetail:
      "Le service a répondu 404 : l'adresse n'écoute pas. Dans votre outil, vérifiez que le scénario est activé et que l'adresse est celle de production, pas celle d'essai.",
    echecsDeSuite: 2,
  },
];

// ── WhatsApp : des téléphones, à côté des salons ───────────────────────────

const CANAUX_AVEC_TELEPHONES: Canal[] = [
  CANAUX[0],
  {
    id: "00000000-0000-4000-8000-000000000011",
    genre: "whatsapp",
    libelle: "Marc — atelier",
    apercu: "numéro en …5678",
    evenements: ["piste_creee", "affaire_gagnee", "paiement_recu"],
    actif: true,
    coupeMotif: null,
    creeLe: "2026-10-08T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-08T12:14:00.000Z",
    dernierSuccesLe: "2026-10-08T12:14:00.000Z",
    dernierDetail: "Remis sur le téléphone.",
    echecsDeSuite: 0,
  },
  {
    id: "00000000-0000-4000-8000-000000000012",
    genre: "whatsapp",
    libelle: "Léa — chantiers",
    apercu: "numéro effacé",
    evenements: ["affaire_gagnee"],
    actif: false,
    coupeMotif: "La personne a répondu STOP sur WhatsApp : elle ne reçoit plus rien. Pour la prévenir de nouveau, il lui faut une nouvelle invitation.",
    creeLe: "2026-10-02T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-06T16:40:00.000Z",
    dernierSuccesLe: "2026-10-06T16:40:00.000Z",
    dernierDetail: "Remis sur le téléphone.",
    echecsDeSuite: 0,
  },
  {
    id: "00000000-0000-4000-8000-000000000013",
    genre: "whatsapp",
    libelle: "Paul — commerce",
    apercu: "numéro en …4321",
    evenements: ["piste_creee"],
    actif: true,
    coupeMotif: null,
    creeLe: "2026-10-05T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-08T11:02:00.000Z",
    dernierSuccesLe: "2026-10-07T09:30:00.000Z",
    dernierDetail: "L'envoi par WhatsApp est suspendu de notre côté (code 132001) : ce n'est ni votre réglage, ni ce téléphone. Vos autres salons ne sont pas touchés.",
    echecsDeSuite: 0,
  },
];

const INVITATION_EN_ATTENTE: InvitationOuverte = {
  id: "00000000-0000-4000-8000-000000000021",
  code: "K7M2-9QXR",
  lien: "https://wa.me/33756000000?text=Code+K7M2-9QXR+%E2%80%94+je+souhaite+recevoir+sur+WhatsApp+les+notifications+N%C3%98DE+OS+de+Atelier+Durand.",
  numero: "+33756000000",
  libelle: "Marc — atelier",
};

// ── Le rangement des documents ─────────────────────────────────────────────

const RANGEMENT_A_BRANCHER: EtatDuRangement = {
  fournisseurs: ["microsoft", "google"],
  comptes: {},
  rangement: null,
  enEssai: [],
  approuveLe: null,
  lienDApprobation: LIEN_D_APPROBATION,
};

const RANGEMENT_RELIE: EtatDuRangement = {
  ...RANGEMENT_A_BRANCHER,
  fournisseurs: ["google"],
  comptes: { google: { compte: "marie.durand@atelier-durand.fr", accorde: true, rompue: false, seulementIci: false } },
  lienDApprobation: null,
};

const RANGEMENT_EN_SERVICE: EtatDuRangement = {
  ...RANGEMENT_RELIE,
  rangement: {
    fournisseur: "google",
    compte: "marie.durand@atelier-durand.fr",
    userId: "00000000-0000-4000-8000-000000000001",
    parQui: "Marie Durand",
    aMoi: true,
    actif: true,
    natures: ["factures", "devis"],
    lien: "https://drive.google.com/drive/folders/EXEMPLE-ne-repond-pas",
    arretMotif: null,
    rompue: false,
    creeLe: "2026-10-01T08:00:00.000Z",
    dernierePasseLe: "2026-10-07T16:02:00.000Z",
    dernierSuccesLe: "2026-10-07T16:02:00.000Z",
    dernierDetail: "2 documents déposés. 128 documents dans votre dossier.",
    echecsDeSuite: 0,
    ranges: 128,
    abandonnes: [],
  },
};

const RANGEMENT_ARRETE: EtatDuRangement = {
  ...RANGEMENT_A_BRANCHER,
  fournisseurs: ["microsoft"],
  comptes: { microsoft: { compte: "luc@atelier-durand.fr", accorde: true, rompue: false, seulementIci: false } },
  approuveLe: "2026-10-02T09:15:00.000Z",
  rangement: {
    ...RANGEMENT_EN_SERVICE.rangement!,
    fournisseur: "microsoft",
    compte: "luc@atelier-durand.fr",
    parQui: "Luc Durand",
    aMoi: true,
    actif: false,
    lien: "https://atelier-my.sharepoint.com/personal/luc_atelier-durand_fr/Documents/Apps/EXEMPLE",
    arretMotif: "Votre OneDrive est plein : plus rien ne peut y être déposé. Faites de la place, puis remettez le rangement en service.",
    dernierePasseLe: "2026-10-07T15:57:00.000Z",
    dernierSuccesLe: "2026-10-06T18:12:00.000Z",
    dernierDetail: "Votre OneDrive est plein : plus rien ne peut y être déposé. Faites de la place, puis remettez le rangement en service.",
    echecsDeSuite: 1,
    ranges: 41,
    abandonnes: ["ACC-SINV-2026-00018", "SAL-QTN-2026-00007"],
  },
};

/** Ce qu'un salarié en reçoit : que c'est proposé à l'espace, et rien d'autre. */
const RANGEMENT_VU_PAR_UN_SALARIE: EtatDuRangement = { ...RANGEMENT_A_BRANCHER, fournisseurs: ["google"], lienDApprobation: null };

// ── L'affichage des rendez-vous ─────────────────────────────────────────────

const COMPTE_LU: CompteDeRendezVous = {
  compte: "paul.durand@gmail.com",
  rompue: false,
  permise: true,
  seul: true,
  demandeLe: "2026-10-07T18:02:00.000Z",
  luLe: "2026-10-07T20:14:00.000Z",
  nombre: 4,
  refus: null,
};
/** L'agenda Outlook est déjà relié : il porte de quoi lire, et rien n'est demandé. */
const COMPTE_UN_CLIC: CompteDeRendezVous = { ...COMPTE_LU, compte: "paul.durand@atelier-durand.fr", seul: false, demandeLe: null, luLe: null, nombre: null };

const RENDEZVOUS_A_DEMANDER: EtatDesRendezVous = { fournisseurs: ["microsoft", "google"], comptes: {}, enEssai: ["google"], lienDApprobation: LIEN_D_APPROBATION };
const RENDEZVOUS_UN_CLIC: EtatDesRendezVous = { ...RENDEZVOUS_A_DEMANDER, comptes: { microsoft: COMPTE_UN_CLIC } };
const RENDEZVOUS_AFFICHES: EtatDesRendezVous = { ...RENDEZVOUS_A_DEMANDER, comptes: { microsoft: COMPTE_UN_CLIC, google: COMPTE_LU } };
const RENDEZVOUS_A_VERIFIER: EtatDesRendezVous = {
  ...RENDEZVOUS_A_DEMANDER,
  comptes: {
    // Lu hier, muet ce matin : ce n'est pas « à vérifier », et la carte le dit sans alarmer.
    microsoft: { ...COMPTE_UN_CLIC, demandeLe: "2026-10-06T09:00:00.000Z", luLe: "2026-10-06T17:40:00.000Z", nombre: 2, refus: "indisponible" },
    // La ligne des agendas a été décochée chez Google.
    google: { ...COMPTE_LU, permise: false, refus: "autorisation" },
  },
};

// ── La lecture des dossiers par l'assistant ─────────────────────────────────
const ouvert = (id: string, nom: string, fichiersLus = 0, luLe: string | null = null) => ({
  id: `00000000-0000-4000-8000-0000000000${id}`,
  dossier: `dossier-${id}`,
  nom,
  ouvertLe: "2026-10-10T08:00:00.000Z",
  luLe,
  fichiersLus,
});
/** Relié en lecture, et rien de coché : l'assistant ne voit encore rien. */
const STOCKAGE_A_CHOISIR: CompteDeDossiers = { compte: "paul.durand@gmail.com", rompue: false, permise: true, seul: true, dossiers: [] };
const STOCKAGE_OUVERT: CompteDeDossiers = {
  ...STOCKAGE_A_CHOISIR,
  dossiers: [ouvert("01", "Clients 2026", 12, "2026-10-10T14:02:00.000Z"), ouvert("02", "Chantiers en cours", 3, "2026-10-09T09:30:00.000Z"), ouvert("03", "Modèles de contrats")],
};
const DOSSIERS_A_RELIER: EtatDesDossiers = { fournisseurs: ["microsoft", "google"], comptes: {}, enEssai: ["google"], lienDApprobation: LIEN_D_APPROBATION, plafond: 20 };
const DOSSIERS_A_CHOISIR: EtatDesDossiers = { ...DOSSIERS_A_RELIER, comptes: { google: STOCKAGE_A_CHOISIR } };
const DOSSIERS_OUVERTS: EtatDesDossiers = { ...DOSSIERS_A_RELIER, comptes: { google: STOCKAGE_OUVERT } };
const DOSSIERS_A_VERIFIER: EtatDesDossiers = {
  ...DOSSIERS_A_RELIER,
  // Des dossiers cochés, mais Google ne reconnaît plus la liaison : plus rien ne peut les lire.
  comptes: { google: { ...STOCKAGE_OUVERT, rompue: true, seul: false } },
};
/** Ce que l'explorateur montre à la racine d'un stockage — sans rien demander à personne. */
const DOSSIERS_DU_STOCKAGE = [
  { id: "dossier-01", nom: "Clients 2026" },
  { id: "dossier-04", nom: "Comptabilité" },
  { id: "dossier-05", nom: "Fournisseurs" },
  { id: "dossier-03", nom: "Modèles de contrats" },
  { id: "dossier-06", nom: "Personnel" },
];

const rdv = (o: Partial<RendezVous> & Pick<RendezVous, "jour">): RendezVous => ({
  fournisseur: "google",
  titre: "Rendez-vous",
  prive: false,
  lieu: null,
  journee: false,
  de: null,
  a: null,
  passe: false,
  lien: null,
  ...o,
});

const JOURNEE_CHARGEE: VueDesRendezVous = {
  phase: "lu",
  lu: {
    jours: ["2026-10-07", "2026-10-08"],
    rendezVous: [
      rdv({ jour: 0, journee: true, titre: "Salon Batimat", lieu: "Paris Expo, porte de Versailles", fournisseur: "microsoft" }),
      rdv({ jour: 0, de: "08:30", a: "09:15", titre: "Point d'équipe", passe: true, fournisseur: "microsoft" }),
      rdv({ jour: 0, de: "10:00", a: "11:30", titre: "Visite de chantier — Dupont Charpente", lieu: "12 rue des Lilas, Lille", passe: true, lien: "https://www.google.com/calendar/event?eid=EXEMPLE" }),
      rdv({ jour: 0, de: "14:00", a: "14:45", titre: null, prive: true }),
      rdv({ jour: 0, de: "16:30", a: "17:30", titre: "Signature du devis — Atelier du Nord", lieu: "Visioconférence", fournisseur: "microsoft", lien: "https://outlook.office365.com/owa/?itemid=EXEMPLE" }),
      rdv({ jour: 0, de: "23:00", a: null, titre: "Astreinte" }),
      rdv({ jour: 1, journee: true, titre: "Salon Batimat", lieu: "Paris Expo, porte de Versailles", fournisseur: "microsoft" }),
      rdv({ jour: 1, de: null, a: "07:00", titre: "Astreinte" }),
      rdv({ jour: 1, de: "09:00", a: "09:00", titre: "Rappeler le fournisseur de bardage" }),
      rdv({ jour: 1, de: "11:00", a: "12:00", titre: null }),
    ],
    agendas: [
      { fournisseur: "microsoft", refus: null, nombre: 4, illisibles: 0, tronque: false },
      { fournisseur: "google", refus: null, nombre: 5, illisibles: 1, tronque: false },
    ],
  },
};

/** Un agenda a répondu (et il est vide), l'autre demande un geste. */
const UN_AGENDA_MUET: VueDesRendezVous = {
  phase: "lu",
  lu: {
    jours: ["2026-10-07", "2026-10-08"],
    rendezVous: [rdv({ jour: 1, de: "09:30", a: "10:15", titre: "Réunion de chantier", fournisseur: "microsoft" })],
    agendas: [
      { fournisseur: "microsoft", refus: null, nombre: 1, illisibles: 0, tronque: false },
      { fournisseur: "google", refus: "a_relier", nombre: 0, illisibles: 0, tronque: false },
    ],
  },
};

/** Aucun agenda n'a répondu : pas de « Rien de prévu » — on n'en sait rien. */
const AUCUN_AGENDA: VueDesRendezVous = {
  phase: "lu",
  lu: { jours: ["2026-10-07", "2026-10-08"], rendezVous: [], agendas: [{ fournisseur: "google", refus: "indisponible", nombre: 0, illisibles: 0, tronque: false }] },
};

const sansEffet = () => undefined;

export function TemoinConnecteurs() {
  const evenements = evenementsOuverts("starter");
  // Le Dirigeant, dont rien n'est fermé : le même écran, ouvert sur chacun de ses panneaux.
  const dirigeant = {
    agenda: AGENDA_RELIE,
    comptes: { microsoft: MICROSOFT_RELIE, google: GOOGLE_A_RELIER },
    canaux: CANAUX,
    estDirigeant: true,
    evenements,
    plan: "starter" as const,
    contacts: CONTACTS_AVEC_CARNET,
  };
  return (
    <div className="space-y-10">
      <div className="grid gap-10 xl:grid-cols-2">
        <div id="temoin-connecteurs-dirigeant" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Vu par le Dirigeant — son agenda (Microsoft 365 relié, Google à relier, lien d&apos;abonnement lu)
          </p>
          <Connecteurs {...dirigeant} panneau="google" />
        </div>
        <div id="temoin-connecteurs-salons" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Le même, sur « Les salons de l&apos;équipe » — un salon en service, un coupé d&apos;office
          </p>
          <Connecteurs {...dirigeant} panneau="slack" />
        </div>
        <div id="temoin-connecteurs-whatsapp" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Les salons, là où WhatsApp est ouvert — un téléphone prévenu, un qui a répondu STOP, un envoi suspendu de notre côté
          </p>
          <Connecteurs {...dirigeant} canaux={CANAUX_AVEC_TELEPHONES} whatsapp={{ envoyes: 12, plafond: 300 }} whatsappOuvert panneau="slack" />
        </div>
        <div id="temoin-connecteurs-whatsapp-invitation" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Brancher un téléphone — l&apos;invitation attend que la personne confirme depuis son WhatsApp
          </p>
          <div className="space-y-5 rounded-2xl border border-line bg-surface px-5 py-5">
            <InvitationWhatsApp
              definition={genreDeCanal("whatsapp")!}
              premier={2}
              evenements={evenements}
              surEnCours={sansEffet}
              surCreation={sansEffet}
              surAnnulation={sansEffet}
              temoin={INVITATION_EN_ATTENTE}
            />
          </div>
        </div>
        <div id="temoin-connecteurs-automatisations" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Le même, sur « Vos automatisations » — le dernier envoi a été refusé
          </p>
          <Connecteurs {...dirigeant} panneau="automatisations" />
        </div>
        <div id="temoin-connecteurs-contacts" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Le même, sur « Vos contacts » — un carnet lu ce matin attend son choix
          </p>
          <Connecteurs {...dirigeant} panneau="google" />
        </div>
      </div>
      <div className="grid gap-10 xl:grid-cols-2">
        <div id="temoin-connecteurs-salarie" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Vu par un salarié — Microsoft 365 à relier, accord de l&apos;administrateur demandé
          </p>
          <Connecteurs
            agenda={AGENDA_A_CREER}
            comptes={{ microsoft: MICROSOFT_A_RELIER, google: ferme("google") }}
            retours={{ microsoft: "accord_requis" }}
            canaux={[]}
            estDirigeant={false}
            evenements={evenements}
            plan="starter"
            contacts={CONTACTS_OUTLOOK_A_APPROUVER}
          />
        </div>
        <div id="temoin-connecteurs-reserve" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Le même salarié, sur les salons — réglés par le Dirigeant
          </p>
          <Connecteurs
            agenda={AGENDA_A_CREER}
            comptes={{ microsoft: MICROSOFT_A_RELIER, google: ferme("google") }}
            canaux={[]}
            estDirigeant={false}
            evenements={evenements}
            plan="starter"
            contacts={CONTACTS_OUTLOOK_A_APPROUVER}
            panneau="slack"
          />
        </div>
      </div>
      <div className="grid gap-10 xl:grid-cols-2">
        <div id="temoin-rangement-a-brancher" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            « Vos documents » — rien n&apos;est relié : trois étapes, un bouton par stockage (ils sont trois)
          </p>
          <Connecteurs {...dirigeant} rangement={RANGEMENT_A_BRANCHER} panneau="google" />
        </div>
        <div id="temoin-rangement-relie" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Le Dirigeant revient de chez Google : il reste à dire quoi ranger
          </p>
          <Connecteurs {...dirigeant} rangement={RANGEMENT_RELIE} retours={{ google: "relie" }} pour="documents" />
        </div>
        <div id="temoin-rangement-en-service" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            En service — la preuve, le dossier, les gestes
          </p>
          <Connecteurs {...dirigeant} rangement={RANGEMENT_EN_SERVICE} panneau="google" />
        </div>
        <div id="temoin-rangement-arrete" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Arrêté d&apos;office — OneDrive plein, deux documents non rangés
          </p>
          <Connecteurs {...dirigeant} rangement={RANGEMENT_ARRETE} panneau="google" />
        </div>
        <div id="temoin-rangement-salarie" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Le rangement vu par un salarié — réglé par le Dirigeant, et rien de plus
          </p>
          <Connecteurs
            agenda={AGENDA_A_CREER}
            comptes={{ microsoft: ferme("microsoft"), google: ferme("google") }}
            canaux={[]}
            estDirigeant={false}
            evenements={evenements}
            plan="starter"
            rangement={RANGEMENT_VU_PAR_UN_SALARIE}
            panneau="google"
          />
        </div>
      </div>
      <div className="grid gap-10 xl:grid-cols-2">
        <div id="temoin-rendezvous-a-demander" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            « Vos rendez-vous » — rien n&apos;est demandé : les quatre garanties, un bouton par agenda
          </p>
          <Connecteurs {...dirigeant} rendezvous={RENDEZVOUS_A_DEMANDER} panneau="google" />
        </div>
        <div id="temoin-rendezvous-un-clic" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            L&apos;agenda Outlook est déjà relié : un clic, sans repasser chez Microsoft
          </p>
          <Connecteurs {...dirigeant} rendezvous={RENDEZVOUS_UN_CLIC} panneau="google" />
        </div>
        <div id="temoin-rendezvous-affiches" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            La personne revient de chez Google : la preuve de la première lecture
          </p>
          <Connecteurs {...dirigeant} rendezvous={RENDEZVOUS_AFFICHES} retours={{ google: "relie" }} pour="rendezvous" />
        </div>
        <div id="temoin-rendezvous-a-verifier" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            À vérifier — l&apos;autorisation décochée chez Google ; Outlook muet ce matin, sans alarme
          </p>
          <Connecteurs {...dirigeant} rendezvous={RENDEZVOUS_A_VERIFIER} retours={{ google: "rendezvous_refuses" }} pour="rendezvous" />
        </div>
      </div>
      <div className="grid gap-10 xl:grid-cols-2">
        <div id="temoin-dossiers-a-relier" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            « Lecture de vos dossiers » — rien n&apos;est relié : les quatre garanties, et ce que l&apos;autorisation a de large
          </p>
          <Connecteurs {...dirigeant} dossiers={DOSSIERS_A_RELIER} panneau="google" />
        </div>
        <div id="temoin-dossiers-a-choisir" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            La personne revient de chez Google : relié, et RIEN d&apos;ouvert — l&apos;explorateur où l&apos;on coche
          </p>
          <Connecteurs {...dirigeant} dossiers={DOSSIERS_A_CHOISIR} retours={{ google: "relie" }} pour="dossiers" temoinDesDossiers={DOSSIERS_DU_STOCKAGE} />
        </div>
        <div id="temoin-dossiers-ouverts" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Trois dossiers ouverts : ce que l&apos;assistant y a fait, et de quoi les refermer
          </p>
          <Connecteurs {...dirigeant} dossiers={DOSSIERS_OUVERTS} panneau="google" />
        </div>
        <div id="temoin-dossiers-a-verifier" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            À vérifier — Google ne reconnaît plus la liaison : plus rien ne peut lire les dossiers cochés
          </p>
          <Connecteurs {...dirigeant} dossiers={DOSSIERS_A_VERIFIER} panneau="google" />
        </div>
      </div>
      <div className="grid gap-10 xl:grid-cols-2">
        <div id="temoin-accueil-rendezvous" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Sur l&apos;accueil — une journée chargée, lue dans deux agendas (un rendez-vous privé, un sans intitulé, un illisible)
          </p>
          <BlocDesRendezVous vue={JOURNEE_CHARGEE} surRelire={sansEffet} />
        </div>
        <div className="space-y-10">
          <div id="temoin-accueil-rendezvous-muet" className="space-y-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Un agenda a répondu, l&apos;autre est à relier</p>
            <BlocDesRendezVous vue={UN_AGENDA_MUET} surRelire={sansEffet} />
          </div>
          <div id="temoin-accueil-rendezvous-aucun" className="space-y-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              Aucun agenda n&apos;a répondu — pas de « Rien de prévu » : on n&apos;en sait rien
            </p>
            <BlocDesRendezVous vue={AUCUN_AGENDA} surRelire={sansEffet} />
          </div>
          <div id="temoin-accueil-rendezvous-charge" className="space-y-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">La lecture en cours, puis son échec</p>
            <BlocDesRendezVous vue={{ phase: "charge" }} surRelire={sansEffet} />
            <BlocDesRendezVous vue={{ phase: "erreur" }} surRelire={sansEffet} />
          </div>
        </div>
      </div>
      <div className="grid gap-10 xl:grid-cols-3">
        <div id="temoin-connecteurs-rompu" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Microsoft ne reconnaît plus la liaison ; Google relié
          </p>
          <Connecteurs
            agenda={AGENDA_A_CREER}
            comptes={{ microsoft: MICROSOFT_ROMPU, google: GOOGLE_RELIE }}
            canaux={[]}
            estDirigeant={false}
            evenements={evenements}
            plan="starter"
            contacts={CONTACTS_DEUX_CARNETS}
            panneau="google"
          />
        </div>
        <div id="temoin-connecteurs-arrete" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Calendrier supprimé dans Outlook</p>
          <Connecteurs
            agenda={AGENDA_A_CREER}
            comptes={{ microsoft: MICROSOFT_ARRETE, google: ferme("google") }}
            canaux={[]}
            estDirigeant={false}
            evenements={evenements}
            plan="starter"
          />
        </div>
        <div id="temoin-connecteurs-ferme" className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Dirigeant qui n&apos;a encore rien branché</p>
          <Connecteurs
            agenda={AGENDA_A_CREER}
            comptes={{ microsoft: ferme("microsoft"), google: ferme("google") }}
            canaux={[]}
            estDirigeant
            evenements={evenements}
            plan="starter"
            panneau="slack"
          />
        </div>
      </div>
    </div>
  );
}
