import "server-only";

import {
  COLONNES_PREUVE,
  type ChampRapport,
  type ColonneRapport,
  type ModeleSession,
} from "@/config/sessions";
import { montantsCites } from "@/lib/atelier/fil";
import { adressesDe } from "@/lib/atelier/message";
import { sansFormules } from "@/lib/mail/formules";
import { nombreDit } from "@/lib/sessions/nombres";
import type { SegmentTranscrit } from "@/lib/sessions/mistral-audio";

/**
 * Ce que le modèle a rendu, ramené à ce que l'écran peut montrer — et à ce que
 * la séance a réellement dit.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE EST SÉPARÉ DE L'APPEL AU MODÈLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Tout ce qui est ici est PUR : une réponse, une transcription, un rapport. Rien
 * n'appelle un fournisseur. C'est ce qui permet de tester chaque contrôle sans
 * dépenser un jeton (`tests/sessions-rapport.test.mts`) — et ces contrôles sont
 * la seule chose qui sépare un compte-rendu d'un texte plausible :
 *
 *   • une CITATION est cherchée dans le tour de parole où elle a été dite ;
 *   • une COORDONNÉE est cherchée mot pour mot dans la transcription ;
 *   • un MONTANT écrit dans le compte-rendu doit avoir été prononcé ;
 *   • un BROUILLON de message ne porte ni trou, ni adresse, ni montant de son cru.
 *
 * Ce que le contrôle ne retrouve pas n'est jamais « corrigé » : il est effacé,
 * ou signalé à la personne, qui réécoute.
 */

/**
 * Colonnes réellement demandées au modèle pour un bloc : celles du registre,
 * plus la preuve — les mots et leur auteur, ou un simple repère.
 */
export function colonnesDuBloc(champ: ChampRapport): ColonneRapport[] {
  const preuve =
    champ.preuve === "repere" ? COLONNES_PREUVE.filter((c) => c.cle === "citation") : COLONNES_PREUVE;
  return [...(champ.colonnes ?? []), ...preuve];
}

/** Numéro français, national ou international — la même forme que le bouclier. */
const FORME_TELEPHONE = /^(?:(?:\+|00)33[\s.-]?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4}$/;
/** Adresse électronique, forme minimale. */
const FORME_COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** « [Votre nom] », « [date à préciser] » — mais pas un lien « [texte](adresse) ». */
const TROU = /\[[^\]\n]{2,80}\](?!\()/;

/** Un marqueur du bouclier qui n'a pas été restitué : la valeur réelle est perdue. */
const MARQUEUR = /__PII_/;

const BROUILLON_MAX = 1_600;
const OBJET_MAX = 140;

/**
 * Forme comparable d'un texte : minuscules, ponctuation et espaces réduits.
 *
 * Les accents sont CONSERVÉS — « marché » et « marche » sont deux mots, et les
 * confondre ferait valider une citation qui n'a pas été dite.
 */
export function aplatir(texte: string): string {
  return texte
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** « Tâche » et « tache » : pour reconnaître une valeur fermée, pas pour comparer des propos. */
function sansAccents(texte: string): string {
  return texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// ═══════════════════════════════════════════════════════════════════════════
// Les tours de parole
// ═══════════════════════════════════════════════════════════════════════════

/** Un tour de parole, sous la forme où une citation s'y cherche. */
export interface Tour {
  /** Celui qui parle, tel que le dialogue le nomme. */
  qui: string | null;
  /** Le texte du tour, aplati. */
  plat: string;
  /** L'instant de chaque segment du tour, à sa position dans `plat`. */
  reperes: { position: number; debutMs: number }[];
}

/**
 * Les tours de parole de la séance.
 *
 * ── Construits depuis les SEGMENTS, plus depuis le texte ────────────────────
 *
 * Ils étaient relus dans le dialogue déjà mis en forme (« Nom : texte »), puis
 * rapprochés des segments par leurs vingt-quatre premiers caractères : une
 * citation portait donc l'instant du DÉBUT du tour. Sur un exposé de cinq
 * minutes, « écouter ce passage » ramenait cinq minutes trop tôt.
 *
 * Chaque tour garde désormais ses segments, à leur position dans le texte : une
 * citation retrouvée au milieu d'un tour est datée au segment qui la porte.
 *
 * ⚠️  Le regroupement est celui de `dialogueLisible` — les segments consécutifs
 *     d'un même locuteur font UN tour. S'ils divergeaient, une citation serait
 *     cherchée dans un découpage que le modèle n'a pas lu.
 */
export function toursDeParole(
  segments: readonly SegmentTranscrit[],
  repli: string,
  noms: Record<string, string> = {},
): Tour[] {
  if (segments.length === 0) {
    // Sans segments, il reste le texte : un tour par ligne, sans instant.
    return repli
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((ligne) => {
        const sep = ligne.indexOf(" : ");
        return {
          qui: sep > 0 ? ligne.slice(0, sep).trim() : null,
          plat: aplatir(sep > 0 ? ligne.slice(sep + 3) : ligne),
          reperes: [],
        };
      });
  }

  const tours: Tour[] = [];
  let courant: Tour | null = null;
  let locuteur: string | null | undefined;

  for (const s of segments) {
    if (!courant || s.locuteur !== locuteur) {
      locuteur = s.locuteur;
      courant = { qui: s.locuteur ? noms[s.locuteur] || s.locuteur : "Intervenant", plat: "", reperes: [] };
      tours.push(courant);
    }
    const plat = aplatir(s.texte);
    if (!plat) continue;
    const position = courant.plat ? courant.plat.length + 1 : 0;
    courant.reperes.push({ position, debutMs: s.debutMs });
    courant.plat = courant.plat ? `${courant.plat} ${plat}` : plat;
  }
  return tours.filter((t) => t.plat !== "");
}

/** Où ces mots ont été dits : le tour, et l'instant du segment qui les porte. */
function retrouver(tours: readonly Tour[], plate: string): { tour: Tour; debutMs: number | null } | null {
  for (const tour of tours) {
    const position = tour.plat.indexOf(plate);
    if (position === -1) continue;
    let debutMs: number | null = null;
    for (const r of tour.reperes) {
      if (r.position > position) break;
      debutMs = r.debutMs;
    }
    return { tour, debutMs };
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// Les valeurs fermées
// ═══════════════════════════════════════════════════════════════════════════

/**
 * La valeur d'une colonne à choix fermés, ramenée à ce que le registre permet.
 *
 * Une gravité « moyenne » n'existe pas au référentiel : la montrer à côté de
 * « critique » laisserait croire qu'elle en est. Sans défaut déclaré, elle est
 * donc RÉTROGRADÉE en « non cotée ». Avec un défaut — le type d'une action —,
 * c'est lui qui la remplace : une action mal rangée reste une action.
 */
function valeurFermee(col: ColonneRapport, v: string): string {
  const cle = sansAccents(v);
  const permise = (col.valeurs ?? []).find((p) => sansAccents(p) === cle);
  if (permise) return permise;
  const synonyme = cle ? SYNONYMES[col.cle]?.[cle] : undefined;
  if (synonyme && col.valeurs?.includes(synonyme)) return synonyme;
  if (col.defaut !== undefined) return col.defaut;
  return v ? "non cotée" : "";
}

/**
 * Ce qu'un modèle écrit à la place du mot demandé.
 *
 * La consigne donne quatre mots ; un modèle en rend parfois un cinquième, qui
 * veut dire la même chose. Le ranger au planning par défaut ferait perdre
 * exactement ce que le type apporte.
 */
const SYNONYMES: Record<string, Record<string, string>> = {
  type: {
    email: "message",
    "e-mail": "message",
    mail: "message",
    courriel: "message",
    courrier: "message",
    appel: "relance",
    rappel: "relance",
    "rendez-vous": "relance",
    rdv: "relance",
    chiffrage: "devis",
    "tache interne": "tache",
    interne: "tache",
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// Ce qui a été DIT
// ═══════════════════════════════════════════════════════════════════════════

/** Ce que la séance permet de vérifier — construit une fois par analyse. */
interface Seance {
  /** Le dialogue, tel qu'il a été envoyé au modèle. */
  dialogue: string;
  /** Le même, en minuscules : pour chercher une adresse. */
  minuscules: string;
  /** Le même, aplati : pour chercher une coordonnée mot pour mot. */
  plat: string;
  tours: Tour[];
}

// « 20 % », « 12,5 pour cent ».
const POURCENTAGE = /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)[\s  ]?(?:%|pour cent(?![\p{L}]))/giu;

/**
 * Les montants et pourcentages qu'un texte écrit, et que la séance n'a pas dits.
 *
 * ── Pourquoi seulement ceux-là ──────────────────────────────────────────────
 *
 * Un compte-rendu qui annonce « un budget de 18 000 € » quand il a été dit
 * « huit mille » engage quelqu'un sur un chiffre faux, et rien d'autre dans la
 * page ne le trahit. Les montants et les taux sont les nombres qui engagent ; les
 * autres (« trois personnes », « deux semaines ») sont trop courants pour qu'une
 * recherche dise quoi que ce soit — « 3 » est dans toute transcription.
 */
export function montantsNonDits(textes: readonly string[], dialogue: string): string[] {
  const vus = new Set<string>();
  const sortie: string[] = [];
  const noter = (ecrit: string, valeur: number) => {
    if (vus.has(ecrit) || nombreDit(dialogue, valeur)) return;
    vus.add(ecrit);
    sortie.push(ecrit);
  };
  for (const texte of textes) {
    for (const m of montantsCites(texte)) noter(m.ecrit, m.valeur);
    for (const m of texte.matchAll(POURCENTAGE)) {
      noter(m[0].replace(/\s+/g, " ").trim(), Number(m[1].replace(",", ".")));
    }
  }
  return sortie;
}

/**
 * Le texte d'un message proposé par le modèle — ou rien, s'il porte quoi que ce
 * soit que la séance n'a pas dit.
 *
 * ── Le brouillon s'ouvre dans la messagerie de la personne ─────────────────
 *
 * Elle le relit avant d'envoyer : c'est la vraie garde. Mais un brouillon
 * qu'elle doit d'abord nettoyer — un « [Nom du client] », une adresse inventée,
 * un montant sorti de nulle part — est pire qu'une fenêtre vide : on fait
 * confiance à ce qui est déjà écrit. Tout défaut ÉCARTE donc le brouillon
 * entier ; l'action reste proposée, avec un message à écrire soi-même.
 */
function texteVerifie(propose: string, seance: Seance, max: number): string {
  const texte = propose.replace(/[ \t]+\n/g, "\n").trim();
  if (!texte || texte.length > max) return "";
  if (TROU.test(texte) || MARQUEUR.test(texte)) return "";
  if (adressesDe(texte).some((a) => !seance.minuscules.includes(a))) return "";
  if (/https?:\/\//i.test(texte)) return "";
  if (montantsNonDits([texte], seance.dialogue).length > 0) return "";
  return texte;
}

/**
 * Extrait l'objet JSON d'une réponse.
 *
 * Le modèle enrobe parfois sa réponse d'un bloc ```json, malgré la consigne.
 * Échouer là-dessus ferait perdre une analyse déjà payée, pour une raison de
 * ponctuation.
 */
export function extraireJson(texte: string): Record<string, unknown> | null {
  let t = texte.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  }
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (debut === -1 || fin <= debut) return null;
  try {
    const objet = JSON.parse(t.slice(debut, fin + 1)) as unknown;
    return objet && typeof objet === "object" ? (objet as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// La normalisation
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Garantit que chaque champ du modèle existe et a la bonne forme — et que ce
 * qu'il affirme a été dit.
 *
 * L'écran affiche les champs du registre, pas ceux de la réponse : sans cette
 * normalisation, une clé manquante afficherait « undefined », et une chaîne
 * reçue là où une liste est attendue ferait planter le rendu.
 */
export function normaliser(
  rapport: Record<string, unknown>,
  modele: ModeleSession,
  transcription: string,
  segments: readonly SegmentTranscrit[],
  noms: Record<string, string> = {},
): Record<string, unknown> {
  const seance: Seance = {
    dialogue: transcription,
    minuscules: transcription.toLowerCase(),
    // Le dialogue entier, aplati une fois : sert à vérifier les coordonnées, qui
    // peuvent être prononcées dans un autre tour que celui du bloc.
    plat: aplatir(transcription),
    // Cherchées TOUR PAR TOUR, jamais dans le dialogue concaténé : une citation
    // à cheval sur deux locuteurs y était acceptée, validant un échange
    // fabriqué comme s'il était un tour de parole.
    tours: toursDeParole(segments, transcription, noms),
  };

  const sortie: Record<string, unknown> = {};
  /** Tout ce que le compte-rendu AFFIRME en prose : c'est là qu'un montant se glisse. */
  const prose: string[] = [];

  // ── Qui est qui : des propositions, vérifiées ───────────────────────────
  //
  // Établies AVANT les blocs : elles disent sous quel nom le modèle a pu
  // désigner une voix restée anonyme (voir la vérification de « qui »).
  const proposes = nomsProposes(rapport.participants, segments, noms, seance);
  const alias = new Map(proposes.map((p) => [aplatir(p.nom), p.locuteur]));

  for (const champ of modele.champs) {
    const valeur = rapport[champ.cle];
    if (champ.forme === "texte") {
      const texte = typeof valeur === "string" ? valeur.trim() : "";
      sortie[champ.cle] = texte;
      prose.push(texte);
    } else if (champ.forme === "liste") {
      const liste = sansDoublons(
        (Array.isArray(valeur) ? valeur : [])
          .filter((v): v is string => typeof v === "string" && v.trim() !== "")
          .map((v) => v.trim()),
        (v) => v,
      );
      sortie[champ.cle] = liste;
      prose.push(...liste);
    } else {
      const blocs = normaliserBlocs(champ, valeur, seance, alias);
      sortie[champ.cle] = blocs;
      for (const b of blocs) {
        for (const col of champ.colonnes ?? []) {
          // Le brouillon a son propre contrôle, qui l'écarte en entier ; une
          // coordonnée n'est pas un montant.
          if (col.masquee || col.cle === "telephone" || col.cle === "courriel") continue;
          prose.push(String(b[col.cle] ?? ""));
        }
      }
    }
  }

  if (proposes.length > 0) sortie.noms_proposes = proposes;

  // ── Les montants que la séance n'a pas dits ─────────────────────────────
  //
  // Gardés AVEC le rapport, pas recalculés à l'écran : ils valent pour cette
  // analyse-ci, sur cette transcription-ci.
  const douteux = montantsNonDits(prose, seance.dialogue);
  if (douteux.length > 0) sortie.montants_a_verifier = douteux;

  return sortie;
}

/** Le nom qu'une séance laisse entendre pour une voix, et les mots qui le portent. */
export interface NomPropose {
  locuteur: string;
  nom: string;
  citation: string;
}

/**
 * Les noms que le modèle PROPOSE pour les voix restées anonymes — ceux qui
 * tiennent, et eux seuls.
 *
 * Trois conditions, toutes mécaniques :
 *   • la voix existe dans la séance, et personne ne l'a encore nommée ;
 *   • le nom ressemble à un nom — un à trois mots, une capitale — et n'est pas
 *     déjà celui d'une autre voix ;
 *   • les mots cités ont été DITS, et le nom y figure.
 *
 * ⚠️  Cela prouve que le nom a été prononcé, pas qu'il est celui de cette voix.
 *     C'est pourquoi il reste une proposition : l'écran la montre à côté du
 *     champ, et c'est la personne qui nomme.
 */
function nomsProposes(
  valeur: unknown,
  segments: readonly SegmentTranscrit[],
  noms: Record<string, string>,
  seance: Seance,
): NomPropose[] {
  const voix = new Set(segments.map((s) => s.locuteur).filter((l): l is string => Boolean(l)));
  const dejaDonnes = new Set(Object.values(noms).map((n) => aplatir(n)).filter(Boolean));
  const sortie: NomPropose[] = [];

  for (const brut of Array.isArray(valeur) ? valeur : []) {
    if (!brut || typeof brut !== "object") continue;
    const p = brut as Record<string, unknown>;
    const locuteur = typeof p.locuteur === "string" ? p.locuteur.trim() : "";
    const nom = typeof p.nom === "string" ? p.nom.replace(/\s+/g, " ").trim() : "";
    const citation = typeof p.citation === "string" ? p.citation.trim() : "";

    if (!voix.has(locuteur) || noms[locuteur]?.trim()) continue;
    if (sortie.some((x) => x.locuteur === locuteur || aplatir(x.nom) === aplatir(nom))) continue;
    if (!/^\p{Lu}[\p{L}'’.-]*(?: [\p{L}'’.-]+){0,2}$/u.test(nom) || nom.length > 40) continue;
    if (/^(?:speaker|intervenant)\b/i.test(nom) || dejaDonnes.has(aplatir(nom))) continue;

    const plate = aplatir(citation);
    if (plate.split(" ").filter(Boolean).length < 3 || !` ${plate} `.includes(` ${aplatir(nom)} `)) continue;
    if (!retrouver(seance.tours, plate)) continue;

    sortie.push({ locuteur, nom, citation });
  }
  return sortie;
}

function sansDoublons<T>(elements: T[], cle: (e: T) => string): T[] {
  const vus = new Set<string>();
  return elements.filter((e) => {
    const k = aplatir(cle(e));
    // Sans rien de comparable (« — », « … »), on ne décide pas : on garde.
    if (!k) return true;
    if (vus.has(k)) return false;
    vus.add(k);
    return true;
  });
}

function normaliserBlocs(
  champ: ChampRapport,
  valeur: unknown,
  seance: Seance,
  /** Le nom PROPOSÉ pour une voix anonyme (aplati) → son identifiant. */
  alias: ReadonlyMap<string, string> = new Map(),
): Record<string, unknown>[] {
  const colonnes = colonnesDuBloc(champ);
  const principale = champ.colonnes?.[0]?.cle;
  const repere = champ.preuve === "repere";

  const blocs = (Array.isArray(valeur) ? valeur : [])
    .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object")
    .map((brut) => {
      const bloc: Record<string, unknown> = {};

      for (const col of colonnes) {
        const v = typeof brut[col.cle] === "string" ? (brut[col.cle] as string).trim() : "";
        bloc[col.cle] = col.valeurs ? valeurFermee(col, v) : v;
      }

      // ── La vérification de citation ────────────────────────────────────
      //
      // Le seul contrôle anti-invention possible mécaniquement ici. Il ne
      // prouve pas que la décision est juste — il prouve que les mots ont été
      // PRONONCÉS. Introuvables, la citation est effacée et le bloc le
      // signale : mieux vaut un compte-rendu qui dit « je n'ai pas retrouvé
      // ces mots » qu'un compte-rendu qui cite ce qui n'a pas été dit.
      const citation = String(bloc.citation ?? "");
      if (citation) {
        const plate = aplatir(citation);
        // ⚠️  Un plancher en MOTS, pas en caractères. À 8 caractères, le
        //     fragment « urnisseur » — pas même un mot entier — passait, et
        //     un bloc pouvait porter une décision inventée tout en se
        //     présentant comme vérifié. La consigne demande 5 à 15 mots.
        const assezLong = plate.split(" ").filter(Boolean).length >= 4;
        const trouve = assezLong ? retrouver(seance.tours, plate) : null;

        if (!trouve) {
          bloc.citation = "";
          // Un repère introuvable n'est pas une alerte : la synthèse d'un sujet
          // n'a jamais prétendu citer quelqu'un.
          if (!repere) bloc.citation_absente = true;
        } else {
          // C'est NOUS qui datons, jamais le modèle : un horodatage rendu par
          // un modèle est une invention à l'apparence d'une mesure.
          if (trouve.debutMs !== null) bloc.debut_ms = trouve.debutMs;

          // ── ET LE LOCUTEUR, pas seulement les mots ───────────────────────
          //
          // L'écran rend « citation » — qui comme un seul bloc de preuve.
          // Seuls les mots étaient cherchés : le modèle pouvait attribuer une
          // phrase réelle au mauvais participant, et cette attribution partait
          // ensuite dans la description d'une tâche. Sur un « on licencie
          // Paul », c'est tout sauf anodin.
          const annonce = String(bloc.qui ?? "").trim();
          if (!repere && annonce && trouve.tour.qui && aplatir(annonce) !== aplatir(trouve.tour.qui)) {
            // ⚠️  Le NOM PROPOSÉ pour cette voix n'est pas une erreur d'attribution.
            //     Invité à dire qui est qui, le modèle écrit parfois « Karim » là
            //     où le dialogue dit « speaker_2 » : c'est la même voix. On remet
            //     l'identifiant — le nom reste une proposition, que la personne
            //     confirme — SANS marquer le bloc « attribution corrigée », qui
            //     ferait douter d'une attribution juste.
            const memeVoix = alias.get(aplatir(annonce)) === trouve.tour.qui;
            bloc.qui = trouve.tour.qui;
            if (!memeVoix) bloc.qui_corrige = true;
          }
        }
      }

      // Une échéance datée doit être une VRAIE date, sinon elle traverse
      // jusqu'au formulaire et s'y fait écarter sans explication.
      const iso = String(bloc.echeance_iso ?? "");
      if (iso && !dateReelle(iso)) bloc.echeance_iso = "";

      // ── Les COORDONNÉES : prononcées, ou rien ──────────────────────────
      //
      // Un numéro dicté à voix haute sort de Voxtral avec des erreurs, et un
      // chiffre faux dans un téléphone est PIRE que pas de numéro : on appelle
      // quelqu'un d'autre, ou la fiche est fausse sans que personne ne le voie.
      //
      // On exige donc deux choses : la forme (un vrai numéro français, une
      // vraie adresse) ET la présence mot pour mot dans la transcription. Le
      // second contrôle est le décisif : il écarte tout ce que le modèle aurait
      // reconstitué depuis des chiffres énoncés en toutes lettres.
      //
      // ⚠️  La comparaison se fait sur la transcription DÉMASQUÉE. Un numéro
      //     écrit en chiffres y a été remplacé par un jeton avant l'envoi, et
      //     restauré au retour : les deux côtés portent donc la même valeur
      //     réelle, et la vérification a un sens.
      for (const [cle, forme] of [
        ["telephone", FORME_TELEPHONE],
        ["courriel", FORME_COURRIEL],
      ] as const) {
        const v = String(bloc[cle] ?? "").trim();
        if (!v) continue;
        const prononcee = seance.plat.includes(aplatir(v));
        if (!forme.test(v) || !prononcee) {
          bloc[cle] = "";
          bloc[`${cle}_absent`] = true;
        }
      }

      // ── Le message à écrire : pour un MESSAGE, et vérifié ───────────────
      if ("brouillon" in bloc || "objet_message" in bloc) {
        const estMessage = bloc.type === "message";
        // « Bonjour » et la signature sont posés par le code, à l'ouverture du
        // brouillon : ce que le modèle en a écrit malgré la consigne est retiré.
        const brouillon = estMessage
          ? texteVerifie(sansFormules(String(bloc.brouillon ?? "")), seance, BROUILLON_MAX)
          : "";
        const objet = estMessage
          ? texteVerifie(String(bloc.objet_message ?? "").replace(/\s+/g, " "), seance, OBJET_MAX)
          : "";
        // Dit seulement quand un texte a été ÉCARTÉ — pas quand il n'y en avait pas.
        if (estMessage && String(bloc.brouillon ?? "").trim() && !brouillon) bloc.brouillon_ecarte = true;
        bloc.brouillon = brouillon;
        bloc.objet_message = objet;
      }

      return bloc;
    })
    // Un bloc dont la colonne PRINCIPALE est vide n'est pas un bloc : une ligne
    // « — — — » dans un compte-rendu n'apprend rien et fait douter de tout le
    // reste.
    .filter((b) => !principale || String(b[principale] ?? "").trim() !== "");

  // La même ligne deux fois : un modèle se répète sur une longue transcription.
  return principale ? sansDoublons(blocs, (b) => String(b[principale] ?? "")) : blocs;
}

/** `2026-02-30` a la forme d'une date et n'en est pas une. */
function dateReelle(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}
