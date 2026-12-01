import "server-only";

import {
  createDocOnTarget,
  listDocsOnTarget,
  getDocOnTarget,
  updateDocOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { instantFrappe, heureCourte } from "@/lib/pointage/horloge";
import { resoudreNumero, type Affaire } from "@/lib/pointage/affaires";
import { masquesEnCours, ouvrirMasque, fermerMasque } from "@/lib/pointage/temps-masque";
import { enregistrerDeclaration, bornerPieces } from "@/lib/pointage/declarations";
import { acheverSiFini, fermerSurLaFiche, ouvrirSurLaFiche, sessionSurFiche, type Achevement } from "@/lib/pointage/fiches";
import { aleaOuvert, fermerAlea, ouvrirAlea, reporterAuCarnet } from "@/lib/pointage/aleas";
import { estCause, libelleDeCause } from "@/lib/erp/aleas";

/**
 * Le pointage de PRODUCTION : le temps passé et les pièces faites.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * DEUX NUMÉROS, ET RIEN À CHOISIR DANS UNE LISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'opérateur tape SON numéro, puis celui de SA PRODUCTION. C'est le geste de
 * l'atelier : il a une fiche suiveuse sous les yeux, il ne cherche pas un
 * libellé dans une liste — et une borne qui affiche les chantiers en cours les
 * publie à qui passe devant.
 *
 * Le même geste OUVRE ou FERME, selon l'état :
 *
 *   • rien en cours          → la production démarre ;
 *   • cette production ouverte → la borne demande les pièces, puis referme ;
 *   • une AUTRE en cours      → refus, parce qu'on ne peut pas être à deux
 *                               endroits (voir plus bas).
 *
 * ── ⚠️  LES QUANTITÉS SONT CELLES DU PASSAGE, PAS DE L'AFFAIRE ─────────────
 *
 * On demande ce qui a été fait PENDANT CE PASSAGE. Une production reçoit donc
 * plusieurs déclarations, qui s'additionnent. Demander « combien en tout ? » à
 * quelqu'un qui ne sait que ce qu'il vient de faire produirait des chiffres
 * inventés.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE TEMPS MASQUÉ
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Une machine lancée sur une production tourne seule pendant que l'opérateur
 * passe à autre chose. Les deux avancent, mais UN SEUL HOMME travaille.
 *
 * ⚠️  UN DÉBUT, UNE FIN, RIEN D'AUTRE. Pas de pièces : ce n'est pas l'opérateur
 *     qui les fait, c'est la machine, et il les déclarera en refermant sa
 *     production. Le même numéro rouvre ou referme le compteur.
 *
 * ⚠️  UNE SEULE SESSION D'OPÉRATEUR À LA FOIS, ET C'EST LA RÈGLE CENTRALE. On ne
 *     peut être qu'à un endroit : sa feuille de temps ne porte donc jamais deux
 *     lignes qui se recouvrent. Cela évite le double comptage à la source, et
 *     laisse intact le contrôle de chevauchement d'ERPNext — que lever aurait
 *     dégradé aussi les saisies manuelles du client.
 *
 * ── ⚠️  LA FEUILLE RESTE UN BROUILLON ───────────────────────────────────────
 *
 * On ne SOUMET jamais le `Timesheet` (docstatus reste 0). Une feuille soumise
 * est validée : elle alimente la facturation du projet et la paie, et se
 * corrige alors par une annulation. Un salarié qui oublie d'arrêter sa session
 * doit pouvoir être corrigé par son responsable d'un simple clic — pas par une
 * écriture d'annulation dans les livres du client.
 */

/** L'activité par défaut d'une session de production. */
const ACTIVITE_PREFEREE = ["Execution", "Exécution", "Manufacturing", "Production"];

export type ActionProduction = "identifier" | "terminer" | "masque" | "arret";

export type ResultatProduction =
  | { etat: "demarree"; libelle: string; heure: string }
  /** Une session est ouverte sur ce numéro : la borne doit demander les pièces. */
  | { etat: "a_finir"; libelle: string; depuis: string; duree: string }
  | {
      etat: "terminee";
      libelle: string;
      duree: string;
      bonnes: number;
      rebutees: number;
      efface: boolean;
      /** Sur une fiche de travail : ce que la borne a terminé et déclaré seule. */
      acheve?: Achevement;
    }
  | { etat: "masque_debut"; libelle: string; heure: string }
  | { etat: "masque_fin"; libelle: string; duree: string }
  /** La machine n'est pas arrêtée : la borne doit demander la cause (26/10/2026). */
  | { etat: "arret_cause"; libelle: string }
  | { etat: "arret_debut"; libelle: string; cause: string; heure: string }
  | { etat: "arret_fin"; libelle: string; cause: string; duree: string }
  | { etat: "refus"; motif: string };

export interface ContexteProduction {
  cible: FrappeTarget;
  tenantId: string;
  employe: string;
  employeNom: string;
  borneNom: string;
  /** L'horodatage Frappe de l'instant, en heure murale. */
  maintenant: string;
}

export interface DemandeProduction {
  action: ActionProduction;
  numero: string;
  bonnes?: number;
  rebutees?: number;
  /** Pour un arrêt : le code de la cause (`CAUSES_D_ALEA`). */
  cause?: string;
}

interface LigneTemps {
  name?: string;
  activity_type?: string;
  from_time?: string;
  to_time?: string | null;
  hours?: number;
  description?: string;
  project?: string;
  task?: string;
  [k: string]: unknown;
}

export async function pointerProduction(
  ctx: ContexteProduction,
  demande: DemandeProduction,
): Promise<ResultatProduction> {
  const resolue = await resoudreNumero(ctx.cible, demande.numero);
  if (!resolue.ok) return { etat: "refus", motif: resolue.motif };
  const affaire = resolue.affaire;

  if (demande.action === "masque") return basculerMasque(ctx, affaire);
  if (demande.action === "arret") return basculerArret(ctx, affaire, demande.cause);

  // ── La session en cours : sur une feuille de temps, OU sur une fiche de
  //    travail (16/10/2026). Toujours une seule — on n'est qu'à un endroit.
  const [ouverte, surFiche] = await Promise.all([
    sessionOuverte(ctx.cible, ctx.employe),
    sessionSurFiche(ctx.cible, ctx.employe),
  ]);
  const courante = surFiche
    ? decrire({ from_time: surFiche.ligne.from_time, description: surFiche.libelle, task: surFiche.fiche })
    : ouverte
      ? decrire(ouverte.ligne)
      : null;

  /* ── Le geste d'identification : ouvrir, ou annoncer qu'il faut refermer ── */
  if (demande.action === "identifier") {
    if (!courante) {
      if (affaire.type === "fiche") await ouvrirSurLaFiche(ctx.cible, affaire.id, ctx.employe, ctx.maintenant);
      else await ouvrirLigne(ctx, affaire);
      return { etat: "demarree", libelle: affaire.libelle, heure: heureCourte(ctx.maintenant) };
    }

    if (courante.affaire !== affaire.id) {
      // ⚠️  Le refus NOMME l'affaire en cours. « Terminez d'abord » sans dire
      //     laquelle laisserait un opérateur qui a oublié où il en était.
      return {
        etat: "refus",
        motif: `Vous êtes sur ${courante.libelle}. Terminez-la d'abord, ou mettez-la en temps masqué.`,
      };
    }
    return {
      etat: "a_finir",
      libelle: courante.libelle,
      depuis: courante.depuis,
      duree: courante.duree,
    };
  }

  /* ── La fin, avec les pièces ─────────────────────────────────────────────── */
  if (!courante) return { etat: "refus", motif: "Vous n'avez aucune production en cours." };

  if (courante.affaire !== affaire.id) {
    return {
      etat: "refus",
      motif: `Vous êtes sur ${courante.libelle}, pas sur ${affaire.libelle}.`,
    };
  }

  const debut = instantFrappe(String((surFiche ? surFiche.ligne : ouverte!.ligne).from_time ?? ""));
  // Sur une fiche de travail, les pièces BONNES partent avec le temps : ce
  // sont elles qui font avancer la fiche et l'ordre chez ERPNext.
  const efface = surFiche
    ? await fermerSurLaFiche(ctx.cible, surFiche, ctx.maintenant, bornerPieces(demande.bonnes))
    : await fermerLigne(ctx, ouverte!);

  const bonnes = bornerPieces(demande.bonnes);
  const rebutees = bornerPieces(demande.rebutees);
  // La dernière pièce pointée termine la fiche, et entre en stock ce que
  // l'ordre permet sans perte (18/10/2026) — voir `acheverSiFini`.
  const acheve = surFiche && bonnes > 0 ? await acheverSiFini(ctx.cible, surFiche.fiche) : undefined;

  // ⚠️  LA DÉCLARATION EST ÉCRITE MÊME QUAND LA LIGNE DE TEMPS EST EFFACÉE.
  //     Un passage de moins d'une minute ne vaut pas d'heures, mais il peut très
  //     bien valoir des pièces : quelqu'un qui décharge un bac déclare cinquante
  //     pièces en trente secondes. Les jeter parce que le temps est négligeable
  //     ferait disparaître de la production réelle.
  const fin = instantFrappe(ctx.maintenant);
  await enregistrerDeclaration(ctx.tenantId, {
    numero: demande.numero,
    affaireType: affaire.type,
    affaire: affaire.id,
    affaireLibelle: affaire.libelle,
    employe: ctx.employe,
    employeNom: ctx.employeNom,
    debut: new Date(Number.isNaN(debut) ? fin : debut),
    fin: new Date(Number.isNaN(fin) ? Date.now() : fin),
    bonnes,
    rebutees,
    borne: ctx.borneNom,
  });

  return {
    etat: "terminee",
    libelle: affaire.libelle,
    duree: courante.duree,
    bonnes,
    rebutees,
    efface,
    ...(acheve ? { acheve } : {}),
  };
}

/* ───────────────────────────── Le temps masqué ──────────────────────────── */

/**
 * L'arrêt d'une machine (26/10/2026) : le même numéro de fiche OUVRE l'arrêt
 * (avec sa cause) ou le REFERME — « elle repart ». La machine est le poste de
 * la fiche : un arrêt ne se déclare donc que sur une fiche de travail.
 *
 * ⚠️  Pas de cause → la borne la demande (`arret_cause`) ; une cause inconnue
 *     est un refus, jamais « Autre » en silence : le classement des causes
 *     serait faux sans que personne le voie.
 */
async function basculerArret(ctx: ContexteProduction, affaire: Affaire, cause: string | undefined): Promise<ResultatProduction> {
  if (affaire.type !== "fiche") {
    return { etat: "refus", motif: "Un arrêt se déclare sur le numéro d'une fiche de travail." };
  }
  const fiche = await getDocOnTarget<{ workstation?: string }>(ctx.cible, "Job Card", affaire.id);
  const poste = String(fiche?.workstation ?? "").trim();
  if (!poste) return { etat: "refus", motif: "Cette fiche n'a pas de machine : demandez à votre responsable." };

  const ouvert = await aleaOuvert(ctx.tenantId, poste);
  if (ouvert) {
    const ferme = await fermerAlea(ctx.tenantId, poste, ctx.employeNom);
    if (!ferme) return { etat: "refus", motif: "Cet arrêt vient d'être refermé par un collègue." };
    if (ferme.cause === "panne") await reporterAuCarnet(ctx.cible, poste, "remise", ctx.employeNom, new Date());
    return { etat: "arret_fin", libelle: poste, cause: libelleDeCause(ferme.cause), duree: enDuree(ferme.dureeMs) };
  }

  if (cause === undefined || cause === "") return { etat: "arret_cause", libelle: poste };
  if (!estCause(cause)) return { etat: "refus", motif: "Cause d'arrêt inconnue." };

  const ouvre = await ouvrirAlea(ctx.tenantId, {
    poste,
    fiche: affaire.id,
    cause,
    employe: ctx.employe,
    employeNom: ctx.employeNom,
    borne: ctx.borneNom,
  });
  if (!ouvre) return { etat: "refus", motif: `${poste} est déjà déclarée à l'arrêt.` };
  if (cause === "panne") await reporterAuCarnet(ctx.cible, poste, "panne", ctx.employeNom, new Date());
  return { etat: "arret_debut", libelle: poste, cause: libelleDeCause(cause), heure: heureCourte(ctx.maintenant) };
}

async function basculerMasque(
  ctx: ContexteProduction,
  affaire: Affaire,
): Promise<ResultatProduction> {
  const courants = await masquesEnCours(ctx.tenantId);
  const deja = courants.find((m) => m.affaire === affaire.id);

  if (deja) {
    const ms = await fermerMasque(ctx.tenantId, affaire.id, ctx.employe, ctx.employeNom);
    return {
      etat: "masque_fin",
      libelle: affaire.libelle,
      duree: enDuree(ms ?? 0),
    };
  }

  const ouvert = await ouvrirMasque(
    ctx.tenantId,
    affaire,
    ctx.employe,
    ctx.employeNom,
    ctx.borneNom,
  );
  if (!ouvert) {
    // L'index partiel a tranché : quelqu'un l'a ouvert entre-temps.
    return { etat: "refus", motif: "Un compteur vient d'être ouvert sur cette production." };
  }
  return {
    etat: "masque_debut",
    libelle: affaire.libelle,
    heure: heureCourte(ctx.maintenant),
  };
}

/* ─────────────────────────── La feuille de temps ────────────────────────── */

async function ouvrirLigne(ctx: ContexteProduction, affaire: Affaire): Promise<void> {
  const activite = await activiteParDefaut(ctx.cible);
  const ligne: LigneTemps = {
    from_time: ctx.maintenant,
    // ⚠️  Le libellé est RECOPIÉ dans la description : c'est ce que la borne
    //     réaffiche à la fermeture sans relire l'ERP, et ce qui reste lisible si
    //     le projet est renommé plus tard.
    description: affaire.libelle.slice(0, 140),
  };
  if (activite) ligne.activity_type = activite;
  if (affaire.type === "projet") ligne.project = affaire.id;
  else ligne.task = affaire.id;

  // ── ⚠️  UNE FEUILLE PAR JOUR, PAS UNE PAR SESSION ────────────────────────
  //
  //     Le premier jet créait un `Timesheet` à chaque démarrage. Ça marche, et
  //     c'est faux à deux titres : l'ERP attend UNE feuille portant les lignes
  //     de la journée — c'est ainsi qu'un responsable la relit et la valide —
  //     et surtout, avec le temps masqué, un opérateur enchaîne facilement dix
  //     passages dans la journée. `sessionOuverte()` n'en relit que dix : au
  //     onzième, la borne aurait cessé de voir la production en cours et en
  //     aurait ouvert une seconde en parallèle, sans rien dire.
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  const [duJour] = await listDocsOnTarget<{ name: string }>(ctx.cible, "Timesheet", {
    fields: ["name"],
    filters: { employee: ctx.employe, docstatus: 0, start_date: jour },
    orderBy: "modified desc",
    limit: 1,
  });

  if (duJour) {
    const doc = await getDocOnTarget<{ time_logs?: LigneTemps[] }>(
      ctx.cible,
      "Timesheet",
      duJour.name,
    );
    await updateDocOnTarget(ctx.cible, "Timesheet", duJour.name, {
      time_logs: [...(doc?.time_logs ?? []), ligne],
    });
    return;
  }

  await createDocOnTarget(ctx.cible, "Timesheet", {
    employee: ctx.employe,
    time_logs: [ligne],
  });
}

/**
 * Une session plus courte que cela n'est pas une session, c'est une fausse
 * manœuvre — et elle empoisonne la feuille. Voir `fermerLigne`.
 */
const DUREE_MINIMALE_MS = 60_000;

/**
 * Referme la ligne de l'opérateur, ou l'efface si elle ne dure pas.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  POURQUOI UNE LIGNE DE DURÉE NULLE BLOQUE TOUT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Trouvé en production, au premier enchaînement rapide. La troisième condition
 * de `Timesheet.check_internal_overlap` est :
 *
 *     args_from <= ligne.from  ET  args_to >= ligne.to
 *
 * — « la nouvelle ligne CONTIENT l'ancienne ». Une ligne de durée nulle est
 * contenue par TOUTE ligne qui commence à la même seconde. Démarrer une
 * production et l'arrêter dans la même seconde, puis en démarrer une autre, rend
 * donc la feuille impossible à enregistrer.
 *
 * ⚠️  ET L'OPÉRATEUR SE RETROUVE COINCÉ : refermer échoue à chaque essai, et
 *     démarrer refuse puisqu'une session est ouverte. Rien, sur la borne,
 *     n'indique quoi faire. C'est le pire état possible pour un poste devant
 *     lequel quelqu'un attend.
 *
 * On n'écrit donc jamais de ligne de durée nulle : sous une minute, la ligne est
 * RETIRÉE — et les PIÈCES, elles, sont conservées. Voir `pointerProduction`.
 */
async function fermerLigne(
  ctx: ContexteProduction,
  ouverte: { feuille: string; lignes: LigneTemps[]; ligne: LigneTemps },
): Promise<boolean> {
  const debut = instantFrappe(String(ouverte.ligne.from_time ?? ""));
  const fin = instantFrappe(ctx.maintenant);
  const trop_court =
    !Number.isNaN(debut) && !Number.isNaN(fin) && fin - debut < DUREE_MINIMALE_MS;

  const lignes = trop_court
    ? ouverte.lignes.filter((l) => l.name !== ouverte.ligne.name)
    : ouverte.lignes.map((l) =>
        l.name === ouverte.ligne.name ? { ...l, to_time: ctx.maintenant } : l,
      );

  try {
    await updateDocOnTarget(ctx.cible, "Timesheet", ouverte.feuille, { time_logs: lignes });
  } catch (err) {
    // ⚠️  RATTRAPAGE, ET UNE SEULE FOIS. Une feuille qui porte DÉJÀ une ligne de
    //     durée nulle — écrite avant ce correctif, ou saisie à la main dans
    //     l'ERP — reste inenregistrable. Plutôt que de laisser un salarié devant
    //     une borne qui refuse tout, on retire ces lignes vides, qui ne portent
    //     aucune information, et on réessaie. Les autres lignes ne sont jamais
    //     touchées.
    if (!/OverlapError/i.test(err instanceof Error ? err.message : "")) throw err;
    const nettoyees = lignes.filter((l) => !l.to_time || l.to_time !== l.from_time);
    if (nettoyees.length === lignes.length) throw err;
    console.warn("[pointage] lignes de durée nulle retirées de", ouverte.feuille);
    await updateDocOnTarget(ctx.cible, "Timesheet", ouverte.feuille, { time_logs: nettoyees });
  }

  return trop_court;
}

/**
 * La session en cours, s'il y en a une.
 *
 * ⚠️  L'ÉTAT EST LU DANS FRAPPE, jamais deviné : une ligne sans `to_time` est
 *     une session en cours. Tenir ce drapeau chez nous le ferait diverger dès la
 *     première correction faite depuis l'ERP, et la borne proposerait d'arrêter
 *     une production que le responsable a déjà fermée.
 *
 * ⚠️  ON REMONTE JUSQU'À DEUX JOURS. Une équipe de nuit démarre le lundi à 21 h
 *     et termine le mardi à 5 h : ne regarder que la journée en cours perdrait
 *     la session ouverte, en ouvrirait une seconde, et laisserait la première
 *     béante pour toujours.
 */
async function sessionOuverte(
  cible: FrappeTarget,
  employe: string,
): Promise<{ feuille: string; lignes: LigneTemps[]; ligne: LigneTemps } | null> {
  const depuis = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(
    new Date(Date.now() - 2 * 24 * 60 * 60_000),
  );

  const feuilles = await listDocsOnTarget<{ name: string }>(cible, "Timesheet", {
    fields: ["name"],
    // docstatus 0 : une feuille soumise ne se rouvre pas. Une session laissée
    // ouverte puis soumise par le responsable est close, et la borne en démarre
    // une neuve — c'est le comportement voulu.
    filters: { employee: employe, docstatus: 0, start_date: [">=", depuis] },
    orderBy: "modified desc",
    limit: 10,
  });

  for (const f of feuilles) {
    const doc = await getDocOnTarget<{ time_logs?: LigneTemps[] }>(cible, "Timesheet", f.name);
    const lignes = doc?.time_logs ?? [];
    const ligne = lignes.find((l) => !l.to_time);
    if (ligne) return { feuille: f.name, lignes, ligne };
  }
  return null;
}

function decrire(ligne: LigneTemps): {
  affaire: string;
  libelle: string;
  depuis: string;
  duree: string;
} {
  const debut = String(ligne.from_time ?? "");
  const t = instantFrappe(debut);
  const id = String(ligne.project || ligne.task || "");
  return {
    affaire: id,
    libelle: ligne.description?.trim() || id || "Production",
    depuis: heureCourte(debut),
    duree: Number.isNaN(t) ? "—" : enDuree(Math.max(0, Date.now() - t)),
  };
}

/**
 * L'activité à porter sur la ligne.
 *
 * ⚠️  On ne l'invente pas : `Activity Type` est une liste que le client tient,
 *     et poser une valeur absente ferait échouer l'enregistrement avec un
 *     message Frappe illisible devant la borne. Si le site n'en a aucune, on
 *     n'en met pas — le champ n'est obligatoire que sur les projets facturés.
 */
async function activiteParDefaut(cible: FrappeTarget): Promise<string | null> {
  let types: Array<{ name: string }> = [];
  try {
    types = await listDocsOnTarget<{ name: string }>(cible, "Activity Type", {
      fields: ["name"],
      limit: 100,
    });
  } catch {
    return null;
  }
  const noms = types.map((t) => t.name);
  for (const prefere of ACTIVITE_PREFEREE) {
    const trouve = noms.find((n) => n.toLowerCase() === prefere.toLowerCase());
    if (trouve) return trouve;
  }
  return noms[0] ?? null;
}

/** « 2 h 15 » — jamais « 2.25 h », que personne ne lit comme un temps. */
export function enDuree(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${String(m).padStart(2, "0")}`;
}
