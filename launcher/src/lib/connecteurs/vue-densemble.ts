import { genreDeCanal, type DefinitionGenre } from "@/config/connecteurs";
import type { EtatAgenda } from "@/lib/agenda/etat";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import { REFUS_A_REGLER } from "@/lib/agenda/rendezvous";
import type { CompteDeRendezVous, EtatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { FOURNISSEURS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import type { Canal } from "@/lib/connecteurs/depot";
import type { EtatDesContacts } from "@/lib/contacts/etat";
import type { CompteDeDossiers, EtatDesDossiers } from "@/lib/dossiers/etat";
import type { EtatDuRangement } from "@/lib/rangement/etat";

/**
 * Ce que disent les tuiles en tête de l'écran des connecteurs : un mot par
 * branchement, et sa couleur.
 *
 * ── Pourquoi un mot, et pourquoi ici ───────────────────────────────────────
 *
 * L'écran était une longue colonne de blocs : pour savoir si son agenda était
 * branché, il fallait lire. Les tuiles le disent d'un coup d'œil — à condition
 * que le mot soit VRAI. Il est donc calculé ici, à partir du même état que les
 * panneaux, et testé : une tuile verte au-dessus d'un panneau qui dit « dernier
 * essai refusé » serait le retour de l'ancien « Branché » qui ne prouvait rien.
 *
 * ⚠️  Règle d'ordre : ce qui demande un geste passe DEVANT ce qui va bien. Un
 *     agenda branché par lien ET un compte dont la liaison est rompue donne
 *     « À vérifier », pas « Branché ».
 *
 * ⚠️  Lu par le navigateur : aucun import serveur (types seulement).
 */

export type TonDeBranchement =
  /** En service, et constaté. */
  | "ok"
  /** Quelque chose attend la personne, sans que rien n'aille mal. */
  | "info"
  /** Quelque chose ne va pas, ou reste à régler pour que cela marche. */
  | "attention"
  /** Rien n'est branché. */
  | "neutre"
  /** Ce n'est pas à cette personne de le régler. */
  | "verrou";

export interface EtatDeBranchement {
  ton: TonDeBranchement;
  /**
   * Un ou deux mots : sur un téléphone, la tuile fait la moitié de l'écran, et
   * un mot coupé (« Réglé par l… ») ne dit plus rien.
   */
  libelle: string;
}

export type CleDeBranchement = "agenda" | "rendezvous" | "contacts" | "dossiers" | "salons" | "automatisations" | "documents";

/**
 * Un compte relié pour AUTRE CHOSE que l'agenda — l'envoi d'e-mails, le
 * rangement des documents — n'est pas un agenda en défaut : il n'a jamais été
 * question d'agenda pour lui.
 *
 * On le reconnaît à ceci : il n'a pas l'autorisation de l'agenda, et aucun
 * miroir n'a jamais été mis en service chez lui. (Un compte qui a PERDU
 * l'autorisation garde son miroir : celui-là est bien à vérifier.)
 */
export const reliePourAutreChose = (c: { compte: unknown; agendaAccorde: boolean; miroir: unknown }): boolean =>
  c.compte !== null && !c.agendaAccorde && c.miroir === null;

export function etatDeLAgenda(agenda: EtatAgenda, comptes: EtatsDesComptes): EtatDeBranchement {
  const relies = FOURNISSEURS.map((f) => comptes[f]).filter((c) => c.ouvert && c.compte !== null && !reliePourAutreChose(c));
  const enDefaut = relies.some(
    (c) =>
      c.compte!.rompue ||
      !c.agendaAccorde ||
      (c.miroir !== null && (c.miroir.echecsDeSuite > 0 || (!c.miroir.actif && c.miroir.arretMotif !== null))),
  );
  if (enDefaut) return { ton: "attention", libelle: "À vérifier" };
  if (relies.some((c) => c.miroir?.actif)) return { ton: "ok", libelle: "Branché" };
  if (agenda.abonnement?.actif && agenda.liens) {
    // Un lien créé que personne n'a lu n'est pas encore un agenda branché.
    return agenda.abonnement.derniereLectureLe ? { ton: "ok", libelle: "Branché" } : { ton: "info", libelle: "Lien à ajouter" };
  }
  return { ton: "neutre", libelle: "À brancher" };
}

const s = (n: number) => (n > 1 ? "s" : "");

/**
 * Le dernier envoi vers ce téléphone n'est pas parti — sans que le téléphone y
 * soit pour rien.
 *
 * Un envoi par WhatsApp que NOTRE compte chez Meta a fait échouer (jeton,
 * modèle, plafond du mois) n'est pas compté contre le canal : son compteur
 * d'échecs reste à zéro. Mais il est daté, et aucun succès ne le suit. Sans ce
 * regard-ci, le canal resterait vert — « En service » — pendant que rien ne
 * part : une tuile n'est verte que si quelque chose a été constaté.
 *
 * ⚠️  Pour les téléphones seulement. Un salon rallumé après une confirmation
 *     (Teams) garde la date de son dernier refus sans que cela veuille dire
 *     quoi que ce soit : son état se lit sur son compteur d'échecs.
 */
export function envoiSuspendu(c: Pick<Canal, "genre" | "actif" | "echecsDeSuite" | "dernierEnvoiLe" | "dernierSuccesLe">): boolean {
  return (
    genreDeCanal(c.genre)?.parInvitation === true &&
    c.actif &&
    c.echecsDeSuite === 0 &&
    c.dernierEnvoiLe !== null &&
    (c.dernierSuccesLe === null || c.dernierSuccesLe < c.dernierEnvoiLe)
  );
}

/** L'état d'une famille de canaux : les salons de l'équipe, ou les automatisations. */
export function etatDesCanaux(canaux: readonly Canal[], famille: DefinitionGenre["famille"], estDirigeant: boolean): EtatDeBranchement {
  if (!estDirigeant) return { ton: "verrou", libelle: "Dirigeant" };
  const siens = canaux.filter((c) => genreDeCanal(c.genre)?.famille === famille);
  if (siens.length === 0) return { ton: "neutre", libelle: "À brancher" };
  // Coupé d'office, dernier envoi refusé, ou envoi suspendu de notre côté : quelqu'un doit y regarder.
  const aVoir = siens.filter((c) => (c.actif ? c.echecsDeSuite > 0 || envoiSuspendu(c) : c.coupeMotif !== null)).length;
  if (aVoir > 0) return { ton: "attention", libelle: `${aVoir} à vérifier` };
  const actifs = siens.filter((c) => c.actif).length;
  if (actifs === 0) return { ton: "neutre", libelle: siens.length > 1 ? "Coupés" : "Coupé" };
  return { ton: "ok", libelle: `${actifs} branché${s(actifs)}` };
}

export function etatDesContactsBranches(contacts: EtatDesContacts): EtatDeBranchement {
  const enAttente = contacts.enAttente.reduce((n, c) => n + c.nombre, 0);
  if (enAttente > 0) return { ton: "info", libelle: `${enAttente} à trier` };
  return { ton: "neutre", libelle: "Disponible" };
}

/**
 * Le rangement des documents de l'entreprise (Google Drive, OneDrive, Dropbox).
 *
 * ⚠️  Vert seulement si une passe a ABOUTI : un rangement mis en service il y a
 *     dix secondes n'a encore rien prouvé.
 */
export function etatDuRangementBranche(rangement: EtatDuRangement, estDirigeant: boolean): EtatDeBranchement {
  if (!estDirigeant) return { ton: "verrou", libelle: "Dirigeant" };
  const r = rangement.rangement;
  if (!r) {
    // Le compte vient d'être relié : il reste à dire quoi ranger.
    const pret = rangement.fournisseurs.some((f) => rangement.comptes[f]?.accorde && !rangement.comptes[f]?.rompue);
    return pret ? { ton: "info", libelle: "À régler" } : { ton: "neutre", libelle: "À brancher" };
  }
  if (r.rompue || r.arretMotif !== null || (r.actif && r.echecsDeSuite > 0) || r.abandonnes.length > 0) return { ton: "attention", libelle: "À vérifier" };
  if (!r.actif) return { ton: "neutre", libelle: "En pause" };
  return r.dernierSuccesLe ? { ton: "ok", libelle: "Branché" } : { ton: "info", libelle: "En cours" };
}

/**
 * Où en est la lecture des rendez-vous chez UN fournisseur — ce qui décide de
 * la pastille de sa carte, de son bandeau et de son bouton.
 *
 *   • `a_demander`  rien n'est demandé, et il faudra passer chez le fournisseur ;
 *   • `un_clic`     rien n'est demandé, mais le compte relié porte déjà de quoi lire ;
 *   • `attente`     demandé, pas encore lu ;
 *   • `lu`          demandé, et une lecture a ABOUTI ;
 *   • `a_regler`    demandé, mais la personne doit agir.
 *
 * ⚠️  « À régler » ne vient que de ce que la PERSONNE peut régler — liaison à
 *     refaire, autorisation manquante, compte sans agenda. Un agenda qui n'a
 *     pas répondu ce matin n'est pas à régler : il n'y a rien à y faire, et il
 *     reprendra seul.
 */
export type MomentDeLecture = "a_demander" | "un_clic" | "attente" | "lu" | "a_regler";

export function momentDeLecture(c: CompteDeRendezVous | undefined): MomentDeLecture {
  if (!c || c.demandeLe === null) return c && !c.rompue && c.permise ? "un_clic" : "a_demander";
  if (c.rompue || !c.permise || (c.refus !== null && REFUS_A_REGLER.has(c.refus))) return "a_regler";
  return c.luLe !== null ? "lu" : "attente";
}

/** Le mot d'une carte d'agenda, par moment. */
export const PASTILLES_DE_LECTURE: Record<MomentDeLecture, EtatDeBranchement> = {
  a_demander: { ton: "neutre", libelle: "Non affichés" },
  un_clic: { ton: "neutre", libelle: "Non affichés" },
  attente: { ton: "info", libelle: "En attente" },
  lu: { ton: "ok", libelle: "Affichés" },
  a_regler: { ton: "attention", libelle: "À vérifier" },
};

/**
 * La tuile « Vos rendez-vous » : le mot de l'ensemble.
 *
 * ⚠️  Vert seulement si une lecture a ABOUTI : une demande posée il y a dix
 *     secondes n'a encore rien prouvé. Et ce qui demande un geste passe DEVANT
 *     ce qui va bien — un agenda lu et un autre à relier donnent « À vérifier ».
 */
export function etatDesRendezVousBranches(rendezvous: EtatDesRendezVous): EtatDeBranchement {
  const moments = rendezvous.fournisseurs.map((f) => momentDeLecture(rendezvous.comptes[f]));
  for (const m of ["a_regler", "lu", "attente"] as const) if (moments.includes(m)) return PASTILLES_DE_LECTURE[m];
  return { ton: "neutre", libelle: "À brancher" };
}

/**
 * Ce que devient l'état des rendez-vous quand celui des comptes change.
 *
 * Délier son compte depuis le panneau de l'agenda emporte la lecture de ses
 * rendez-vous (la base le fait en cascade) : la tuile doit le dire au même
 * instant, sans attendre que la page soit rechargée.
 *
 * ⚠️  Un compte « absent » de l'état des comptes n'est délié que si la liaison
 *     de l'agenda est OUVERTE à l'espace : fermée, cet état ne dit rien du
 *     compte — et retirer la lecture sur sa foi ferait mentir la tuile.
 */
export function sansLesComptesDelies(rendezvous: EtatDesRendezVous, comptes: EtatsDesComptes): EtatDesRendezVous {
  const delies = rendezvous.fournisseurs.filter((f) => rendezvous.comptes[f] && comptes[f].ouvert && comptes[f].compte === null);
  if (delies.length === 0) return rendezvous;
  const restants = { ...rendezvous.comptes };
  for (const f of delies) delete restants[f];
  return { ...rendezvous, comptes: restants };
}

/**
 * Où en est la lecture des dossiers chez UN fournisseur — ce qui décide de la
 * pastille de sa carte et de ce qu'elle propose.
 *
 *   • `a_relier`   le compte n'est pas relié, ou ne porte pas de quoi lire ;
 *   • `a_choisir`  il porte de quoi lire, et RIEN n'est encore ouvert ;
 *   • `ouverts`    au moins un dossier est ouvert à l'assistant ;
 *   • `a_regler`   des dossiers sont ouverts, mais plus rien ne peut les lire.
 *
 * ⚠️  « À choisir » n'est pas « ouvert », et c'est le point de tout ce
 *     branchement : relier son stockage ne montre rien à l'assistant. Seul un
 *     dossier coché le fait.
 */
export type MomentDesDossiers = "a_relier" | "a_choisir" | "ouverts" | "a_regler";

export function momentDesDossiers(c: CompteDeDossiers | undefined): MomentDesDossiers {
  if (!c) return "a_relier";
  const lisible = !c.rompue && c.permise;
  if (c.dossiers.length > 0) return lisible ? "ouverts" : "a_regler";
  return lisible ? "a_choisir" : "a_relier";
}

/** Le mot d'une carte de stockage. */
export function pastilleDesDossiers(c: CompteDeDossiers | undefined): EtatDeBranchement {
  switch (momentDesDossiers(c)) {
    case "a_regler":
      return { ton: "attention", libelle: "À vérifier" };
    case "ouverts":
      return { ton: "ok", libelle: `${c!.dossiers.length} ouvert${s(c!.dossiers.length)}` };
    case "a_choisir":
      return { ton: "info", libelle: "À choisir" };
    case "a_relier":
      return { ton: "neutre", libelle: "Non relié" };
  }
}

/**
 * La tuile « Lecture de vos dossiers » : le mot de l'ensemble.
 *
 * ⚠️  Vert seulement s'il y a des dossiers OUVERTS — chacun a été relu chez le
 *     fournisseur au moment d'être coché. Et ce qui demande un geste passe
 *     DEVANT : un stockage lu et un autre à relier donnent « À vérifier ».
 */
export function etatDesDossiersBranches(dossiers: EtatDesDossiers): EtatDeBranchement {
  const comptes = dossiers.fournisseurs.map((f) => dossiers.comptes[f]);
  const moments = comptes.map(momentDesDossiers);
  if (moments.includes("a_regler")) return { ton: "attention", libelle: "À vérifier" };
  // Passé ce point, un compte qui a des dossiers est lisible : tous comptent.
  const ouverts = comptes.reduce((n, c) => n + (c?.dossiers.length ?? 0), 0);
  if (ouverts > 0) return { ton: "ok", libelle: `${ouverts} ouvert${s(ouverts)}` };
  if (moments.includes("a_choisir")) return { ton: "info", libelle: "À choisir" };
  return { ton: "neutre", libelle: "À brancher" };
}

/**
 * Ce que devient l'état des dossiers quand celui des comptes change : délier
 * son compte depuis le panneau de l'agenda referme ses dossiers (la base le
 * fait en cascade), et la tuile doit le dire au même instant. Même règle que
 * `sansLesComptesDelies`, et même prudence.
 */
export function dossiersSansLesComptesDelies(dossiers: EtatDesDossiers, comptes: EtatsDesComptes): EtatDesDossiers {
  const delies = dossiers.fournisseurs.filter((f) => dossiers.comptes[f] && comptes[f].ouvert && comptes[f].compte === null);
  if (delies.length === 0) return dossiers;
  const restants = { ...dossiers.comptes };
  for (const f of delies) delete restants[f];
  return { ...dossiers, comptes: restants };
}

/** Les tuiles à montrer, dans l'ordre de l'écran : ce qui est à la personne d'abord, ce qui est à l'entreprise ensuite. */
export function branchements(o: {
  agenda: EtatAgenda;
  comptes: EtatsDesComptes;
  canaux: readonly Canal[];
  contacts?: EtatDesContacts;
  rangement?: EtatDuRangement;
  rendezvous?: EtatDesRendezVous;
  dossiers?: EtatDesDossiers;
  estDirigeant: boolean;
}): Array<{ cle: CleDeBranchement; etat: EtatDeBranchement }> {
  const tuiles: Array<{ cle: CleDeBranchement; etat: EtatDeBranchement }> = [{ cle: "agenda", etat: etatDeLAgenda(o.agenda, o.comptes) }];
  // Fermée à l'espace : pas de tuile. « Pas encore » en parle à sa place.
  if (o.rendezvous && o.rendezvous.fournisseurs.length > 0) {
    tuiles.push({ cle: "rendezvous", etat: etatDesRendezVousBranches(o.rendezvous) });
  }
  // Fermé à l'espace et sans carnet en attente : pas de tuile. « Pas encore » en parle à sa place.
  if (o.contacts && (o.contacts.fournisseurs.length > 0 || o.contacts.enAttente.length > 0)) {
    tuiles.push({ cle: "contacts", etat: etatDesContactsBranches(o.contacts) });
  }
  // Fermée à l'espace : pas de tuile. « Pas encore » en parle à sa place.
  if (o.dossiers && o.dossiers.fournisseurs.length > 0) {
    tuiles.push({ cle: "dossiers", etat: etatDesDossiersBranches(o.dossiers) });
  }
  tuiles.push({ cle: "salons", etat: etatDesCanaux(o.canaux, "discussion", o.estDirigeant) });
  tuiles.push({ cle: "automatisations", etat: etatDesCanaux(o.canaux, "automatisation", o.estDirigeant) });
  // Fermé à l'espace : pas de tuile. « Pas encore » en parle à sa place.
  if (o.rangement && o.rangement.fournisseurs.length > 0) {
    tuiles.push({ cle: "documents", etat: etatDuRangementBranche(o.rangement, o.estDirigeant) });
  }
  return tuiles;
}

/**
 * Le panneau ouvert à l'arrivée.
 *
 * Qui revient de chez Microsoft ou Google revient pour son agenda — ou pour le
 * rangement de ses documents, et l'adresse le dit (`pour`) : c'est là qu'est la
 * phrase qui lui dit ce qui s'est passé. Sinon, un carnet qui attend passe
 * devant — c'est la seule chose qui expire.
 */
export function panneauInitial(o: {
  retours: Partial<Record<Fournisseur, string>>;
  contacts?: EtatDesContacts;
  /** Pour quoi la personne revient de chez le fournisseur, quand ce n'est pas pour son agenda. */
  pour?: CleDeBranchement;
}): CleDeBranchement {
  // Qui revient d'avoir relié son stockage revient sur le rangement : c'est ce
  // panneau-là qui lui dit ce qui s'est passé, et ce qu'il reste à choisir.
  if (o.pour === "documents") return "documents";
  // De même pour qui revient d'avoir demandé l'affichage de ses rendez-vous.
  if (o.pour === "rendezvous") return "rendezvous";
  // Et pour qui revient d'avoir relié son stockage en lecture : il lui reste à cocher.
  if (o.pour === "dossiers") return "dossiers";
  if (FOURNISSEURS.some((f) => o.retours[f])) return "agenda";
  if (o.contacts && o.contacts.enAttente.length > 0) return "contacts";
  return "agenda";
}
