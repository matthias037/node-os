import type { SegmentTranscrit } from "@/lib/sessions/mistral-audio";

/**
 * Une réunion d'atelier, telle qu'un transcripteur la rend.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CETTE SÉANCE EST ÉCRITE À LA MAIN
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Tester un compte-rendu sur de vraies réunions voudrait dire lire celles d'un
 * client. Celle-ci n'a jamais eu lieu : elle est faite pour porter, en six
 * minutes, tout ce qu'une analyse doit savoir distinguer —
 *
 *   • une décision ACTÉE (« on commande ») et une simple préférence (« il
 *     faudrait peut-être ») ;
 *   • quatre suites de nature différente : une tâche interne, une relance, un
 *     message à écrire, un devis ;
 *   • un montant dit en chiffres (4 800 euros), un autre en lettres (mille deux
 *     cents euros), un taux en lettres (quinze pour cent) ;
 *   • un numéro dicté en chiffres, et une adresse dictée en toutes lettres —
 *     que rien ne doit reconstituer ;
 *   • un point de vigilance exprimé, une question laissée ouverte.
 *
 * Elle sert aux tests (`tests/sessions-*.test.mts`), qui lui opposent des
 * réponses de modèle écrites à la main, et au banc d'essai
 * (`scripts/banc-sessions.mts`), qui la donne au vrai modèle.
 */

export const TITRE = "Point d'atelier du lundi";

/** Lundi 5 octobre 2026, 9 h à Paris. */
export const DATE_SEANCE = new Date("2026-10-05T07:00:00Z");

export const LOCUTEURS = [
  { id: "speaker_1", nom: "Marie", tempsMs: 150_000 },
  { id: "speaker_2", nom: "Karim", tempsMs: 120_000 },
  { id: "speaker_3", nom: "Claire", tempsMs: 90_000 },
];

export const NOMS: Record<string, string> = { speaker_1: "Marie", speaker_2: "Karim", speaker_3: "Claire" };

const s = (debut: number, locuteur: string, texte: string): SegmentTranscrit => ({
  debutMs: debut * 1000,
  finMs: (debut + 8) * 1000,
  texte,
  locuteur,
});

export const SEGMENTS: SegmentTranscrit[] = [
  s(0, "speaker_1", "Bonjour à tous, on fait le point de la semaine."),
  s(6, "speaker_1", "On commence par le chêne, Karim, où est-ce qu'on en est ?"),
  s(14, "speaker_2", "La Scierie du Bessin annonce trois semaines de délai sur le chêne."),
  s(22, "speaker_2", "Si on ne commande pas avant le 15 octobre, on perd le créneau de l'Hôtel du Port."),
  s(31, "speaker_2", "Le devis de la scierie est à 4 800 euros pour les deux lots."),
  s(40, "speaker_1", "D'accord, c'est acté, on commande les deux lots de chêne cette semaine."),
  s(49, "speaker_1", "Karim, tu passes la commande avant mercredi."),
  s(56, "speaker_2", "Je m'en occupe."),
  s(60, "speaker_1", "Claire, la boulangerie Martin ?"),
  s(65, "speaker_3", "J'ai vu Paul Martin jeudi, il veut refaire le comptoir et trois présentoirs."),
  s(75, "speaker_3", "Il demande quinze pour cent de remise si on fait les deux en même temps."),
  s(84, "speaker_1", "Quinze pour cent c'est beaucoup, il faudrait peut-être regarder ce qu'on peut faire sur la pose."),
  s(95, "speaker_3", "Je prépare le devis pour la boulangerie Martin avant jeudi."),
  s(103, "speaker_3", "Et je rappelle Paul Martin vendredi pour valider les dimensions du comptoir."),
  s(112, "speaker_3", "Son numéro c'est le 02 31 55 01 01, et son mail c'est paul point martin arobase boulangerie tiret martin point fr."),
  s(126, "speaker_1", "Très bien. L'Hôtel du Port maintenant."),
  s(131, "speaker_2", "La pose est prévue le 20 octobre, mais Julien est en arrêt jusqu'à la fin du mois."),
  s(141, "speaker_2", "Avec un poseur en moins je ne garantis pas qu'on tienne la date."),
  s(150, "speaker_1", "Karim, tu refais le planning de pose d'ici mercredi et on voit si ça tient."),
  s(160, "speaker_1", "De mon côté j'écris à l'hôtel pour confirmer la date du 20 octobre et les prévenir qu'on sera deux au lieu de trois."),
  s(174, "speaker_2", "Dernier point, la plaqueuse de chants est encore tombée en panne vendredi."),
  s(183, "speaker_2", "Le réparateur demande mille deux cents euros pour changer le groupe de chauffe."),
  s(193, "speaker_1", "Est-ce qu'on répare encore ou est-ce qu'on la remplace ? Je ne sais pas."),
  s(202, "speaker_2", "Il faudrait un devis pour une machine neuve avant de décider."),
  s(210, "speaker_1", "On en reparle lundi prochain. Merci à tous."),
];

/** Le texte brut, comme le transcripteur le rend à côté des segments. */
export const TRANSCRIPTION = SEGMENTS.map((x) => x.texte).join(" ");
