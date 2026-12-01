import "server-only";

import { annonceEntiere, annoncesDuProfil, BoampIndisponible } from "@/lib/marches/boamp";
import { identifiantValide } from "@/lib/marches/annonce";
import { lireDossier } from "@/lib/marches/dossier";
import { lireLesFiches } from "@/lib/marches/fiches-depot";
import { marchesOuvertsA } from "@/lib/marches/ouverture";
import { PROFIL_VIDE, profilExploitable, type ProfilMarches } from "@/lib/marches/profil";
import {
  MARCHES_RENDUS_MAX,
  MARCHES_RENDUS_PAR_DEFAUT,
  genresDuTexte,
  marcheEnDetail,
  marcheEnLigne,
  metiersDuTexte,
  zoneDuTexte,
} from "@/lib/marches/recherche-assistant";
import { libelleDuDescripteur, nomDuDepartement } from "@/lib/marches/referentiel";
import { lireProfil, lireSuivis } from "@/lib/marches/suivis";
import { noter, trier, type OrdreDeTri } from "@/lib/marches/tri";
import { enregistrerOutil, OutilRefuseError, type ContexteOutil, type Outil, type ResultatOutil } from "@/lib/atelier/registre";

/**
 * Les marchés publics, pour l'assistant : en chercher, en lire un.
 *
 * Demandé le 16/10/2026 (« améliore les marchés publics du CRM avec
 * stefw/boamp-server »). Les deux outils reprennent les deux gestes de ce
 * serveur — chercher, lire —, mais avec les briques de l'écran : le même
 * BOAMP, la même mémoire de vingt minutes, le même tri, la même lecture des
 * lots, critères et pièces. Voir `lib/marches/recherche-assistant.ts`.
 *
 * ── Ce qu'ils ne font PAS ────────────────────────────────────────────────────
 *
 * Ni suivre, ni écarter un marché : ce sont des écritures (une affaire se crée
 * dans le CRM), et elles restent à l'écran du marché, d'un clic. L'assistant
 * donne l'adresse de la page ; la personne décide.
 *
 * ⚠️  Ce qu'un avis contient est écrit par un TIERS (l'acheteur) : les deux
 *     outils le disent (`exterieur`), et après les avoir lus, l'assistant ne
 *     fait plus rien seul.
 */

const CHERCHER = "chercher_marches_publics";
const LIRE = "lire_marche_public";

const ORDRES: readonly OrdreDeTri[] = ["pertinence", "echeance", "parution"];

const listeDe = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : typeof v === "string" && v.trim() ? v.split(",").map((x) => x.trim()) : [];

/** Les marchés publics ouverts à l'espace — sinon, aucun des deux outils ne sert. */
function exigerLesMarches(ctx: ContexteOutil): void {
  if (!marchesOuvertsA(ctx.tenantId)) {
    throw new OutilRefuseError("Les marchés publics ne sont pas ouverts à cet espace : dis-le à la personne, sans chercher ailleurs.", { definitif: true });
  }
}

function boampMuet(err: unknown): never {
  if (err instanceof BoampIndisponible) {
    throw new OutilRefuseError(`Le BOAMP ne répond pas pour l'instant (${err.message}) : dis-le à la personne, et propose de réessayer dans quelques minutes.`);
  }
  throw err;
}

const CHERCHER_MARCHES: Outil = {
  nom: CHERCHER,
  titre: "Chercher des marchés publics",
  lecture: true,
  exterieur: true,
  exige: "crm",
  origines: ["atelier", "crm"],
  description:
    "Les marchés publics OUVERTS (appels d'offres du BOAMP, encore en cours) pour un métier, dans une zone. Pour « trouve-moi " +
    "des marchés de menuiserie dans le Calvados », « des appels d'offres de nettoyage en Normandie qui ferment avant fin " +
    "novembre », « quels marchés pour nous ? ». Sans métier ni zone, ce sont ceux que l'entreprise a réglés dans Marchés " +
    "publics. Rend, pour chacun : le numéro, l'objet, l'acheteur, le lieu, la date limite, et la page à ouvrir dans NØDE OS. " +
    "Pour le détail d'UN marché (lots, montant, critères, pièces à remettre) : « lire_marche_public ».",
  parametres: {
    type: "object",
    properties: {
      metier: {
        type: "string",
        description: "Le métier, en mots de tous les jours : « menuiserie », « peinture et revêtements de sols », « nettoyage de locaux ». Facultatif : sans lui, ceux réglés par l'entreprise.",
      },
      zone: {
        type: "array",
        items: { type: "string" },
        description: "Facultatif : des départements (« Calvados », « 14 »), des codes postaux (« 14400 ») ou des régions (« Normandie »). Sans elle, la zone réglée par l'entreprise, à défaut la France entière.",
      },
      genres: {
        type: "array",
        items: { type: "string", enum: ["TRAVAUX", "SERVICES", "FOURNITURES"] },
        description: "Facultatif : le genre de marché.",
      },
      avant_le: { type: "string", description: "Facultatif : seulement ceux dont la date limite tombe au plus tard ce jour-là, AAAA-MM-JJ." },
      tri: { type: "string", enum: [...ORDRES], description: "pertinence (défaut), echeance (les plus pressés d'abord), parution (les plus récents)." },
      combien: { type: "number", description: `Combien en rendre : ${MARCHES_RENDUS_PAR_DEFAUT} par défaut, ${MARCHES_RENDUS_MAX} au plus.` },
    },
  },
  portee: () => "reversible",
  apercu: (p) => `Chercher des marchés publics${p.metier ? ` de « ${String(p.metier)} »` : ""}${listeDe(p.zone).length ? ` (${listeDe(p.zone).join(", ")})` : ""}`,
  lienApres: () => ({ href: "/crm/marches", libelle: "Ouvrir les marchés publics" }),

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerLesMarches(ctx);
    const maintenant = new Date();
    const regle = (await lireProfil(ctx.tenantId).catch(() => null)) ?? PROFIL_VIDE;

    // ── Le métier : dit par la personne, à défaut celui réglé par l'entreprise ─
    const metierDit = String(p.metier ?? "").trim();
    const descripteurs = metierDit ? metiersDuTexte(metierDit) : regle.descripteurs;
    if (metierDit && descripteurs.length === 0) {
      throw new OutilRefuseError(
        `Aucun métier du BOAMP ne correspond à « ${metierDit} ». Reformule avec un mot de métier (« menuiserie », « électricité », « nettoyage », « voirie »…), ou demande à la personne.`,
      );
    }
    const zoneDite = zoneDuTexte(listeDe(p.zone));
    if (zoneDite.inconnus.length > 0 && zoneDite.codes.length === 0) {
      throw new OutilRefuseError(`« ${zoneDite.inconnus.join(", ")} » n'est ni un département, ni un code postal, ni une région : précise.`);
    }
    const profil: ProfilMarches = {
      descripteurs,
      departements: listeDe(p.zone).length > 0 ? zoneDite.codes : regle.departements,
      types: listeDe(p.genres).length > 0 ? genresDuTexte(listeDe(p.genres)) : regle.types,
      siege: regle.siege,
    };
    if (!profilExploitable(profil)) {
      throw new OutilRefuseError(
        "Aucun métier n'est réglé dans Marchés publics, et la demande n'en donne pas : demande à la personne quel métier chercher.",
      );
    }

    const lot = await annoncesDuProfil(profil).catch(boampMuet);
    const ordre = ORDRES.includes(p.tri as OrdreDeTri) ? (p.tri as OrdreDeTri) : "pertinence";
    const avant = typeof p.avant_le === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.avant_le) ? p.avant_le : null;
    const tries = trier(
      lot.annonces
        .filter((a) => !avant || (a.jourLimite !== null && a.jourLimite <= avant))
        .map((a) => noter(a, profil, maintenant)),
      ordre,
    );
    const combien = Math.min(Math.max(Math.round(Number(p.combien)) || MARCHES_RENDUS_PAR_DEFAUT, 1), MARCHES_RENDUS_MAX);
    const retenus = tries.slice(0, combien);

    const [suivis, fiches] = await Promise.all([
      lireSuivis(ctx.tenantId).catch(() => new Map()),
      lireLesFiches(retenus.map((a) => a.id)).catch(() => new Map()),
    ]);

    return {
      donnee: {
        recherche: {
          metiers: profil.descripteurs.slice(0, 8).map(libelleDuDescripteur),
          zone: profil.departements.length ? profil.departements.map(nomDuDepartement).join(", ") : "la France entière",
          ...(zoneDite.inconnus.length ? { lieux_non_reconnus: zoneDite.inconnus } : {}),
          ...(avant ? { date_limite_au_plus_tard: avant } : {}),
          ...(!metierDit ? { origine: "le métier réglé par l'entreprise dans Marchés publics" } : {}),
        },
        trouves: tries.length,
        ...(lot.tronque ? { attention: `Le BOAMP en compte ${lot.total} : seuls les ${lot.annonces.length} premiers ont été lus. Resserre le métier ou la zone.` } : {}),
        marches: retenus.map((a) => marcheEnLigne(a, { maintenant, suivi: suivis.get(a.id)?.etat ?? null, fiche: fiches.get(a.id)?.fiche ?? null })),
        consigne:
          "Donne pour chacun l'objet, l'acheteur, la date limite et la page à ouvrir. Pour suivre un marché (créer l'affaire), la personne le fait d'un clic sur sa page : ne prétends pas l'avoir fait.",
      },
      resume: `${tries.length} marché${tries.length > 1 ? "s" : ""} ouvert${tries.length > 1 ? "s" : ""} trouvé${tries.length > 1 ? "s" : ""}, ${retenus.length} rendu${retenus.length > 1 ? "s" : ""}`,
    };
  },
};

const LIRE_MARCHE: Outil = {
  nom: LIRE,
  titre: "Lire un marché public",
  lecture: true,
  exterieur: true,
  exige: "crm",
  origines: ["atelier", "crm"],
  description:
    "Le DÉTAIL d'un marché public du BOAMP, par son numéro (« 26-97911 ») : objet complet, acheteur, date limite, montant, " +
    "durée, lots, critères de jugement, pièces à remettre, visite obligatoire, liens vers le dossier de consultation et le dépôt " +
    "des offres. Pour « qu'est-ce qu'il faut remettre pour le 26-97911 ? », « c'est combien ? », « comment l'offre est jugée ? ».",
  parametres: {
    type: "object",
    properties: { numero: { type: "string", description: "Le numéro de l'avis, ex. « 26-97911 »." } },
    required: ["numero"],
  },
  portee: () => "reversible",
  apercu: (p) => `Lire le marché public ${String(p.numero ?? "")}`,
  lienApres: (p) =>
    identifiantValide(String(p.numero ?? "").trim())
      ? { href: `/crm/marches/${encodeURIComponent(String(p.numero).trim())}`, libelle: "Ouvrir ce marché" }
      : undefined,

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerLesMarches(ctx);
    const numero = String(p.numero ?? "").trim();
    if (!identifiantValide(numero)) throw new OutilRefuseError(`« ${numero} » n'est pas un numéro d'avis du BOAMP (il s'écrit comme « 26-97911 »).`);

    const entiere = await annonceEntiere(numero).catch(boampMuet);
    if (!entiere) throw new OutilRefuseError(`Le BOAMP ne connaît pas d'avis ${numero}.`);
    const [suivis, fiches] = await Promise.all([
      lireSuivis(ctx.tenantId).catch(() => new Map()),
      lireLesFiches([numero]).catch(() => new Map()),
    ]);
    const detail = marcheEnDetail(entiere.annonce, lireDossier(entiere.corps), {
      maintenant: new Date(),
      suivi: suivis.get(numero)?.etat ?? null,
      fiche: fiches.get(numero)?.fiche ?? null,
    });
    return {
      donnee: {
        ...detail,
        consigne: "Réponds avec ce que l'avis écrit, sans rien estimer. L'avis officiel fait foi : donne son lien.",
      },
      resume: `Avis ${numero} lu : « ${entiere.annonce.objet.slice(0, 80)} »`,
    };
  },
};

enregistrerOutil(CHERCHER_MARCHES);
enregistrerOutil(LIRE_MARCHE);
