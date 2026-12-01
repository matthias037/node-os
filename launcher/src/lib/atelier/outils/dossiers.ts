import "server-only";

import { TEXTES_DU_STOCKAGE_LU } from "@/config/dossiers";
import {
  aRenduQuelqueChose,
  enregistrerOutil,
  OutilRefuseError,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { identifiantPlausible, type Element } from "@/lib/dossiers/explorateur";
import { EXPORTS } from "@/lib/dossiers/google";
import { FORMATS_LUS, natureDuFichier, type NatureDeFichier } from "@/lib/dossiers/lecture";
import type { DossierOuvert } from "@/lib/dossiers/depot";
import {
  RefusDesDossiers,
  RESULTATS_MAX,
  chercherDansLesDossiers,
  contenuDUnDossier,
  dossiersDeLaPersonne,
  lireUnFichier,
  type ContenuDeDossier,
  type LectureDeFichier,
  type MotifDeRefus,
  type Reference,
  type ResultatDeRecherche,
} from "@/lib/dossiers/service";

/**
 * Chercher et lire dans les dossiers que la personne a ouverts à son assistant
 * (Google Drive, OneDrive).
 *
 * ── Une frontière de DONNÉES, tenue ailleurs que dans ce fichier ────────────
 *
 * Ces trois outils ne font que traduire : ce que le modèle demande en appels à
 * `lib/dossiers/service.ts`, et ce qui en revient en quelque chose qu'un
 * modèle sait lire. Ce qui retient l'assistant dans les dossiers cochés — et
 * dans ceux de CETTE personne — est dans le service et dans l'enclos, par où
 * passe aussi tout autre appelant. Un outil de plus, écrit demain, ne pourra
 * pas l'oublier.
 *
 * ── Trois outils de LECTURE ─────────────────────────────────────────────────
 *
 * Aucun n'écrit, ni chez nous ni dans le stockage. Et ce qu'ils rapportent est
 * écrit par n'importe qui — une facture reçue, un cahier des charges, jusqu'au
 * NOM d'un fichier : la boucle le sait (`exterieur`), et après une telle
 * lecture l'assistant ne fait plus rien seul.
 *
 * ── Ils n'existent que pour qui a ouvert des dossiers ──────────────────────
 *
 * `capacite: "dossiers"` : sans dossier ouvert, ces outils ne sont pas même
 * déclarés au modèle (`lib/atelier/contexte.ts`). Et chacun revérifie, en
 * s'exécutant, ce qui est ouvert À CET INSTANT.
 */

const PREFIXES: Readonly<Record<Fournisseur, string>> = { google: "g", microsoft: "m" };

/** L'identifiant donné au modèle : le fournisseur, puis l'identifiant chez lui. */
export const identifiantDe = (fournisseur: Fournisseur, id: string): string => `${PREFIXES[fournisseur]}:${id}`;

/** L'inverse — ou `null` pour tout ce qui n'a pas cette forme. Ce qu'il désigne n'est PAS cru pour autant : le service le resitue. */
export function lireIdentifiant(valeur: unknown): Reference | null {
  const m = typeof valeur === "string" ? /^([gm]):(.+)$/.exec(valeur.trim()) : null;
  if (!m || !identifiantPlausible(m[2])) return null;
  return { fournisseur: m[1] === "g" ? "google" : "microsoft", id: m[2] };
}

const NATURES: Readonly<Record<NatureDeFichier, string>> = {
  pdf: "PDF",
  tableur: "classeur Excel",
  csv: "tableau CSV",
  texte: "texte",
  word: "document Word",
};

const GOOGLE: Readonly<Record<string, string>> = {
  "application/vnd.google-apps.document": "Google Docs",
  "application/vnd.google-apps.spreadsheet": "Google Sheets",
  "application/vnd.google-apps.presentation": "Google Slides",
};

/** Ce qu'est ce fichier, dit simplement — et s'il se lit. */
function typeDe(e: Element): { type: string; lisible: boolean } {
  const google = e.type ? GOOGLE[e.type] : undefined;
  if (google) return { type: google, lisible: true };
  // Un autre objet Google (formulaire, dessin, raccourci) : rien à lire, quel que soit son nom.
  if (e.type?.startsWith("application/vnd.google-apps.") && !EXPORTS[e.type]) return { type: "autre", lisible: false };
  const nature = natureDuFichier(e.nom, e.type);
  return nature ? { type: NATURES[nature], lisible: true } : { type: "autre", lisible: false };
}

function taille(octets: number | null): string | undefined {
  if (octets === null) return undefined;
  if (octets < 1024) return `${octets} octets`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

/** Un élément, tel que le modèle le lit. */
function rendu(fournisseur: Fournisseur, e: Element): Record<string, unknown> {
  if (e.genre === "dossier") return { identifiant: identifiantDe(fournisseur, e.id), nom: e.nom, genre: "dossier" };
  const { type, lisible } = typeDe(e);
  const poids = taille(e.taille);
  return {
    identifiant: identifiantDe(fournisseur, e.id),
    nom: e.nom,
    genre: "fichier",
    type,
    ...(lisible ? {} : { lisible: false }),
    ...(poids ? { taille: poids } : {}),
    ...(e.modifieLe ? { modifie_le: e.modifieLe.slice(0, 10) } : {}),
  };
}

/** Ce qu'un refus veut dire, dit AU MODÈLE — avec ce qu'il doit en faire. */
export function phraseDuRefus(motif: MotifDeRefus, fournisseur: Fournisseur | null, detail: string | null = null): { texte: string; definitif: boolean } {
  const t = fournisseur ? TEXTES_DU_STOCKAGE_LU[fournisseur] : null;
  const ou = "dans Connecteurs, « Lecture de vos dossiers »";
  // « du compte Google de la personne » — ou, quand on ne sait pas chez qui, « du compte de la personne ».
  const duCompte = t ? `du compte ${t.compte} de la personne` : "du compte de la personne";
  switch (motif) {
    case "rien_d_ouvert":
      return { texte: `Aucun dossier n'est ouvert à l'assistant. La personne en ouvre ${ou}. Dis-le-lui, sans chercher autrement.`, definitif: true };
    case "a_relier":
      return { texte: `La liaison ${duCompte} est à refaire : elle la refait ${ou}. Dis-le-lui.`, definitif: true };
    case "autorisation":
      return { texte: `L'autorisation de lire les fichiers ${duCompte} manque — ou a été reprise : elle la redonne ${ou}. Dis-le-lui.`, definitif: true };
    case "limite":
      return { texte: "La limite de lectures de fichiers pour aujourd'hui est atteinte : elle se rouvre demain. Dis-le à la personne, et travaille avec ce que tu as déjà lu.", definitif: true };
    case "indisponible":
      return { texte: `${t?.stockage ?? "Le stockage"} n'a pas répondu. Réessaie une fois ; si cela échoue encore, dis-le à la personne.`, definitif: false };
    case "introuvable":
      return {
        texte:
          "Cet élément est introuvable dans les dossiers ouverts à l'assistant. Sers-toi d'un identifiant rendu par « chercher_dans_mes_dossiers » ou « lister_un_dossier », tel quel.",
        definitif: false,
      };
    case "pas_un_dossier":
      return { texte: "C'est un fichier, pas un dossier : il se lit avec « lire_un_fichier ».", definitif: false };
    case "pas_un_fichier":
      return { texte: "C'est un dossier, pas un fichier : son contenu se voit avec « lister_un_dossier ».", definitif: false };
    case "format":
      return { texte: `Ce type de fichier n'est pas lu. Sont lus : ${FORMATS_LUS}. Dis-le à la personne, sans essayer de le lire autrement.`, definitif: false };
    case "trop_gros":
      return { texte: "Ce fichier est trop volumineux pour être lu : 8 Mo au plus pour un PDF ou un document Word, 4 Mo pour un classeur ou un fichier de texte. Dis-le à la personne.", definitif: false };
    case "vide":
      return { texte: "Ce fichier ne contient pas de texte lisible.", definitif: false };
    case "contenu":
      return { texte: "Ce fichier n'a pas pu être lu : il est abîmé, protégé par un mot de passe, ou n'est pas ce que son nom annonce.", definitif: false };
    case "partie":
      return { texte: "Cette partie n'existe pas : le fichier n'en compte pas autant.", definitif: false };
    case "service":
      return { texte: detail ?? "Le service de lecture des PDF n'a pas abouti. Réessaie une fois ; si cela échoue encore, dis-le à la personne.", definitif: false };
  }
}

/** Fait d'un refus du service un refus d'outil. Tout autre incident remonte tel quel : la boucle sait le dire. */
function refuser(err: unknown): never {
  if (err instanceof RefusDesDossiers) {
    const { texte, definitif } = phraseDuRefus(err.motif, err.fournisseur, err.detail);
    throw new OutilRefuseError(texte, { definitif });
  }
  throw err;
}

const session = (ctx: ContexteOutil) => ({ tenantId: ctx.tenantId, userId: ctx.userId });

/** Un nom de fichier, de dossier, un extrait : déjà le texte d'un tiers — s'il y en a un. */
const siQuelqueChose = (_p: Record<string, unknown>, resultat: unknown) => aRenduQuelqueChose(resultat);

// ── Ce qui repart au modèle ─────────────────────────────────────────────────
//
// Séparé de l'exécution, et pur : ce que l'assistant lit d'une recherche, d'un
// dossier ou d'un fichier s'éprouve ainsi sans base ni réseau.

export function resultatDeRecherche(lu: ResultatDeRecherche, recherche: string): ResultatOutil {
  const n = lu.trouves.length;
  // Un stockage où l'on n'a PAS pu chercher, et où la personne doit agir : elle doit le savoir, que le modèle le répète ou non.
  const aRefaire = lu.ecartes.filter((e) => e.motif === "a_relier" || e.motif === "autorisation");
  return {
    donnee: {
      nombre: n,
      resultats: lu.trouves.map((t) => ({ ...rendu(t.fournisseur, t.element), dans: t.dans.nom })),
      cherche_dans: lu.ouverts.map((o) => `${o.nom} (${TEXTES_DU_STOCKAGE_LU[o.fournisseur].stockage})`),
      ...(lu.tronque ? { note: "Il y a d'autres résultats : précise la recherche pour les voir." } : {}),
      ...(lu.partiel ? { partiel: "Ces dossiers contiennent trop de sous-dossiers pour avoir tous été explorés : un fichier a pu échapper à la recherche." } : {}),
      ...(lu.ecartes.length > 0
        ? { non_consultes: lu.ecartes.map((e) => `${TEXTES_DU_STOCKAGE_LU[e.fournisseur].stockage} : ${phraseDuRefus(e.motif, e.fournisseur).texte}`) }
        : {}),
      ...(n === 0
        ? {
            conseil:
              `Aucun fichier ne correspond à « ${recherche.slice(0, 60)} » dans les dossiers ouverts. La recherche porte sur des mots entiers du nom ` +
              "et du texte : essaie un autre mot, ou « lister_un_dossier » pour voir ce qu'un dossier contient. Ne dis pas à la personne que le fichier n'existe pas : dis ce que tu as cherché, et où.",
          }
        : {}),
    },
    resume: n === 0 ? `Aucun fichier ne correspond à « ${recherche.slice(0, 60)} ».` : `${n} fichier${n > 1 ? "s" : ""} trouvé${n > 1 ? "s" : ""}.`,
    ...(aRefaire.length > 0
      ? {
          avertissement: aRefaire
            .map((e) => `${TEXTES_DU_STOCKAGE_LU[e.fournisseur].stockage} n'a pas pu être consulté : rouvrez Connecteurs, « Lecture de vos dossiers », pour le relier de nouveau.`)
            .join(" "),
        }
      : {}),
  };
}

export function resultatDesOuverts(ouverts: ReadonlyArray<{ fournisseur: Fournisseur; dossier: DossierOuvert }>): ResultatOutil {
  return {
    donnee: {
      nombre: ouverts.length,
      dossiers_ouverts: ouverts.map((o) => ({
        identifiant: identifiantDe(o.fournisseur, o.dossier.dossier),
        nom: o.dossier.nom,
        stockage: TEXTES_DU_STOCKAGE_LU[o.fournisseur].stockage,
      })),
    },
    resume: `${ouverts.length} dossier${ouverts.length > 1 ? "s" : ""} ouvert${ouverts.length > 1 ? "s" : ""} à l'assistant.`,
  };
}

export function resultatDeContenu(lu: ContenuDeDossier): ResultatOutil {
  const n = lu.elements.length;
  return {
    donnee: {
      nombre: n,
      dossier: lu.dossier.nom,
      dans: lu.dans.nom,
      elements: lu.elements.map((e) => rendu(lu.fournisseur, e)),
      ...(lu.tronque ? { note: "Ce dossier contient davantage d'éléments : cherche par un mot pour trouver les autres." } : {}),
    },
    resume: n === 0 ? `« ${lu.dossier.nom.slice(0, 60)} » est vide.` : `${n} élément${n > 1 ? "s" : ""} dans « ${lu.dossier.nom.slice(0, 60)} ».`,
  };
}

export function resultatDeLecture({ element, dans, lu }: LectureDeFichier): ResultatOutil {
  const ou = lu.parties === null ? `partie ${lu.partie}` : lu.parties > 1 ? `partie ${lu.partie} sur ${lu.parties}` : null;
  const pages = lu.pages ? `pages ${lu.pages.de} à ${lu.pages.a}${lu.pages.sur ? ` sur ${lu.pages.sur}` : ""}` : null;
  return {
    donnee: {
      nom: element.nom,
      dans: dans.nom,
      type: NATURES[lu.nature],
      ...(ou ? { partie: ou } : {}),
      ...(pages ? { pages } : {}),
      texte: lu.texte,
      ...(lu.suite ? { suite: `Ce n'est pas tout le fichier : pour la suite, « lire_un_fichier » avec partie = ${lu.partie + 1}.` } : {}),
      ...(lu.coupe ? { coupe: "Une partie du contenu a été laissée de côté (fichier très long, ou pages très denses) : ne présente pas ceci comme le fichier entier." } : {}),
    },
    resume: `« ${element.nom.slice(0, 60)} » lu${pages ? ` (${pages})` : ou ? ` (${ou})` : ""}.`,
  };
}

const CHERCHER: Outil = {
  nom: "chercher_dans_mes_dossiers",
  titre: "Chercher dans les dossiers",
  lecture: true,
  exterieur: siQuelqueChose,
  capacite: "dossiers",
  description:
    "Cherche des fichiers dans les dossiers que la personne a ouverts à son assistant (Google Drive, OneDrive) — " +
    "et dans ceux-là seulement. La recherche porte sur le NOM des fichiers et sur leur TEXTE. Rend, pour chacun, " +
    "son identifiant, son nom, son type et le dossier ouvert où il se trouve ; « lire_un_fichier » en donne le contenu.",
  parametres: {
    type: "object",
    properties: {
      recherche: {
        type: "string",
        description: "Un ou deux mots qui figurent dans le nom ou dans le texte du fichier : un nom de client, un numéro, un sujet. Pas une phrase.",
      },
      limite: { type: "integer", description: `Maximum ${RESULTATS_MAX}. Par défaut 10.` },
    },
    required: ["recherche"],
  },
  portee: () => "reversible",
  apercu: (p) => `Chercher « ${String(p.recherche ?? "").slice(0, 60)} » dans les dossiers ouverts`,

  async executer(p, ctx): Promise<ResultatOutil> {
    const recherche = String(p.recherche ?? "").trim();
    if (!recherche) throw new OutilRefuseError("Donne un ou deux mots à chercher.");
    const limite = Number.isInteger(p.limite) ? Number(p.limite) : 10;
    return resultatDeRecherche(await chercherDansLesDossiers(session(ctx), recherche, limite).catch(refuser), recherche);
  },
};

const LISTER: Outil = {
  nom: "lister_un_dossier",
  titre: "Voir le contenu d'un dossier",
  lecture: true,
  exterieur: siQuelqueChose,
  capacite: "dossiers",
  description:
    "Sans paramètre : la liste des dossiers que la personne a ouverts à son assistant. Avec l'identifiant d'un dossier : " +
    "ce qu'il contient — ses fichiers et ses sous-dossiers, avec leur identifiant. Ne montre rien hors des dossiers ouverts.",
  parametres: {
    type: "object",
    properties: {
      dossier: { type: "string", description: "Facultatif : l'identifiant d'un dossier, tel que rendu par cet outil ou par « chercher_dans_mes_dossiers »." },
    },
  },
  portee: () => "reversible",
  apercu: (p) => (p.dossier ? "Voir le contenu d'un dossier" : "Voir les dossiers ouverts à l'assistant"),

  async executer(p, ctx): Promise<ResultatOutil> {
    const voulu = typeof p.dossier === "string" ? p.dossier.trim() : "";
    if (!voulu) {
      const ouverts = await dossiersDeLaPersonne(session(ctx));
      if (ouverts.length === 0) throw new OutilRefuseError(phraseDuRefus("rien_d_ouvert", null).texte, { definitif: true });
      return resultatDesOuverts(ouverts);
    }

    const ref = lireIdentifiant(voulu);
    if (!ref) throw new OutilRefuseError(phraseDuRefus("introuvable", null).texte);
    return resultatDeContenu(await contenuDUnDossier(session(ctx), ref).catch(refuser));
  },
};

const LIRE: Outil = {
  nom: "lire_un_fichier",
  titre: "Lire un fichier",
  lecture: true,
  exterieur: true,
  capacite: "dossiers",
  description:
    "Lit le texte d'un fichier des dossiers ouverts : " +
    `${FORMATS_LUS}. Un fichier long se lit par parties : la première d'abord, la suite avec « partie ». ` +
    "À appeler avant de résumer un fichier ou d'en citer quoi que ce soit — jamais de mémoire, jamais d'après son seul nom.",
  parametres: {
    type: "object",
    properties: {
      fichier: { type: "string", description: "L'identifiant du fichier, tel que rendu par « chercher_dans_mes_dossiers » ou « lister_un_dossier »." },
      partie: { type: "integer", description: "Facultatif : la partie à lire, à partir de 1. Par défaut la première." },
    },
    required: ["fichier"],
  },
  portee: () => "reversible",
  apercu: (p) => (Number(p.partie) > 1 ? `Lire la suite d'un fichier (partie ${Number(p.partie)})` : "Lire un fichier"),

  async executer(p, ctx): Promise<ResultatOutil> {
    const ref = lireIdentifiant(p.fichier);
    if (!ref) throw new OutilRefuseError(phraseDuRefus("introuvable", null).texte);
    const partie = p.partie === undefined || p.partie === null ? 1 : Number(p.partie);
    return resultatDeLecture(await lireUnFichier(session(ctx), ref, partie).catch(refuser));
  },
};

enregistrerOutil(CHERCHER);
enregistrerOutil(LISTER);
enregistrerOutil(LIRE);
