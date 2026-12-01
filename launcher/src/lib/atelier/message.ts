/**
 * Ce qui rend un message impossible à envoyer — ou à proposer — tel qu'il est écrit.
 *
 * ── Ce que le banc d'essai a montré (01/10/2026) ───────────────────────────
 *
 * Trois défauts, tous vus avec le vrai modèle, tous graves pour qui reçoit :
 *
 *   1. UN TEXTE À TROUS. Un brouillon signé « [Votre prénom et nom] », avec
 *      « [préciser le secteur si connu] » au milieu d'une phrase.
 *
 *   2. UNE ADRESSE INVENTÉE. La piste n'avait pas d'e-mail : le modèle a écrit
 *      « paul.legrand@sas-paul-legrand.example », vraisemblable et fausse.
 *
 *   3. UN SEUL MESSAGE POUR TROIS CLIENTS. À « relance chacun des clients en
 *      retard », un e-mail adressé aux trois à la fois, listant les trois
 *      factures : chacun aurait lu les impayés et l'adresse des deux autres.
 *
 * La consigne interdit les trois ; elle ne suffit pas. Le contrôle est fait
 * AVANT toute carte d'accord : le défaut est rendu au modèle, qui corrige, et
 * la personne ne voit jamais un message qu'elle n'aurait pu que refuser.
 *
 * PUR : il ne juge que ce qui est écrit, et ce qu'on lui dit être connu.
 */

import { chiffresAvances, montantsCites, nombresInconnus } from "@/lib/atelier/fil";

/** « [Votre nom] », « [date] » — mais pas un lien « [texte](adresse) ». */
const TROU = /\[[^\]\n]{2,80}\](?!\()/;

const ADRESSE = /[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+/g;

/**
 * Les messageries grand public : deux adresses `@gmail.com` ne sont pas deux
 * collègues d'une même société.
 */
export const MESSAGERIES_PUBLIQUES = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.fr", "live.com",
  "yahoo.fr", "yahoo.com", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "laposte.net", "bbox.fr", "neuf.fr",
  "icloud.com", "me.com", "gmx.fr", "gmx.com", "protonmail.com", "proton.me", "aol.com", "numericable.fr",
]);

/** Les adresses d'un champ de destinataires, en minuscules. */
export function adressesDe(valeur: unknown): string[] {
  return [...new Set((String(valeur ?? "").match(ADRESSE) ?? []).map((a) => a.toLowerCase().replace(/[.)]+$/, "")))];
}

export interface OptionsDeControle {
  /** Un envoi exige une adresse ; un brouillon peut partir sans. */
  destinataireExige: boolean;
  /**
   * Dit si une valeur a été LUE quelque part — dans la demande de la personne
   * ou dans le résultat d'un outil. Absent : pas de contrôle (les tests purs).
   */
  connu?: (valeur: string) => boolean;
  /** L'adresse n'est connue QUE par une page du web : on écrit à un inconnu. */
  duWeb?: (adresse: string) => boolean;
  /** Parmi elles : celle d'un service — abonnements, publicité, délégué aux données. */
  reservee?: (adresse: string) => boolean;
  /**
   * Dit si un NOMBRE a été lu — dans la demande ou dans le résultat d'un outil.
   * Absent : pas de contrôle des montants.
   */
  nombreConnu?: (valeur: number) => boolean;
  /**
   * Ce que la personne a dit vouloir présenter — ou `null` si elle ne l'a pas
   * dit. Constaté par le code (`fil.ts`, `presentationDonnee`), jamais par le modèle.
   */
  presentation?: () => string | null;
  /**
   * Un échange avec ce contact est-il CONNU — un message ou une note lus, ou la
   * personne qui en parle ? Absent : pas de contrôle (les tests purs).
   */
  echangeConnu?: () => boolean;
}

/**
 * Le message prétend RÉPONDRE à quelque chose : une demande, un intérêt, un
 * échange, une promesse.
 *
 * ⚠️  Relevé dans une vraie demande du 01/10/2026 — « pour les dix plus
 *     anciennes pistes, prépare le premier contact » : les huit messages
 *     commençaient par « Nous avons relevé votre intérêt pour nos solutions »,
 *     « Nous avons noté votre demande ». Personne n'avait rien demandé. Envoyé
 *     à un prospect, ce mensonge se voit à la première ligne.
 */
const PRETEND_UN_ECHANGE = new RegExp(
  "(?<![\\p{L}])(?:" +
    [
      "(?:pour faire |comme )?suite à (?:notre|votre|nos|vos) (?:échanges?|conversation|appel|entretien|rencontre|demande|message|mail|e-mail|courriel|visite|rendez-vous)",
      "en réponse à (?:votre|vos) (?:demande|message|mail|e-mail|courriel|question)",
      "comme (?:convenu|promis|évoqué|discuté|vous (?:me |nous )?l['’]avez demandé)",
      "(?:merci|je vous remercie|nous vous remercions) (?:pour|de) (?:votre|vos) (?:intérêt|demande|message|appel|retour|sollicitation)",
      "(?:noté|relevé|reçu|pris note de|pris connaissance de) (?:votre|vos) (?:intérêt|demande|message|besoin|projet|sollicitation)",
      "vous (?:avez|aviez) (?:manifesté|exprimé|montré|marqué|témoigné)",
      "vous nous avez (?:contactés?|écrit|sollicités?|demandé)",
      "votre intérêt pour (?:nos|notre)",
    ].join("|") +
    ")(?![\\p{L}])",
  "iu",
);

/** La phrase du message qui prétend un échange, ou `null`. */
export function pretendUnEchange(texte: string): string | null {
  return PRETEND_UN_ECHANGE.exec(texte)?.[0] ?? null;
}

/** Ce qui manque quand on écrit à un inconnu sans savoir quoi lui présenter. */
export const SANS_PRESENTATION =
  "Tu écris à quelqu'un qui ne connaît pas l'entreprise, et la personne n'a PAS dit ce qu'elle veut " +
  "lui présenter. N'envoie rien et n'invente pas d'argumentaire : montre-lui les contacts trouvés " +
  "(nom, adresse, page), puis pose-lui UNE question — ce qu'elle veut présenter, en deux phrases.";

/**
 * Le contrôle d'un message, tel que la boucle le lit : « quoi présenter » manque,
 * et seule la personne peut le dire — le refus est DÉFINITIF pour ce passage.
 *
 * Relevé le 14/10/2026 : trois envois refusés d'affilée pour cette raison, trois
 * tours facturés, avant que le modèle ne pose enfin la question.
 */
export function controleDuMessage(defaut: string | null): string | { motif: string; definitif: true } | null {
  return defaut === SANS_PRESENTATION ? { motif: defaut, definitif: true } : defaut;
}

export function defautDuMessage(p: Record<string, unknown>, options: OptionsDeControle): string | null {
  const objet = String(p.objet ?? "");
  const message = String(p.message ?? "");

  if (!message.trim()) return "Le message est vide : rédige-le en entier avant de le proposer.";

  const trou = TROU.exec(`${objet}\n${message}`);
  if (trou) {
    return (
      `Le message contient un texte à trous (« ${trou[0]} »). Réécris-le SANS crochets : signe du nom de ` +
      "la personne pour qui tu travailles, et retire ou reformule ce que tu ne sais pas."
    );
  }

  const adresses = adressesDe(p.destinataires);
  if (options.destinataireExige && adresses.length === 0) {
    return (
      "Aucune adresse de destinataire. Cherche-la sur la fiche du contact ; si elle n'existe pas, " +
      "prépare un brouillon avec « preparer_message » en laissant le destinataire vide, et dis à la " +
      "personne que l'adresse manque."
    );
  }

  // ── Une adresse ne s'invente pas ────────────────────────────────────────
  const inconnue = options.connu ? adresses.find((a) => !options.connu?.(a)) : undefined;
  if (inconnue) {
    return (
      `L'adresse « ${inconnue} » n'apparaît ni dans la demande, ni dans aucune fiche que tu as lue : tu ` +
      "ne peux pas l'inventer. Cherche-la sur la fiche du contact ; si elle n'y est pas, laisse le " +
      "destinataire vide et dis à la personne que l'adresse manque."
    );
  }

  // ── Rien, dans le texte, que personne n'a lu ────────────────────────────
  //
  // ⚠️  Le banc d'essai (02/10/2026) : le modèle signait d'une adresse de son
  //     cru — « contact@atelier-durand.fr » — que l'entreprise n'a jamais eue.
  //     Le destinataire y aurait répondu, dans le vide. Une adresse écrite dans
  //     un message est une donnée comme une autre : elle se lit, ou elle n'y
  //     figure pas.
  const dansLeTexte = options.connu ? adressesDe(`${objet}\n${message}`).find((a) => !options.connu?.(a)) : undefined;
  if (dansLeTexte) {
    return (
      `Le message cite l'adresse « ${dansLeTexte} », que tu n'as lue nulle part : retire-la. La signature ` +
      "est le prénom et le nom de la personne, puis le nom de l'entreprise — rien d'autre."
    );
  }

  // ── Un montant se lit, il ne se calcule pas ─────────────────────────────
  //
  // Une relance qui réclame la somme de trois factures, additionnée de tête,
  // réclame une fois sur dix un montant faux. Le montant d'un message est donc
  // celui qu'un outil a rendu, ou que la personne a écrit — sinon il n'y est pas.
  if (options.nombreConnu) {
    const [montant] = nombresInconnus(montantsCites(`${objet}\n${message}`), options.nombreConnu);
    if (montant) {
      return (
        `Le message cite le montant « ${montant} », qui ne vient ni de la demande ni d'aucune donnée lue : un ` +
        "montant ne se calcule pas et ne s'arrondit pas. Cite celui que l'outil a rendu, tel quel — pour un total, " +
        "demande-le à « totaliser_documents » — ou retire-le."
      );
    }
  }

  // ── Un échange ne s'invente pas plus qu'une adresse ─────────────────────
  if (options.echangeConnu && !options.echangeConnu()) {
    const pretendu = pretendUnEchange(`${objet}\n${message}`);
    if (pretendu) {
      return (
        `Le message prétend répondre à un échange (« ${pretendu} ») que rien ne montre : d'après ce que tu as ` +
        "lu, ce contact n'a ni écrit, ni demandé, ni marqué d'intérêt. Pour un premier contact, présente " +
        "l'entreprise et ce qu'elle propose, sans prétendre répondre à une demande, puis propose la suite."
      );
    }
  }

  // ── Pas au service des abonnements ──────────────────────────────────────
  //
  // ⚠️  Sur le vrai web (04/10/2026), les seules adresses de deux sites étaient
  //     celle du délégué aux données et celle des abonnements. Y envoyer une
  //     présentation commerciale, c'est écrire à quelqu'un dont ce n'est pas le
  //     métier — et, pour la première, au seul endroit où l'on ne démarche pas.
  const reservee = options.reservee ? adresses.find((a) => options.reservee?.(a)) : undefined;
  if (reservee) {
    return (
      `« ${reservee} » est l'adresse d'un SERVICE (abonnements, publicité, annonces, données personnelles), pas ` +
      "celle où ce contact reçoit une présentation : ne lui écris pas à cette adresse. S'il en publie une autre, " +
      "sers-toi d'elle ; sinon, dis à la personne que ce contact n'a pas d'adresse où écrire, avec son site ou son téléphone."
    );
  }

  // ── Écrire à un inconnu : ce que la personne veut lui dire ──────────────
  //
  // ⚠️  À « présente-leur le logiciel », le modèle a écrit à deux journaux que
  //     le produit « gère leurs abonnés et leurs revenus publicitaires » —
  //     inventé de bout en bout. Devant une adresse relevée sur le web, le
  //     message n'est donc proposé que si la personne a DIT ce qu'elle veut
  //     présenter. Sinon, il lui pose la question : c'est exactement le moment
  //     où il doit demander.
  if (options.duWeb && options.presentation && adresses.some((a) => options.duWeb?.(a))) {
    if (!options.presentation()) {
      return SANS_PRESENTATION;
    }
    // ── …et aucun chiffre qu'elle n'a pas donné ───────────────────────────
    //
    // « Déjà 1 200 artisans », « 30 % de temps gagné » : c'est ce qu'un modèle
    // écrit pour convaincre, et c'est ce qui engage l'entreprise auprès d'un
    // inconnu. Un chiffre avancé est celui qu'elle a écrit, ou il n'y est pas.
    if (options.nombreConnu) {
      const [chiffre] = nombresInconnus(chiffresAvances(`${objet}\n${message}`), options.nombreConnu);
      if (chiffre) {
        return (
          `Le message avance « ${chiffre} », que la personne n'a pas donné : retire ce chiffre. Une présentation ` +
          "ne porte que ce qu'elle a dit de son entreprise — ni pourcentage, ni nombre de clients, ni années d'expérience de ton cru."
        );
      }
    }
  }

  // ── Un message, une société ─────────────────────────────────────────────
  //
  // Plusieurs adresses ne sont admises que si elles sont manifestement d'une
  // même société : même domaine, et pas celui d'une messagerie grand public.
  if (adresses.length > 1) {
    const domaines = new Set(adresses.map((a) => a.split("@")[1]));
    const memeSociete = domaines.size === 1 && !MESSAGERIES_PUBLIQUES.has([...domaines][0]);
    if (!memeSociete) {
      return (
        `Ce message partirait à ${adresses.length} destinataires de sociétés différentes : chacun verrait ` +
        "l'adresse des autres, et ce qui les concerne. Envoie UN message par destinataire, avec ce qui " +
        "le concerne lui seul — tous dans le même tour."
      );
    }
  }
  return null;
}
