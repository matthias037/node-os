import { GARDE_FOU_COMMUN, type ModeleSession } from "@/config/sessions";
import { colonnesDuBloc } from "@/lib/sessions/rapport";
import type { SegmentTranscrit } from "@/lib/sessions/mistral-audio";

/**
 * Ce qui est ENVOYÉ au modèle pour analyser une séance — et rien d'autre.
 *
 * Séparé de l'appel pour être lisible et testable sans réseau : la consigne est
 * le premier facteur de qualité d'un compte-rendu, et elle se relit mieux quand
 * elle n'est pas mêlée à la gestion des erreurs du fournisseur.
 */

/**
 * Transcription lisible par le modèle : un tour de parole par ligne.
 *
 * Le texte brut de Voxtral est un bloc continu, sans locuteurs. Les segments,
 * eux, les portent — et c'est ce qui permet au modèle d'attribuer une décision
 * à quelqu'un. On reconstruit donc le dialogue plutôt que d'envoyer le bloc.
 *
 * ⚠️  Le regroupement doit rester celui de `toursDeParole` (`rapport.ts`) : une
 *     citation est cherchée dans les tours que le modèle a LUS.
 */
export function dialogueLisible(
  segments: readonly SegmentTranscrit[],
  repli: string,
  noms: Record<string, string> = {},
): string {
  if (segments.length === 0) return repli;

  const lignes: string[] = [];
  let locuteurCourant: string | null = null;
  let accumulation: string[] = [];

  const vider = () => {
    if (accumulation.length === 0) return;
    const qui = locuteurCourant
      ? noms[locuteurCourant] || locuteurCourant
      : "Intervenant";
    lignes.push(`${qui} : ${accumulation.join(" ")}`);
    accumulation = [];
  };

  for (const s of segments) {
    // On regroupe les segments consécutifs d'un même locuteur : un tour de
    // parole coupé en douze lignes se lit comme douze intervenants.
    if (s.locuteur !== locuteurCourant) {
      vider();
      locuteurCourant = s.locuteur;
    }
    accumulation.push(s.texte);
  }
  vider();

  return lignes.join("\n");
}

/**
 * Squelette JSON attendu, dérivé du modèle — une seule source de vérité.
 *
 * ── L'ORDRE DES CLÉS EST UNE CONSIGNE ───────────────────────────────────────
 *
 * Un modèle écrit sa réponse de gauche à droite : ce qu'il rend en premier, il
 * l'écrit avant d'avoir rien relevé. Le résumé venait en tête — il annonçait
 * donc la réunion (« la réunion a porté sur… ») au lieu de la conclure. Les
 * listes et les blocs passent d'abord, les textes de synthèse EN DERNIER : le
 * résumé s'écrit alors sur ce qui vient d'être relevé, décisions comprises.
 *
 * L'écran, lui, garde l'ordre du registre — le résumé y reste en tête.
 */
export function squelette(modele: ModeleSession, avecParticipants = false): string {
  const releves = modele.champs.filter((c) => c.forme !== "texte");
  const syntheses = modele.champs.filter((c) => c.forme === "texte");
  const lignes = [...releves, ...syntheses].map((c) => {
    if (c.forme === "texte") return `  "${c.cle}": "…"`;
    if (c.forme === "liste") return `  "${c.cle}": ["…"]`;
    const cols = colonnesDuBloc(c).map((x) => `"${x.cle}": "…"`).join(", ");
    return `  "${c.cle}": [{ ${cols} }]`;
  });
  // En tête : savoir qui est qui aide à lire tout le reste.
  if (avecParticipants) lignes.unshift(`  "${CLE_PARTICIPANTS}": [{ "locuteur": "…", "nom": "…", "citation": "…" }]`);
  return `{\n${lignes.join(",\n")}\n}`;
}

/** La clé sous laquelle le modèle propose un nom aux voix qui n'en ont pas. */
export const CLE_PARTICIPANTS = "participants";

/**
 * Les voix de la séance que personne n'a encore nommées.
 *
 * L'analyse part dès l'envoi de l'enregistrement : au premier compte-rendu,
 * c'est le cas de toutes.
 */
export function voixSansNom(segments: readonly SegmentTranscrit[], noms: Record<string, string> = {}): string[] {
  return [...new Set(segments.map((x) => x.locuteur).filter((l): l is string => Boolean(l)))].filter(
    (l) => !noms[l]?.trim(),
  );
}

/**
 * La consigne : ce que le type de séance attend, les garde-fous, la forme.
 *
 * @param sansNom Les voix que personne n'a nommées. S'il y en a, le modèle est
 *                invité à PROPOSER un nom pour celles que la séance désigne.
 */
export function consigneDAnalyse(modele: ModeleSession, sansNom: readonly string[] = []): string {
  const reperes = modele.champs.filter((c) => c.forme === "blocs" && c.preuve === "repere");
  const aDesEcheances = modele.champs.some((c) => c.colonnes?.some((col) => col.cle === "echeance_iso"));

  return [
    modele.consigne,
    // ── Qui est qui ────────────────────────────────────────────────────────
    //
    // ⚠️  UNE PROPOSITION, JAMAIS UNE ATTRIBUTION. Le modèle devine souvent
    //     juste (« Karim, tu passes la commande » — et la voix suivante répond
    //     « je m'en occupe »), mais une voix mal nommée attribue tout ce qu'elle
    //     a dit à quelqu'un d'autre. Le nom proposé s'affiche donc à côté du
    //     champ, que la personne remplit d'un geste ; le compte-rendu, lui,
    //     reste écrit avec l'identifiant tant qu'elle ne l'a pas fait.
    ...(sansNom.length > 0
      ? [
          "",
          `« ${CLE_PARTICIPANTS} » — pour chaque voix restée sans nom (${sansNom.join(", ")}), le prénom ou le`,
          "  nom sous lequel les autres s'adressent à elle, SI la transcription le montre",
          "  sans ambiguïté :",
          "  « locuteur » : son identifiant, tel quel ;",
          "  « nom » : le nom, tel qu'il est prononcé ;",
          "  « citation » : les mots exacts où ce nom est prononcé, 4 à 15 mots.",
          "  Dans le doute, ne propose rien. Et ce n'est qu'une proposition faite à",
          "  l'utilisateur : PARTOUT AILLEURS dans ta réponse, continue de désigner cette",
          "  voix par son identifiant (« speaker_2 »), jamais par le nom proposé ici.",
        ]
      : []),
    "",
    GARDE_FOU_COMMUN,
    "",
    "Réponds UNIQUEMENT par un objet JSON valide, sans texte autour, respectant",
    "exactement cette forme, dans cet ordre :",
    squelette(modele, sansNom.length > 0),
    "",
    "Toutes les clés doivent être présentes. Une clé sans matière vaut une liste",
    "vide ou une chaîne vide — jamais une invention.",
    "",
    "Dans CHAQUE bloc :",
    "- « qui » : le locuteur qui l'a dit, exactement tel qu'il apparaît dans le",
    "  dialogue ci-dessous (« speaker_2 » si aucun nom n'a été prononcé).",
    "- « citation » : les MOTS EXACTS de la transcription, 5 à 15 mots d'un seul",
    "  tenant, pris dans UN SEUL tour de parole, recopiés sans rien changer. Cette",
    "  citation est VÉRIFIÉE dans la transcription : une citation reformulée sera",
    "  rejetée et le passage marqué comme non retrouvé.",
    ...(reperes.length > 0
      ? [
          `- dans ${reperes.map((c) => `« ${c.cle} »`).join(" et ")}, il n'y a pas de « qui » : « citation » y est`,
          "  un simple REPÈRE — les 5 à 15 premiers mots, exacts, du passage où le",
          "  sujet commence. Il sert à retrouver ce passage dans l'enregistrement.",
        ]
      : []),
    ...(aDesEcheances
      ? [
          "- « echeance_iso » quand la colonne existe : la date au format AAAA-MM-JJ,",
          "  calculée depuis la date de séance donnée plus haut. Ne la remplis QUE si",
          "  le délai est déterminable (« avant vendredi », « le 12 mars », « sous",
          "  quinze jours »). Laisse vide pour « dès que possible » ou « bientôt ».",
          "  « echeance » garde, elle, les mots prononcés.",
        ]
      : []),
  ].join("\n");
}

/** Ce que le modèle reçoit de la séance : sa date, son titre, ce qui s'y est dit. */
export function messageDeSeance(params: {
  titre: string;
  /** Date de la séance, pour dater les échéances relatives. */
  dateSeance?: Date | null;
  dialogue: string;
  tronquee: boolean;
}): string {
  // ── La DATE DE SÉANCE, en tête ────────────────────────────────────────
  //
  // ⚠️  Sans elle, le modèle ne sait pas quel jour on est. « Avant vendredi »,
  //     « fin de semaine », « dans quinze jours » restent alors des chaînes
  //     que rien ne peut dater — et une action sans date n'est pas poussable
  //     vers un écran de création, dont le contrôle exige AAAA-MM-JJ.
  const dateLisible = params.dateSeance
    ? params.dateSeance.toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
        // Le serveur tourne en UTC : sans fuseau, une séance enregistrée le
        // mardi à 0 h 30 était datée du LUNDI dans la consigne — et « avant
        // vendredi » se calculait depuis la veille.
        timeZone: "Europe/Paris",
      })
    : null;

  return [
    dateLisible ? `Séance du ${dateLisible}.` : "",
    `Titre de la session : ${params.titre}`,
    params.tronquee
      ? "⚠️ Transcription tronquée : analyse ce qui suit sans conclure sur la fin."
      : "",
    "",
    "Transcription :",
    params.dialogue,
  ]
    .filter(Boolean)
    .join("\n");
}
