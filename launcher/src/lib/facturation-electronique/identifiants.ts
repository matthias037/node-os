/**
 * Identifiants d'entreprise pour la facturation électronique.
 *
 * ── Pourquoi le SIREN devient la donnée la plus importante d'une fiche ──────
 *
 * Une facture électronique ne s'envoie pas à une adresse postale ni à un
 * e-mail : elle se ROUTE. L'annuaire de la réforme associe à chaque entreprise
 * une « adresse électronique de facturation », qui est dans l'immense majorité
 * des cas son numéro SIREN, et c'est cette adresse que la plateforme agréée
 * interroge pour savoir à quelle autre plateforme remettre la facture.
 *
 * Sans SIREN de l'acheteur, il n'y a donc pas d'envoi possible — pas même un
 * envoi dégradé. Or ERPNext n'a aucun champ SIREN : ni sur `Company`, ni sur
 * `Customer` (relevé sur test1 le 17/09/2026). Il n'y a que `tax_id`, le numéro
 * de TVA intracommunautaire, dont on peut tirer le SIREN pour une entreprise
 * française — mais un client en franchise de TVA n'en a pas.
 */

/** Identifiant de schéma Peppol des adresses de l'annuaire français. */
export const SCHEMA_ADRESSE_FR = "0225";

/** Identifiant de schéma ISO 6523 du SIREN (BT-30, BT-47). */
export const SCHEMA_SIREN = "0002";

/** Identifiant de schéma d'une adresse e-mail (acheteur particulier). */
export const SCHEMA_EMAIL = "EM";

function chiffres(valeur: string): string {
  return valeur.replace(/[\s. -]/g, "");
}

/** Clé de Luhn : celle du SIREN comme du SIRET. */
function luhn(numero: string): boolean {
  let somme = 0;
  for (let i = 0; i < numero.length; i += 1) {
    let n = Number(numero[numero.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    somme += n;
  }
  return somme % 10 === 0;
}

/**
 * Neuf chiffres ET une clé de Luhn juste.
 *
 * La clé se vérifie parce qu'une inversion de deux chiffres donne un SIREN qui
 * a toutes les apparences d'un vrai : la facture partirait vers l'adresse d'une
 * AUTRE entreprise, ou serait rejetée par l'annuaire sans que l'écran ait rien
 * signalé à la saisie.
 */
export function sirenValide(valeur: string | null | undefined): boolean {
  if (!valeur) return false;
  const n = chiffres(valeur);
  return /^\d{9}$/.test(n) && luhn(n);
}

/** Normalise « 853 322 915 » en `853322915`, ou rend `null` s'il est faux. */
export function normaliserSiren(valeur: string | null | undefined): string | null {
  if (!valeur) return null;
  const n = chiffres(valeur);
  return sirenValide(n) ? n : null;
}

/**
 * Le SIREN porté par un numéro de TVA FRANÇAIS : `FR` + 2 caractères de clé +
 * les 9 chiffres du SIREN. Un numéro d'un autre pays ne dit rien du SIREN.
 */
export function sirenDepuisTva(tva: string | null | undefined): string | null {
  if (!tva) return null;
  const n = tva.replace(/[\s. -]/g, "").toUpperCase();
  const m = /^FR[0-9A-Z]{2}(\d{9})$/.exec(n);
  return m ? normaliserSiren(m[1]) : null;
}

/** Les neuf premiers chiffres d'un SIRET, s'il est bien formé. */
export function sirenDepuisSiret(siret: string | null | undefined): string | null {
  if (!siret) return null;
  const n = chiffres(siret);
  return /^\d{14}$/.test(n) ? normaliserSiren(n.slice(0, 9)) : null;
}

/**
 * Le premier SIREN exploitable parmi ce qu'une fiche peut porter.
 *
 * L'ordre compte : un SIREN saisi comme tel prime sur celui qu'on déduit, et un
 * SIRET sur un numéro de TVA — le SIRET est une donnée d'immatriculation, le
 * numéro de TVA peut être celui d'un groupe.
 */
export function premierSiren(sources: {
  siren?: string | null;
  siret?: string | null;
  tvaIntracom?: string | null;
}): string | null {
  return (
    normaliserSiren(sources.siren) ??
    sirenDepuisSiret(sources.siret) ??
    sirenDepuisTva(sources.tvaIntracom)
  );
}

/**
 * Adresse électronique de facturation au format de l'annuaire :
 * `SIREN`, ou `SIREN_SUFFIXE` quand l'acheteur en a communiqué une.
 *
 * ⚠️  Le suffixe obéit aux règles de la DGFiP ET à celles de Peppol ; on retient
 *     les plus strictes (documentation SUPER PDP, « Annuaire ») : chiffres,
 *     lettres sans accent et `_`, cent caractères au plus.
 */
export function adresseFacturation(
  siren: string,
  suffixe?: string | null,
): string {
  const propre = (suffixe ?? "").trim();
  if (!propre) return siren;
  if (!/^[0-9A-Za-z_]{1,100}$/.test(propre)) {
    throw new Error(
      "Le suffixe d'une adresse de facturation n'admet que des chiffres, des lettres sans accent et le caractère _.",
    );
  }
  return `${siren}_${propre}`;
}

export interface ControleSiren {
  /** La valeur à enregistrer : neuf chiffres, ou vide. */
  normalise: string;
  erreur: string | null;
}

/**
 * Contrôle d'un SIREN SAISI, pour un formulaire comme pour une route.
 *
 * Vide n'est pas une erreur : un client particulier, ou étranger, n'a pas de
 * SIREN, et refuser le vide empêcherait de corriger le reste de la fiche. C'est
 * `controlerFacture` qui l'exigera, au moment où il devient nécessaire.
 *
 * `tvaIntracom` : quand la fiche porte aussi un numéro de TVA FRANÇAIS, les
 * deux doivent désigner la même entreprise — le SIREN est DANS le numéro de
 * TVA. Un écart est presque toujours une fiche recopiée d'un autre client.
 */
export function controlerSiren(
  valeur: string | null | undefined,
  tvaIntracom?: string | null,
): ControleSiren {
  const brut = (valeur ?? "").trim();
  if (!brut) return { normalise: "", erreur: null };
  const n = chiffres(brut);
  if (/^\d{14}$/.test(n)) {
    return {
      normalise: brut,
      erreur: "C'est un SIRET (14 chiffres). Le SIREN, ce sont ses 9 premiers chiffres.",
    };
  }
  if (!/^\d{9}$/.test(n)) {
    return { normalise: brut, erreur: "Un SIREN compte exactement 9 chiffres." };
  }
  if (!luhn(n)) {
    return {
      normalise: brut,
      erreur: "Ce SIREN n'existe pas : sa clé de contrôle est fausse. Vérifiez qu'aucun chiffre n'a été inversé.",
    };
  }
  const attendu = sirenDepuisTva(tvaIntracom);
  if (attendu && attendu !== n) {
    return {
      normalise: n,
      erreur: `Ce SIREN ne correspond pas au numéro de TVA de la fiche, qui désigne le ${attendu}.`,
    };
  }
  return { normalise: n, erreur: null };
}
