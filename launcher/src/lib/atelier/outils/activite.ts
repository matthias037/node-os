import "server-only";

import { FrappeWriteError, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import {
  enregistrerOutil,
  peutLire,
  OutilRefuseError,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { ecranRetire, nomDeFiche, ressourceDe } from "@/lib/atelier/comme-l-ecran";
import {
  activitesDeNote,
  cleDEntreprise,
  ditLeMot,
  indicesDeNote,
  motsCherches,
  MOTS_DES_LIBELLES,
  trierIndices,
  type Indice,
  type MotCherche,
} from "@/lib/atelier/activite";

/**
 * Trouver les entreprises d'après CE QU'ELLES FONT, en un seul appel.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI UN OUTIL, ET PAS « lister_documents »
 * ════════════════════════════════════════════════════════════════════════════
 *
 * « Les entreprises qui font de l'usinage » n'est le filtre d'aucune liste : le
 * métier est tantôt le secteur de la fiche, tantôt dans le nom de l'entreprise,
 * et le plus souvent dans une NOTE — c'est là que nos imports le rangent
 * (`tableaux.ts`, `donnees-execution.ts`). Avec les seuls outils de liste, le
 * modèle devait deviner le bon type, le bon champ et le bon mot : quatre tours
 * facturés le 12/10/2026, pour répondre « aucune » à quelqu'un qui en avait
 * sept (voir `lib/atelier/activite.ts`).
 *
 * Ici : les mots du métier, une recherche aux trois endroits dans toutes les
 * fiches qui désignent une entreprise, et UNE ligne par entreprise avec la
 * phrase où le mot a été lu. Un tour pour chercher, un tour pour répondre.
 *
 * ── Ce que l'outil trie, et ce qu'il laisse au modèle ──────────────────────
 *
 * Il écarte ce qui n'est sûrement pas l'activité : le mot lu dans une adresse
 * ou dans le nom d'un dirigeant. Il ne juge pas le reste : il MONTRE la phrase,
 * et c'est le modèle qui lit. Interpréter est son métier ; chercher, non.
 */

/** Une lecture de liste — celle du site, ou celle d'un double dans un essai. */
export type Lire = (
  doctype: string,
  demande: { fields: string[]; filters?: unknown[]; orFilters?: unknown[]; orderBy?: string; limit: number },
) => Promise<Record<string, unknown>[]>;

export interface CibleActivite {
  doctype: string;
  /** Le logiciel auquel ce type appartient : hors forfait, il n'est pas cherché. */
  base: string;
  /** Le champ qui NOMME l'entreprise. */
  nom: string;
  /** Les champs qui la CLASSENT — son secteur, son groupe — et le mot qui les désigne. */
  classe: readonly { champ: string; libelle: string }[];
  /** Ce qu'on rapporte d'une fiche. */
  rendre: readonly string[];
  /** Des notes s'y rattachent (« FCRM Note »). */
  notes: boolean;
}

// ⚠️  Chaque champ est de ceux que nos ÉCRANS lisent déjà en production
//     (`config/crm.ts`, `config/erp.ts`) — un essai l'épingle. Un champ que le
//     site ne connaît pas fait refuser toute la lecture du type : on n'en ajoute
//     pas un ici sans l'avoir vu servi par un vrai site. Ces lectures ont été
//     rejouées sur un vrai Frappe (celui du poste) le 12/10/2026, par la vraie
//     API ; un compte « Sales User », sans rôle de dirigeant, y lit les six types.
export const CIBLES_ACTIVITE: readonly CibleActivite[] = [
  {
    doctype: "CRM Lead",
    base: "crm",
    nom: "organization",
    classe: [{ champ: "industry", libelle: "secteur" }],
    rendre: ["name", "lead_name", "organization", "industry", "status"],
    notes: true,
  },
  {
    doctype: "CRM Deal",
    base: "crm",
    nom: "organization",
    classe: [],
    rendre: ["name", "organization", "status"],
    notes: true,
  },
  {
    doctype: "CRM Organization",
    base: "crm",
    nom: "organization_name",
    classe: [{ champ: "industry", libelle: "secteur" }],
    rendre: ["name", "organization_name", "industry"],
    notes: false,
  },
  {
    doctype: "Customer",
    base: "erp",
    nom: "customer_name",
    classe: [{ champ: "customer_group", libelle: "groupe" }],
    rendre: ["name", "customer_name", "customer_group"],
    notes: false,
  },
  {
    doctype: "Supplier",
    base: "erp",
    nom: "supplier_name",
    classe: [{ champ: "supplier_group", libelle: "groupe" }],
    rendre: ["name", "supplier_name", "supplier_group"],
    notes: false,
  },
];

const NOTES = "FCRM Note";

/** Les fiches lues par type, les notes lues, et les entreprises rendues au modèle. */
const FICHES_PAR_TYPE = 200;
const NOTES_LUES = 400;
const ENTREPRISES_RENDUES = 40;
/** Les noms demandés d'un coup : au-delà, l'adresse de la requête déborde. */
const LOT_DE_NOMS = 80;
/** Ce qu'on lit pour dire quels mots le fichier emploie, quand rien n'a été trouvé. */
const NOTES_DU_VOCABULAIRE = 500;
const ACTIVITES_CITEES = 40;

interface FicheLue {
  doctype: string;
  ligne: Record<string, unknown>;
}

interface Entreprise {
  entreprise: string;
  fiches: Record<string, unknown>[];
  indices: Indice[];
}

function texte(v: unknown): string {
  return typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v);
}

function lots<T>(liste: T[], taille: number): T[][] {
  const sortie: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) sortie.push(liste.slice(i, i + taille));
  return sortie;
}

/** Ce que la fiche dit elle-même du mot : dans son secteur, dans son nom. */
function indicesDeFiche(cible: CibleActivite, ligne: Record<string, unknown>, mots: readonly MotCherche[]): Indice[] {
  const indices: Indice[] = [];
  for (const c of cible.classe) {
    const v = texte(ligne[c.champ]);
    if (v && mots.some((m) => ditLeMot(v, m))) indices.push({ poids: "activite", texte: `${c.libelle} : ${v}` });
  }
  const nom = texte(ligne[cible.nom]);
  if (nom && mots.some((m) => ditLeMot(nom, m))) indices.push({ poids: "texte", texte: "son nom" });
  return indices;
}

/**
 * Les activités que le fichier DÉCLARE, avec le nombre de fiches de chacune.
 *
 * ── Pourquoi le dire quand rien n'a été trouvé ─────────────────────────────
 *
 * La personne dit « tôlerie », le fichier écrit « Structures métalliques ». Un
 * « aucune » serait faux, et le modèle ne peut pas deviner les mots du fichier.
 * On les lui donne : il reconnaît celui qui convient, et rappelle l'outil une
 * fois — trois crédits au lieu d'une réponse fausse.
 */
async function activitesEnregistrees(
  cibles: readonly CibleActivite[],
  lire: Lire,
  lireLesNotes: boolean,
): Promise<{ activite: string; fiches: number }[]> {
  // ⚠️  Des FICHES, pas des mentions. Une piste dont le secteur a été rempli
  //     depuis sa note dit son métier deux fois — sur la fiche et dans la note :
  //     comptée à chaque mention, « Usinage, mécanique » passait de 7 à 14 le
  //     jour où les secteurs ont été remplis (12/10/2026).
  const comptes = new Map<string, { activite: string; fiches: Set<string> }>();
  const compter = (valeur: string, fiche: string) => {
    const cle = cleDEntreprise(valeur);
    if (!cle) return;
    const deja = comptes.get(cle);
    if (deja) deja.fiches.add(fiche);
    else comptes.set(cle, { activite: valeur, fiches: new Set([fiche]) });
  };

  const avecNotes = lireLesNotes ? cibles.filter((c) => c.notes).map((c) => c.doctype) : [];
  await Promise.all([
    ...(avecNotes.length
      ? [
          lire(NOTES, {
            fields: ["name", "content", "reference_doctype", "reference_docname"],
            filters: [["reference_doctype", "in", avecNotes]],
            orFilters: MOTS_DES_LIBELLES.map((l) => ["content", "like", `%${l}%`]),
            orderBy: "modified desc",
            limit: NOTES_DU_VOCABULAIRE,
          })
            .then((notes) =>
              notes.forEach((n) => {
                const fiche = `${texte(n.reference_doctype)}|${texte(n.reference_docname)}`;
                activitesDeNote(texte(n.content)).forEach((a) => compter(a, fiche));
              }),
            )
            .catch(() => undefined),
        ]
      : []),
    ...cibles.flatMap((c) =>
      c.classe.map((classe) =>
        lire(c.doctype, {
          fields: ["name", classe.champ],
          filters: [[classe.champ, "is", "set"]],
          orderBy: "modified desc",
          limit: NOTES_DU_VOCABULAIRE,
        })
          .then((lignes) => lignes.forEach((l) => compter(texte(l[classe.champ]), `${c.doctype}|${texte(l.name)}`)))
          .catch(() => undefined),
      ),
    ),
  ]);

  return [...comptes.values()]
    .map((c) => ({ activite: c.activite, fiches: c.fiches.size }))
    .sort((a, b) => b.fiches - a.fiches || a.activite.localeCompare(b.activite, "fr"))
    .slice(0, ACTIVITES_CITEES);
}

/**
 * La recherche entière, sur une lecture donnée.
 *
 * ⚠️  Le banc d'essai et les tests passent par CETTE fonction, avec un double à
 *     la place du site : ce qu'ils mesurent est ce que le produit fait.
 */
export async function chercherParActivite(
  brut: unknown,
  cibles: readonly CibleActivite[],
  lire: Lire,
  // Les notes ne se lisent pas pour qui n'a pas leur écran : voir `executer`.
  options: { notes?: boolean } = {},
): Promise<ResultatOutil> {
  const { mots, ecartes } = motsCherches(brut);
  if (mots.length === 0) {
    throw new OutilRefuseError(
      "Aucun mot de métier à chercher" +
        (ecartes.length ? ` : « ${ecartes.join(" », « ")} » ne désigne aucune activité` : "") +
        ". Donnez le métier et ses autres noms — par exemple [\"couvreur\", \"couverture\", \"toiture\"].",
    );
  }

  // ── Deux façons de ne pas lire un type, et elles ne disent pas la même chose ──
  //
  // Un type REFUSÉ à cette personne (403) n'est pas un trou dans la recherche :
  // un commercial sans accès à la Gestion ne voit ni clients ni fournisseurs, et
  // ce qu'il peut voir a bien été cherché en entier. Une PANNE, elle, laisse la
  // recherche incomplète : rien n'est conclu à sa place.
  const sansAcces: string[] = [];
  const nonCherches: string[] = [];
  const noter = (doctype: string, err: unknown) => {
    const liste = err instanceof FrappeWriteError && err.status === 403 ? sansAcces : nonCherches;
    if (!liste.includes(doctype)) liste.push(doctype);
  };
  let tronque = false;

  // ── 1. Les fiches qui le disent elles-mêmes, et les notes qui le disent ────
  const lues: FicheLue[] = [];
  const lireLesNotes = options.notes !== false;
  const avecNotes = lireLesNotes ? cibles.filter((c) => c.notes).map((c) => c.doctype) : [];
  let notes: Record<string, unknown>[] = [];

  await Promise.all([
    ...cibles.map(async (c) => {
      try {
        const lignes = await lire(c.doctype, {
          fields: [...c.rendre],
          orFilters: mots.flatMap((m) =>
            [c.nom, ...c.classe.map((x) => x.champ)].flatMap((champ) => m.motifs.map((motif) => [champ, "like", motif])),
          ),
          orderBy: "modified desc",
          limit: FICHES_PAR_TYPE,
        });
        if (lignes.length >= FICHES_PAR_TYPE) tronque = true;
        for (const ligne of lignes) lues.push({ doctype: c.doctype, ligne });
      } catch (err) {
        noter(c.doctype, err);
      }
    }),
    ...(avecNotes.length
      ? [
          (async () => {
            try {
              notes = await lire(NOTES, {
                fields: ["name", "content", "reference_doctype", "reference_docname"],
                // Le rattachement est un ET, les mots un OU : voir `listDocsOnTarget`.
                filters: [["reference_doctype", "in", avecNotes]],
                orFilters: mots.flatMap((m) => m.motifs.map((motif) => ["content", "like", motif])),
                orderBy: "modified desc",
                limit: NOTES_LUES,
              });
              if (notes.length >= NOTES_LUES) tronque = true;
            } catch (err) {
              noter(NOTES, err);
            }
          })(),
        ]
      : []),
  ]);

  // ── 2. Ce que chaque note dit, rangé sous sa fiche ────────────────────────
  //
  // La clé d'une fiche : son type, puis son identifiant. Un type de document ne
  // porte jamais de barre verticale.
  const cle = (doctype: string, nom: string) => `${doctype}|${nom}`;
  const parFiche = new Map<string, { doctype: string; nom: string; indices: Indice[] }>();
  for (const n of notes) {
    const doctype = texte(n.reference_doctype);
    const nom = texte(n.reference_docname);
    if (!doctype || !nom) continue;
    const indices = indicesDeNote(texte(n.content), mots);
    if (indices.length === 0) continue;
    const deja = parFiche.get(cle(doctype, nom));
    if (deja) deja.indices.push(...indices);
    else parFiche.set(cle(doctype, nom), { doctype, nom, indices });
  }

  // ── 3. Les fiches que seule leur note désigne ─────────────────────────────
  //
  // Lues seulement si la note parle bien de l'activité : une fiche citée pour
  // sa seule adresse sera écartée de toute façon — elle est comptée, pas lue.
  const dejaLues = new Set(lues.map((f) => cle(f.doctype, texte(f.ligne.name))));
  let ecartees = 0;
  const aLire = new Map<string, string[]>();
  for (const [k, ref] of parFiche) {
    if (dejaLues.has(k)) continue;
    if (ref.indices.every((i) => i.poids === "hors")) {
      ecartees++;
      continue;
    }
    aLire.set(ref.doctype, [...(aLire.get(ref.doctype) ?? []), ref.nom]);
  }
  await Promise.all(
    [...aLire].flatMap(([doctype, noms]) => {
      const c = cibles.find((x) => x.doctype === doctype);
      if (!c) return [];
      return lots(noms, LOT_DE_NOMS).map(async (lot) => {
        try {
          const lignes = await lire(doctype, { fields: [...c.rendre], filters: [["name", "in", lot]], limit: lot.length });
          for (const ligne of lignes) lues.push({ doctype, ligne });
        } catch (err) {
          noter(doctype, err);
        }
      });
    }),
  );

  // ── 4. Une ligne par ENTREPRISE ───────────────────────────────────────────
  //
  // Une société convertie est une piste, une affaire et une entreprise du
  // carnet : trois fiches, une seule réponse à « qui fait de l'usinage ? ».
  //
  // Dans l'ordre du registre, pas dans celui des réponses du site : la piste
  // d'abord — c'est son écriture du nom qui est rendue.
  const ordre = new Map(cibles.map((c, i) => [c.doctype, i]));
  lues.sort((a, b) => (ordre.get(a.doctype) ?? 0) - (ordre.get(b.doctype) ?? 0));
  const entreprises = new Map<string, Entreprise>();
  const vues = new Set<string>();
  for (const { doctype, ligne } of lues) {
    const c = cibles.find((x) => x.doctype === doctype);
    const nom = texte(ligne.name);
    if (!c || !nom || vues.has(cle(doctype, nom))) continue;
    vues.add(cle(doctype, nom));

    const indices = [...indicesDeFiche(c, ligne, mots), ...(parFiche.get(cle(doctype, nom))?.indices ?? [])];
    // Le site a trouvé la suite de lettres, pas le mot : « boisson » pour « bois ».
    if (indices.length === 0) continue;
    if (indices.every((i) => i.poids === "hors")) {
      ecartees++;
      continue;
    }

    const raison = texte(ligne[c.nom]) || texte(ligne.lead_name) || nom;
    const k = cleDEntreprise(raison) || cle(doctype, nom);
    const e = entreprises.get(k) ?? { entreprise: raison, fiches: [], indices: [] };
    const contact = texte(ligne.lead_name);
    e.fiches.push({
      type_document: doctype,
      fiche: nomDeFiche(doctype),
      name: nom,
      ...(texte(ligne.status) ? { etat: texte(ligne.status) } : {}),
      ...(contact && cleDEntreprise(contact) !== cleDEntreprise(raison) ? { contact } : {}),
    });
    e.indices.push(...indices.filter((i) => i.poids !== "hors"));
    entreprises.set(k, e);
  }

  // Les plus sûres d'abord : celles dont une ligne DIT l'activité.
  const rang = (e: Entreprise) => (e.indices.some((i) => i.poids === "activite") ? 0 : 1);
  const toutes = [...entreprises.values()].sort(
    (a, b) => rang(a) - rang(b) || a.entreprise.localeCompare(b.entreprise, "fr"),
  );
  const rendues = toutes.slice(0, ENTREPRISES_RENDUES).map((e) => ({
    entreprise: e.entreprise,
    fiches: e.fiches,
    lu_dans: trierIndices(e.indices).slice(0, 2).map((i) => i.texte),
  }));

  const cherche = mots.map((m) => m.texte);
  const libelle = (doctype: string) => (ressourceDe(doctype)?.libelle ?? doctype).toLowerCase();
  const ou = cibles.filter((c) => !sansAcces.includes(c.doctype) && !nonCherches.includes(c.doctype)).map((c) => libelle(c.doctype));
  if (ou.length === 0 && nonCherches.length === 0) {
    throw new OutilRefuseError(
      "Cette personne n'a accès à aucune fiche d'entreprise — ni pistes, ni affaires, ni carnet, ni clients, ni " +
        "fournisseurs. Dis-le-lui simplement.",
      { definitif: true },
    );
  }
  const toutLu = nonCherches.length === 0;
  const notesLues = lireLesNotes && avecNotes.length > 0 && !sansAcces.includes(NOTES);

  // ── 5. Rien : on dit quels mots le fichier emploie ────────────────────────
  let suite: Record<string, unknown> = {};
  if (toutes.length === 0 && toutLu) {
    const connues = await activitesEnregistrees(cibles, lire, notesLues);
    suite = connues.length
      ? {
          activites_enregistrees: connues,
          conseil:
            "Aucune fiche ne dit ces mots. Voici les activités ÉCRITES sur les fiches, avec leur nombre : si l'une " +
            "d'elles est ce que la personne demande sous un autre nom, rappelle « chercher_par_activite » UNE fois " +
            "avec ses mots à elle. Sinon, dis qu'aucune entreprise enregistrée n'a cette activité, et cite les " +
            "plus proches.",
        }
      : {
          conseil:
            "L'activité des entreprises n'est écrite nulle part : ni secteur, ni note. Dis-le à la personne en une " +
            "phrase — le secteur se renseigne sur la fiche, ou par l'import d'une liste — sans chercher autrement.",
        };
  }

  return {
    donnee: {
      recherche: cherche,
      nombre: toutes.length,
      entreprises: rendues,
      ...(toutes.length > rendues.length
        ? { tronque: `${toutes.length} entreprises au total ; seules les ${rendues.length} premières sont listées ici.` }
        : {}),
      ...(tronque ? { incomplet: "Le site a rendu son maximum de fiches : il y en a peut-être d'autres. Dis « au moins »." } : {}),
      ...(ecartees > 0
        ? {
            ecartees:
              `${ecartees} fiche${ecartees > 1 ? "s ne citent" : " ne cite"} ces mots que dans une adresse ou un nom ` +
              `de personne, pas comme une activité : non retenue${ecartees > 1 ? "s" : ""}.`,
          }
        : {}),
      ...(ecartes.length ? { mots_non_cherches: ecartes } : {}),
      ...(sansAcces.length ? { sans_acces: sansAcces.map(libelle) } : {}),
      ...(toutLu
        ? {
            portee:
              `Cherché dans le secteur, le nom${notesLues ? " et les notes" : ""} : ${ou.join(", ")}. « lu_dans » cite la phrase où le ` +
              "mot a été lu : c'est elle qui dit si l'entreprise fait vraiment cela. Inutile de chercher ailleurs.",
          }
        : { non_cherches: nonCherches.map(libelle) }),
      ...suite,
    },
    resume:
      toutes.length === 0
        ? `Aucune entreprise ne correspond à « ${cherche.join(", ")} ».`
        : `${toutes.length} entreprise${toutes.length > 1 ? "s" : ""} pour « ${cherche.join(", ")} ».`,
  };
}

const CHERCHER_PAR_ACTIVITE: Outil = {
  nom: "chercher_par_activite",
  titre: "Chercher par activité",
  lecture: true,
  // Là où l'on parle d'entreprises : le CRM, la Gestion, le Marketing, l'Atelier.
  origines: ["atelier", "crm", "erp", "growth"],
  description:
    "Trouve les entreprises d'après CE QU'ELLES FONT : un métier, un secteur, une activité, un produit " +
    "(« qui fait de l'usinage ? », « mes pistes dans la menuiserie », « les plombiers »). Cherche en UN appel " +
    "partout où l'activité est écrite — le secteur de la fiche, le nom de l'entreprise et ses NOTES, où un " +
    "import range le métier — dans les pistes, les affaires, les entreprises du carnet, les clients et les " +
    "fournisseurs. Rend une ligne par entreprise, avec ses fiches, leur identifiant et la phrase où le mot a " +
    "été lu. ⚠️ À APPELER pour toute question sur l'activité des entreprises, AVANT toute liste : le métier " +
    "est rarement dans un champ, un filtre de liste ne le trouve pas.",
  // ⚠️  UN SEUL PARAMÈTRE, comme « chercher_fiche » et pour la même raison : un
  //     paramètre « types » ou « champ » serait utilisé pour mal chercher. Le
  //     modèle n'a qu'une chose à apporter, et c'est celle qu'il sait faire :
  //     les façons de dire un métier.
  parametres: {
    type: "object",
    properties: {
      mots: {
        type: "array",
        items: { type: "string" },
        description:
          "Le métier demandé ET ses autres façons de le dire, au singulier : le nom du métier, celui de " +
          "l'artisan, un ou deux synonymes précis. Ex. pour « les couvreurs » : [\"couvreur\", \"couverture\", " +
          "\"toiture\"] ; pour « l'usinage » : [\"usinage\", \"mécanique de précision\", \"tournage\", " +
          "\"fraisage\"]. Huit au plus. Pas de mot vague (« entreprise », « travaux »).",
      },
    },
    required: ["mots"],
  },
  portee: () => "reversible",
  apercu: (p) => {
    const { mots } = motsCherches(p.mots);
    return `Chercher les entreprises : « ${mots.map((m) => m.texte).join(", ") || "?"} »`;
  },

  async executer(p, ctx): Promise<ResultatOutil> {
    const cibles = CIBLES_ACTIVITE.filter(
      (c) =>
        peutLire(c.doctype) &&
        !ecranRetire(c.doctype, ctx.ecransRetires) &&
        (ctx.basesAutorisees.length === 0 || ctx.basesAutorisees.includes(c.base)),
    );
    return chercherParActivite(
      p.mots,
      cibles,
      (doctype, demande) => listDocsOnTarget<Record<string, unknown>>(ctx.cible, doctype, demande),
      // Qui n'a pas l'écran des notes ne les lit pas par ici non plus.
      { notes: peutLire(NOTES) && !ecranRetire(NOTES, ctx.ecransRetires) },
    );
  },
};

enregistrerOutil(CHERCHER_PAR_ACTIVITE);
