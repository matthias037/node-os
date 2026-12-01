import "server-only";

import { createDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { filDeConversation } from "@/lib/atelier/depot";
import { createurQuiGarde } from "@/lib/crm/commercial";
import { metierDeLEntreprise } from "@/lib/metier/depot";
import {
  enregistrerOutil,
  porteeEcriture,
  OutilRefuseError,
  type ContexteOutil,
  type DetailGeste,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { piecesDe, type PieceJointe, type TableauJoint } from "@/lib/atelier/pieces";
import {
  completerCommeLEcran,
  ecranRetire,
  libelleDeChamp,
  nettoyerPourCreation,
  nomDeFiche,
  ressourceDe,
} from "@/lib/atelier/comme-l-ecran";

/**
 * Lire un fichier joint, et en faire des fiches.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * QUI RECOPIE LES VALEURS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Pas le modèle. Il lit un APERÇU du tableau — masqué, comme tout ce qui lui
 * parvient —, comprend ce que chaque colonne contient, et rend une
 * correspondance : « Raison sociale » → `organization`, « Tél » → `mobile_no`.
 * Les lignes sont ensuite recopiées par ce fichier, depuis la base, sans
 * repasser par lui.
 *
 * Trois défauts de l'ancien chemin disparaissent ainsi (15/09/2026) : le tableau
 * tronqué à ce qu'une réponse peut contenir, les valeurs « corrigées » en
 * route, et les 28 secondes qu'il fallait pour recopier quarante lignes.
 *
 * ⚠️  UN IMPORT DEMANDE TOUJOURS UN ACCORD. Créer une piste est anodin ; en
 *     créer quatre cents d'un geste ne l'est plus — on ne les retire pas d'un
 *     clic. La carte dit le fichier, le nombre de lignes et la correspondance,
 *     et c'est ce qui est exécuté.
 */

/** Combien de fiches un import écrit au plus. Au-delà, le fichier se découpe. */
const IMPORT_MAX = 2000;
/** Écritures menées de front : assez pour ne pas attendre, pas assez pour saturer le site. */
const DE_FRONT = 4;

async function piecesDeLaConversation(tenantId: string, conversationId: string): Promise<PieceJointe[]> {
  const fil = await filDeConversation(tenantId, conversationId);
  return fil.flatMap((m) => piecesDe(m.pieces));
}

function designe(piece: PieceJointe, demande: string): boolean {
  const d = demande.trim().toLowerCase();
  if (!d) return true;
  const feuille = piece.genre === "tableau" ? (piece.feuille ?? "") : "";
  return (
    piece.nom.toLowerCase() === d ||
    `${piece.nom} — ${feuille}`.toLowerCase() === d ||
    (feuille !== "" && feuille.toLowerCase() === d) ||
    piece.nom.toLowerCase().includes(d)
  );
}

/** La pièce désignée — la DERNIÈRE jointe quand rien n'est précisé. */
function choisir(pieces: PieceJointe[], demande: unknown): PieceJointe | undefined {
  const d = String(demande ?? "");
  const candidates = pieces.filter((p) => designe(p, d));
  return candidates[candidates.length - 1];
}

function nomComplet(p: PieceJointe): string {
  return p.genre === "tableau" && p.feuille ? `${p.nom} — ${p.feuille}` : p.nom;
}

const LIRE_PIECE: Outil = {
  nom: "lire_tableau_joint",
  titre: "Lire le fichier joint",
  lecture: true,
  exterieur: true,
  description:
    "Lit un fichier que la personne a joint à la conversation. Pour un tableau : ses colonnes, " +
    "son nombre de lignes et un aperçu des premières. Pour un document : son texte. " +
    "À appeler avant de parler d'un fichier joint ou de l'importer — jamais de mémoire.",
  parametres: {
    type: "object",
    properties: {
      fichier: { type: "string", description: "Facultatif : le nom du fichier. Par défaut, le dernier joint." },
      lignes: { type: "integer", description: "Lignes d'aperçu, 15 au plus. Par défaut 8." },
    },
  },
  portee: () => "reversible",
  apercu: (p) => (p.fichier ? `Lire « ${String(p.fichier)} »` : "Lire le fichier joint"),

  async executer(p, ctx): Promise<ResultatOutil> {
    const pieces = await piecesDeLaConversation(ctx.tenantId, ctx.conversationId);
    if (pieces.length === 0) {
      throw new OutilRefuseError("Aucun fichier n'est joint à cette conversation.");
    }
    const piece = choisir(pieces, p.fichier);
    if (!piece) {
      throw new OutilRefuseError(
        `Aucun fichier joint ne s'appelle ainsi. Fichiers joints : ${pieces.map(nomComplet).join(", ")}.`,
      );
    }
    const autres = pieces.filter((x) => x !== piece).map(nomComplet);

    if (piece.genre === "texte") {
      return {
        donnee: {
          fichier: piece.nom,
          nature: "document",
          texte: piece.texte.slice(0, 12_000),
          ...(piece.tronque || piece.texte.length > 12_000 ? { tronque: "Le document est plus long que ce qui est montré." } : {}),
          ...(autres.length ? { autres_fichiers: autres } : {}),
        },
        resume: `« ${piece.nom} » lu.`,
      };
    }

    const n = Math.min(Math.max(Number(p.lignes ?? 8) || 8, 1), 15);
    return {
      donnee: {
        fichier: nomComplet(piece),
        nature: "tableau",
        colonnes: piece.colonnes,
        lignes_au_total: piece.total,
        ...(piece.tronque
          ? { tronque: `Seules les ${piece.lignes.length} premières lignes peuvent être importées.` }
          : {}),
        apercu: piece.lignes
          .slice(0, n)
          .map((l) => Object.fromEntries(piece.colonnes.map((c, i) => [c, l[i] ?? ""]).filter(([, v]) => v !== ""))),
        ...(autres.length ? { autres_fichiers: autres } : {}),
      },
      resume: `« ${nomComplet(piece)} » : ${piece.total} ligne${piece.total > 1 ? "s" : ""}, ${piece.colonnes.length} colonnes.`,
    };
  },
};

/** La correspondance demandée, réduite à ce qui désigne une vraie colonne. */
function correspondanceDe(
  tableau: TableauJoint,
  valeur: unknown,
): { retenue: [number, string][]; inconnues: string[] } {
  const retenue: [number, string][] = [];
  const inconnues: string[] = [];
  if (!valeur || typeof valeur !== "object" || Array.isArray(valeur)) return { retenue, inconnues };

  for (const [colonne, champ] of Object.entries(valeur as Record<string, unknown>)) {
    if (typeof champ !== "string" || !/^[a-z][a-z0-9_]{0,60}$/.test(champ)) continue;
    const i = tableau.colonnes.findIndex((c) => c.trim().toLowerCase() === colonne.trim().toLowerCase());
    if (i === -1) inconnues.push(colonne);
    else retenue.push([i, champ]);
  }
  return { retenue, inconnues };
}

function objetSimple(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function colonnesDeNote(tableau: TableauJoint, valeur: unknown): number[] {
  if (!Array.isArray(valeur)) return [];
  return valeur
    .map((c) => tableau.colonnes.findIndex((x) => x.trim().toLowerCase() === String(c).trim().toLowerCase()))
    .filter((i) => i >= 0);
}

const IMPORTER: Outil = {
  nom: "importer_tableau",
  titre: "Importer un tableau",
  description:
    "Crée une fiche par ligne d'un tableau joint (pistes, entreprises, interlocuteurs, clients, " +
    "fournisseurs, articles, tâches). Tu donnes la CORRESPONDANCE entre les colonnes du tableau et " +
    "les champs de la fiche ; les valeurs sont recopiées telles quelles depuis le fichier, les " +
    "doublons écartés, et le compte exact t'est rendu. Soumis à la validation de l'utilisateur. " +
    "Appeler « lire_tableau_joint » d'abord, pour connaître les colonnes.",
  parametres: {
    type: "object",
    properties: {
      fichier: { type: "string", description: "Facultatif : le nom du fichier. Par défaut, le dernier joint." },
      type_document: { type: "string", description: "Le type de fiche à créer. Ex. « CRM Lead »." },
      correspondance: {
        type: "object",
        description:
          "Colonne du tableau → champ de la fiche. Ex. {\"Raison sociale\":\"organization\",\"Email\":\"email\"}. " +
          "Une colonne absente d'ici n'est pas importée.",
      },
      valeurs_fixes: {
        type: "object",
        description: "Facultatif : des valeurs posées sur TOUTES les fiches. Ex. {\"source\":\"Salon Batimat\"}.",
      },
      eviter_doublons_sur: {
        type: "string",
        description:
          "Facultatif : le champ qui reconnaît une fiche déjà présente (ex. « email », « organization »). " +
          "Une ligne dont la valeur existe déjà n'est pas recréée.",
      },
      colonnes_en_note: {
        type: "array",
        items: { type: "string" },
        description:
          "Facultatif, pistes et affaires seulement : des colonnes sans champ (adresse, secteur, " +
          "effectif) à garder dans une note attachée à chaque fiche.",
      },
    },
    required: ["type_document", "correspondance"],
  },
  portee: () => "sensible",
  apercu: (p) =>
    `Importer ${p.fichier ? `« ${String(p.fichier)} »` : "le tableau joint"} en fiches « ${nomDeFiche(String(p.type_document ?? ""))} »`,

  async details(p, lecture): Promise<DetailGeste[]> {
    const doctype = String(p.type_document ?? "");
    const pieces = await piecesDeLaConversation(lecture.tenantId, lecture.conversationId);
    const piece = choisir(pieces.filter((x) => x.genre === "tableau"), p.fichier);
    const lignes: DetailGeste[] = [];

    if (piece?.genre === "tableau") {
      const n = Math.min(piece.lignes.length, IMPORT_MAX);
      lignes.push({ libelle: "Fichier", valeur: nomComplet(piece) });
      lignes.push({
        libelle: "Fiches à créer",
        valeur: `${n} ${nomDeFiche(doctype)}${n > 1 ? "s" : ""}, une par ligne`,
      });
      const { retenue } = correspondanceDe(piece, p.correspondance);
      for (const [i, champ] of retenue) {
        const exemple = piece.lignes.find((l) => l[i])?.[i];
        lignes.push({
          libelle: piece.colonnes[i],
          valeur: `→ ${libelleDeChamp(doctype, champ)}${exemple ? ` (ex. ${exemple.slice(0, 60)})` : ""}`,
        });
      }
      const enNote = colonnesDeNote(piece, p.colonnes_en_note);
      if (enNote.length) {
        lignes.push({ libelle: "Gardé en note", valeur: enNote.map((i) => piece.colonnes[i]).join(", ") });
      }
    }
    for (const [champ, valeur] of Object.entries(objetSimple(p.valeurs_fixes))) {
      lignes.push({ libelle: `${libelleDeChamp(doctype, champ)} (toutes)`, valeur: String(valeur) });
    }
    if (p.eviter_doublons_sur) {
      lignes.push({
        libelle: "Doublons",
        valeur: `écartés sur « ${libelleDeChamp(doctype, String(p.eviter_doublons_sur))} »`,
      });
    }
    return lignes;
  },

  lienApres: (p) => {
    const r = ressourceDe(String(p.type_document ?? ""));
    return r ? { href: `/${r.base}/${r.slug}`, libelle: `Ouvrir : ${r.libelle}` } : undefined;
  },

  async executer(p, ctx: ContexteOutil): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    // ⚠️  Seulement ce que l'agent peut créer SEUL. Un document qui porte un
    //     montant ou engage une personne — facture, écriture, salarié — ne
    //     s'importe pas en masse : chacun passe par sa propre validation.
    if (porteeEcriture(doctype) !== "reversible") {
      throw new OutilRefuseError(
        `Les « ${doctype} » ne s'importent pas en masse. Types possibles : pistes, entreprises, ` +
          "interlocuteurs, clients, fournisseurs, articles, projets, tâches.",
      );
    }
    if (ecranRetire(doctype, ctx.ecransRetires)) {
      throw new OutilRefuseError("Cet écran ne fait pas partie de ceux qui vous sont ouverts.");
    }

    const pieces = await piecesDeLaConversation(ctx.tenantId, ctx.conversationId);
    const choisie = choisir(pieces.filter((x) => x.genre === "tableau"), p.fichier);
    if (!choisie || choisie.genre !== "tableau") {
      throw new OutilRefuseError("Aucun tableau joint à importer : demandez à la personne de joindre un .xlsx ou un .csv.");
    }
    // Dans une constante : les fonctions internes ci-dessous la relisent.
    const piece: TableauJoint = choisie;

    const { retenue, inconnues } = correspondanceDe(piece, p.correspondance);
    if (retenue.length === 0) {
      throw new OutilRefuseError(
        `La correspondance ne désigne aucune colonne du tableau. Colonnes : ${piece.colonnes.join(", ")}.`,
      );
    }
    const fixes = objetSimple(p.valeurs_fixes);
    const cleDoublon = typeof p.eviter_doublons_sur === "string" ? p.eviter_doublons_sur.trim() : "";
    const enNote = doctype === "CRM Lead" || doctype === "CRM Deal" ? colonnesDeNote(piece, p.colonnes_en_note) : [];

    // ── Ce qui existe déjà, lu UNE fois ─────────────────────────────────────
    const existants = new Set<string>();
    if (cleDoublon && /^[a-z][a-z0-9_]{0,60}$/.test(cleDoublon)) {
      try {
        const deja = await listDocsOnTarget<Record<string, unknown>>(ctx.cible, doctype, {
          fields: ["name", cleDoublon],
          filters: [[cleDoublon, "is", "set"]],
          limit: 20_000,
        });
        for (const d of deja) {
          const v = String(d[cleDoublon] ?? "").trim().toLowerCase();
          if (v) existants.add(v);
        }
      } catch {
        throw new OutilRefuseError(
          `Le champ « ${cleDoublon} » ne permet pas de reconnaître les doublons sur ce type de fiche.`,
        );
      }
    }

    // ── Préparer toutes les lignes AVANT d'écrire ──────────────────────────
    const lignes = piece.lignes.slice(0, IMPORT_MAX);
    const aCreer: { rang: number; valeurs: Record<string, unknown>; note: string }[] = [];
    let doublons = 0;
    let vides = 0;
    const ecartes: string[] = [];

    lignes.forEach((ligne, i) => {
      const brutes: Record<string, unknown> = { ...fixes };
      for (const [col, champ] of retenue) {
        if (ligne[col] !== undefined && ligne[col] !== "") brutes[champ] = ligne[col];
      }
      const propre = nettoyerPourCreation(doctype, brutes);
      // Rien d'autre que les valeurs fixes : la ligne était vide.
      if (Object.keys(propre.valeurs).every((k) => k in fixes)) {
        vides++;
        return;
      }
      if (propre.notes.length && ecartes.length < 8) ecartes.push(`ligne ${i + 2} : ${propre.notes.join(" ")}`);

      if (cleDoublon) {
        const cle = String(propre.valeurs[cleDoublon] ?? "").trim().toLowerCase();
        if (cle) {
          if (existants.has(cle)) {
            doublons++;
            return;
          }
          // Deux lignes identiques DANS le fichier : la seconde est un doublon aussi.
          existants.add(cle);
        }
      }
      const note = enNote
        .map((col) => (ligne[col] ? `${piece.colonnes[col]} : ${ligne[col]}` : ""))
        .filter(Boolean)
        .join("\n");
      aCreer.push({ rang: i + 2, valeurs: propre.valeurs, note });
    });

    // ── Écrire, quelques fiches de front ────────────────────────────────────
    //
    // Un Commercial qui importe sa liste en devient le commercial : sans cela,
    // aucune de ses fiches ne lui apparaîtrait (`lib/crm/commercial.ts`).
    const createur = createurQuiGarde({ dirigeant: ctx.dirigeant, adresse: ctx.email });
    // Le métier de l'entreprise, lu UNE fois pour tout le tableau : un atelier
    // qui importe ses articles les veut stockés, comme son écran les propose.
    const metier = await metierDeLEntreprise(ctx.tenantId);
    let crees = 0;
    let nombreEchecs = 0;
    const echecs: { ligne: number; motif: string }[] = [];
    let curseur = 0;

    async function ouvrier(): Promise<void> {
      for (;;) {
        const tache = aCreer[curseur++];
        if (!tache) return;
        try {
          const prep = await completerCommeLEcran(ctx.cible, doctype, tache.valeurs, true, createur, metier);
          const nom = await createDocOnTarget(ctx.cible, doctype, prep.valeurs);
          if (!nom) throw new Error("aucun identifiant rendu");
          crees++;
          if (tache.note) {
            // La note est un confort : son échec ne défait pas la fiche créée.
            await createDocOnTarget(ctx.cible, "FCRM Note", {
              title: `Fiche importée — ${piece.nom}`.slice(0, 140),
              content: tache.note,
              reference_doctype: doctype,
              reference_docname: nom,
            }).catch(() => "");
          }
        } catch (err) {
          nombreEchecs++;
          // Quelques exemples suffisent au modèle pour dire ce qui cloche.
          if (echecs.length < 8) {
            echecs.push({ ligne: tache.rang, motif: err instanceof Error ? err.message.slice(0, 200) : "cause inconnue" });
          }
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(DE_FRONT, aCreer.length) }, ouvrier));

    const nomFiche = nomDeFiche(doctype);
    const morceaux = [`${crees} ${nomFiche}${crees > 1 ? "s" : ""} créée${crees > 1 ? "s" : ""}`];
    if (doublons) morceaux.push(`${doublons} déjà présente${doublons > 1 ? "s" : ""}`);
    if (nombreEchecs) morceaux.push(`${nombreEchecs} refusée${nombreEchecs > 1 ? "s" : ""}`);

    return {
      donnee: {
        fichier: nomComplet(piece),
        type_document: doctype,
        lignes_lues: lignes.length,
        creees: crees,
        doublons_ecartes: doublons,
        lignes_vides: vides,
        refusees: nombreEchecs,
        ...(echecs.length ? { exemples_de_refus: echecs } : {}),
        ...(ecartes.length ? { valeurs_ecartees: ecartes } : {}),
        ...(inconnues.length ? { colonnes_inconnues: inconnues } : {}),
        ...(piece.total > lignes.length
          ? { non_importees: `${piece.total - lignes.length} lignes au-delà de la limite de ${IMPORT_MAX} : découpez le fichier.` }
          : {}),
      },
      resume: `${morceaux.join(", ")}.`,
    };
  },
};

enregistrerOutil(LIRE_PIECE);
enregistrerOutil(IMPORTER);
