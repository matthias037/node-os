import type { ContactDuDossier } from "@/lib/marches/dossier";

/**
 * Le contact qu'un acheteur publie dans son avis, mis en forme pour le CARNET
 * (le `Contact` de Frappe) — quand la personne connectée le demande.
 *
 * ── Ce qu'un avis appelle « contact » ───────────────────────────────────────
 *
 * Relevé sur 300 avis réels le 12/10/2026 : tous donnent au moins une adresse
 * ou un téléphone, mais le « nom » est une personne dans un cas sur deux
 * seulement. Un tiers sont des SERVICES (« Service de la commande publique »),
 * certains une FONCTION (« Monsieur le Maire »), six une adresse e-mail
 * recopiée dans la case du nom, et 71 avis européens n'en écrivent aucun.
 *
 * ── Ce que Frappe refuse (mesuré sur un vrai site) ──────────────────────────
 *
 * Un `Contact` est refusé EN ENTIER, sans rien créer, si :
 *   • son téléphone fait plus de 20 caractères ou porte autre chose que des
 *     chiffres et `+ - . ( )` — « 02 31 … / 06 … », « poste 14 » ;
 *   • son adresse n'a pas la forme d'une adresse ;
 *   • un de ses champs de texte dépasse 140 caractères.
 * Tout est donc mis aux bornes ICI : ce qui ne passe pas est laissé de côté,
 * le reste s'écrit.
 *
 * ⚠️  Rien n'est écrit sans un geste de la personne : c'est ELLE qui ajoute ce
 *     contact à SON carnet. Nous n'en gardons rien.
 *
 * ⚠️  PUR.
 */

const CIVILITE = /^(?:m\.|mr\.?|mme\.?|mlle\.?|me\.?|monsieur|madame|mademoiselle|ma[iî]tre)\s+/i;
// Ce qui désigne un bureau, un organisme ou une fonction — pas quelqu'un.
//
// ⚠️  Des MOTS ENTIERS, pas des morceaux de mot : « ville » dans « Villeneuve » ou « marche » dans « Marchetti » sont
//     des noms de famille. (Trouvé par l'essai sur un vrai Frappe : un nom inventé contenant « marches » restait entier.)
//     Reste le nom de famille qui EST un de ces mots (« Camille Bureau ») : il n'est pas découpé, par prudence.
const MOTS_D_ORGANISME = [
  "services?", "directions?", "mairie", "communes?", "communaut[ée]s?", "cellule", "p[ôo]le", "march[ée]s?", "achats?", "commande", "secr[ée]tariat",
  "d[ée]partement", "r[ée]gion", "bureau", "ville", "syndicat", "centre", "h[ôo]pital", "hospitali(?:er|ère)s?", "office", "soci[ée]t[ée]", "agence",
  "[ée]tablissement", "association", "coll[èe]ge", "lyc[ée]e", "universit[ée]", "pr[ée]fecture", "minist[èe]re", "accueil", "standard", "juridiques?",
  "techniques?", "administrati(?:on|fs?|ves?)", "comptabilit[ée]", "finances?", "sarl", "sas", "sa", "scop", "epic", "ccas", "sdis", "sivom", "chu",
];
const LETTRE = "A-Za-zÀ-ÖØ-öø-ÿ";
const PAS_QUELQU_UN = new RegExp(`(?<![${LETTRE}])(?:${MOTS_D_ORGANISME.join("|")})(?![${LETTRE}])`, "i");
const EN_CAPITALES = /^[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ'’-]+$/;

const propre = (v: string): string => v.replace(/\s+/g, " ").trim();
const borne = (v: string, max = 140): string => (v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v);

/**
 * Ce « nom » désigne-t-il une personne ? Deux à quatre mots, sans chiffre, qui
 * ne nomment ni un service ni une fonction (« Monsieur le Maire »).
 *
 * ⚠️  C'est une heuristique, et elle penche du côté prudent : dans le doute, ce
 *     n'est pas une personne — le nom reste alors entier, sans être découpé en
 *     prénom et nom.
 */
export function ressembleAUnePersonne(nom: string): boolean {
  const sansCivilite = propre(nom).replace(CIVILITE, "");
  if (!sansCivilite || PAS_QUELQU_UN.test(sansCivilite)) return false;
  // « le Maire », « la Présidente », « l'adjoint » : une fonction. L'article est un MOT : « Laurent », « Léa » et « Leroy » n'en sont pas.
  if (/^(?:le|la|les)\s|^l['’]/i.test(sansCivilite)) return false;
  const mots = sansCivilite.split(" ");
  // Des lettres seulement : un chiffre (« SDIS 14 ») ou une arobase écartent le mot.
  return mots.length >= 2 && mots.length <= 4 && mots.every((m) => /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’.-]*$/.test(m));
}

/**
 * « DUPONT Camille », « Camille DUPONT », « Mme Camille Dupont » → prénom et
 * nom. L'administration écrit souvent le NOM en capitales, avant ou après le
 * prénom : c'est lui qu'on reconnaît. Sans capitales pour trancher, le premier
 * mot est le prénom — la convention du carnet (`prenomNom`, `config/crm.ts`).
 */
function prenomEtNom(nom: string): { first_name: string; last_name?: string } {
  const mots = propre(nom).replace(CIVILITE, "").split(" ");
  const capitales = mots.filter((m) => EN_CAPITALES.test(m));
  if (capitales.length > 0 && capitales.length < mots.length) {
    return { first_name: mots.filter((m) => !EN_CAPITALES.test(m)).join(" "), last_name: capitales.join(" ") };
  }
  const [prenom, ...reste] = mots;
  return reste.length > 0 ? { first_name: prenom, last_name: reste.join(" ") } : { first_name: prenom };
}

// La forme qu'exige Frappe (`validate_email_address`) : pas d'espace, pas de point final, un domaine à point.
const ADRESSE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;

/** La première adresse bien formée d'un champ qui en porte parfois deux (« a@x.fr ; b@x.fr »). Vide sinon. */
export function adresseAcceptable(brut: string): string {
  return brut.split(/[\s;,/<>]+/).map((m) => m.replace(/^mailto:/i, "")).find((m) => ADRESSE.test(m)) ?? "";
}

/**
 * Le premier numéro d'un champ de téléphone, dans la forme que Frappe accepte :
 * vingt caractères au plus, des chiffres et `+ - . ( )`. « 02 31 00 00 00 /
 * 06 00 00 00 00 » rend le premier ; « voir le règlement » ne rend rien.
 */
export function telephoneAcceptable(brut: string): string {
  const trouve = /\+?\(?\d[\d .()-]{6,}\d/.exec(brut)?.[0] ?? "";
  const numero = trouve.length > 20 ? premierNumero(trouve) : trouve;
  return numero.replace(/\D/g, "").length >= 8 && numero.length <= 20 ? numero.trim() : "";
}

/**
 * D'une suite trop longue pour être UN numéro — le plus souvent deux numéros
 * accolés —, le premier : ses dix chiffres s'il commence par 0. À défaut,
 * coupé à un séparateur — jamais au milieu d'un groupe de chiffres. (Un second
 * numéro écrit « +33… » n'arrive pas jusqu'ici : le « + » arrête la suite.)
 */
function premierNumero(suite: string): string {
  if (suite.startsWith("0")) {
    let chiffres = 0;
    for (let i = 0; i < suite.length; i += 1) {
      if (/\d/.test(suite[i])) chiffres += 1;
      if (chiffres === 10) return suite.slice(0, i + 1);
    }
  }
  return suite.slice(0, 21).replace(/[ .()-]+\d*$/, "");
}

/**
 * Le document `Contact` à créer dans le carnet, ou `null` quand l'avis ne donne
 * ni adresse ni téléphone utilisables : une fiche qui ne permet de joindre
 * personne n'a rien à faire dans un carnet d'adresses.
 */
export function contactDuCarnet(contact: ContactDuDossier, acheteur: string): Record<string, unknown> | null {
  const courriel = adresseAcceptable(contact.courriel);
  const telephone = telephoneAcceptable(contact.telephone);
  if (!courriel && !telephone) return null;

  const nom = propre(contact.nom);
  const organisme = borne(propre(acheteur));
  // Une adresse recopiée dans la case du nom n'est pas un nom.
  const nomme = nom && !nom.includes("@") ? nom : "";
  const identite = ressembleAUnePersonne(nomme)
    ? prenomEtNom(nomme)
    : // Un service, une fonction, ou rien : la fiche porte ce libellé entier — et dit d'où elle vient quand l'avis ne nomme personne.
      { first_name: borne(nomme || "Contact marchés publics") };

  return {
    first_name: borne(identite.first_name),
    ...(identite.last_name ? { last_name: borne(identite.last_name) } : {}),
    ...(organisme ? { company_name: organisme } : {}),
    ...(propre(contact.fonction) ? { designation: borne(propre(contact.fonction)) } : {}),
    // L'adresse et le téléphone ne sont pas des champs simples chez Frappe : ils vivent dans deux tables (`config/crm.ts`).
    ...(courriel ? { email_ids: [{ email_id: courriel, is_primary: 1 }] } : {}),
    ...(telephone ? { phone_nos: [{ phone: telephone, is_primary_mobile_no: 1 }] } : {}),
  };
}

/**
 * Le texte d'un avis, sans le nom de la personne que l'acheteur y désigne comme
 * contact — pour ce qui part à un modèle.
 *
 * Les rubriques de contact sont déjà écartées (`texte-annonce.ts`), et le
 * bouclier du point de sortie masque adresses et téléphones. Restait le nom
 * redit en toutes lettres dans une phrase libre (« renseignements auprès de
 * Mme … » : 3 avis sur 300). On ne retire qu'un nom de PERSONNE : retirer
 * « Commune de … » viderait l'avis de son acheteur.
 */
export function sansLeContact(texte: string, contact: Pick<ContactDuDossier, "nom"> | null): string {
  const nom = propre(contact?.nom ?? "");
  if (!ressembleAUnePersonne(nom)) return texte;
  const formes = [...new Set([nom, nom.replace(CIVILITE, "")])].filter((f) => f.length >= 5);
  let sans = texte;
  for (const forme of formes) sans = sans.replace(new RegExp(forme.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"), "gi"), "le contact de l'acheteur");
  return sans;
}
