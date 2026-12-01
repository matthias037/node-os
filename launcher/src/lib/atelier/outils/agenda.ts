import "server-only";

import { SOURCES_AGENDA } from "@/config/connecteurs";
import { SOURCES_DU_CALENDRIER, versEcheance, type Echeance } from "@/lib/agenda/echeances";
import { saisieValide } from "@/lib/agenda/enregistres";
import {
  enregistrerRendezVous,
  inscrireLaSource,
  modifierRendezVous,
  rendezVousEntre,
  rendezVousParId,
  retirerRendezVous,
  TropDeRendezVous,
} from "@/lib/agenda/enregistres-depot";
import type { RendezVousEnregistre } from "@/lib/agenda/enregistres";
import { mettreAJourSesAgendas } from "@/lib/agenda/enregistres-miroir";
import { lireAgenda } from "@/lib/agenda/lecture";
import { sontProches } from "@/lib/atelier/doublons";
import {
  enregistrerOutil,
  OutilRefuseError,
  type CeQuiEstLu,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import {
  alertesDuPlanning,
  dureeTravaillee,
  enHeures,
  GENRES_CRENEAU,
  joursDeLaRepetition,
  LIBELLES_GENRE,
  phraseAlerte,
  repetitionValide,
  saisieCreneau,
} from "@/lib/planning/creneaux";
import { creneauxEntre, PlanningPlein, poserCreneaux } from "@/lib/planning/depot";
import { absencesEntre, fichesDe, salariesActifs, type Salarie } from "@/lib/planning/equipe";
import { suivreDansLesAgendas } from "@/lib/planning/service";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * L'agenda et le planning d'équipe, pour l'assistant.
 *
 * « Vérifie que l'agent IA peut bien travailler dans l'environnement, notamment
 *  avec les nouvelles mises à jour » — le propriétaire, 18/10/2026. Les
 * rendez-vous et le planning d'équipe vivent dans NOTRE base, pas chez Frappe :
 * les outils de documents (`lister_documents`…) ne les voient pas. Sans ces
 * outils, « qu'est-ce que j'ai jeudi ? » ou « mets Pierre sur le chantier Dupont
 * mardi » restaient sans réponse.
 *
 * ── Les mêmes règles que les écrans ─────────────────────────────────────────
 *
 *   • chacun lit SON agenda : ses rendez-vous, ses relances, ses congés, ses
 *     créneaux du planning — jamais ceux d'un autre ;
 *   • le planning de l'équipe se lit et s'écrit par le DIRIGEANT seul
 *     (`lib/planning/service.ts`) ;
 *   • tout passe par les mêmes relectures que les routes (`saisieValide`,
 *     `saisieCreneau`) : ce que l'assistant écrit, l'écran l'aurait accepté.
 *
 * ⚠️  Planifier un salarié écrit dans l'agenda de QUELQU'UN D'AUTRE (son Google
 *     ou son Outlook, s'il l'a relié) : le geste est « sensible », la personne
 *     l'accepte sur une carte. Un rendez-vous pour soi est « réversible » : il
 *     se retire d'un clic.
 */

const ORIGINES = ["atelier", "gantt", "crm", "mail", "rh"] as const;

const estJour = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const aujourdhuiAParis = () => horodatageFrappe().slice(0, 10);
const decaler = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const nomDuJour = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const enClair = (iso: string) => nomDuJour.format(new Date(`${iso}T00:00:00Z`));

/** La période demandée, ou les sept jours qui commencent aujourd'hui. Six semaines au plus. */
function periodeDemandee(p: Record<string, unknown>): { du: string; au: string } {
  const du = estJour(p.du) ? p.du : aujourdhuiAParis();
  let au = estJour(p.au) ? p.au : decaler(du, 6);
  if (au < du) au = du;
  if ((Date.parse(`${au}T00:00:00Z`) - Date.parse(`${du}T00:00:00Z`)) / 86_400_000 > 42) au = decaler(du, 42);
  return { du, au };
}

function exigerProjets(ctx: ContexteOutil): void {
  if (ctx.basesAutorisees.length > 0 && !ctx.basesAutorisees.includes("gantt")) {
    throw new OutilRefuseError("Le planning fait partie du module Projets, qui n'est pas dans votre forfait.");
  }
}

function exigerDirigeant(ctx: ContexteOutil): void {
  exigerProjets(ctx);
  if (!ctx.dirigeant) {
    throw new OutilRefuseError("Seul le Dirigeant organise le planning de l'équipe. La personne peut lire SON agenda avec « lire_mon_agenda ».");
  }
}

/* ─────────────────────────────── Mon agenda ─────────────────────────────── */

const LIRE_MON_AGENDA: Outil = {
  nom: "lire_mon_agenda",
  titre: "Lire mon agenda",
  lecture: true,
  origines: ORIGINES,
  description:
    "Lit l'AGENDA de la personne sur une période (par défaut les sept jours qui commencent aujourd'hui) : ses " +
    "rendez-vous enregistrés, ses créneaux du planning d'équipe, ses relances du CRM et ses congés, jour par jour, " +
    "à l'heure de Paris. LE BON OUTIL pour « qu'est-ce que j'ai jeudi ? », « suis-je libre mardi à 14 h ? », " +
    "« ma semaine ». Les tâches de projet se lisent avec « lister_documents » (Task).",
  parametres: {
    type: "object",
    properties: {
      du: { type: "string", description: "Premier jour, AAAA-MM-JJ. Par défaut aujourd'hui." },
      au: { type: "string", description: "Dernier jour inclus, AAAA-MM-JJ. Par défaut six jours plus tard. Six semaines au plus." },
    },
  },
  portee: () => "reversible",
  apercu: () => "Lire votre agenda",
  lienApres: (p) => ({ href: `/gantt?vue=semaine${estJour(p.du) ? `&jour=${p.du}` : ""}`, libelle: "Ouvrir ma semaine" }),

  async executer(p, ctx): Promise<ResultatOutil> {
    const { du, au } = periodeDemandee(p);
    const service = await resolveTenantTarget(ctx.tenantId);

    const [rendezVous, echeances, creneaux] = await Promise.all([
      rendezVousEntre(ctx.tenantId, ctx.userId, du, au),
      // Les relances et les congés : la lecture de l'agenda relié, avec les mêmes droits.
      (async (): Promise<Echeance[]> => {
        // Les mêmes droits que le calendrier : le logiciel dans le forfait, l'écran
        // non retiré, les absences de l'équipe au Dirigeant (`sourcesOuvertes`).
        const retires = new Set(ctx.ecransRetires);
        const sources = SOURCES_AGENDA.filter(
          (s) =>
            SOURCES_DU_CALENDRIER.includes(s.cle) &&
            (ctx.basesAutorisees.length === 0 || ctx.basesAutorisees.includes(s.fonction)) &&
            (!s.dirigeant || ctx.dirigeant) &&
            !(s.ecran && retires.has(s.ecran)),
        ).map((s) => s.cle);
        if (sources.length === 0) return [];
        const { elements } = await lireAgenda({
          lire: (doctype, params) => listDocsOnTarget(service, doctype, params),
          courriel: ctx.email,
          sources,
          contexte: { domaine: "node-os", lienDe: (c) => c },
          aujourdhui: aujourdhuiAParis(),
        });
        return elements.map(versEcheance).filter((e): e is Echeance => e !== null && e.dernierJour >= du && e.jour <= au);
      })().catch(() => []),
      (async () => {
        const fiches = await fichesDe(service, ctx.email);
        return creneauxEntre(ctx.tenantId, du, au, fiches);
      })().catch(() => []),
    ]);

    // Jour par jour : ce qu'on lit d'un coup d'œil, et ce que le modèle recopie le mieux.
    const jours = new Map<string, Array<{ heure: string; quoi: string; genre: string; identifiant?: string }>>();
    const poser = (jour: string, e: { heure: string; quoi: string; genre: string; identifiant?: string }) => {
      if (jour < du || jour > au) return;
      if (!jours.has(jour)) jours.set(jour, []);
      jours.get(jour)!.push(e);
    };
    for (const r of rendezVous) {
      poser(r.jour, {
        heure: r.debut ? `${r.debut}${r.fin ? `–${r.fin}` : ""}` : "journée",
        quoi: `${r.titre}${r.lieu ? ` (${r.lieu})` : ""}`,
        genre: "rendez-vous",
        // Ce qui permet de le corriger (« modifier_rendez_vous ») au lieu d'en ajouter un second.
        identifiant: r.id,
      });
    }
    for (const c of creneaux) {
      poser(c.jour, {
        heure: `${c.debut}–${c.fin}`,
        quoi: `${c.titre || c.lienLibelle || LIBELLES_GENRE[c.genre]}${c.lieu ? ` (${c.lieu})` : ""}`,
        genre: `planning · ${LIBELLES_GENRE[c.genre].toLowerCase()}`,
      });
    }
    for (const e of echeances) {
      for (let j = e.jour; j <= e.dernierJour && j <= au; j = decaler(j, 1)) {
        poser(j, { heure: e.debut ? `${e.debut}${e.fin ? `–${e.fin}` : ""}` : "journée", quoi: e.titre, genre: e.genre });
      }
    }
    const tri = [...jours.entries()].sort(([a], [b]) => a.localeCompare(b));
    const total = tri.reduce((t, [, l]) => t + l.length, 0);
    return {
      donnee: {
        periode: { du, au },
        jours: tri.map(([jour, liste]) => ({
          jour,
          en_clair: enClair(jour),
          elements: liste.sort((a, b) => (a.heure === "journée" ? -1 : b.heure === "journée" ? 1 : a.heure.localeCompare(b.heure))),
        })),
        ...(total === 0 ? { note: "Rien de prévu sur cette période." } : {}),
      },
      resume: total === 0 ? "Agenda lu : rien de prévu." : `Agenda lu : ${total} élément${total > 1 ? "s" : ""} du ${du} au ${au}.`,
    };
  },
};

/* ───────────────────────────── Un rendez-vous ───────────────────────────── */

const AJOUTER_RENDEZ_VOUS: Outil = {
  nom: "ajouter_rendez_vous",
  titre: "Ajouter un rendez-vous",
  origines: ORIGINES,
  description:
    "Ajoute un rendez-vous à l'agenda de la PERSONNE elle-même (pas à celui d'un salarié : pour cela, " +
    "« planifier_salarie »). Il s'affiche dans sa semaine et part dans son agenda Google ou Outlook relié. " +
    "Le jour en AAAA-MM-JJ ; les heures en HH:MM, heure de Paris ; sans heure, c'est la journée entière. " +
    "Lis d'abord son agenda avec « lire_mon_agenda » si la personne demande un créneau libre. " +
    "Pour CORRIGER un rendez-vous déjà posé (heure, lieu, « en visio », titre), c'est « modifier_rendez_vous » : " +
    "jamais un second rendez-vous.",
  parametres: {
    type: "object",
    properties: {
      titre: { type: "string", description: "Ce qui est prévu, en quelques mots : « Démo chez Frameto »." },
      jour: { type: "string", description: "AAAA-MM-JJ." },
      debut: { type: "string", description: "HH:MM. Absent : la journée entière." },
      fin: { type: "string", description: "HH:MM, après le début. Absent : une heure." },
      lieu: { type: "string", description: "L'adresse, ou « au téléphone »." },
      note: { type: "string", description: "Ce qu'il faut préparer. 600 caractères au plus." },
    },
    required: ["titre", "jour"],
  },
  portee: () => "reversible",
  apercu: (p) => `Ajouter « ${String(p.titre ?? "")} » le ${estJour(p.jour) ? enClair(p.jour) : String(p.jour ?? "")}${p.debut ? ` à ${String(p.debut)}` : ""}`,
  controler: (p) => (saisieRendezVous(p) ? null : "Ce rendez-vous ne tient pas : un titre, un jour AAAA-MM-JJ, des heures HH:MM (la fin après le début)."),
  lienApres: (p) => (estJour(p.jour) ? { href: `/gantt?vue=semaine&jour=${p.jour}`, libelle: "Voir dans ma semaine" } : undefined),

  async executer(p, ctx): Promise<ResultatOutil> {
    const saisie = saisieRendezVous(p);
    if (!saisie) throw new OutilRefuseError("Ce rendez-vous ne tient pas : un titre, un jour AAAA-MM-JJ, des heures HH:MM (la fin après le début).");
    // Le même rendez-vous, déjà posé ce jour-là : on le corrige, on n'en ajoute pas un second
    // (23/10/2026 : « précise que c'est en visio » donnait deux rendez-vous à la même heure).
    const voisin = doublonDuJour(await rendezVousEntre(ctx.tenantId, ctx.userId, saisie.jour, saisie.jour), saisie);
    if (voisin) {
      throw new OutilRefuseError(
        `Un rendez-vous « ${voisin.titre} » existe déjà ${enClair(voisin.jour)}${voisin.debut ? ` à ${voisin.debut}` : ""} ` +
          `(identifiant « ${voisin.id} ») : corrige-le avec « modifier_rendez_vous » au lieu d'en ajouter un second.`,
      );
    }
    try {
      const { rendezVous, deja } = await enregistrerRendezVous(ctx.tenantId, ctx.userId, saisie);
      const relie = await inscrireLaSource(ctx.tenantId, ctx.userId);
      if (relie && !deja) mettreAJourSesAgendas(ctx.tenantId, ctx.userId);
      return {
        donnee: { ...enDonnee(rendezVous), ajoute: !deja, agenda_relie: relie },
        resume: `Rendez-vous ajouté : « ${rendezVous.titre} », ${quand(rendezVous)}. ${phraseDuRelais(relie)}`,
      };
    } catch (err) {
      if (err instanceof TropDeRendezVous) throw new OutilRefuseError(err.message);
      throw err;
    }
  },
};

function saisieRendezVous(p: Record<string, unknown>) {
  return saisieValide({
    titre: p.titre,
    jour: p.jour,
    dernierJour: null,
    debut: p.debut ?? null,
    fin: p.fin ?? null,
    lieu: p.lieu ?? "",
    visio: null,
    note: p.note ?? "",
    origine: null,
  });
}

/** Le jour et les heures, en toutes lettres : le modèle les répète tels quels. */
const quand = (r: Pick<RendezVousEnregistre, "jour" | "debut" | "fin">) =>
  `${enClair(r.jour)}${r.debut ? ` de ${r.debut} à ${r.fin ?? "(une heure)"}` : ", toute la journée"}`;

/**
 * Ce que l'outil peut affirmer du relais vers Google ou Outlook. Sans agenda relié,
 * le rendez-vous n'est que dans NØDE OS — l'assistant l'avait dit « synchronisé ».
 */
const phraseDuRelais = (relie: boolean) =>
  relie
    ? "Il part dans son agenda Google ou Outlook relié."
    : "Aucun agenda Google ou Outlook n'est relié : il n'est que dans NØDE OS (sa semaine).";

const enDonnee = (r: RendezVousEnregistre) => ({
  identifiant: r.id,
  titre: r.titre,
  jour: r.jour,
  jour_en_clair: enClair(r.jour),
  debut: r.debut,
  fin: r.fin,
  ...(r.lieu ? { lieu: r.lieu } : {}),
  ...(r.note ? { note: r.note } : {}),
});

/**
 * Un rendez-vous du même jour qui est manifestement le même : la même heure de début ; ou,
 * pour deux journées entières, le même objet. Deux « Réunion chantier » à des heures
 * différentes sont deux rendez-vous.
 */
export function doublonDuJour(
  existants: readonly Pick<RendezVousEnregistre, "id" | "titre" | "jour" | "debut">[],
  s: Pick<RendezVousEnregistre, "titre" | "jour" | "debut">,
) {
  return (
    existants.find(
      (r) =>
        r.jour === s.jour &&
        (r.debut !== null ? r.debut === s.debut : s.debut === null && sontProches(r.titre, s.titre)),
    ) ?? null
  );
}

/** Un identifiant de rendez-vous ne se devine pas : il a été rendu par un outil de l'agenda. */
function identifiantDeRendezVous(p: Record<string, unknown>, lu: CeQuiEstLu): string | null {
  const id = String(p.identifiant ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !lu.connu(id)) {
    return "Cet identifiant de rendez-vous n'a été rendu par aucun outil : lis d'abord l'agenda avec « lire_mon_agenda » (sur le jour concerné) et reprends l'identifiant du rendez-vous.";
  }
  return null;
}

const CHAMPS_MODIFIABLES = ["titre", "jour", "debut", "fin", "lieu", "note"] as const;

const MODIFIER_RENDEZ_VOUS: Outil = {
  nom: "modifier_rendez_vous",
  titre: "Modifier un rendez-vous",
  origines: ORIGINES,
  description:
    "Corrige un rendez-vous de l'agenda de la personne — titre, jour, heures, lieu, note. « Précise que c'est en " +
    "visio » : le lieu « En visioconférence ». « Décale-le à 17 h » : le début (et la fin). L'identifiant est celui " +
    "que rendent « lire_mon_agenda » ou « ajouter_rendez_vous ». Seuls les champs donnés changent.",
  parametres: {
    type: "object",
    properties: {
      identifiant: { type: "string", description: "L'identifiant du rendez-vous, tel qu'un outil de l'agenda l'a rendu." },
      titre: { type: "string" },
      jour: { type: "string", description: "AAAA-MM-JJ." },
      debut: { type: "string", description: "HH:MM." },
      fin: { type: "string", description: "HH:MM, après le début." },
      lieu: { type: "string", description: "L'adresse, « au téléphone », « En visioconférence »." },
      note: { type: "string", description: "600 caractères au plus." },
    },
    required: ["identifiant"],
  },
  portee: () => "reversible",
  apercu: (p) => {
    const champs = CHAMPS_MODIFIABLES.filter((c) => p[c] !== undefined);
    return `Modifier le rendez-vous${p.titre ? ` « ${String(p.titre)} »` : ""}${champs.length ? ` (${champs.join(", ")})` : ""}`;
  },
  controler: (p, lu) => identifiantDeRendezVous(p, lu),
  lienApres: (p) => (estJour(p.jour) ? { href: `/gantt?vue=semaine&jour=${p.jour}`, libelle: "Voir dans ma semaine" } : { href: "/gantt?vue=semaine", libelle: "Voir ma semaine" }),

  async executer(p, ctx): Promise<ResultatOutil> {
    const id = String(p.identifiant ?? "").trim();
    const avant = await rendezVousParId(ctx.tenantId, ctx.userId, id);
    if (!avant) throw new OutilRefuseError("Ce rendez-vous n'est pas dans l'agenda de la personne. Relis l'agenda avec « lire_mon_agenda ».");
    const change = (c: (typeof CHAMPS_MODIFIABLES)[number]) => p[c] !== undefined;
    // Un nouveau début sans fin : la durée est gardée, s'il y en avait une.
    let fin = change("fin") ? p.fin : avant.fin;
    if (change("debut") && !change("fin") && avant.debut && avant.fin) {
      const [h1, m1] = avant.debut.split(":").map(Number);
      const [h2, m2] = avant.fin.split(":").map(Number);
      const [h, m] = String(p.debut).split(":").map(Number);
      const finMinutes = h * 60 + m + (h2 * 60 + m2 - (h1 * 60 + m1));
      fin = finMinutes < 24 * 60 ? `${String(Math.floor(finMinutes / 60)).padStart(2, "0")}:${String(finMinutes % 60).padStart(2, "0")}` : null;
    }
    const saisie = saisieValide({
      titre: change("titre") ? p.titre : avant.titre,
      jour: change("jour") ? p.jour : avant.jour,
      dernierJour: change("jour") ? null : avant.dernierJour,
      debut: change("debut") ? p.debut : avant.debut,
      fin,
      lieu: change("lieu") ? p.lieu : avant.lieu,
      visio: avant.visio,
      note: change("note") ? p.note : avant.note,
      origine: avant.origine,
    });
    if (!saisie) throw new OutilRefuseError("Ce rendez-vous ne tient pas : un titre, un jour AAAA-MM-JJ, des heures HH:MM (la fin après le début).");
    const apres = await modifierRendezVous(ctx.tenantId, ctx.userId, id, saisie);
    if (!apres) throw new OutilRefuseError("Ce rendez-vous n'est plus dans l'agenda de la personne.");
    const relie = await inscrireLaSource(ctx.tenantId, ctx.userId);
    if (relie) mettreAJourSesAgendas(ctx.tenantId, ctx.userId);
    return {
      donnee: { ...enDonnee(apres), modifie: true, agenda_relie: relie },
      resume: `Rendez-vous modifié : « ${apres.titre} », ${quand(apres)}${apres.lieu ? `, ${apres.lieu}` : ""}. ${phraseDuRelais(relie)}`,
    };
  },
};

const RETIRER_RENDEZ_VOUS: Outil = {
  nom: "retirer_rendez_vous",
  titre: "Retirer un rendez-vous",
  origines: ORIGINES,
  description:
    "Retire un rendez-vous de l'agenda de la personne — un doublon, un rendez-vous annulé. L'identifiant est celui " +
    "que rendent « lire_mon_agenda » ou « ajouter_rendez_vous ». La personne l'accepte sur une carte.",
  parametres: {
    type: "object",
    properties: {
      identifiant: { type: "string", description: "L'identifiant du rendez-vous, tel qu'un outil de l'agenda l'a rendu." },
      titre: { type: "string", description: "Son titre, pour la carte d'accord." },
    },
    required: ["identifiant"],
  },
  // Retirer efface : la personne le voit et l'accepte.
  portee: () => "sensible",
  apercu: (p) => `Retirer le rendez-vous${p.titre ? ` « ${String(p.titre)} »` : ""}`,
  controler: (p, lu) => identifiantDeRendezVous(p, lu),
  lienApres: () => ({ href: "/gantt?vue=semaine", libelle: "Voir ma semaine" }),

  async executer(p, ctx): Promise<ResultatOutil> {
    const id = String(p.identifiant ?? "").trim();
    const avant = await rendezVousParId(ctx.tenantId, ctx.userId, id);
    if (!avant || !(await retirerRendezVous(ctx.tenantId, ctx.userId, id))) {
      throw new OutilRefuseError("Ce rendez-vous n'est pas dans l'agenda de la personne.");
    }
    mettreAJourSesAgendas(ctx.tenantId, ctx.userId);
    return { donnee: { retire: true, titre: avant.titre, jour: avant.jour }, resume: `Rendez-vous retiré : « ${avant.titre} », ${quand(avant)}.` };
  },
};

/* ─────────────────────────── Le planning d'équipe ──────────────────────── */

const LIRE_PLANNING_EQUIPE: Outil = {
  nom: "lire_planning_equipe",
  titre: "Lire le planning d'équipe",
  lecture: true,
  exige: "gantt",
  origines: ORIGINES,
  description:
    "Lit le PLANNING D'ÉQUIPE sur une période (par défaut les sept jours qui commencent aujourd'hui) : chaque " +
    "salarié actif, ses créneaux (jour, heures, genre, titre, lieu, document servi), ses congés validés, ses heures " +
    "prévues, et les alertes (chevauchement, congé, repos de moins de 11 h). Réservé au Dirigeant. LE BON OUTIL " +
    "pour « qui est libre mardi ? », « qui est sur le chantier Dupont ? », « le planning de la semaine ».",
  parametres: {
    type: "object",
    properties: {
      du: { type: "string", description: "Premier jour, AAAA-MM-JJ. Par défaut aujourd'hui." },
      au: { type: "string", description: "Dernier jour inclus, AAAA-MM-JJ. Six semaines au plus." },
    },
  },
  portee: () => "reversible",
  apercu: () => "Lire le planning de l'équipe",
  lienApres: (p) => ({ href: `/gantt/equipe${estJour(p.du) ? `?jour=${p.du}` : ""}`, libelle: "Ouvrir le planning d'équipe" }),

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerDirigeant(ctx);
    const { du, au } = periodeDemandee(p);
    const service = await resolveTenantTarget(ctx.tenantId);
    const [salaries, creneaux, absences] = await Promise.all([
      salariesActifs(service),
      creneauxEntre(ctx.tenantId, du, au),
      absencesEntre(service, du, au),
    ]);
    if (salaries.length === 0) {
      return {
        donnee: { salaries: [], note: "Aucun salarié actif dans le module RH : le planning d'équipe se remplit avec les fiches salarié." },
        resume: "Planning lu : aucun salarié actif.",
      };
    }
    const alertes = alertesDuPlanning(creneaux, absences);
    return {
      donnee: {
        periode: { du, au },
        salaries: salaries.map((s) => {
          const siens = creneaux.filter((c) => c.salarie === s.id);
          return {
            nom: s.nom,
            ...(s.fonction ? { fonction: s.fonction } : {}),
            heures_prevues: enHeures(siens.reduce((t, c) => t + dureeTravaillee(c), 0)),
            creneaux: siens.map((c) => ({
              jour: c.jour,
              heures: `${c.debut}–${c.fin}`,
              genre: LIBELLES_GENRE[c.genre],
              ...(c.titre ? { titre: c.titre } : {}),
              ...(c.lieu ? { lieu: c.lieu } : {}),
              ...(c.lienLibelle ? { pour: c.lienLibelle } : {}),
              ...((alertes.get(c.id) ?? []).length ? { alertes: (alertes.get(c.id) ?? []).map(phraseAlerte) } : {}),
            })),
            conges: absences.filter((a) => a.salarie === s.id).map((a) => (a.du === a.au ? a.du : `${a.du} → ${a.au}`)),
          };
        }),
      },
      resume: `Planning lu : ${salaries.length} salarié${salaries.length > 1 ? "s" : ""}, ${creneaux.length} créneau${creneaux.length > 1 ? "x" : ""}.`,
    };
  },
};

/** Le salarié désigné par son nom : exact, sinon le seul qui le contienne. */
function salarieDesigne(nom: string, salaries: readonly Salarie[]): Salarie | null {
  const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const voulu = cle(nom);
  if (!voulu) return null;
  const exact = salaries.find((s) => cle(s.nom) === voulu || s.id === nom);
  if (exact) return exact;
  const proches = salaries.filter((s) => cle(s.nom).split(" ").includes(voulu) || cle(s.nom).includes(voulu));
  return proches.length === 1 ? proches[0] : null;
}

const PLANIFIER_SALARIE: Outil = {
  nom: "planifier_salarie",
  titre: "Planifier un salarié",
  exige: "gantt",
  origines: ORIGINES,
  description:
    "Pose un CRÉNEAU au planning d'équipe pour un salarié : le jour, les heures, ce qu'il fait (genre, titre, " +
    "lieu), et s'il le faut une répétition (des jours de la semaine jusqu'à une date). Le créneau part dans son " +
    "agenda relié : la personne l'accepte sur une carte. Réservé au Dirigeant. Le salarié se désigne par son nom " +
    "tel que « lire_planning_equipe » le rend. Lis d'abord le planning si la demande dépend de qui est libre.",
  parametres: {
    type: "object",
    properties: {
      salarie: { type: "string", description: "Le nom du salarié, tel que le planning le rend." },
      jour: { type: "string", description: "AAAA-MM-JJ : le premier jour." },
      debut: { type: "string", description: "HH:MM. Par défaut 08:00." },
      fin: { type: "string", description: "HH:MM, après le début, le même jour. Par défaut 17:00." },
      pause_minutes: { type: "integer", description: "La pause déduite, en minutes. Par défaut 60 sur une journée, 0 sinon." },
      genre: { type: "string", enum: [...GENRES_CRENEAU], description: "Ce qu'il fait. Par défaut « chantier »." },
      titre: { type: "string", description: "En quelques mots : « Pose des menuiseries »." },
      lieu: { type: "string", description: "L'adresse du chantier ou du client." },
      repeter_jours: {
        type: "array",
        items: { type: "integer" },
        description: "Pour répéter : les jours de la semaine (1 = lundi … 7 = dimanche). Avec « jusqua ».",
      },
      jusqua: { type: "string", description: "Pour répéter : le dernier jour inclus, AAAA-MM-JJ. Trois mois au plus." },
    },
    required: ["salarie", "jour"],
  },
  // Il écrit dans l'agenda de quelqu'un d'autre : la personne voit et accepte.
  portee: () => "sensible",
  apercu: (p) => {
    const jours = joursDeLaRepetition(estJour(p.jour) ? p.jour : "1970-01-01", repetitionDe(p));
    const n = jours?.length ?? 1;
    return `Planifier ${String(p.salarie ?? "")} ${n > 1 ? `sur ${n} jours à partir du` : "le"} ${estJour(p.jour) ? enClair(p.jour) : String(p.jour ?? "")}, ${String(p.debut ?? "08:00")}–${String(p.fin ?? "17:00")}`;
  },
  details: (p) => {
    const jours = estJour(p.jour) ? joursDeLaRepetition(p.jour, repetitionDe(p)) : null;
    return [
      { libelle: "Salarié", valeur: String(p.salarie ?? "") },
      { libelle: "Horaires", valeur: `${String(p.debut ?? "08:00")} – ${String(p.fin ?? "17:00")}` },
      ...(p.titre ? [{ libelle: "Quoi", valeur: String(p.titre) }] : []),
      ...(p.lieu ? [{ libelle: "Où", valeur: String(p.lieu) }] : []),
      { libelle: "Jours", valeur: jours ? jours.map(enClair).join(", ") : "—" },
    ];
  },
  controler: (p) => {
    if (!saisieDuCreneau(p, String(p.salarie ?? "x"))) return "Ce créneau ne tient pas : un jour AAAA-MM-JJ, des heures HH:MM le même jour (la fin après le début), un genre de la liste.";
    if ((p.repeter_jours || p.jusqua) && !repetitionDe(p)) return "Pour répéter, donne « repeter_jours » (1 = lundi … 7 = dimanche) ET « jusqua » (AAAA-MM-JJ).";
    if (estJour(p.jour) && !joursDeLaRepetition(p.jour, repetitionDe(p))) return "Une répétition va jusqu'à trois mois et 120 créneaux au plus.";
    return null;
  },
  lienApres: (p) => (estJour(p.jour) ? { href: `/gantt/equipe?jour=${p.jour}`, libelle: "Voir le planning d'équipe" } : undefined),

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerDirigeant(ctx);
    const service = await resolveTenantTarget(ctx.tenantId);
    const salaries = await salariesActifs(service);
    const salarie = salarieDesigne(String(p.salarie ?? ""), salaries);
    if (!salarie) {
      throw new OutilRefuseError(
        `« ${String(p.salarie ?? "")} » ne désigne aucun salarié actif, ou en désigne plusieurs. Salariés : ${salaries.map((s) => s.nom).join(" ; ") || "aucun"}.`,
      );
    }
    const saisie = saisieDuCreneau(p, salarie.id);
    if (!saisie) throw new OutilRefuseError("Ce créneau ne tient pas : un jour AAAA-MM-JJ, des heures HH:MM le même jour (la fin après le début).");
    const jours = joursDeLaRepetition(saisie.jour, repetitionDe(p));
    if (!jours) throw new OutilRefuseError("Une répétition va jusqu'à trois mois et 120 créneaux au plus.");
    try {
      const poses = await poserCreneaux(ctx.tenantId, ctx.userId, jours.map((jour) => ({ ...saisie, salarieNom: salarie.nom, jour })), true);
      await suivreDansLesAgendas(ctx.tenantId, [salarie.id], salaries);
      // Ce qui cloche se dit tout de suite : un congé, un chevauchement, un repos trop court.
      const autour = await creneauxEntre(ctx.tenantId, decaler(jours[0], -1), decaler(jours[jours.length - 1], 1), [salarie.id]);
      const absences = await absencesEntre(service, jours[0], jours[jours.length - 1]).catch(() => []);
      const alertes = alertesDuPlanning(autour, absences);
      const signalees = [...new Set(poses.flatMap((c) => (alertes.get(c.id) ?? []).map((a) => `${c.jour} : ${phraseAlerte(a)}`)))];
      return {
        donnee: { salarie: salarie.nom, poses: poses.length, jours, ...(signalees.length ? { alertes: signalees } : {}) },
        resume: `${poses.length} créneau${poses.length > 1 ? "x" : ""} posé${poses.length > 1 ? "s" : ""} pour ${salarie.nom}.`,
        ...(signalees.length ? { avertissement: `À vérifier : ${signalees.join(" ; ")}.` } : {}),
      };
    } catch (err) {
      if (err instanceof PlanningPlein) throw new OutilRefuseError(err.message);
      throw err;
    }
  },
};

function repetitionDe(p: Record<string, unknown>) {
  return p.repeter_jours || p.jusqua ? repetitionValide({ jours: p.repeter_jours, jusqua: p.jusqua }) : null;
}

function saisieDuCreneau(p: Record<string, unknown>, salarie: string) {
  const debut = typeof p.debut === "string" && p.debut ? p.debut : "08:00";
  const fin = typeof p.fin === "string" && p.fin ? p.fin : "17:00";
  const longue = Number(fin.slice(0, 2)) * 60 + Number(fin.slice(3)) - (Number(debut.slice(0, 2)) * 60 + Number(debut.slice(3))) >= 6 * 60;
  return saisieCreneau({
    salarie,
    salarieNom: "",
    jour: p.jour,
    debut,
    fin,
    pauseMinutes: p.pause_minutes ?? (longue ? 60 : 0),
    genre: p.genre ?? "chantier",
    titre: p.titre ?? "",
    lieu: p.lieu ?? "",
    note: "",
    lienType: null,
    lienRef: null,
    lienLibelle: "",
  });
}

enregistrerOutil(LIRE_MON_AGENDA);
enregistrerOutil(AJOUTER_RENDEZ_VOUS);
enregistrerOutil(MODIFIER_RENDEZ_VOUS);
enregistrerOutil(RETIRER_RENDEZ_VOUS);
enregistrerOutil(LIRE_PLANNING_EQUIPE);
enregistrerOutil(PLANIFIER_SALARIE);
