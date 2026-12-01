/**
 * Quand une automatisation doit repartir.
 *
 * ── Cron en base, français à l'écran ───────────────────────────────────────
 *
 * La forme canonique est un cron à cinq champs — c'est ce qui se stocke, se
 * compare et se calcule. L'utilisateur ne le tape jamais : l'écran traduit dans
 * les deux sens (« tous les lundis à 7 h » ↔ `0 7 * * 1`), et le champ libre
 * reste pour un cas particulier.
 *
 * ── Aucune bibliothèque ────────────────────────────────────────────────────
 *
 * Un cron à cinq champs tient en une centaine de lignes. Ajouter une dépendance
 * au paquet serveur pour cela — avec sa surface, ses mises à jour et ses
 * propres bizarreries de fuseau — coûterait plus cher que de l'écrire.
 *
 * ── ⚠️  LE FUSEAU DÉCIDE DE TOUT ───────────────────────────────────────────
 *
 * L'ordonnanceur raisonne en UTC. « Tous les matins à 8 h » se décalerait d'une
 * heure deux fois par an sans le fuseau du client — et le décalage passerait
 * inaperçu jusqu'à ce que quelqu'un remarque que son rapport arrive à 7 h.
 *
 * Le calcul se fait donc en HEURE MURALE : on avance minute par minute dans le
 * fuseau visé, et on ne repasse en UTC qu'à la fin.
 */

export interface Cron {
  minutes: number[];
  heures: number[];
  joursDuMois: number[];
  mois: number[];
  joursSemaine: number[];
}

export class CronInvalideError extends Error {
  constructor(motif: string) {
    super(`Récurrence invalide : ${motif}`);
    this.name = "CronInvalideError";
  }
}

/**
 * Développe un champ cron en valeurs : joker, nombre, plage, pas, liste.
 *
 * Les cinq formes acceptées, écrites sans les barres obliques qui fermeraient
 * ce commentaire : le joker seul, « 5 », « 1-5 », un pas (joker puis barre puis
 * 15), et « 1,3,5 ».
 */
function champ(brut: string, min: number, max: number, nom: string): number[] {
  const valeurs = new Set<number>();

  for (const morceau of brut.split(",")) {
    const m = morceau.trim();
    if (!m) throw new CronInvalideError(`${nom} vide`);

    const [plage, pasBrut] = m.split("/");
    const pas = pasBrut === undefined ? 1 : Number(pasBrut);
    if (!Number.isInteger(pas) || pas < 1) {
      throw new CronInvalideError(`pas invalide dans ${nom}`);
    }

    let debut: number;
    let fin: number;
    if (plage === "*") {
      debut = min;
      fin = max;
    } else if (plage.includes("-")) {
      const [a, b] = plage.split("-").map(Number);
      debut = a;
      fin = b;
    } else {
      debut = Number(plage);
      fin = pasBrut === undefined ? debut : max;
    }

    if (!Number.isInteger(debut) || !Number.isInteger(fin) || debut < min || fin > max || debut > fin) {
      throw new CronInvalideError(`${nom} hors bornes (${min}–${max})`);
    }
    for (let v = debut; v <= fin; v += pas) valeurs.add(v);
  }

  return [...valeurs].sort((a, b) => a - b);
}

export function analyserCron(expression: string): Cron {
  const parties = expression.trim().split(/\s+/);
  if (parties.length !== 5) {
    throw new CronInvalideError("cinq champs attendus (minute heure jour mois jour-semaine)");
  }
  return {
    minutes: champ(parties[0], 0, 59, "les minutes"),
    heures: champ(parties[1], 0, 23, "les heures"),
    joursDuMois: champ(parties[2], 1, 31, "le jour du mois"),
    mois: champ(parties[3], 1, 12, "le mois"),
    // ⚠️  7 est accepté et vaut dimanche, comme dans tous les cron. L'oublier
    //     ferait échouer une expression parfaitement valide écrite à la main.
    //
    // ⚠️  ET LE DOUBLON QUI EN RÉSULTE DOIT ÊTRE ÉCARTÉ. Le joker rend 0 à 7,
    //     soit HUIT valeurs ; ramener 7 à 0 en laisse huit avec deux zéros. La
    //     liste n'était alors jamais reconnue comme « tous les jours », et
    //     `prochaineOccurrence` basculait sur la règle du OU — « le 1er de
    //     chaque mois » se déclenchait TOUS LES JOURS. Trouvé par le test.
    joursSemaine: [
      ...new Set(champ(parties[4], 0, 7, "le jour de la semaine").map((j) => (j === 7 ? 0 : j))),
    ].sort((a, b) => a - b),
  };
}

/** Les composantes d'un instant, lues DANS un fuseau donné. */
function murale(d: Date, fuseau: string) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: fuseau,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short",
    hourCycle: "h23",
  }).formatToParts(d);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const JOURS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    mois: Number(v("month")),
    jour: Number(v("day")),
    heure: Number(v("hour")),
    minute: Number(v("minute")),
    jourSemaine: JOURS[v("weekday")] ?? 0,
  };
}

/**
 * La prochaine occurrence STRICTEMENT après `depuis`.
 *
 * ── Pourquoi on avance minute par minute ───────────────────────────────────
 *
 * C'est la méthode la plus lente et la seule qui ne se trompe jamais de fuseau :
 * chaque minute candidate est relue EN HEURE MURALE, donc les changements
 * d'heure sont gérés par `Intl` plutôt que par notre arithmétique. Le coût est
 * borné à deux ans de minutes dans le pire cas — et le cas courant trouve en
 * quelques centaines d'itérations.
 *
 * ⚠️  Le jour du mois ET le jour de la semaine suivent la règle cron : quand
 *     les deux sont restreints, l'occurrence tombe si L'UN OU L'AUTRE
 *     correspond. Traiter cela comme un ET ferait rater la plupart des
 *     expressions qui les combinent.
 */
export function prochaineOccurrence(
  cron: Cron,
  fuseau: string,
  depuis: Date = new Date(),
): Date | null {
  const jourLibre = cron.joursDuMois.length === 31;
  const semaineLibre = cron.joursSemaine.length === 7;

  // On part de la minute suivante, alignée : une occurrence ne se déclenche
  // jamais deux fois dans la même minute.
  const t = new Date(depuis.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);

  // ── Deux ans, comptés EN TEMPS et non en tours de boucle ────────────────
  //
  // Au-delà, l'expression ne correspond à rien de réel (« 30 février »).
  //
  // ⚠️  LE PLAFOND ÉTAIT EXPRIMÉ EN TOURS, ce qui revenait au même tant qu'un
  //     tour valait une minute. Depuis que les jours exclus se sautent à
  //     l'heure, un tour ne vaut plus une minute : le même plafond aurait laissé
  //     la recherche courir sur des décennies — et coûté exactement autant de
  //     temps qu'avant, l'optimisation ne servant à rien. Mesuré : trente-deux
  //     secondes dans les deux cas.
  const fin = depuis.getTime() + 366 * 2 * 24 * 60 * 60_000;
  while (t.getTime() <= fin) {
    const m = murale(t, fuseau);

    const jourOk =
      jourLibre && semaineLibre
        ? true
        : jourLibre
          ? cron.joursSemaine.includes(m.jourSemaine)
          : semaineLibre
            ? cron.joursDuMois.includes(m.jour)
            : cron.joursDuMois.includes(m.jour) || cron.joursSemaine.includes(m.jourSemaine);

    if (
      jourOk &&
      cron.mois.includes(m.mois) &&
      cron.heures.includes(m.heure) &&
      cron.minutes.includes(m.minute)
    ) {
      return t;
    }

    // ── ⚠️  UN JOUR EXCLU SE SAUTE À L'HEURE, PAS À LA MINUTE ────────────────
    //
    //     Cette boucle est SYNCHRONE et tourne dans le processus qui sert toutes
    //     les requêtes. Sur une expression qui ne correspond à rien — « le 30
    //     février » — le parcours minute par minute des deux ans de garde faisait
    //     1 050 000 tours, soit ENVIRON TRENTE SECONDES pendant lesquelles le
    //     serveur ne répondait plus à personne. Or `creerTache` appelle cette
    //     fonction pour valider : un seul appel d'API suffisait à figer le
    //     logiciel de tous les clients.
    //
    //     Mesuré par le test « une date impossible ne boucle pas indéfiniment ».
    //
    //     On avance donc à l'heure ronde suivante quand le JOUR ne convient pas :
    //     ses autres minutes ne peuvent pas convenir davantage. Vingt-quatre
    //     essais par jour écarté au lieu de mille quatre cent quarante.
    //
    // ⚠️  À L'HEURE, ET NON À LA JOURNÉE. Un saut de vingt-quatre heures
    //     franchirait minuit les jours de changement d'heure — qui n'en comptent
    //     que vingt-trois — et sauterait les premières minutes du jour suivant,
    //     qui peuvent parfaitement correspondre. Chaque tour relit l'heure
    //     murale : le passage à l'heure d'été ou d'hiver ne peut pas le tromper.
    t.setUTCMinutes(t.getUTCMinutes() + (jourOk ? 1 : 60 - m.minute));
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// La traduction, pour que personne n'ait à taper de cron
// ═══════════════════════════════════════════════════════════════════════════

const JOURS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** Les récurrences que l'écran propose, sans champ libre. */
export const RECURRENCES_SIMPLES = [
  { cle: "quotidien", libelle: "Tous les jours", cron: (h: number, m: number) => `${m} ${h} * * *` },
  { cle: "jours_ouvres", libelle: "Du lundi au vendredi", cron: (h: number, m: number) => `${m} ${h} * * 1-5` },
  { cle: "hebdomadaire", libelle: "Une fois par semaine", cron: (h: number, m: number, j = 1) => `${m} ${h} * * ${j}` },
  { cle: "mensuel", libelle: "Une fois par mois", cron: (h: number, m: number, j = 1) => `${m} ${h} ${j} * *` },
] as const;

/** Ce que les quatre commandes de l'écran valent, une fois relues. */
export interface RecurrenceSimple {
  cle: "quotidien" | "jours_ouvres" | "hebdomadaire" | "mensuel";
  /** « 08:00 », tel que l'attend un `<input type="time">`. */
  heure: string;
  jourSemaine: number;
  jourMois: number;
}

/**
 * Le chemin du retour : un cron enregistré, ramené aux commandes de l'écran.
 *
 * ⚠️  REND `null` PLUTÔT QUE D'APPROCHER, et c'est tout l'intérêt. L'écran de
 *     modification pré-remplit ses listes avec ce que rend cette fonction ;
 *     retomber sur « tous les jours à 8 h » faute de mieux ferait qu'une
 *     automatisation réglée sur « toutes les 4 heures » — ou sur le 31 du mois,
 *     que la liste ne propose pas — verrait son horaire RÉÉCRIT par le simple
 *     fait qu'on a ouvert le formulaire pour corriger une faute de frappe dans
 *     un objet d'e-mail. Personne ne le remarquerait avant que le message
 *     n'arrive plus à l'heure attendue.
 *
 *     `null` veut donc dire « cette récurrence dépasse ce que l'écran sait
 *     montrer » : il l'affiche en français, la laisse intacte, et permet de
 *     modifier le reste.
 */
export function decomposerCron(expression: string): RecurrenceSimple | null {
  let c: Cron;
  try {
    c = analyserCron(expression);
  } catch {
    return null;
  }

  // Une heure et une seule : « toutes les 4 heures » n'a pas de case à cocher.
  if (c.minutes.length !== 1 || c.heures.length !== 1) return null;
  if (c.mois.length !== 12) return null;

  const heure = `${String(c.heures[0]).padStart(2, "0")}:${String(c.minutes[0]).padStart(2, "0")}`;
  const base = { heure, jourSemaine: 1, jourMois: 1 };

  const tousLesJoursDuMois = c.joursDuMois.length === 31;
  const touteLaSemaine = c.joursSemaine.length === 7;

  if (tousLesJoursDuMois) {
    if (touteLaSemaine) return { ...base, cle: "quotidien" };
    if (c.joursSemaine.length === 5 && c.joursSemaine.every((j) => j >= 1 && j <= 5)) {
      return { ...base, cle: "jours_ouvres" };
    }
    if (c.joursSemaine.length === 1) {
      return { ...base, cle: "hebdomadaire", jourSemaine: c.joursSemaine[0] };
    }
    return null;
  }

  // ⚠️  Au-delà du 28, la liste de l'écran n'a pas la valeur : le 31 sauterait
  //     sept mois sur douze, et la proposer serait un piège. Une tâche déjà
  //     réglée ainsi garde son cron — elle n'est simplement pas modifiable ici.
  if (touteLaSemaine && c.joursDuMois.length === 1 && c.joursDuMois[0] <= 28) {
    return { ...base, cle: "mensuel", jourMois: c.joursDuMois[0] };
  }

  return null;
}

/**
 * Le cron, dit en français.
 *
 * ⚠️  Rend TOUJOURS quelque chose. Une expression exotique tombe sur une
 *     formulation littérale plutôt que sur un blanc : un écran qui n'affiche
 *     rien à côté d'une automatisation active est pire qu'une phrase maladroite.
 */
export function cronEnFrancais(expression: string): string {
  let c: Cron;
  try {
    c = analyserCron(expression);
  } catch {
    return `Selon l'expression « ${expression} »`;
  }

  const heure =
    c.heures.length === 1 && c.minutes.length === 1
      ? `${String(c.heures[0]).padStart(2, "0")}:${String(c.minutes[0]).padStart(2, "0")}`
      : null;

  // Toutes les N heures, à la minute fixe.
  if (!heure && c.minutes.length === 1 && c.heures.length > 1) {
    const pas = c.heures.length > 1 ? c.heures[1] - c.heures[0] : 0;
    const regulier = c.heures.every((h, i) => i === 0 || h - c.heures[i - 1] === pas);
    if (regulier && pas > 0) return `Toutes les ${pas} heures`;
  }
  if (!heure && c.heures.length === 24 && c.minutes.length > 1) {
    const pas = c.minutes[1] - c.minutes[0];
    if (pas > 0) return `Toutes les ${pas} minutes`;
  }
  if (!heure) return `Selon l'expression « ${expression} »`;

  const semaine = c.joursSemaine.length < 7;
  const mois = c.joursDuMois.length < 31;

  if (semaine) {
    const j = c.joursSemaine;
    const estOuvre = j.length === 5 && j.every((x) => x >= 1 && x <= 5);
    if (estOuvre) return `Du lundi au vendredi à ${heure}`;
    if (j.length === 1) return `Tous les ${JOURS_FR[j[0]]}s à ${heure}`;
    return `Les ${j.map((x) => JOURS_FR[x]).join(", ")} à ${heure}`;
  }
  if (mois) {
    const j = c.joursDuMois;
    if (j.length === 1) {
      return `Le ${j[0] === 1 ? "1er" : j[0]} de chaque mois à ${heure}`;
    }
    return `Les ${j.join(", ")} de chaque mois à ${heure}`;
  }
  return `Tous les jours à ${heure}`;
}

/** Les fuseaux acceptés. Une valeur inconnue ferait lever `Intl` à l'exécution. */
export function fuseauValide(f: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: f });
    return true;
  } catch {
    return false;
  }
}
