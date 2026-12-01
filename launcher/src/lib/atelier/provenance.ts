import { adressesDe } from "@/lib/atelier/message";
import { usageDeLAdresse } from "@/lib/web/page";
import { siteDeLHote } from "@/lib/web/sites";

/**
 * D'OÙ vient une adresse e-mail à laquelle l'agent s'apprête à écrire ?
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI LA QUESTION SE POSE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Tant que l'agent ne lisait que les données de l'entreprise, une adresse
 * venait d'une fiche, d'un message reçu ou de la personne elle-même : on écrit à
 * quelqu'un qu'on connaît. Depuis qu'il lit le web, une adresse peut venir d'une
 * page publique — et écrire à un inconnu n'est pas le même geste :
 *
 *   • la personne qui accorde l'envoi doit VOIR d'où vient l'adresse. « Lue sur
 *     alliancepresse.fr » se vérifie d'un clic ; une adresse sans origine, non ;
 *   • le destinataire doit pouvoir s'y opposer simplement, et savoir où son
 *     adresse a été prise. C'est la règle de la prospection entre
 *     professionnels, et c'est déjà celle du pied imposé des séquences de
 *     Growth Engine : on ne la rend pas facultative ici.
 *
 * ⚠️  Une adresse connue de l'entreprise — fiche, message de sa boîte, fichier
 *     qu'elle a joint, ou donnée par la personne — n'est JAMAIS traitée comme
 *     une adresse du web, même si une page la publie aussi : on n'ajoute pas une
 *     mention de prospection à un message adressé à un client.
 *
 * ⚠️  PUR : aucune lecture ici. Le fil est passé par l'appelant.
 */

/** Ce qu'on lit d'un message du fil — la forme de `MessageAtelier`, réduite à l'utile. */
export interface LigneDuFil {
  role: string;
  contenu?: string | null;
  outilNom?: string | null;
  outilStatut?: string | null;
  outilResultat?: unknown;
  pieces?: unknown;
}

export type Provenance =
  /**
   * Lue sur une page du web, et nulle part dans l'entreprise.
   *
   * `reservee` : c'est l'adresse d'un service — les abonnements, la publicité, le
   * délégué aux données. On n'y envoie pas une présentation.
   */
  | { genre: "page"; adresse: string; hote: string; reservee: boolean }
  /** Connue de l'entreprise : une fiche, un message, un fichier joint, ou la personne. */
  | { genre: "entreprise" }
  | { genre: "inconnue" };

/** Les outils qui lisent le web : les seuls dont le résultat n'est pas « de l'entreprise ». */
export const LECTEUR_DE_PAGE = "lire_page_web";
export const CHERCHEUR_DE_CONTACTS = "trouver_des_contacts";
/** L'outil qui lit les entreprises du registre autour d'un lieu (`outils/registre-autour.ts`). */
export const ENTREPRISES_AUTOUR = "entreprises_autour_de";
export const OUTILS_DU_WEB: ReadonlySet<string> = new Set([LECTEUR_DE_PAGE, CHERCHEUR_DE_CONTACTS]);

/**
 * La page EXACTE où une adresse est écrite, dans le résultat d'un outil du web.
 *
 * Les deux outils rendent chaque adresse avec sa page (`{ adresse, page }`) :
 * un site a pu être lu par sa page d'accueil, et l'adresse trouvée sur sa page
 * de contact. C'est celle-là que la carte d'accord doit montrer.
 */
function pageDe(adresseEmail: string, resultat: unknown): { page: string; pres: string } | null {
  if (!resultat || typeof resultat !== "object") return null;
  if (Array.isArray(resultat)) {
    for (const x of resultat) {
      const trouvee = pageDe(adresseEmail, x);
      if (trouvee) return trouvee;
    }
    return null;
  }
  const o = resultat as Record<string, unknown>;
  if (typeof o.adresse === "string" && o.adresse.toLowerCase() === adresseEmail && typeof o.page === "string") {
    return { page: o.page, pres: typeof o.lue_pres_de === "string" ? o.lue_pres_de : "" };
  }
  for (const v of Object.values(o)) {
    const trouvee = pageDe(adresseEmail, v);
    if (trouvee) return trouvee;
  }
  return null;
}

function hoteDe(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function provenanceDe(adresseEmail: string, fil: readonly LigneDuFil[]): Provenance {
  const a = adresseEmail.trim().toLowerCase();
  if (!a) return { genre: "inconnue" };
  let page: Provenance | null = null;

  for (const m of fil) {
    if (m.pieces && JSON.stringify(m.pieces).toLowerCase().includes(a)) return { genre: "entreprise" };
    if (m.role === "user") {
      if (String(m.contenu ?? "").toLowerCase().includes(a)) return { genre: "entreprise" };
      continue;
    }
    if (m.role !== "outil" || m.outilStatut !== "execute") continue;
    if (!JSON.stringify(m.outilResultat ?? "").toLowerCase().includes(a)) continue;

    if (OUTILS_DU_WEB.has(m.outilNom ?? "")) {
      const lue = pageDe(a, m.outilResultat);
      const url = lue?.page ?? String((m.outilResultat as { adresse?: unknown } | null)?.adresse ?? "");
      // ⚠️  L'usage est RECALCULÉ depuis l'adresse et les mots lus à côté d'elle,
      //     jamais repris d'un libellé du résultat : c'est une garde, elle ne
      //     doit pas dépendre d'une phrase qu'on reformulerait un jour.
      page ??= { genre: "page", adresse: url, hote: hoteDe(url), reservee: usageDeLAdresse(a, lue?.pres ?? "") === "specialisee" };
      continue;
    }
    return { genre: "entreprise" };
  }
  return page ?? { genre: "inconnue" };
}

/** Les destinataires d'un envoi qui ne sont connus QUE par une page du web. */
export function destinatairesDuWeb(
  destinataires: unknown,
  fil: readonly LigneDuFil[],
): { adresse: string; page: string; hote: string }[] {
  return adressesDe(String(destinataires ?? "")).flatMap((adresse) => {
    const p = provenanceDe(adresse, fil);
    return p.genre === "page" ? [{ adresse, page: p.adresse, hote: p.hote }] : [];
  });
}

/**
 * La mention ajoutée au pied d'un message adressé à une adresse relevée sur le web.
 *
 * Elle dit où l'adresse a été prise, et comment ne plus être contacté. Composée
 * ici, côté serveur : ni le modèle ni la personne ne peuvent l'oublier.
 *
 * ── Un LIEN, quand il y en a un ────────────────────────────────────────────
 *
 * « Répondez à ce courriel » fait dépendre l'opposition de quelqu'un qui lira la
 * réponse et s'en souviendra. Avec le lien — le même que celui des séquences —,
 * l'opposition est enregistrée par le logiciel, et l'agent comme les séquences
 * la respectent ensuite d'eux-mêmes. Sans lien (le banc d'essai, une clé de
 * signature absente), la mention garde la réponse pour seul recours.
 */
export function mentionDeProvenance(duWeb: readonly { hote: string }[], lien?: string | null): string | null {
  if (duWeb.length === 0) return null;
  const hotes = [...new Set(duWeb.map((d) => d.hote))].join(", ");
  return (
    `Votre adresse a été relevée sur ${hotes}, où elle est publiée. ` +
    (lien
      ? `Pour ne plus recevoir de messages de notre part : ${lien}`
      : "Si vous ne souhaitez plus recevoir de message de notre part, répondez simplement à ce courriel.")
  );
}

/** Le corps tel qu'il partira : le texte, puis la mention quand elle s'impose. */
export function corpsAvecMention(corps: string, duWeb: readonly { hote: string }[], lien?: string | null): string {
  const mention = mentionDeProvenance(duWeb, lien);
  return mention ? `${corps.trimEnd()}\n\n—\n${mention}` : corps;
}

// ═══════════════════════════════════════════════════════════════════════════
// Les contacts trouvés sur le web
// ═══════════════════════════════════════════════════════════════════════════

/** Un contact rendu par « trouver_des_contacts », réduit à ce dont une fiche a besoin. */
export interface ContactLu {
  nom: string;
  site: string;
  /** La première adresse où ÉCRIRE — jamais celle d'un service. `null` : le site n'en publie pas. */
  adresse: string | null;
  telephone: string | null;
  /** Vrai quand le site ne parle pas du lieu demandé, ou n'est qu'une page qu'un média lui consacre. */
  horsDuLieu: boolean;
}

/**
 * Les contacts que la conversation a trouvés sur le web, tels que l'outil les a
 * rendus — relus dans le fil, jamais dans ce que le modèle en a recopié.
 *
 * ── Pourquoi (05/10/2026) ───────────────────────────────────────────────────
 *
 * « Trouve les journaux de Bayeux et crée une piste pour chacun » : le modèle
 * devait recopier, pour chaque contact, son nom, son adresse, son téléphone et
 * son site dans un appel de création. Comparaison du 04/10/2026 : cinq passages
 * sur dix des trois petits modèles posaient une mauvaise adresse, ou aucune —
 * l'un d'eux en a inventé une (« contact@… ») que le résultat ne portait pas.
 * Le même défaut que les messages, réglé de la même façon : le modèle NOMME les
 * contacts, le code reprend leurs coordonnées là où elles ont été lues.
 *
 * Un contact rendu deux fois (deux recherches) n'est gardé qu'une fois, par son
 * site.
 */
export function contactsDuWeb(fil: readonly LigneDuFil[]): ContactLu[] {
  const vus = new Set<string>();
  const sortie: ContactLu[] = [];
  for (const m of fil) {
    if (m.role !== "outil" || m.outilStatut !== "execute" || m.outilNom !== CHERCHEUR_DE_CONTACTS) continue;
    const contacts = (m.outilResultat as { contacts?: unknown } | null)?.contacts;
    if (!Array.isArray(contacts)) continue;
    for (const brut of contacts) {
      if (!brut || typeof brut !== "object") continue;
      const c = brut as Record<string, unknown>;
      const nom = typeof c.nom === "string" ? c.nom.trim() : "";
      const site = typeof c.site === "string" ? c.site.trim() : "";
      if (!nom || !site || vus.has(site.toLowerCase())) continue;
      vus.add(site.toLowerCase());

      const adresses = Array.isArray(c.adresses_email) ? (c.adresses_email as Record<string, unknown>[]) : [];
      const ouEcrire = adresses.find(
        (a) =>
          a &&
          typeof a.adresse === "string" &&
          usageDeLAdresse(a.adresse, typeof a.lue_pres_de === "string" ? a.lue_pres_de : "") !== "specialisee",
      );
      const telephones = Array.isArray(c.telephones) ? c.telephones.filter((t): t is string => typeof t === "string") : [];
      sortie.push({
        nom,
        site,
        adresse: ouEcrire ? String(ouEcrire.adresse).toLowerCase() : null,
        telephone: telephones[0] ?? null,
        horsDuLieu: c.lieu_mentionne === false || typeof c.nature === "string",
      });
    }
  }
  return sortie;
}

/** Une entreprise que le registre a rendue dans la conversation — de quoi en faire une piste. */
export interface EntrepriseLue {
  nom: string;
  siren: string;
  adresse: string;
  code_postal: string;
  ville: string;
}

/**
 * Les entreprises que la conversation a lues au registre (`entreprises_autour_de`),
 * telles que l'outil les a rendues — jamais ce que le modèle en a recopié. PUR.
 */
export function entreprisesDuRegistre(fil: readonly LigneDuFil[]): EntrepriseLue[] {
  const vues = new Set<string>();
  const sortie: EntrepriseLue[] = [];
  for (const m of fil) {
    if (m.role !== "outil" || m.outilStatut !== "execute" || m.outilNom !== ENTREPRISES_AUTOUR) continue;
    const lignes = (m.outilResultat as { entreprises?: unknown } | null)?.entreprises;
    if (!Array.isArray(lignes)) continue;
    for (const brut of lignes) {
      const e = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
      const nom = typeof e.nom === "string" ? e.nom.trim() : "";
      const siren = typeof e.siren === "string" ? e.siren.trim() : "";
      if (!nom || !siren || vues.has(siren)) continue;
      vues.add(siren);
      const champ = (c: string) => (typeof e[c] === "string" ? String(e[c]).trim() : "");
      sortie.push({ nom, siren, adresse: champ("adresse"), code_postal: champ("code_postal"), ville: champ("ville") });
    }
  }
  return sortie;
}

/** Ce qui se compare d'un nom : ni casse, ni accents, ni ponctuation. */
function cleDeNom(texte: string): string {
  return texte
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Le contact que ce nom désigne, parmi ceux qui ont été trouvés.
 *
 * Le nom exact d'abord ; sinon celui qui le contient — ou qu'il contient — s'il
 * est SEUL dans ce cas : « Gazette du Bessin » désigne « La Gazette du Bessin »,
 * « Bayeux » ne désigne personne quand deux contacts portent ce mot.
 */
export function contactDesigne<C extends ContactLu>(nom: string, contacts: readonly C[]): C | null {
  const voulu = cleDeNom(nom);
  if (!voulu) return null;
  const exact = contacts.find((c) => cleDeNom(c.nom) === voulu);
  if (exact) return exact;
  if (voulu.length < 4) return null;
  const proches = contacts.filter((c) => cleDeNom(c.nom).includes(voulu) || voulu.includes(cleDeNom(c.nom)));
  return proches.length === 1 ? proches[0] : null;
}

/**
 * L'adresse à laquelle écrire à un contact du web — celle qui a été LUE.
 *
 * ── Le défaut que cela corrige (banc du 05/10/2026) ─────────────────────────
 *
 * La recherche rend « redaction@gazette-bessin.example » ; le modèle écrit à
 * « contact@gazette-bessin.example ». La garde refuse l'envoi — l'adresse n'a été
 * lue nulle part — et le modèle conclut : « l'adresse n'est pas disponible ». Un
 * journal sur deux n'est pas contacté, pour une faute de copie, et la personne
 * lit une absence qui n'en est pas une.
 *
 * Une adresse déjà lue est rendue telle quelle. Sinon, on la retrouve :
 *   1. par le NOM du contact, s'il est donné — c'est lui que le modèle recopie
 *      le mieux ;
 *   2. par le SITE : l'adresse écrite est sur le domaine d'UN contact trouvé,
 *      qui en publie une autre — c'est celle-là qui a été lue.
 *
 * ⚠️  Jamais d'un domaine à un autre, jamais sur une messagerie grand public
 *     (« @gmail.com » ne désigne aucun site), jamais quand deux contacts
 *     partagent le domaine. Faute de certitude, l'adresse écrite est rendue : la
 *     garde de l'envoi la refusera, comme avant.
 */
export function adresseDuContact(
  o: { adresse?: string; nom?: string },
  contacts: readonly ContactLu[],
  connue: (adresse: string) => boolean,
  messageriesPubliques: ReadonlySet<string> = new Set(),
): string {
  const ecrite = (o.adresse ?? "").trim().toLowerCase();
  if (ecrite.includes("@") && connue(ecrite)) return ecrite;

  const parNom = o.nom ? contactDesigne(o.nom, contacts) : null;
  if (parNom?.adresse) return parNom.adresse;

  const domaine = ecrite.split("@")[1] ?? "";
  if (domaine && !messageriesPubliques.has(domaine)) {
    const duSite = contacts.filter((c) => c.adresse && siteDeLHote(hoteDe(c.site)) === siteDeLHote(domaine));
    if (duSite.length === 1) return duSite[0].adresse as string;
  }
  return ecrite;
}

// ═══════════════════════════════════════════════════════════════════════════
// À QUI appartient une adresse lue sur le web
// ═══════════════════════════════════════════════════════════════════════════
//
// Relevé le 14/10/2026 dans sa vraie conversation : pour la piste
// BAYEUX-BOISERIES-TEST, la recherche a rendu SOLEM, B'Verre, Isabeau Bâtiment —
// d'autres menuiseries de Bayeux, ses concurrentes —, et l'assistant a proposé
// de poser l'adresse de SOLEM sur la fiche de BAYEUX-BOISERIES-TEST. La personne a
// accepté, sans voir que l'adresse n'était pas la sienne.

/** Les formes juridiques et les petits mots : un nom d'entreprise se reconnaît sans eux. */
const MOTS_SANS_POIDS = new Set([
  "de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "et", "en", "sur", "par", "pour", "the",
  "sas", "sasu", "sarl", "eurl", "sa", "sci", "snc", "scop", "earl", "gaec", "selarl", "selas", "ets",
  "etablissements", "ste", "societe", "entreprise", "cie",
]);

/** Les mots d'un nom, DANS L'ORDRE : sans accents, sans casse, sans forme juridique ni article. PUR. */
export function motsDuNom(texte: string): string[] {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length > 0 && !MOTS_SANS_POIDS.has(m));
}

/**
 * Ce texte nomme-t-il CETTE entreprise : son nom EN ENTIER, dans l'ordre — ou
 * collé, comme dans un nom de domaine (« menuiseriesdubourg.example ») ? PUR.
 *
 * ⚠️  Pas « un mot en commun » : « Menuiserie à Bayeux » (SOLEM) partage
 *     « Bayeux » avec « BAYEUX-BOISERIES-TEST » — et c'est un concurrent.
 */
export function nommeLEntreprise(texte: string, entreprise: string): boolean {
  const nom = motsDuNom(entreprise);
  if (nom.length === 0) return false;
  const mots = motsDuNom(texte);
  return ` ${mots.join(" ")} `.includes(` ${nom.join(" ")} `) || (nom.length > 1 && mots.includes(nom.join("")));
}

/**
 * Cette adresse est-elle celle du SITE qui la publie, plutôt que celle de
 * l'entreprise dont la page parle ? PUR.
 *
 * ⚠️  Sa vraie conversation du 14/10/2026 (vers 15 h 50) : pour ISOLA PLUS, à
 *     Bayeux, la recherche a rendu contact@isolation-annuaire.example — lue sur
 *     isolation-annuaire.example/entreprise/isola-plus-000000000, la fiche
 *     d'un ANNUAIRE signée de sa propre adresse. Le chemin de la page nommait
 *     l'entreprise : le garde-fou la laissait passer, et l'assistant proposait de
 *     la poser sur la fiche.
 *
 * Le site d'un tiers : son domaine est celui de l'adresse, il ne porte pas le nom
 * de l'entreprise, et sa page parle d'elle — par son nom dans le chemin, ou par
 * un numéro de fiche (« /pros/12345678 »). Le site de l'entreprise elle-même,
 * même sous un sigle (« sigle.example/contact »), n'a ni l'un ni l'autre.
 */
export function adresseDuSiteQuiLaPublie(adresse: string, page: string, entreprise: string): boolean {
  const domaine = (adresse.split("@")[1] ?? "").trim().toLowerCase();
  if (!domaine || !page) return false;
  let url: URL;
  try {
    url = new URL(page);
  } catch {
    return false;
  }
  const hote = url.hostname.toLowerCase().replace(/^www\./, "");
  const memeDomaine = hote === domaine || hote.endsWith(`.${domaine}`) || domaine.endsWith(`.${hote}`);
  if (!memeDomaine || nommeLEntreprise(hote, entreprise)) return false;
  let chemin = url.pathname;
  try {
    chemin = decodeURIComponent(chemin);
  } catch {
    // Un chemin mal encodé se lit tel quel.
  }
  return nommeLEntreprise(chemin, entreprise) || /\d{6,}/.test(chemin);
}

/** Où une adresse a été lue sur le web : le contact (son nom, son site) et la page. */
export interface SourceDuWeb {
  nom: string;
  site: string;
  page: string;
}

/** Les endroits du web où cette adresse a été lue dans la conversation — vides si nulle part. PUR. */
export function sourcesDeLAdresse(adresseEmail: string, fil: readonly LigneDuFil[]): SourceDuWeb[] {
  const a = adresseEmail.trim().toLowerCase();
  const sources: SourceDuWeb[] = [];
  if (!a) return sources;
  for (const m of fil) {
    if (m.role !== "outil" || m.outilStatut !== "execute" || !OUTILS_DU_WEB.has(m.outilNom ?? "")) continue;
    const r = m.outilResultat as Record<string, unknown> | null;
    if (!r || typeof r !== "object") continue;
    // Une recherche rend des contacts ; une page lue est son propre contact.
    const contacts = Array.isArray(r.contacts) ? (r.contacts as unknown[]) : [r];
    for (const brut of contacts) {
      if (!brut || typeof brut !== "object") continue;
      const c = brut as Record<string, unknown>;
      const adresses = Array.isArray(c.adresses_email) ? (c.adresses_email as unknown[]) : [];
      for (const x of adresses) {
        const lue = x as Record<string, unknown> | null;
        if (String(lue?.adresse ?? "").trim().toLowerCase() !== a) continue;
        sources.push({
          nom: String(c.nom ?? c.titre ?? ""),
          site: String(c.site ?? c.adresse ?? ""),
          page: String(lue?.page ?? ""),
        });
      }
    }
  }
  return sources;
}

// ── À quelle fiche appartient une coordonnée lue ─────────────────────────────
//
// ⚠️  Le banc du 14/10/2026, sur sa demande en quatre étapes (« trouve leurs mail,
//     met les à jour sur le CRM… ») : aucun e-mail trouvé sur le web, et l'assistant
//     a « mis à jour » la piste de PAUL LEGRAND avec l'adresse postale de TERAGI —
//     lue, juste avant, sur la fiche de TERAGI. La valeur était « connue » : rien
//     ne disait qu'elle était celle d'une AUTRE fiche.

/** Les coordonnées d'une fiche dont on relève le propriétaire. */
export const CHAMPS_DE_COORDONNEES_LUES = ["email", "email_id", "phone", "mobile_no", "website", "nodeos_adresse"] as const;

/**
 * La clé d'une coordonnée : un e-mail sans la casse, un numéro par ses chiffres —
 * le fixe et le mobile se comparent entre eux —, un site sans « https://www. ». PUR.
 */
export function cleDeCoordonnee(champ: string, valeur: string): string | null {
  const v = valeur.replace(/\s+/g, " ").trim().toLowerCase();
  if (!v) return null;
  if (champ === "phone" || champ === "mobile_no") {
    const chiffres = v.replace(/\D/g, "");
    return chiffres.length >= 6 ? `tel:${chiffres}` : null;
  }
  if (champ === "email" || champ === "email_id") return `mail:${v}`;
  if (champ === "website") return `site:${v.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "")}`;
  return `${champ}:${v.replace(/[.,;]+$/, "")}`;
}

/** Chaque coordonnée lue dans les fiches rendues par les outils, et les fiches qui la portent. PUR. */
export function proprietairesDesCoordonnees(fil: readonly LigneDuFil[]): Map<string, Set<string>> {
  const proprietaires = new Map<string, Set<string>>();
  const relever = (v: unknown): void => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach(relever);
    const o = v as Record<string, unknown>;
    const nom = typeof o.name === "string" ? o.name.trim() : "";
    if (nom) {
      for (const champ of CHAMPS_DE_COORDONNEES_LUES) {
        const cle = typeof o[champ] === "string" ? cleDeCoordonnee(champ, o[champ] as string) : null;
        if (!cle) continue;
        const fiches = proprietaires.get(cle) ?? new Set<string>();
        fiches.add(nom);
        proprietaires.set(cle, fiches);
      }
    }
    for (const enfant of Object.values(o)) relever(enfant);
  };
  // Le web ne rend pas de fiches : ses contacts ont leur propre provenance (`sourcesDeLAdresse`).
  for (const m of fil) {
    if (m.role === "outil" && m.outilStatut === "execute" && !OUTILS_DU_WEB.has(m.outilNom ?? "")) relever(m.outilResultat);
  }
  return proprietaires;
}

/** Ce que le web a RENDU — sans les recherches du modèle, que l'outil répète. PUR. */
export function texteRenduParLeWeb(fil: readonly LigneDuFil[]): string {
  const DEMANDES = new Set(["recherches", "requete", "requetes", "entreprise", "lieu"]);
  return fil
    .filter((m) => m.role === "outil" && m.outilStatut === "execute" && OUTILS_DU_WEB.has(m.outilNom ?? ""))
    .map((m) => JSON.stringify(m.outilResultat ?? "", (cle, v) => (DEMANDES.has(cle) ? undefined : v)))
    .join("\n")
    .toLowerCase();
}
