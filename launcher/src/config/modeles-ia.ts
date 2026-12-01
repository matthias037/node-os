/**
 * Le catalogue des modèles, et leurs limites RÉELLES.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE FICHIER EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 4 septembre 2026, un relevé sur la clé de production a montré que LES DEUX
 * CHAÎNES D'IA DU PRODUIT appelaient un modèle qui répond 403 :
 *
 *   • le launcher demandait `mistral-large-latest` ;
 *   • la plateforme d'agents demandait `mistral-large-2512`
 *     (`MISTRAL_MODEL_REASONING`), pour tout son palier « quality ».
 *
 * Les deux rendent « This model is not available in your subscription tier ».
 * Et le repli, `mistral-small`, plafonne à 20 000 jetons par minute : il rend
 * 429 dès qu'on s'en sert vraiment.
 *
 * ⚠️  UN 403 N'EST PAS UN 429, ET C'EST CE QUI RENDAIT LA PANNE INVISIBLE. Le
 *     client Python ne réessayait que sur 429 ; le 403 tombait dans le chemin
 *     d'erreur générique. Côté launcher, l'appel échouait, les crédits étaient
 *     remboursés, et l'utilisateur lisait « la réponse n'a pas pu être
 *     produite » — sans que rien ne dise que le modèle demandé n'existe pas.
 *
 * ── Ce que la page de quotas ne dit PAS ────────────────────────────────────
 *
 * ⚠️  Le tableau de bord Mistral affiche `mistral-large-2512` avec 250 000
 *     jetons/minute. Ce chiffre est la limite QUI S'APPLIQUERAIT, pas un droit
 *     d'accès : l'appel réel est refusé. La page de quotas ne prouve donc jamais
 *     qu'un modèle est appelable — seul un appel le prouve.
 *
 * ── Pourquoi les modèles refusés RESTENT au catalogue ──────────────────────
 *
 * `mistral-large` y figure toujours, en tête du niveau « fort ». Le régulateur
 * découvre son refus à l'usage et le met de côté pour une heure. Conséquence
 * voulue : le jour où l'abonnement est relevé, il redevient le modèle préféré
 * TOUT SEUL, sans qu'une ligne de code ne change. Le retirer d'ici obligerait à
 * se souvenir de l'y remettre — et personne ne s'en souviendrait.
 *
 * C'est arrivé le 04/10/2026 : l'abonnement relevé, Large a répondu dans
 * l'heure, et « Expert » est apparu de lui-même dans les panneaux.
 */

export type NiveauIA = "faible" | "moyen" | "fort";

/**
 * Le prix d'un TOUR de travail d'agent — un appel au modèle —, par niveau.
 *
 * Les mêmes tarifs que la Conversation pour le même niveau (`AI_MODELS` :
 * « Rapide » 1 crédit, « Approfondi » 2). Un tour qui ne produit rien est
 * remboursé ; les outils eux-mêmes ne coûtent rien.
 *
 * ⚠️  LE PRIX SUIT LE MODÈLE QUI A RÉPONDU, pas le niveau demandé
 *     (`niveauFacture`). Au 30/09/2026 le compte Mistral refuse Mistral Large
 *     (403) et plafonne Medium, Magistral et Small à zéro requête par minute :
 *     un tour demandé en « fort » est servi par `ministral-14b`, le modèle du
 *     niveau « moyen ». Le facturer 2 crédits ferait payer double la même
 *     réponse. Le jour où l'abonnement est relevé, le prix suit tout seul.
 */
export const CREDITS_PAR_TOUR: Record<NiveauIA, number> = { faible: 1, moyen: 1, fort: 2 };

/** Ce que coûte un tour au minimum : débité AVANT l'appel, quel que soit le niveau. */
export const PRIX_PLANCHER_TOUR = Math.min(...Object.values(CREDITS_PAR_TOUR));

/** Le nom montré à la personne pour chaque niveau. */
export const LIBELLE_NIVEAU: Record<NiveauIA, string> = {
  faible: "Rapide",
  moyen: "Standard",
  fort: "Expert",
};

export interface ModeleIA {
  /** L'identifiant envoyé au fournisseur. */
  id: string;
  niveau: NiveauIA;
  /**
   * Rang au sein du niveau. 0 = préféré ; on descend en cas d'indisponibilité.
   */
  rang: number;
  /** Sait appeler des outils. Sans cela, l'atelier ne peut pas s'en servir. */
  outils: boolean;
  /** Limites du compte, relevées sur le tableau de bord du fournisseur. */
  jetonsParMinute: number;
  requetesParSeconde: number;
  /**
   * Un modèle de spécialité (le code) : il sert à qui le demande par son nom,
   * jamais de repli à un travail d'agent, et sa présence ne fait pas à elle
   * seule un niveau « Expert ».
   */
  specialise?: boolean;
  /**
   * Un modèle qui ne sert QUE lorsqu'on le nomme : jamais de premier choix d'un
   * niveau, jamais de repli. Voir `mistral-large`, plus bas.
   */
  surDemande?: boolean;
}

/**
 * ⚠️  LES CHIFFRES VIENNENT DU COMPTE, PAS DE LA DOCUMENTATION. Ils changent
 *     avec l'abonnement. Une limite trop haute inscrite ici fait saturer le
 *     modèle — c'est le défaut que ce module existe pour empêcher ; une limite
 *     trop basse le fait éviter sans raison.
 *
 * ── Relevé du 04/10/2026, après le changement d'abonnement ─────────────────
 *
 * Un appel réel à chaque modèle, avec un outil, depuis la clé de production :
 * TOUS répondent désormais, et les en-têtes donnent les limites ci-dessous
 * (requêtes par minute ramenées à la seconde). Elles se réapprennent de toute
 * façon à chaque réponse (`regulateur.ts`, `apprendreLimites`).
 *
 *     mistral-large-2512     30 req/min      800 000 jetons/min
 *     mistral-medium-2604    2 000 req/min   1 000 000 jetons/min
 *     mistral-small-2603     1 000 req/min   500 000 jetons/min
 *     ministral-14b-2512     240 req/min     3 000 000 jetons/min
 *     ministral-8b-2512      1 500 req/min   2 000 000 jetons/min
 *
 * ⚠️  `mistral-large` : TRENTE requêtes par minute pour tout le produit, soit
 *     une toutes les deux secondes. C'est désormais la limite la plus
 *     contraignante du catalogue — deux personnes qui travaillent en même temps
 *     suffisent à l'atteindre. (Avant le 04/10, c'était celle de `ministral-14b`.)
 */
export const MODELES: ModeleIA[] = [
  // ── Fort : raisonnement, rédaction longue, analyse ────────────────────────
  //
  // ⚠️  L'ORDRE EST UNE DÉCISION DE PRIX AUTANT QUE DE QUALITÉ — et elle a été
  //     prise À L'ENVERS une fois (02/10/2026), sur un tableau de tarifs périmé :
  //     Medium y coûtait un demi-centime le tour et Large plus de deux. Le relevé
  //     du 04/10/2026 (`llm-pricing.ts`) dit l'inverse.
  //
  //     Un tour d'agent envoie de l'ordre de treize mille jetons — la consigne et
  //     le catalogue d'outils en font dix mille à eux seuls, mesurés — et en
  //     reçoit quelques centaines. Au tarif relevé :
  //
  //         Mistral Large 3      0,50 $ / 1,50 $ le million    ≈ 0,7 centime le tour
  //         Mistral Medium 3.5   1,50 $ / 7,50 $ le million    ≈ 2,1 centimes le tour
  //
  //     Un tour « Expert » se vend deux crédits : de 1,3 à 2 centimes selon la
  //     recharge. Servi par Large 3, il laisse une marge ; servi par Medium 3.5,
  //     il se vend SOUS son coût. Large 3 est donc la TÊTE du niveau.
  //
  //     Medium 3.5 est pourtant le modèle que Mistral dit « optimisé pour les
  //     agents » : il reste au catalogue, `surDemande` — pour qui le nomme, et
  //     pour le jour où un niveau au-dessus d'« Expert » aura SON prix. Il n'est
  //     jamais atteint par bascule : un régulateur ne promeut pas, et surtout pas
  //     vers le modèle qui coûte plus que ce qu'on encaisse. (`./ops/marge-ia.sh`
  //     refait ce calcul depuis les deux tableaux ; l'espace d'exploitation
  //     l'affiche.)
  //
  // ⚠️  Large 3 : TRENTE requêtes par minute pour tout le produit. Au-delà, le
  //     régulateur sert le repli — et le tour est facturé au prix du repli.
  {
    id: "mistral-large-2512",
    niveau: "fort",
    rang: 0,
    outils: true,
    jetonsParMinute: 800_000,
    requetesParSeconde: 0.5,
  },
  // Le repli du niveau « fort » : moins capable, mais largement mieux qu'une erreur.
  {
    id: "ministral-14b-2512",
    niveau: "fort",
    rang: 1,
    outils: true,
    jetonsParMinute: 3_000_000,
    requetesParSeconde: 4.0,
  },
  {
    id: "mistral-medium-2604",
    niveau: "fort",
    rang: 2,
    outils: true,
    jetonsParMinute: 1_000_000,
    requetesParSeconde: 33,
    surDemande: true,
  },

  // ── Moyen : le travail courant, les outils, les réponses de fond ──────────
  {
    id: "ministral-14b-2512",
    niveau: "moyen",
    rang: 0,
    outils: true,
    jetonsParMinute: 3_000_000,
    requetesParSeconde: 4.0,
  },
  {
    id: "ministral-8b-2512",
    niveau: "moyen",
    rang: 1,
    outils: true,
    jetonsParMinute: 2_000_000,
    requetesParSeconde: 25,
  },
  // Jusqu'au 04/10/2026 : 20 000 jetons/minute, à peine deux ou trois échanges —
  // d'où sa place en dernier recours. Il en a désormais 500 000.
  //
  // ⚠️  Son RANG n'a pas bougé pour autant, et c'est voulu : le remonter en tête
  //     du niveau est une décision qui se MESURE (`./ops/banc-agent.sh
  //     --modele=mistral-small-2603`), pas une qui se déduit d'un nom.
  {
    id: "mistral-small-2603",
    niveau: "moyen",
    rang: 2,
    outils: true,
    jetonsParMinute: 500_000,
    requetesParSeconde: 16,
  },

  // ⚠️  PRÉSENT POUR QUE LA PRÉFÉRENCE « Codestral » RÉSOUDE. Le catalogue
  //     commercial le propose ; sans ligne ici, `modeleParId` rendait
  //     `undefined`, la préférence était ignorée, et quelqu'un qui choisissait
  //     Codestral pour du code obtenait un modèle généraliste — en payant le
  //     tarif du spécialiste.
  //
  //     Dernier rang du niveau fort : il ne sert de repli à personne d'autre
  //     qu'en cas de saturation générale, ce qui est le comportement voulu pour
  //     un modèle spécialisé.
  {
    id: "codestral-2508",
    niveau: "fort",
    rang: 3,
    outils: true,
    jetonsParMinute: 625_000,
    requetesParSeconde: 2.08,
    specialise: true,
  },

  // ── Faible : classer, extraire, reformuler, router ────────────────────────
  {
    id: "ministral-8b-2512",
    niveau: "faible",
    rang: 0,
    outils: true,
    jetonsParMinute: 2_000_000,
    requetesParSeconde: 25,
  },
  {
    id: "ministral-3b-2512",
    niveau: "faible",
    rang: 1,
    outils: true,
    jetonsParMinute: 1_300_000,
    requetesParSeconde: 12.5,
  },
];

const ORDRE: NiveauIA[] = ["fort", "moyen", "faible"];

/**
 * Les candidats d'un niveau, du préféré au dernier recours, PUIS ceux des
 * niveaux inférieurs.
 *
 * ── Dégrader, jamais promouvoir ───────────────────────────────────────────
 *
 * On descend, on ne monte jamais. Deux raisons, et la seconde est la vraie :
 *
 *   1. le client a payé pour un niveau ; lui servir plus cher est notre affaire,
 *      pas la sienne, mais lui servir moins cher n'est jamais un surcoût ;
 *   2. si monter était permis, une saturation du niveau faible enverrait le
 *      trafic de masse — le routage, la classification — sur le modèle le plus
 *      cher du catalogue, au pire moment : celui où tout le monde travaille.
 *
 * Un modèle apparaît une seule fois dans la liste, même s'il sert à plusieurs
 * niveaux : le réessayer serait une seconde attente pour un refus déjà connu.
 */
export function candidats(niveau: NiveauIA, besoinOutils = false): ModeleIA[] {
  const depuis = ORDRE.indexOf(niveau);
  const vus = new Set<string>();
  const liste: ModeleIA[] = [];

  for (const n of ORDRE.slice(depuis)) {
    for (const m of MODELES.filter((x) => x.niveau === n).sort((a, b) => a.rang - b.rang)) {
      if (besoinOutils && !m.outils) continue;
      // Un modèle « sur demande » n'entre dans un plan que s'il est nommé
      // (`choisirModele`, `modelePrefere`) : jamais de lui-même.
      if (m.surDemande) continue;
      if (vus.has(m.id)) continue;
      vus.add(m.id);
      liste.push(m);
    }
  }
  return liste;
}

export function modeleParId(id: string): ModeleIA | undefined {
  const cible = ALIAS[id] ?? id;
  return MODELES.find((m) => m.id === cible);
}

/**
 * Le niveau d'un identifiant de modèle, pour les appelants qui en nomment un.
 *
 * ⚠️  Rend « moyen » pour un identifiant inconnu, JAMAIS « fort ». Un onglet
 *     resté ouvert avec un ancien script, ou un alias disparu du catalogue du
 *     fournisseur, ne doit pas se traduire par un appel au modèle le plus cher :
 *     c'est le défaut de facturation déjà corrigé une fois dans le chat.
 */
export function niveauDe(id: string): NiveauIA {
  return modeleParId(id)?.niveau ?? "moyen";
}

/**
 * Le niveau À FACTURER pour un tour : le plus bas entre celui qui était demandé
 * et celui du modèle qui a réellement répondu.
 *
 * ── Pourquoi « le plus bas niveau du modèle » ──────────────────────────────
 *
 * Un même modèle sert plusieurs niveaux : `ministral-14b` est la tête du niveau
 * « moyen » ET le repli du niveau « fort ». Ce qu'il vaut, c'est son niveau le
 * plus bas — celui auquel on l'obtient sans rien demander de plus. Un repli ne
 * devient pas un modèle supérieur parce qu'on l'a atteint par le haut.
 *
 * ⚠️  Jamais AU-DESSUS de la demande : un régulateur ne promeut pas, et si un
 *     jour il le faisait, ce ne serait pas au client de le payer.
 *
 * Un identifiant inconnu vaut « moyen », jamais « fort » — la même prudence que
 * `niveauDe`.
 */
export function niveauFacture(demande: NiveauIA, modeleServi: string): NiveauIA {
  const cible = ALIAS[modeleServi] ?? modeleServi;
  const niveaux = MODELES.filter((m) => m.id === cible).map((m) => m.niveau);
  // `ORDRE` va du plus fort au plus faible : le plus bas niveau a le plus grand rang.
  const rangDuModele = niveaux.length
    ? Math.max(...niveaux.map((n) => ORDRE.indexOf(n)))
    : ORDRE.indexOf("moyen");
  return ORDRE[Math.max(rangDuModele, ORDRE.indexOf(demande))];
}

/**
 * Le modèle de tête d'un niveau est-il PROPRE à ce niveau ?
 *
 * Sert à ne proposer « Expert » que s'il peut valoir plus que « Standard » :
 * un niveau dont tous les modèles servent aussi le niveau du dessous n'offre
 * rien de plus, quel que soit l'état du compte.
 */
export function modelesPropresAuNiveau(niveau: NiveauIA): ModeleIA[] {
  return MODELES.filter((m) => m.niveau === niveau && niveauFacture(niveau, m.id) === niveau).sort(
    (a, b) => a.rang - b.rang,
  );
}

/**
 * Les alias du fournisseur, ramenés aux identifiants datés du catalogue.
 *
 * ⚠️  Un alias `-latest` N'EST PAS garanti appelable : `mistral-large-latest`
 *     rend 403 sur cette clé alors que la page de quotas affiche
 *     `mistral-large-2512`. On ne s'appuie donc jamais sur un alias pour
 *     appeler — seulement pour comprendre ce qu'un ancien appelant voulait dire.
 */
const ALIAS: Record<string, string> = {
  "mistral-large-latest": "mistral-large-2512",
  "mistral-small-latest": "mistral-small-2603",
  // ⚠️  Pointait sur `mistral-small-2603` tant que Medium n'était pas au
  //     catalogue : qui demandait « Medium » recevait donc « Small ».
  "mistral-medium-latest": "mistral-medium-2604",
  "mistral-medium": "mistral-medium-2604",
  "mistral-medium-3.5": "mistral-medium-2604",
  "mistral-medium-3-5": "mistral-medium-2604",
  "ministral-14b-latest": "ministral-14b-2512",
  "ministral-8b-latest": "ministral-8b-2512",
  "ministral-3b-latest": "ministral-3b-2512",
  "codestral-latest": "codestral-2508",
};

/** L'identifiant catalogue correspondant à ce qu'un appelant a nommé. */
export function resoudreAlias(id: string): string {
  return ALIAS[id] ?? id;
}
