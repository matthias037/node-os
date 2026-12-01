import "server-only";

import {
  listDocsOnTarget,
  getDocOnTarget,
  createDocOnTarget,
  updateDocOnTarget,
  callMethodOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import { fichesProches, NOMME_PAR, refusDeDoublon } from "@/lib/atelier/doublons";
import { createurQuiGarde } from "@/lib/crm/commercial";
import { metierDeLEntreprise as metierDe } from "@/lib/metier/depot";
import {
  aRenduQuelqueChose,
  ecritParUnTiers,
  enregistrerOutil,
  outilsPour,
  peutLire,
  refusDeLecture,
  porteeEcriture,
  doctypesLisibles,
  doctypesEcrivables,
  OutilRefuseError,
  type CeQuiEstLu,
  type ContexteOutil,
  type DetailGeste,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import {
  completerCommeLEcran,
  cheminDeFiche,
  ecranRetire,
  libelleDeChamp,
  nomDeFiche,
  ressourceDe,
  valeurLisible,
} from "@/lib/atelier/comme-l-ecran";
import { comparer, montantsDe, phraseDeVerification } from "@/lib/atelier/verification";
import { DESCRIPTION_DES_FILTRES, FiltreIllisibleError, nomDeChamp, nomsDeChamps, normaliserFiltres } from "@/lib/atelier/filtres";
import { adresseDuSiteQuiLaPublie, CHAMPS_DE_COORDONNEES_LUES, CHERCHEUR_DE_CONTACTS, nommeLEntreprise } from "@/lib/atelier/provenance";
import { aLaCarte, indiceDeVille, pistesDeLaVille } from "@/lib/atelier/outils/recherche";
import { totauxDesLignes } from "@/lib/atelier/totaux";
import { champRefuse, refusDeChamps, structureDe, type Structure } from "@/lib/atelier/outils/champs";

/** Les filtres du modèle, traduits — ou refusés avec la bonne forme en exemple. */
function filtresDe(valeur: unknown): unknown[] {
  try {
    return normaliserFiltres(valeur);
  } catch (err) {
    if (err instanceof FiltreIllisibleError) throw new OutilRefuseError(err.message);
    throw err;
  }
}

/**
 * Ce que la lecture a nommé et que ce type de document ne porte pas.
 *
 * ── Pourquoi relire la structure ICI, dans le même appel ───────────────────
 *
 * Un nom de champ deviné coûtait deux tours : le refus du site, puis
 * « champs_du_document », avant la bonne lecture (12/10/2026). La structure est
 * donc lue par l'outil lui-même, au moment du refus — une lecture de plus chez
 * le site, zéro tour de plus chez le modèle :
 *
 *   • un champ inconnu parmi ceux à AFFICHER est simplement retiré, et dit : la
 *     liste part quand même ;
 *   • un champ inconnu dans un FILTRE, un tri, une somme ou un regroupement
 *     change le sens de la question : la lecture est refusée, avec les vrais
 *     noms dans le refus (`refusDeChamps`).
 *
 * Rend `null` quand le refus du site n'est pas une affaire de nom — un champ
 * que cette personne n'a pas le droit de lire, par exemple : l'erreur d'origine
 * suit alors son cours.
 */
async function nomsInconnus(
  err: unknown,
  ctx: ContexteOutil,
  doctype: string,
  noms: readonly string[],
): Promise<{ inconnus: string[]; structure: Structure } | null> {
  if (!champRefuse(err)) return null;
  const structure = await structureDe(ctx.cible, doctype).catch(() => null);
  if (!structure) return null;
  const inconnus = [...new Set(noms)].filter((c) => !structure.tous.has(c));
  return inconnus.length ? { inconnus, structure } : null;
}

/**
 * Le site refuse une valeur de LIEN : « Impossible de trouver Groupe d'Article:
 * Usinage » — en anglais « Could not find… ».
 */
export function lienIntrouvable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /LinkValidationError|Impossible de trouver|Could not find/i.test(message);
}

/**
 * Les unités qu'on DIT en français, et le nom qu'elles portent chez ERPNext.
 *
 * Relevé sur son site le 14/10/2026 : Unit, Nos, Hour, Day, Kg, Meter, Litre —
 * aucune « Pièce », aucune « Heure ». Le modèle écrit naturellement « Pièce » ;
 * au banc du même jour, il a alors demandé la permission de créer l'unité au
 * lieu de créer l'article — et la personne n'avait toujours rien.
 */
const UNITES_DITES: { existantes: string[]; dites: string[] }[] = [
  { existantes: ["Nos", "Unit", "Unité", "Pièce"], dites: ["pièce", "pièces", "piece", "pieces", "pce", "pces", "pc", "pcs", "unité", "unités", "unite", "unites", "u", "nombre"] },
  { existantes: ["Hour", "Heure"], dites: ["heure", "heures", "h", "hr", "hrs"] },
  { existantes: ["Day", "Jour"], dites: ["jour", "jours", "j"] },
  { existantes: ["Meter", "Mètre"], dites: ["mètre", "mètres", "metre", "metres", "m", "ml"] },
  { existantes: ["Square Meter", "Mètre carré"], dites: ["m²", "m2", "mètre carré", "mètres carrés", "metre carre", "metres carres"] },
  { existantes: ["Kg", "Kilogramme"], dites: ["kg", "kilo", "kilos", "kilogramme", "kilogrammes"] },
  { existantes: ["Litre"], dites: ["litre", "litres", "l"] },
];

/** L'unité EXISTANTE que désigne une unité dite en français, ou `null`. PUR. */
export function uniteExistante(dite: string, existantes: readonly string[]): string | null {
  const cle = dite.trim().toLowerCase();
  // Celle qu'on a dite, quand le site l'a déjà — à la casse près.
  const meme = existantes.find((e) => e.toLowerCase() === cle);
  if (meme) return meme;
  const famille = UNITES_DITES.find((f) => f.dites.includes(cle));
  return famille?.existantes.find((e) => existantes.includes(e)) ?? null;
}

/** Les noms qu'une unité dite en français peut porter, pour les chercher d'une lecture. */
function unitesCandidates(dite: string): string[] {
  const cle = dite.trim().toLowerCase();
  return UNITES_DITES.find((f) => f.dites.includes(cle))?.existantes ?? [];
}

/** Pour une unité qui manque, les plus courantes — plutôt que les premières de l'alphabet. */
export const VALEURS_COURANTES: Record<string, string[]> = {
  UOM: ["Unité", "Unit", "Nos", "Pièce", "Heure", "Hour", "Jour", "Day", "Kg", "Mètre", "Meter", "Litre", "Forfait"],
};

/** Un lien qu'une écriture nomme et qui n'existe pas — avec ce qui existe à la place. */
export interface LienManquant {
  champ: string;
  valeur: string;
  /** Le type vers lequel pointe le champ : « Item Group », « UOM »… */
  type: string;
  proposees: string[];
}

/**
 * Le refus rendu au modèle pour des liens manquants — PUR : le banc d'essai le
 * rend tel quel, le site seul y est simulé.
 */
export function refusDeLiensManquants(manquants: readonly LienManquant[]): OutilRefuseError {
  const creables = [...new Set(manquants.map((l) => l.type).filter((type) => porteeEcriture(type) === "reversible"))];
  const fautes = manquants.map(
    (l) =>
      `« ${l.valeur} » n'existe pas pour ${l.champ} (→ ${l.type})` +
      (l.proposees.length ? ` ; valeurs existantes : ${l.proposees.map((n) => `« ${n} »`).join(", ")}` : ""),
  );
  return new OutilRefuseError(
    `${fautes.join(". ")}. Reprends avec une valeur EXISTANTE` +
      (creables.length
        ? ` — ou, si aucune ne convient, crée d'abord celle qui manque (« creer_document » sur « ${creables.join(" », « ")} »), puis reprends.`
        : ", ou dis à la personne laquelle il faudrait créer."),
  );
}

/**
 * Ce qu'on dit au modèle quand une écriture nomme un lien qui n'existe pas.
 *
 * ── Le défaut fermé ────────────────────────────────────────────────────────
 *
 * Relevé dans une vraie demande du 13/10/2026 : « crée-moi un article pour de
 * l'usinage ». Le site a refusé le groupe « Usinage » et l'unité « Pièce »,
 * en une phrase traduite (« Impossible de trouver Groupe d'Article: Usinage,
 * Unité de Mesure par Défaut: Pièce ») ; l'agent n'avait aucun moyen de savoir
 * ce qui existait, a conclu qu'il ne pouvait rien faire — puis, à « fais-le »,
 * a refait les mêmes lectures refusées.
 *
 * Le refus dit désormais, pour chaque lien fautif, les valeurs qui existent —
 * lues avec les droits de la personne — et s'il peut créer celle qui manque.
 * Rend `null` quand aucun lien n'est en cause : l'erreur d'origine suit alors
 * son cours.
 */
interface ExamenDesLiens {
  /** Les unités dites en français, remplacées par celle qui existe : l'écriture est refaite avec elles. */
  substitutions: Record<string, string>;
  /** Ce que la personne et le modèle doivent savoir de ces remplacements. */
  notes: string[];
  /** Ce qui manque vraiment, et ce qui existe à la place. */
  refus: OutilRefuseError | null;
}

async function examinerLiens(
  ctx: ContexteOutil,
  doctype: string,
  valeurs: Record<string, unknown>,
): Promise<ExamenDesLiens | null> {
  const structure = await structureDe(ctx.cible, doctype).catch(() => null);
  if (!structure) return null;
  const lire = (type: string, filtres: unknown[], limite: number) =>
    listDocsOnTarget<Record<string, unknown>>(ctx.cible, type, { fields: ["name"], filters: filtres, limit: limite }).then(
      (lignes) => lignes.map((l) => String(l.name ?? "")).filter(Boolean),
    );

  const manquants: LienManquant[] = [];
  const substitutions: Record<string, string> = {};
  const notes: string[] = [];
  const remplacables: LienManquant[] = [];
  for (const [champ, valeur] of Object.entries(valeurs)) {
    const type = structure.liens.get(champ);
    if (!type || typeof valeur !== "string" || !valeur.trim()) continue;
    // Une lecture refusée ne prouve pas l'absence : ce lien n'est pas accusé.
    const existe = await lire(type, [["name", "=", valeur]], 1)
      .then((l) => l.length > 0)
      .catch(() => true);
    if (existe) continue;
    let proposees = await lire(type, [["name", "like", `%${valeur.trim()}%`]], 8).catch(() => [] as string[]);
    if (!proposees.length && VALEURS_COURANTES[type]) {
      proposees = await lire(type, [["name", "in", VALEURS_COURANTES[type]]], 12).catch(() => []);
    }
    if (!proposees.length) proposees = await lire(type, [], 15).catch(() => []);
    // Une unité dite en français : celle qui existe sous son nom d'ERPNext la remplace.
    if (type === "UOM") {
      const existantes = await lire(type, [["name", "in", unitesCandidates(valeur)]], 10).catch(() => [] as string[]);
      const unite = uniteExistante(valeur, existantes);
      if (unite) {
        substitutions[champ] = unite;
        notes.push(`Unité « ${valeur} » : l'unité existante « ${unite} » a été utilisée.`);
        remplacables.push({ champ, valeur, type, proposees: [unite] });
        continue;
      }
    }
    manquants.push({ champ, valeur, type, proposees });
  }
  // Un autre lien manque vraiment : rien ne s'écrit, et le refus dit aussi le
  // nom de l'unité — sans quoi l'essai suivant échouerait sur elle.
  return {
    substitutions,
    notes,
    refus: manquants.length ? refusDeLiensManquants([...manquants, ...remplacables]) : null,
  };
}

/**
 * Écrit, et quand le site refuse un lien : refait l'écriture avec les unités
 * remplacées — ou rend au modèle ce qui existe (`refusDeLiensManquants`).
 *
 * Rend aussi ce qui a été DEMANDÉ en fin de compte : la relecture compare à ces
 * valeurs-là, sans quoi « Nos » relu pour « Pièce » demandé passerait pour un
 * écart, et le modèle repartirait le « corriger ».
 */
async function ecrireAvecLesLiens<T>(
  ctx: ContexteOutil,
  doctype: string,
  valeurs: Record<string, unknown>,
  ecrire: (v: Record<string, unknown>) => Promise<T>,
): Promise<{ resultat: T; remplacees: Record<string, string>; notes: string[] }> {
  try {
    return { resultat: await ecrire(valeurs), remplacees: {}, notes: [] };
  } catch (err) {
    if (!lienIntrouvable(err)) throw err;
    const examen = await examinerLiens(ctx, doctype, valeurs);
    if (!examen) throw err;
    if (examen.refus) throw examen.refus;
    if (!Object.keys(examen.substitutions).length) throw err;
    return {
      resultat: await ecrire({ ...valeurs, ...examen.substitutions }),
      remplacees: examen.substitutions,
      notes: examen.notes,
    };
  }
}

/**
 * Les champs qu'un modèle prend pour ceux d'un AUTRE type — sans ambiguïté.
 *
 * Relevé le 14/10/2026 dans sa vraie conversation : `email_id` demandé deux fois
 * sur une piste (c'est le nom chez les clients ; une piste dit `email`). Le refus
 * donnait les vrais noms, et le modèle se corrigeait — au troisième tour, deux
 * crédits plus tard. Le nom est désormais rendu au type, et dit au modèle.
 */
const CHAMPS_CONFONDUS: Record<string, Record<string, string>> = {
  "CRM Lead": {
    email_id: "email", mobile: "mobile_no", ville: "nodeos_ville", city: "nodeos_ville",
    code_postal: "nodeos_code_postal", pincode: "nodeos_code_postal", adresse: "nodeos_adresse",
    address: "nodeos_adresse", address_line1: "nodeos_adresse", company: "organization", company_name: "organization",
    organization_name: "organization",
  },
  "CRM Deal": { email_id: "email", organization_name: "organization" },
  "CRM Organization": { organization: "organization_name", company_name: "organization_name" },
  Customer: { email: "email_id", mobile: "mobile_no" },
  Supplier: { email: "email_id" },
  Contact: { email: "email_id", mobile: "mobile_no", company: "company_name", organization: "company_name" },
};

/** Le nom qu'un champ porte sur CE type, quand le modèle l'a pris ailleurs. PUR. */
export function champDuType(doctype: string, champ: string): string {
  return CHAMPS_CONFONDUS[doctype]?.[champ] ?? champ;
}

/** Les champs qui NOMMENT une piste — où un nom de ville n'a rien à faire. */
const CHAMPS_DE_NOM_DE_PISTE = new Set(["organization", "lead_name", "first_name", "last_name", "company_name"]);

/** Les champs où une fiche range son adresse e-mail. */
const CHAMPS_D_ADRESSE = new Set(["email", "email_id", "contact_email"]);

/**
 * La liste montre des fiches SANS adresse e-mail : ce qu'il faut en faire. PUR.
 *
 * ⚠️  Relevé le 14/10/2026, dans sa vraie demande — « recherche les adresses
 *     mail manquantes des pistes de Bayeux » : l'assistant a listé les six
 *     pistes, puis fouillé les messages, les devis et les clients (quatorze
 *     lectures, sept échecs, douze crédits) — là où une piste sans adresse n'est
 *     jamais. Le dire dans la consigne ne suffit pas (voir `boucle.ts`) : c'est
 *     le RÉSULTAT de la lecture qui dit où chercher.
 */
export function conseilDesAdressesManquantes(filtres: readonly unknown[], avecLeWeb: boolean, nombre = 0): string | null {
  const cherche = filtres.some(
    (f) => Array.isArray(f) && CHAMPS_D_ADRESSE.has(String(f[0])) && f[1] === "is" && f[2] === "not set",
  );
  if (!cherche) return null;
  if (!avecLeWeb) {
    return (
      "Ces fiches n'ont PAS d'adresse e-mail, et tu n'as pas accès au web pour la chercher : dis-le en une phrase, " +
      "et indique que l'assistant du CRM la cherche sur le web — sans fouiller les messages ni les devis."
    );
  }
  // Une recherche lit plusieurs sites, l'une après l'autre : quarante d'un coup
  // feraient attendre la personne plusieurs minutes devant un écran muet.
  const parTour =
    nombre > ADRESSES_CHERCHEES_PAR_TOUR
      ? `pour les ${ADRESSES_CHERCHEES_PAR_TOUR} premières seulement, dans le MÊME tour — dis ensuite combien il en reste, et propose de continuer`
      : "toutes dans le MÊME tour";
  return (
    "Ces fiches n'ont PAS d'adresse e-mail. Pour la trouver, cherche sur le web : appelle « trouver_des_contacts » " +
    "avec « entreprise » = le nom exact de la fiche et « lieu » = sa ville — un appel par fiche —, " +
    `${parTour}. Seules les pages de CETTE entreprise sont gardées : cite l'adresse trouvée avec sa page, et ` +
    "propose de la poser sur sa fiche (« modifier_document », champ « email »). Ne propose JAMAIS l'adresse " +
    "d'une autre entreprise."
  );
}

/**
 * Combien d'entreprises chercher sur le web en un tour, avant de proposer la suite.
 *
 * ⚠️  Pas plus que la cadence de « trouver_des_contacts » (trois par minute et par
 *     conversation) : au-delà, les suivantes seraient refusées dans le même tour.
 */
export const ADRESSES_CHERCHEES_PAR_TOUR = 3;

/**
 * Une liste VIDE parce qu'une valeur de filtre n'existe pas.
 *
 * ⚠️  Relevé le 14/10/2026, quatre fois dans la même conversation : l'assistant
 *     de la messagerie filtrait les pistes sur l'état « Open » — qui n'existe
 *     pas (New, Contacted, Qualified…) — et concluait « aucune piste ouverte
 *     n'existe dans vos données » à quelqu'un qui en a 452. Une liste vide n'a
 *     rien d'une erreur pour le site : c'est ici qu'on vérifie la valeur.
 *
 * Seulement quand la liste est vide, et sur une égalité : la vérification coûte
 * une lecture de la structure, et deux au plus par lien.
 */
async function valeursInexistantes(ctx: ContexteOutil, doctype: string, filtres: readonly unknown[][]): Promise<OutilRefuseError | null> {
  const egalites = filtres.filter(
    ([, o, v]) => (o === "=" && typeof v === "string" && v.trim() !== "") || (o === "in" && Array.isArray(v) && v.length > 0),
  );
  if (egalites.length === 0) return null;
  const structure = await structureDe(ctx.cible, doctype).catch(() => null);
  if (!structure) return null;
  const noms = (lignes: Record<string, unknown>[]) => lignes.map((l) => String(l.name ?? "")).filter(Boolean);

  const fautes: string[] = [];
  for (const [champ, o, v] of egalites) {
    const valeurs = (o === "in" ? (v as unknown[]) : [v]).map(String);
    const choix = structure.choix.get(String(champ));
    if (choix) {
      if (valeurs.every((x) => !choix.includes(x))) {
        fautes.push(`« ${valeurs.join(", ")} » n'est pas une valeur de ${String(champ)} ; valeurs possibles : ${choix.slice(0, 15).map((c) => `« ${c} »`).join(", ")}`);
      }
      continue;
    }
    const type = structure.liens.get(String(champ));
    if (!type) continue;
    // Une lecture refusée ne prouve pas l'absence : la liste vide garde son sens.
    const existantes = await listDocsOnTarget<Record<string, unknown>>(ctx.cible, type, {
      fields: ["name"],
      filters: [["name", "in", valeurs]],
      limit: valeurs.length,
    })
      .then(noms)
      .catch(() => null);
    if (!existantes || existantes.length > 0) continue;
    const proposees = await listDocsOnTarget<Record<string, unknown>>(ctx.cible, type, { fields: ["name"], limit: 15 })
      .then(noms)
      .catch(() => [] as string[]);
    fautes.push(
      `« ${valeurs.join(", ")} » n'existe pas pour ${String(champ)} (→ ${type})` +
        (proposees.length ? ` ; valeurs existantes : ${proposees.map((n) => `« ${n} »`).join(", ")}` : ""),
    );
  }
  return fautes.length
    ? new OutilRefuseError(
        `${fautes.join(". ")}. La liste n'est vide QUE pour cette raison : reprends ta lecture avec une valeur ` +
          "EXISTANTE — ou sans ce filtre. Ne conclus pas qu'il n'y a rien.",
      )
    : null;
}

/** Les champs où une fiche dit son nom — celui qu'on compare au contact d'une adresse. */
const CHAMPS_DU_NOM = ["organization", "organization_name", "customer_name", "supplier_name", "company_name", "lead_name"] as const;

/** Les champs où une fiche range de quoi la joindre : une valeur recopiée de l'un à l'autre n'apporte rien. */
const CHAMPS_DE_CONTACT = ["email", "email_id", "phone", "mobile_no", "website", "fax"] as const;

/** La personne demande-t-elle de déplacer ou recopier un numéro, une adresse ? Alors une recopie est voulue. */
const RECOPIE_DEMANDEE = /\b(?:fixe|t[ée]l[ée]phone|mobile|portable|num[ée]ro|recopie|copie|d[ée]place)/i;

/** Une valeur simple : ce qu'on sait comparer. Une table (les lignes d'un devis) ne l'est pas. */
function scalaire(v: unknown): boolean {
  return v === null || v === undefined || ["string", "number", "boolean"].includes(typeof v);
}

/** Deux valeurs disent-elles la même chose ? Un numéro se compare par ses chiffres, un texte sans la casse. PUR. */
export function memeValeur(a: unknown, b: unknown): boolean {
  const texte = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" || typeof v === "boolean" ? String(Number(v)) : "");
  const x = texte(a);
  const y = texte(b);
  if (!x || !y) return !x && !y;
  const chiffres = (s: string) => (/^[\d\s+().\-/]+$/.test(s) ? s.replace(/\D/g, "") : null);
  const cx = chiffres(x);
  const cy = chiffres(y);
  if (cx && cy && cx.length >= 6) return cx === cy;
  return x.toLowerCase() === y.toLowerCase();
}

export interface ApportDeLEcriture {
  /** Ce qui change vraiment. */
  nouveaux: string[];
  /** Ce que la fiche porte déjà. */
  dejaLa: string[];
  /** Une coordonnée recopiée d'un autre champ de la MÊME fiche. */
  recopies: { champ: string; depuis: string }[];
}

/**
 * Ce qu'une modification APPORTE à la fiche. PUR.
 *
 * ⚠️  Sa vraie demande du 14/10/2026 (15 h 10, assistant de la messagerie) :
 *     « trouve leurs mails, mets-les à jour sur le CRM, et prépare un mail de
 *     présentation ». L'assistant n'a rien cherché : il a « mis à jour » les
 *     sept pistes qui AVAIENT déjà une adresse — le même e-mail, le même
 *     secteur, et le numéro du mobile recopié dans le fixe. Sept écritures,
 *     aucune utile, aucune carte d'accord — et comme « quelque chose » était
 *     fait, rien ne le renvoyait au vrai travail.
 */
export function apportDeLEcriture(valeurs: Record<string, unknown>, fiche: Record<string, unknown>, recopiesPermises = false): ApportDeLEcriture {
  const r: ApportDeLEcriture = { nouveaux: [], dejaLa: [], recopies: [] };
  for (const [champ, v] of Object.entries(valeurs)) {
    if (champ.startsWith("__") || !scalaire(v) || !scalaire(fiche[champ])) {
      r.nouveaux.push(champ);
      continue;
    }
    if (memeValeur(v, fiche[champ])) {
      r.dejaLa.push(champ);
      continue;
    }
    const depuis =
      !recopiesPermises && (CHAMPS_DE_CONTACT as readonly string[]).includes(champ)
        ? CHAMPS_DE_CONTACT.find((autre) => autre !== champ && scalaire(fiche[autre]) && String(fiche[autre] ?? "").trim() && memeValeur(v, fiche[autre]))
        : undefined;
    if (depuis) r.recopies.push({ champ, depuis });
    else r.nouveaux.push(champ);
  }
  return r;
}

/** Ce qu'on dit au modèle quand une modification n'apporte rien. PUR. */
export function refusSansApport(identifiant: string, a: ApportDeLEcriture): string {
  const constats = [
    ...(a.dejaLa.length ? [`${a.dejaLa.join(", ")} ${a.dejaLa.length > 1 ? "portent" : "porte"} déjà ces valeurs`] : []),
    ...a.recopies.map((r) => `la valeur proposée pour ${r.champ} est déjà dans son champ ${r.depuis}`),
  ];
  return (
    `Rien de nouveau pour « ${identifiant} » : ${constats.join(" ; ")}. Une mise à jour apporte une valeur NOUVELLE — ` +
    "trouvée (sur le web, dans un message) ou donnée par la personne. Si elle t'a demandé de trouver ce qui MANQUE, " +
    "cherche-le ; sinon, ne touche pas à cette fiche."
  );
}

/**
 * Ce qu'une modification écrit vraiment : sans ce que la fiche porte déjà, ni
 * une coordonnée recopiée d'un de ses champs — et refusée s'il ne reste rien. PUR.
 */
export function valeursQuiChangent(
  identifiant: string,
  valeurs: Record<string, unknown>,
  fiche: Record<string, unknown>,
  consigne = "",
): Record<string, unknown> {
  const apport = apportDeLEcriture(valeurs, fiche, RECOPIE_DEMANDEE.test(consigne));
  if (apport.nouveaux.length === 0) throw new OutilRefuseError(refusSansApport(identifiant, apport));
  return Object.fromEntries(apport.nouveaux.map((c) => [c, valeurs[c]]));
}

/** Les champs où une fiche range un numéro de téléphone. */
const CHAMPS_DE_NUMERO = new Set(["phone", "mobile_no", "fax", "phone_no", "contact_mobile", "contact_phone"]);

/** Les champs de COORDONNÉES : une valeur trouvée ou donnée s'y écrit — jamais une phrase. */
const CHAMPS_DE_COORDONNEES = new Set([
  ...CHAMPS_D_ADRESSE,
  ...CHAMPS_DE_NUMERO,
  "website",
  "nodeos_adresse",
  "nodeos_code_postal",
  "nodeos_ville",
  "address_line1",
  "address_line2",
  "city",
  "pincode",
]);

const ADRESSE_E_MAIL = /^[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[a-z]{2,}$/i;
// Un site s'écrit sans espace, avec un point — accents permis (menuiserie-léger.fr) : c'est la PHRASE qu'on écarte.
const ADRESSE_DE_SITE = /^\S+\.\S+$/;

// « Aucune adresse… », « Non renseigné », « N/A », « À compléter », « ? » — en tête…
const ABSENCE_EN_TETE =
  /^(?:aucune?\b|pas\s+d[e']|non\s+(?:renseign|trouv|communiqu|disponible|connu|pr[ée]cis|indiqu|public)|introuvable|inconnue?\b|manquante?s?\b|n[ée]ant\b|n\/a\b|n\.?[acd]\.?$|à\s+(?:compl[ée]ter|d[ée]finir|trouver|v[ée]rifier|renseigner|chercher)|none\b|null\b|undefined\b|unknown\b|missing\b|not\s+found|tbd\b|[?\-–—_.\s]+$)/i;
// … ou dans le texte : « Adresse manquante », « e-mail non trouvé ».
const ABSENCE_DANS_LE_TEXTE =
  /\b(?:manquante?s?|introuvables?|non\s+(?:trouv|renseign|communiqu|disponible)|pas\s+(?:trouv|renseign)|aucune?\s+(?:adresse|e-?mail|mail|courriel|num[ée]ro|t[ée]l[ée]phone|site))/i;

/** La valeur dit-elle qu'elle MANQUE, au lieu d'en être une ? PUR. */
export function constatDAbsence(valeur: string): boolean {
  const v = valeur.replace(/\s+/g, " ").trim();
  return ABSENCE_EN_TETE.test(v) || ABSENCE_DANS_LE_TEXTE.test(v);
}

export interface ValeurQuiNEnEstPas {
  champ: string;
  valeur: string;
  /** Ce que le champ attendait. */
  attendu: string;
}

/**
 * Les coordonnées écrites qui n'en sont pas : une phrase au lieu d'une adresse,
 * le constat qu'elle manque au lieu de la laisser vide. PUR.
 *
 * ⚠️  Le banc d'essai du 14/10/2026, sur sa vraie demande — « recherche les
 *     adresses mail manquantes des pistes de Bayeux » : rien trouvé sur le web,
 *     et six pistes « mises à jour » avec email = « Aucune adresse e-mail
 *     publique trouvée pour Paul Legrand. Site web : … » et nodeos_adresse =
 *     « Adresse manquante ». Le champ e-mail d'une piste, Frappe le refuse ; son
 *     adresse, il l'écrit — et la carte du CRM la cherche ensuite à « Adresse
 *     manquante ». Ce qui n'a pas été trouvé reste VIDE.
 *
 * Un champ vidé reste permis : effacer une valeur est une vraie modification.
 */
export function valeursQuiNEnSontPas(valeurs: Record<string, unknown>): ValeurQuiNEnEstPas[] {
  const fautes: ValeurQuiNEnEstPas[] = [];
  for (const [champ, brut] of Object.entries(valeurs)) {
    if (typeof brut !== "string" || !CHAMPS_DE_COORDONNEES.has(champ)) continue;
    const valeur = brut.replace(/\s+/g, " ").trim();
    if (!valeur) continue;
    if (CHAMPS_D_ADRESSE.has(champ)) {
      if (!ADRESSE_E_MAIL.test(valeur)) fautes.push({ champ, valeur, attendu: "une adresse e-mail, seule (nom@domaine.fr)" });
    } else if (CHAMPS_DE_NUMERO.has(champ)) {
      if (valeur.replace(/\D/g, "").length < 6 || constatDAbsence(valeur)) fautes.push({ champ, valeur, attendu: "un numéro de téléphone" });
    } else if (champ === "website") {
      if (!ADRESSE_DE_SITE.test(valeur) || constatDAbsence(valeur)) fautes.push({ champ, valeur, attendu: "l'adresse d'un site (exemple.fr)" });
    } else if (constatDAbsence(valeur)) {
      fautes.push({ champ, valeur, attendu: "une valeur" });
    }
  }
  return fautes;
}

/** La personne demande-t-elle de reprendre la coordonnée d'une fiche pour une autre ? */
const RECOPIE_ENTRE_FICHES = /\b(?:recopie|copie|reprends|d[ée]place|transf[eè]re)|m[eê]me\s+(?:adresse|num[ée]ro|t[ée]l[ée]phone|e-?mail|site)/i;

export interface CoordonneeDUneAutreFiche {
  champ: string;
  valeur: string;
  /** Les fiches lues qui la portent. */
  fiches: string[];
}

/**
 * Les coordonnées qu'une modification pose sur une fiche, et qui sont celles
 * d'AUTRES fiches lues dans la conversation. PUR, au regard de `lu`.
 *
 * ⚠️  Le banc du 14/10/2026 : l'adresse de TERAGI posée sur la piste de PAUL
 *     LEGRAND (`proprietairesDesCoordonnees`). Lue AUSSI sur cette fiche, elle passe :
 *     deux entreprises partagent une zone d'activité, un standard.
 */
export function coordonneesDAutresFiches(identifiant: string, valeurs: Record<string, unknown>, lu: CeQuiEstLu): CoordonneeDUneAutreFiche[] {
  const sortie: CoordonneeDUneAutreFiche[] = [];
  for (const champ of CHAMPS_DE_COORDONNEES_LUES) {
    const v = valeurs[champ];
    if (typeof v !== "string" || !v.trim()) continue;
    const toutes = lu.fichesDeLaCoordonnee?.(champ, v) ?? [];
    if (toutes.length === 0 || toutes.includes(identifiant)) continue;
    sortie.push({ champ, valeur: v.trim(), fiches: toutes });
  }
  return sortie;
}

/** Ce qu'on dit au modèle quand il pose sur une fiche la coordonnée d'une autre. PUR. */
export function refusDesCoordonneesDAutresFiches(identifiant: string, c: readonly CoordonneeDUneAutreFiche[]): string {
  return (
    `${c.map((x) => `« ${x.valeur} » (${x.champ}) est la coordonnée de ${x.fiches.slice(0, 3).join(", ")}`).join(" ; ")}, ` +
    `lue dans cette conversation — pas celle de « ${identifiant} ». Ne la pose pas sur cette fiche : une coordonnée se ` +
    "TROUVE pour l'entreprise elle-même (sur le web, dans un message) ou se demande à la personne. Si rien n'a été " +
    "trouvé pour elle, laisse le champ vide et dis-le."
  );
}

/** Ce qu'on dit au modèle quand il écrit une phrase à la place d'une coordonnée. PUR. */
export function refusDesValeursQuiNEnSontPas(fautes: readonly ValeurQuiNEnEstPas[]): string {
  const extrait = (v: string) => (v.length > 80 ? `${v.slice(0, 77)}…` : v);
  return (
    `${fautes.map((f) => `${f.champ} = « ${extrait(f.valeur)} » n'est pas ${f.attendu}`).join(" ; ")}. Un champ de fiche porte ` +
    "une VALEUR — trouvée, ou donnée par la personne —, jamais une phrase sur ce qui manque : ce qui n'a pas été trouvé " +
    `reste VIDE. Reprends l'écriture sans ${fautes.length > 1 ? "ces champs" : "ce champ"} (s'il ne reste rien, n'écris rien ` +
    "sur cette fiche), et dis à la personne, dans ta réponse, ce qui n'a pas été trouvé."
  );
}

/**
 * Ce qu'une ÉCRITURE nomme, contrôlé AVANT d'écrire — et avant la carte d'accord.
 *
 *   1. les noms de champs rendus au type (`champDuType`), et un nom qui n'existe
 *      pas REFUSÉ avec les vrais noms. ⚠️ Relevé le 14/10/2026 : « email_id »
 *      posé sur une piste — le site l'a ignoré sans un mot, la relecture ne l'a
 *      pas comparé (« un champ que la fiche ne rend pas ne se compare pas »), et
 *      l'assistant a annoncé « la piste a été mise à jour » : rien n'avait changé ;
 *   2. une adresse e-mail lue sur le WEB n'est posée que sur la fiche de
 *      l'entreprise chez qui elle a été lue (`nommeLEntreprise`). Le même jour,
 *      l'adresse de SOLEM — une autre menuiserie de Bayeux — était proposée pour
 *      la fiche de BAYEUX-BOISERIES-TEST, et acceptée ;
 *   3. une MODIFICATION n'écrit que ce qui change (`valeursQuiChangent`), et
 *      elle est refusée si elle n'apporte rien ;
 *   4. une coordonnée est une VALEUR, jamais le constat qu'elle manque
 *      (`valeursQuiNEnSontPas`) — contrôlé en premier : c'est la faute à dire ;
 *   5. ni celle d'une AUTRE fiche lue dans la conversation
 *      (`coordonneesDAutresFiches`), sauf si la personne demande de la recopier.
 */
async function preparerLEcriture(
  p: Record<string, unknown>,
  ctx: ContexteOutil,
  lu: CeQuiEstLu,
): Promise<Record<string, unknown>> {
  const doctype = String(p.type_document ?? "");
  let valeurs: Record<string, unknown> = {};
  for (const [brut, v] of Object.entries(objet(p.valeurs))) valeurs[champDuType(doctype, nomDeChamp(brut))] = v;
  // La fiche telle qu'elle est, lue une seule fois — pour une modification.
  let fiche: Record<string, unknown> | null | undefined;
  const ficheActuelle = async () =>
    fiche !== undefined || !p.identifiant
      ? (fiche ?? null)
      : (fiche = await getDocOnTarget<Record<string, unknown>>(ctx.cible, doctype, String(p.identifiant)).catch(() => null));

  // « doctype » redit le type ; un nom en « __ » est de la plomberie du site : ni l'un ni l'autre n'est un champ inventé.
  delete valeurs.doctype;
  const structure = await structureDe(ctx.cible, doctype).catch(() => null);
  if (structure) {
    const inconnus = Object.keys(valeurs).filter((c) => !c.startsWith("__") && !structure.tous.has(c));
    if (inconnus.length) throw refusDeChamps(doctype, inconnus, structure);
  }

  const fautes = valeursQuiNEnSontPas(valeurs);
  if (fautes.length) throw new OutilRefuseError(refusDesValeursQuiNEnSontPas(fautes));
  if (p.identifiant && !RECOPIE_ENTRE_FICHES.test(ctx.consigne)) {
    const dAutres = coordonneesDAutresFiches(String(p.identifiant), valeurs, lu);
    if (dAutres.length) throw new OutilRefuseError(refusDesCoordonneesDAutresFiches(String(p.identifiant), dAutres));
  }

  // Ce que la fiche porte déjà ne se réécrit pas — et une modification qui
  // n'apporte rien est refusée, avec ce qu'il fallait faire à la place.
  if (p.identifiant && Object.keys(valeurs).length) {
    const actuelle = await ficheActuelle();
    if (actuelle) valeurs = valeursQuiChangent(String(p.identifiant), valeurs, actuelle, ctx.consigne);
  }

  for (const champ of Object.keys(valeurs).filter((c) => CHAMPS_D_ADRESSE.has(c))) {
    const adresse = typeof valeurs[champ] === "string" ? String(valeurs[champ]).trim() : "";
    if (!adresse || !lu.duWeb?.(adresse)) continue;
    const sources = lu.sourcesDe?.(adresse) ?? [];
    if (sources.length === 0) continue;
    // Le nom de la fiche : celui qu'on écrit, sinon celui qu'elle porte.
    let nomFiche = CHAMPS_DU_NOM.map((c) => valeurs[c]).find((x): x is string => typeof x === "string" && x.trim() !== "");
    if (!nomFiche && p.identifiant) {
      const actuelle = await ficheActuelle();
      nomFiche = CHAMPS_DU_NOM.map((c) => actuelle?.[c]).find((x): x is string => typeof x === "string" && x.trim() !== "");
    }
    if (!nomFiche) continue;
    const siennes = sources.filter((s) => nommeLEntreprise(`${s.nom} ${s.site} ${s.page}`, nomFiche!));
    // Une page à SON nom ne suffit pas : sur la fiche d'un annuaire, l'adresse
    // écrite est celle de l'annuaire (`adresseDuSiteQuiLaPublie`, ISOLA PLUS le 14/10).
    if (siennes.some((s) => !adresseDuSiteQuiLaPublie(adresse, s.page || s.site, nomFiche!))) continue;
    if (siennes.length) {
      const annuaire = siennes[0];
      throw new OutilRefuseError(
        `L'adresse « ${adresse} » est celle du site qui publie une fiche sur « ${nomFiche} » ` +
          `(${annuaire.page || annuaire.site}) — un annuaire —, pas celle de l'entreprise. Ne la pose pas sur sa ` +
          `fiche : dis à la personne qu'aucune adresse de « ${nomFiche} » n'a été trouvée.`,
      );
    }
    const s = sources[0];
    throw new OutilRefuseError(
      `L'adresse « ${adresse} » a été lue chez « ${s.nom || s.site} »${s.page ? ` (${s.page})` : ""}, pas chez « ${nomFiche} » : ` +
        `c'est l'adresse d'une AUTRE entreprise. Ne la pose pas sur cette fiche. Si aucune adresse lue n'est celle de ` +
        `« ${nomFiche} », dis-le à la personne.`,
    );
  }
  return { ...p, valeurs };
}

/** Le champ d'un tri : « creation desc » → « creation ». */
function champDuTri(tri: unknown): string[] {
  const champ = String(tri ?? "").trim().split(/\s+/)[0]?.replace(/`/g, "") ?? "";
  return champ ? [champ] : [];
}

/**
 * Lire et écrire les documents de l'entreprise, AVEC LES DROITS DE LA PERSONNE.
 *
 * ── Ce qui rend ces quatre outils sûrs ────────────────────────────────────
 *
 * Rien dans ce fichier. La sûreté vient de `ctx.cible`, construite depuis la clé
 * d'API de l'utilisateur : Frappe applique ses rôles, ses permissions et ses
 * partages exactement comme s'il cliquait lui-même. Un salarié qui ne voit pas
 * les factures obtient un 403, et l'agent le lui dit — il ne contourne rien.
 *
 * La liste blanche de doctypes qui s'y ajoute n'est PAS une sécurité : c'est un
 * garde-fou de pertinence, qui empêche d'envoyer l'agent fouiller la plomberie
 * du site quand le dirigeant, lui, a les droits dessus.
 *
 * ── Ce qui rend les deux écritures JUSTES ─────────────────────────────────
 *
 * Deux choses, ajoutées le 01/10/2026 :
 *
 *   • elles écrivent COMME L'ÉCRAN (`comme-l-ecran.ts`) — TVA par défaut et ses
 *     lignes, prix d'une ligne remisée, e-mail d'un interlocuteur rangé dans sa
 *     table. Sans cela un devis créé par l'agent sortait à 0 % de TVA ;
 *   • elles RELISENT ce qu'elles ont écrit (`verification.ts`) et rendent
 *     l'écart au modèle. Un 200 de Frappe ne prouve pas que la valeur a tenu.
 */

/** Le filtre cherche-t-il un TEXTE — un nom, le plus souvent ? */
function rechercheParNom(filtres: unknown[]): boolean {
  return filtres.some((f) => Array.isArray(f) && String(f[1]).toLowerCase() === "like");
}

/** Les champs où une fiche range son secteur ou son groupe. */
const CHAMPS_D_ACTIVITE = new Set(["industry", "customer_group", "supplier_group", "market_segment"]);

/** Le filtre porte-t-il sur ce que FAIT l'entreprise ? */
export function filtreParActivite(filtres: unknown[]): boolean {
  return filtres.some((f) => Array.isArray(f) && CHAMPS_D_ACTIVITE.has(String(f[0])));
}

// ── Deux phrases rendues au modèle, écrites UNE fois ────────────────────────
//
// Le banc d'essai simule le site, pas l'outil : il rend ces mêmes phrases. Écrites
// deux fois, celles du banc finiraient par différer de celles du produit.

/**
 * ⚠️  Un secteur vide ne dit pas que personne ne fait ce métier : il est
 *     rarement rempli, et le métier est dans les notes.
 */
export const CONSEIL_PAR_ACTIVITE =
  "Rien avec ce secteur — mais il est rarement rempli. Avant de conclure qu'aucune entreprise ne " +
  "fait cela, appelle « chercher_par_activite » : il lit aussi le nom et les notes, dans toutes les fiches.";

/** Une liste vide, au regard de tout ce que le type contient : de quoi se relire avant de conclure. PUR. */
export function videSur(total: number, doctype: string): string {
  return (
    `Aucun « ${doctype} » ne correspond À CES FILTRES, sur ${total} au total. Avant de dire qu'il n'y en a pas, ` +
    "relis chaque filtre — son champ, sa valeur, l'état choisi — : un seul mauvais filtre suffit à tout écarter."
  );
}

/** Dit au modèle : il sait pourquoi une colonne manque, et ne la redemande pas. */
export function noteDeChampsInconnus(ignores: readonly string[]): string {
  return `${ignores.join(", ")} : ${ignores.length > 1 ? "ces champs n'existent" : "ce champ n'existe"} pas sur ce type, la liste est rendue sans.`;
}

/** Une valeur trop grosse noie le modèle et coûte cher. On la borne. */
function borner<T>(v: T[], max: number): T[] {
  return v.length > max ? v.slice(0, max) : v;
}

function objet(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function court(v: string, max = 400): string {
  return v.length > max ? `${v.slice(0, max).trimEnd()}…` : v;
}

/**
 * Ce qu'une écriture va poser, ligne à ligne, dans les mots de l'écran.
 *
 * ⚠️  TOUTES les valeurs, pas une sélection : la carte de validation engage la
 *     personne sur ce qu'elle montre. Un champ écrit sans avoir été montré
 *     serait exactement ce que la validation existe pour empêcher.
 */
function detailsDesValeurs(doctype: string, valeurs: Record<string, unknown>): DetailGeste[] {
  const lignes: DetailGeste[] = [];
  const colonnesDeLigne = ressourceDe(doctype)?.lignes?.colonnes ?? [];

  for (const [champ, valeur] of Object.entries(valeurs)) {
    if (valeur === null || valeur === undefined || valeur === "") continue;

    if (Array.isArray(valeur)) {
      valeur.slice(0, 12).forEach((ligne, i) => {
        const l = objet(ligne);
        const morceaux = Object.entries(l)
          .filter(([, v]) => v !== null && v !== undefined && v !== "" && typeof v !== "object")
          .map(([k, v]) => `${colonnesDeLigne.find((c) => c.nom === k)?.libelle ?? k} : ${String(v)}`);
        lignes.push({
          libelle: `${libelleDeChamp(doctype, champ)} ${i + 1}`,
          valeur: court(morceaux.join(" · ") || "(ligne vide)"),
        });
      });
      if (valeur.length > 12) {
        lignes.push({ libelle: libelleDeChamp(doctype, champ), valeur: `… et ${valeur.length - 12} autres lignes` });
      }
      continue;
    }

    lignes.push({
      libelle: libelleDeChamp(doctype, champ),
      valeur: court(valeurLisible(doctype, champ, valeur)),
    });
  }
  return lignes;
}

/** Refuse un type dont l'écran a été retiré à cette personne. Voir `ecranRetire`. */
export function exigerEcran(doctype: string, ctx: ContexteOutil): void {
  if (ecranRetire(doctype, ctx.ecransRetires)) {
    throw new OutilRefuseError(
      `L'écran « ${ressourceDe(doctype)?.libelle ?? doctype} » ne fait pas partie de ceux qui vous sont ouverts.`,
    );
  }
}

/** Relit un document. `doc` vaut `null` s'il a disparu ; `lisible` est faux si la relecture est refusée. */
async function relire(
  ctx: ContexteOutil,
  doctype: string,
  nom: string,
): Promise<{ doc: Record<string, unknown> | null; lisible: boolean }> {
  try {
    return { doc: await getDocOnTarget<Record<string, unknown>>(ctx.cible, doctype, nom), lisible: true };
  } catch {
    // Écrire sans pouvoir relire arrive — un rôle qui crée sans lire. Ce n'est
    // pas un écart : on le dit, sans prétendre avoir vérifié.
    return { doc: null, lisible: false };
  }
}

/** Une facture d'achat reçue porte le texte de son émetteur : voir `ecritParUnTiers`. */
const venuDUnTiers = (p: Record<string, unknown>, resultat: unknown) =>
  ecritParUnTiers(String(p.type_document ?? "")) && aRenduQuelqueChose(resultat);

const LISTER: Outil = {
  nom: "lister_documents",
  titre: "Lire une liste",
  lecture: true,
  exterieur: venuDUnTiers,
  description:
    "Liste des documents de l'entreprise (fiches, devis, factures, tâches, employés…). " +
    "À utiliser dès qu'une question porte sur des données réelles : ne jamais répondre de mémoire. " +
    "Rend aussi la somme des colonnes chiffrées (« totaux_de_ces_lignes ») : cite CE total, ne le recalcule pas. " +
    "Pour retrouver une fiche par un NOM, préférer « chercher_fiche ». " +
    `Types disponibles : ${doctypesLisibles().join(", ")}.`,
  parametres: {
    type: "object",
    properties: {
      type_document: { type: "string", description: "Ex. « Sales Invoice », « CRM Deal »." },
      champs: {
        type: "array",
        items: { type: "string" },
        description: "Champs à rapporter. Ex. [\"name\",\"customer\",\"grand_total\",\"status\"].",
      },
      filtres: { type: "object", description: DESCRIPTION_DES_FILTRES },
      tri: { type: "string", description: "Ex. « creation desc »." },
      limite: { type: "integer", description: "Maximum 100. Par défaut 20." },
    },
    required: ["type_document", "champs"],
  },
  portee: () => "reversible",
  apercu: (p) => `Lire la liste des « ${String(p.type_document)} »`,

  async executer(p, ctx: ContexteOutil): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    if (!peutLire(doctype)) {
      throw refusDeLecture(doctype);
    }
    exigerEcran(doctype, ctx);
    // Les noms tels qu'un modèle les écrit (`nomsDeChamps`), rendus au type (`champDuType`).
    const traduits = new Map<string, string>();
    const auType = (c: string) => {
      const vrai = champDuType(doctype, c);
      if (vrai !== c) traduits.set(c, vrai);
      return vrai;
    };
    const demandes = nomsDeChamps(p.champs);
    // ⚠️  Une liste qui ne dit pas QUI elle liste ne se lit pas. Relevé le
    //     14/10/2026 : « les 20 pistes sans adresse sont : CRM-LEAD-2026-00018,
    //     …-00019… » — vingt identifiants, pas un nom. Le titre de la fiche (et,
    //     pour une piste ou une affaire, son entreprise) s'ajoute de lui-même.
    const ressource = ressourceDe(doctype);
    const nommants = [
      ressource?.champTitre,
      ressource?.champs.some((c) => c.nom === "organization") ? "organization" : undefined,
    ].filter((c): c is string => Boolean(c));
    const voulus = (demandes.length ? demandes : ["name"]).map(auType);
    const champs = borner([...new Set([...voulus, ...nommants])], 25);
    const limite = Math.min(Math.max(Number(p.limite ?? 20), 1), 100);
    const filtres = (filtresDe(p.filtres) as unknown[][]).map(([c, o, v]) => [auType(String(c)), o, v]);
    const tri = p.tri ? String(p.tri).replace(/^\s*([a-z][a-z0-9_]*)/, (_m, c: string) => auType(c)) : undefined;

    const lire = (aLire: string[]) =>
      listDocsOnTarget<Record<string, unknown>>(ctx.cible, doctype, {
        fields: aLire.includes("name") ? aLire : ["name", ...aLire],
        filters: filtres,
        orderBy: tri,
        limit: limite,
      });

    let lignes: Record<string, unknown>[];
    let ignores: string[] = [];
    try {
      lignes = await lire(champs);
    } catch (err) {
      // Un nom de champ deviné : voir `nomsInconnus`.
      const quiFiltre = [...filtres.map((f) => String(f[0])), ...champDuTri(tri)];
      const faute = await nomsInconnus(err, ctx, doctype, [...champs, ...quiFiltre]);
      if (!faute) throw err;
      const gardes = champs.filter((c) => !faute.inconnus.includes(c));
      // Un filtre sur un champ qui n'existe pas ne se devine pas ; et une liste
      // dont il ne resterait, de ce qu'il a DEMANDÉ, que les identifiants ne
      // répond à rien — le titre ajouté de lui-même n'y change rien.
      if (
        quiFiltre.some((c) => faute.inconnus.includes(c)) ||
        voulus.filter((c) => !faute.inconnus.includes(c)).every((c) => c === "name")
      ) {
        throw refusDeChamps(doctype, faute.inconnus, faute.structure);
      }
      ignores = faute.inconnus;
      lignes = await lire(gardes);
    }
    // Une liste vide à cause d'une valeur qui n'existe pas : le dire, au lieu de « rien ».
    // Et une liste vide DIT sur combien elle porte : « 0 sur 452 » se remet en
    // question ; « 0 » se croit (relevé le 14/10/2026 : « aucune piste n'existe
    // dans vos données », à quelqu'un qui en a 452).
    let surCombien: number | null = null;
    if (lignes.length === 0 && filtres.length > 0) {
      const refus = await valeursInexistantes(ctx, doctype, filtres);
      if (refus) throw refus;
      surCombien = await callMethodOnTarget<number>(ctx.cible, "frappe.client.get_count", { doctype })
        .then((n) => (typeof n === "number" ? n : Number(n)))
        .catch(() => null);
    }

    // Des pistes cherchées par un NOM qui est aussi une ville : le dire, avec le
    // nombre de pistes qui y sont situées (voir `indiceDeVille`).
    const parNomDeVille =
      doctype === "CRM Lead" && !filtres.some(([c]) => c === "nodeos_ville")
        ? filtres.find(([c, o, v]) => o === "like" && CHAMPS_DE_NOM_DE_PISTE.has(String(c)) && typeof v === "string")
        : undefined;
    const villeCherchee = parNomDeVille ? String(parNomDeVille[2]).replace(/%/g, "").trim() : "";
    const dansLaVille = villeCherchee ? await pistesDeLaVille(ctx, villeCherchee) : 0;

    // Des fiches sans adresse : où la chercher — et si cet assistant a le web.
    const avecLeWeb = outilsPour(ctx.origine, ctx.basesAutorisees).some((o) => o.nom === CHERCHEUR_DE_CONTACTS);
    const adresses = lignes.length > 0 ? conseilDesAdressesManquantes(filtres, avecLeWeb, lignes.length) : null;

    return {
      donnee: {
        type_document: doctype,
        nombre: lignes.length,
        ...(traduits.size
          ? { champs_traduits: [...traduits].map(([de, vers]) => `${de} → ${vers}`).join(", ") + ` (leurs noms sur « ${doctype} »)` }
          : {}),
        ...(ignores.length ? { champs_inconnus: noteDeChampsInconnus(ignores) } : {}),
        ...(surCombien ? { vide_sur: surCombien, verifie: videSur(surCombien, doctype) } : {}),
        ...(dansLaVille > lignes.length ? { aussi_une_ville: indiceDeVille(villeCherchee, dansLaVille, aLaCarte(ctx)) } : {}),
        // ⚠️  Le modèle doit SAVOIR qu'il n'a pas tout vu : une liste coupée à
        //     la limite, comptée comme un total, donne « vous avez 20 devis »
        //     à quelqu'un qui en a 240.
        ...(lignes.length >= limite ? { tronque: `Limite de ${limite} atteinte : il peut y en avoir d'autres.` } : {}),
        // Les sommes des colonnes chiffrées, calculées ICI — voir `totaux.ts`.
        // Seulement quand la liste est COMPLÈTE : la somme d'une liste coupée
        // se lirait comme un total.
        ...(lignes.length < limite && totauxDesLignes(lignes, champs)
          ? { totaux_de_ces_lignes: totauxDesLignes(lignes, champs) }
          : {}),
        // ⚠️  Un nom cherché dans UN type et introuvable ne prouve rien : la
        //     même société peut être une piste, un client, un interlocuteur. Le
        //     banc d'essai a vu le modèle conclure « n'est pas enregistrée »
        //     après avoir regardé les seules entreprises. On lui dit où chercher.
        ...(adresses
          ? { conseil: adresses }
          : lignes.length === 0 && filtreParActivite(filtres)
          ? { conseil: CONSEIL_PAR_ACTIVITE }
          : lignes.length === 0 && rechercheParNom(filtres)
            ? {
                conseil:
                  "Rien dans ce type. Avant de conclure qu'une fiche n'existe pas, appelle « chercher_fiche » : " +
                  "il cherche ce nom dans tous les types à la fois.",
              }
            : {}),
        lignes,
      },
      resume:
        lignes.length === 0
          ? `Aucun « ${doctype} » ne correspond.`
          : `${lignes.length} « ${doctype} » lus.`,
    };
  },
};

/** Jusqu'à ce nombre, un compte rend aussi les documents qu'il compte. */
const DOCUMENTS_NOMMES_MAX = 25;

/** Un nom de champ, et rien d'autre : il entre dans une expression calculée par la base. */
const CHAMP = /^[a-z][a-z0-9_]{0,60}$/;

/**
 * Compter et additionner — par la BASE, jamais par le modèle.
 *
 * ── Pourquoi cet outil existe ──────────────────────────────────────────────
 *
 * « Combien ai-je facturé ce mois-ci ? » se répondait en listant les factures,
 * puis en les additionnant DE TÊTE. Deux fautes en une : la liste est bornée à
 * cent lignes, donc le total s'arrête au centième document sans le dire ; et un
 * modèle de langage additionne mal quarante montants à virgule.
 *
 * Ici le compte et la somme sont calculés par la base de données, sur TOUS les
 * documents qui correspondent — avec les droits de la personne, comme toute
 * lecture. Le modèle cite le chiffre, il ne le fabrique pas.
 */
const TOTALISER: Outil = {
  nom: "totaliser_documents",
  titre: "Compter et additionner",
  lecture: true,
  description:
    "Compte les documents qui correspondent à un filtre et additionne un ou plusieurs champs " +
    "chiffrés — sur TOUS les documents, sans limite. Quand il y en a peu, rend aussi leurs " +
    "identifiants : cite-les. À utiliser pour toute question « combien », " +
    "« quel total », « quel montant » : ne JAMAIS additionner toi-même les lignes d'une liste. " +
    "Peut regrouper par un champ (par client, par état, par mois de facture).",
  parametres: {
    type: "object",
    properties: {
      type_document: { type: "string", description: "Ex. « Sales Invoice », « CRM Deal »." },
      filtres: { type: "object", description: DESCRIPTION_DES_FILTRES },
      additionner: {
        type: "array",
        items: { type: "string" },
        description: "Champs chiffrés à additionner. Ex. [\"grand_total\",\"outstanding_amount\"].",
      },
      grouper_par: { type: "string", description: "Facultatif : un champ de regroupement. Ex. « customer », « status »." },
    },
    required: ["type_document"],
  },
  portee: () => "reversible",
  apercu: (p) => `Compter les « ${String(p.type_document)} »${p.grouper_par ? ` par ${String(p.grouper_par)}` : ""}`,

  async executer(p, ctx): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    if (!peutLire(doctype)) {
      throw refusDeLecture(doctype);
    }
    exigerEcran(doctype, ctx);

    const sommes = (Array.isArray(p.additionner) ? (p.additionner as unknown[]) : []).map((c) => nomDeChamp(String(c)));
    const groupe = p.grouper_par ? nomDeChamp(String(p.grouper_par)) : "";
    // ⚠️  Ces noms entrent dans une EXPRESSION que la base évalue. Seul un nom
    //     de champ y passe : ni espace, ni parenthèse, ni virgule.
    for (const c of [...sommes, ...(groupe ? [groupe] : [])]) {
      if (!CHAMP.test(c)) throw new OutilRefuseError(`« ${c} » n'est pas un nom de champ.`);
    }
    if (sommes.length > 6) throw new OutilRefuseError("Six champs à additionner au plus.");

    const filtres = filtresDe(p.filtres);
    const lignes = await callMethodOnTarget<Record<string, unknown>[]>(ctx.cible, "frappe.client.get_list", {
      doctype,
      fields: [
        ...(groupe ? [groupe] : []),
        "count(name) as nombre",
        ...sommes.map((c) => `sum(${c}) as ${c}`),
      ],
      filters: filtres,
      ...(groupe ? { group_by: groupe } : {}),
      limit_page_length: groupe ? 50 : 1,
    }).catch(async (err: unknown) => {
      // Un compte ne se rend pas « sans » un champ : on refuse, avec les vrais noms.
      const nommes = [...sommes, ...(groupe ? [groupe] : []), ...(filtres as unknown[][]).map((f) => String(f[0]))];
      const faute = await nomsInconnus(err, ctx, doctype, nommes);
      throw faute ? refusDeChamps(doctype, faute.inconnus, faute.structure) : err;
    });
    // Triés ICI, du plus fourni au moins fourni : demander ce tri à la base
    // obligerait à citer un alias dans `order_by`, que Frappe n'accepte pas
    // toujours.
    const rendues = (Array.isArray(lignes) ? lignes : []).sort((a, b) => Number(b.nombre ?? 0) - Number(a.nombre ?? 0));

    if (!groupe) {
      const l = rendues[0] ?? {};
      const nombre = Number(l.nombre ?? 0);

      // ── Peu de documents : on les NOMME aussi ───────────────────────────
      //
      // « Quelles factures sont en retard, et pour combien ? » : le modèle
      // demandait le total, et répondait « trois factures, 9 120 € » sans en
      // citer une seule. Quand il y en a peu, le compte arrive donc avec leurs
      // identifiants — une question, un outil, une réponse complète.
      let documents: Record<string, unknown>[] | undefined;
      if (nombre > 0 && nombre <= DOCUMENTS_NOMMES_MAX) {
        // De quoi reconnaître chaque document : son titre, sinon la première
        // colonne de texte de sa liste — le client d'une facture, l'objet d'une tâche.
        const r = ressourceDe(doctype);
        const titre = r?.champTitre ?? r?.colonnes.find((c) => c.nom !== "name" && c.type === "texte")?.nom;
        documents = await listDocsOnTarget<Record<string, unknown>>(ctx.cible, doctype, {
          fields: [...new Set(["name", ...(titre ? [titre] : []), ...sommes])],
          filters: filtresDe(p.filtres),
          limit: DOCUMENTS_NOMMES_MAX,
        }).catch(() => undefined);
      }

      return {
        donnee: {
          type_document: doctype,
          nombre,
          ...(sommes.length ? { totaux: Object.fromEntries(sommes.map((c) => [c, Number(l[c] ?? 0)])) } : {}),
          ...(documents?.length ? { documents } : {}),
        },
        resume: `${nombre} « ${doctype} » comptés.`,
      };
    }
    return {
      donnee: {
        type_document: doctype,
        grouper_par: groupe,
        groupes: rendues.map((l) => ({
          [groupe]: l[groupe] ?? null,
          nombre: Number(l.nombre ?? 0),
          ...Object.fromEntries(sommes.map((c) => [c, Number(l[c] ?? 0)])),
        })),
        ...(rendues.length >= 50 ? { tronque: "Cinquante groupes au plus : affinez le filtre." } : {}),
      },
      resume: `« ${doctype} » comptés par ${groupe} : ${rendues.length} groupes.`,
    };
  },
};


/**
 * Un identifiant ne se devine pas : il a été rendu par un outil, écrit par la personne,
 * ou il est à l'écran. Le 23/10/2026, l'assistant des Projets a ouvert vingt-deux
 * « TASK-2026-000NN » inventés, un par un, avant d'être arrêté.
 */
function identifiantLu(p: Record<string, unknown>, lu: CeQuiEstLu): string | null {
  const id = String(p.identifiant ?? "").trim();
  if (!id || lu.connu(id)) return null;
  return (
    `L'identifiant « ${id} » n'a été lu nulle part dans cette conversation : un identifiant ne se devine pas. ` +
    "Trouve-le d'abord avec « chercher_fiche » ou « lister_documents »."
  );
}

const LIRE: Outil = {
  nom: "lire_document",
  titre: "Lire une fiche",
  lecture: true,
  exterieur: venuDUnTiers,
  description:
    "Lit un document complet, avec tous ses champs et ses lignes. " +
    "À utiliser après « lister_documents » quand le détail d'une fiche est nécessaire.",
  parametres: {
    type: "object",
    properties: {
      type_document: { type: "string" },
      identifiant: { type: "string", description: "Le champ « name » du document." },
    },
    required: ["type_document", "identifiant"],
  },
  portee: () => "reversible",
  apercu: (p) => `Ouvrir « ${String(p.identifiant)} »`,
  controler: (p, lu) => identifiantLu(p, lu),

  async executer(p, ctx): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    if (!peutLire(doctype)) {
      throw refusDeLecture(doctype);
    }
    exigerEcran(doctype, ctx);
    const doc = await getDocOnTarget<Record<string, unknown>>(
      ctx.cible,
      doctype,
      String(p.identifiant ?? ""),
    );
    if (!doc) {
      throw new OutilRefuseError(
        `Aucun « ${doctype} » ne porte l'identifiant « ${String(p.identifiant)} ». ` +
          "Retrouvez-le avec « chercher_fiche » ou « lister_documents » avant de le lire.",
      );
    }
    return { donnee: doc, resume: `« ${String(p.identifiant)} » lu.` };
  },
};

const CREER: Outil = {
  nom: "creer_document",
  titre: "Créer une fiche",
  description:
    "Crée un document. Les fiches internes (prospect, contact, tâche, projet…) sont créées " +
    "directement ; ce qui porte un montant ou engage une personne (devis, facture, écriture, " +
    "congé, salarié) est soumis à la validation de l'utilisateur avant d'être créé. " +
    "Le résultat dit si la fiche relue est conforme à la demande, et donne ses montants : " +
    "citer CES montants, ne jamais les recalculer. " +
    `Types possibles : ${doctypesEcrivables().join(", ")}.`,
  parametres: {
    type: "object",
    properties: {
      type_document: { type: "string" },
      valeurs: { type: "object", description: "Les champs du document, tels que Frappe les nomme." },
      confirme_nouveau: {
        type: "boolean",
        description:
          "À poser à vrai SEULEMENT après un refus pour « fiche proche », quand la fiche existante n'est pas " +
          "la bonne et qu'il en faut vraiment une autre.",
      },
    },
    required: ["type_document", "valeurs"],
  },
  // ⚠️  Un type INCONNU n'est pas « sensible ». Il l'était par prudence, et le
  //     résultat était absurde : la carte demandait un accord pour « Créer un
  //     Devis client », la personne acceptait, et l'outil refusait aussitôt —
  //     le type n'existe pas. On le laisse donc aller à l'exécution, qui le
  //     refuse sans rien demander à personne : le modèle corrige au tour suivant.
  portee: (p) => porteeEcriture(String(p.type_document ?? "")) ?? "reversible",
  // Les champs et l'adresse vérifiés AVANT d'écrire — et avant la carte : voir `preparerLEcriture`.
  preparer: preparerLEcriture,
  apercu: (p) => {
    const v = objet(p.valeurs);
    const doctype = String(p.type_document ?? "");
    const titre =
      v.subject ?? v.title ?? v.lead_name ?? v.organization_name ?? v.customer_name ?? v.customer ??
      v.party_name ?? v.organization ?? v.employee_name ?? v.first_name;
    // « Créer : devis « ACME » » — le mot de l'écran, pas le nom technique.
    return ressourceDe(doctype)
      ? `Créer : ${nomDeFiche(doctype)}${titre ? ` « ${String(titre)} »` : ""}`
      : `Créer un « ${doctype} »${titre ? ` : ${String(titre)}` : ""}`;
  },
  details: (p) => detailsDesValeurs(String(p.type_document ?? ""), objet(p.valeurs)),
  lienApres: (p, donnee) => {
    const doctype = String(p.type_document ?? "");
    const href = cheminDeFiche(doctype, String(objet(donnee).name ?? ""));
    return href ? { href, libelle: "Ouvrir la fiche" } : undefined;
  },

  async executer(p, ctx): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    if (!porteeEcriture(doctype)) {
      throw new OutilRefuseError(
        `Le type « ${doctype} » n'est pas créable depuis l'atelier. ` +
          `Types possibles : ${doctypesEcrivables().join(", ")}.`,
      );
    }
    exigerEcran(doctype, ctx);
    const demandes = objet(p.valeurs);

    // ── Cette fiche existe-t-elle déjà ? ─────────────────────────────────────
    //
    // Demandé à la BASE, ici, au moment de créer : voir `doublons.ts`. Une
    // lecture refusée (droits) ne bloque pas la création — on ne peut pas
    // affirmer un doublon qu'on n'a pas vu.
    if (NOMME_PAR[doctype] && p.confirme_nouveau !== true) {
      const proches = await fichesProches(doctype, demandes, (champs, mots) =>
        listDocsOnTarget<Record<string, unknown>>(ctx.cible, doctype, {
          fields: ["name", ...champs],
          orFilters: champs.flatMap((c) => mots.map((m) => [c, "like", `%${m}%`])),
          limit: 20,
        }),
      ).catch(() => []);
      if (proches.length > 0) {
        throw new OutilRefuseError(refusDeDoublon(nomDeFiche(doctype), proches));
      }
    }

    const prep = await completerCommeLEcran(ctx.cible, doctype, demandes, true, createurQuiGarde({ dirigeant: ctx.dirigeant, adresse: ctx.email }), await metierDe(ctx.tenantId));
    // Un lien qui n'existe pas : l'unité dite en français est remplacée, le
    // reste est rendu au modèle avec ce qui existe (`ecrireAvecLesLiens`).
    const ecrite = await ecrireAvecLesLiens(ctx, doctype, prep.valeurs, (v) => createDocOnTarget(ctx.cible, doctype, v));
    const nom = ecrite.resultat;
    if (!nom) {
      throw new OutilRefuseError("La création n'a rendu aucun identifiant : rien ne prouve que la fiche existe.");
    }
    const notes = [...prep.notes, ...ecrite.notes];

    const { doc, lisible } = await relire(ctx, doctype, nom);
    const verification = lisible ? comparer({ ...demandes, ...ecrite.remplacees }, doc) : null;
    const montants = montantsDe(doc);

    return {
      donnee: {
        type_document: doctype,
        name: nom,
        ...(verification
          ? verification.conforme
            ? { verification: "conforme" }
            : { verification: "ECART", ecarts: verification.ecarts }
          : { verification: "relecture impossible avec vos droits" }),
        ...(montants ? { montants } : {}),
        ...(notes.length ? { notes } : {}),
      },
      resume: `« ${nom} » créé — ${verification ? phraseDeVerification(verification) : "non relu"}.`,
    };
  },
};

const MODIFIER: Outil = {
  nom: "modifier_document",
  titre: "Modifier une fiche",
  description:
    "Modifie les champs d'un document existant. Mêmes règles de validation que la création. " +
    "Ne jamais l'appeler sans avoir lu le document auparavant. " +
    "Le résultat dit si la fiche relue est conforme à la demande.",
  parametres: {
    type: "object",
    properties: {
      type_document: { type: "string" },
      identifiant: { type: "string" },
      valeurs: { type: "object", description: "Uniquement les champs à changer." },
    },
    required: ["type_document", "identifiant", "valeurs"],
  },
  portee: (p) => porteeEcriture(String(p.type_document ?? "")) ?? "reversible",
  preparer: preparerLEcriture,
  controler: (p, lu) => identifiantLu(p, lu),
  apercu: (p) => {
    const doctype = String(p.type_document ?? "");
    const champs = Object.keys(objet(p.valeurs)).map((c) => libelleDeChamp(doctype, c));
    return `Modifier « ${String(p.identifiant)} » (${champs.join(", ") || "aucun champ"})`;
  },
  details: (p) => [
    { libelle: "Fiche", valeur: `${nomDeFiche(String(p.type_document ?? ""))} « ${String(p.identifiant ?? "")} »` },
    ...detailsDesValeurs(String(p.type_document ?? ""), objet(p.valeurs)),
  ],
  lienApres: (p) => {
    const href = cheminDeFiche(String(p.type_document ?? ""), String(p.identifiant ?? ""));
    return href ? { href, libelle: "Ouvrir la fiche" } : undefined;
  },

  async executer(p, ctx): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    if (!porteeEcriture(doctype)) {
      throw new OutilRefuseError(`Le type « ${doctype} » n'est pas modifiable depuis l'atelier.`);
    }
    exigerEcran(doctype, ctx);
    const nom = String(p.identifiant ?? "");
    const demandes = objet(p.valeurs);
    if (Object.keys(demandes).length === 0) {
      throw new OutilRefuseError("Aucun champ à modifier : « valeurs » est vide.");
    }
    const prep = await completerCommeLEcran(ctx.cible, doctype, demandes, false, null, null);
    const ecrite = await ecrireAvecLesLiens(ctx, doctype, prep.valeurs, (v) => updateDocOnTarget(ctx.cible, doctype, nom, v));

    const { doc, lisible } = await relire(ctx, doctype, nom);
    const verification = lisible ? comparer({ ...demandes, ...ecrite.remplacees }, doc) : null;
    const montants = montantsDe(doc);

    return {
      donnee: {
        type_document: doctype,
        name: nom,
        modifie: true,
        ...(verification
          ? verification.conforme
            ? { verification: "conforme" }
            : { verification: "ECART", ecarts: verification.ecarts }
          : { verification: "relecture impossible avec vos droits" }),
        ...(montants ? { montants } : {}),
        ...(ecrite.notes.length ? { notes: ecrite.notes } : {}),
      },
      resume: `« ${nom} » modifié — ${verification ? phraseDeVerification(verification) : "non relu"}.`,
    };
  },
};

enregistrerOutil(LISTER);
enregistrerOutil(TOTALISER);
enregistrerOutil(LIRE);
enregistrerOutil(CREER);
enregistrerOutil(MODIFIER);
