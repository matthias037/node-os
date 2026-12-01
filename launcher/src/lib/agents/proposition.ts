import { ressourceParSlug } from "@/config/ressources";

/**
 * Ce qu'un assistant propose de faire, et ce que l'interface accepte d'en faire.
 *
 * ── Pourquoi ce module existe ───────────────────────────────────────────────
 *
 * Les quatre copilotes (ERP, RH, Projets, Sessions) sont un copier-coller à une
 * quinzaine de lignes près. La divergence est déjà arrivée : celui des Sessions
 * demande encore son plan avec `doctype: "PROJETS"` et écrit dans les clés de
 * stockage `nodeos_gantt_*`. Corriger quatre fois à la main reproduirait l'écart.
 *
 * Les règles ci-dessous sont donc écrites UNE fois. Elles ne touchent ni au
 * stockage ni au rendu — renommer une clé de stockage rendrait invisibles les
 * conversations déjà enregistrées chez les utilisateurs.
 */

export interface Proposition {
  type?: string;
  subject?: string;
  path?: string;
  defaults?: Record<string, unknown>;
  options?: { values?: Record<string, unknown> };
}

/** Verdict sur une proposition : ce qu'on en fait, ou pourquoi on refuse. */
export type VerdictProposition =
  | { ouvrable: true; href: string }
  | { ouvrable: false; motif: string };

/**
 * Décide si une proposition peut être ouverte, et vers où.
 *
 * ── Trois refus, et ce que chacun évite ─────────────────────────────────────
 *
 * 1. UN CHEMIN QUI N'EST PAS INTERNE. `path` est écrit par un modèle de langage.
 *    Il partait jusqu'ici dans `router.push` sans le moindre contrôle : une
 *    valeur `https://…` ou `javascript:…` sortait l'utilisateur du logiciel sur
 *    un simple clic. On n'accepte qu'un chemin relatif à la racine, et on
 *    refuse `//`, qui est une adresse absolue déguisée.
 *
 * 2. UN ÉCRAN QUI N'EXISTE PAS. Le modèle peut inventer `/erp/devis-clients`.
 *    Mieux vaut un bouton grisé qui dit « écran inconnu » qu'un clic qui mène
 *    à une page 404 : dans le second cas, l'utilisateur conclut que le logiciel
 *    est cassé.
 *
 * 3. UN ÉCRAN RETIRÉ. Le Dirigeant a pu retirer cet écran à cette personne, ou
 *    l'exploitant l'avoir masqué pour réserve réglementaire — c'est le cas des
 *    bulletins de paie. Le prompt RH, lui, continue de proposer
 *    `/rh/bulletins-paie` : sans ce contrôle, l'assistant enverrait les gens
 *    sur une page qui répond 404.
 *
 * ⚠️  C'est une frontière de COHÉRENCE, pas de sécurité. Elle évite de proposer
 *     l'impossible ; elle ne protège aucune donnée. Les droits réels sont ceux
 *     de la session Frappe de l'utilisateur.
 */
export function verdictProposition(
  p: Proposition,
  ecransRetires: readonly string[] = [],
  /**
   * Applications comprises dans le FORFAIT du client.
   *
   * ── Le quatrième refus, et il manquait ────────────────────────────────────
   *
   * ⚠️  `ecransRetires` ne dit RIEN du forfait : il porte ce que le Dirigeant a
   *     retiré à une personne et ce que l'exploitant masque par réserve
   *     réglementaire. Un client dont le forfait ne comprend pas les Projets
   *     recevait donc des propositions vers `/gantt/...` — et, depuis que
   *     l'assistant exécute, se serait vu créer une tâche dans un logiciel qu'il
   *     ne peut pas ouvrir.
   *
   *     Les agents sont pourtant par logiciel : c'est le CROISEMENT qui pose
   *     problème — l'agent ERP proposant une tâche, l'agent Messagerie
   *     proposant une fiche prospect.
   *
   * Vide ou omis = pas de contrôle, pour les appelants qui ne le connaissent
   * pas encore. Le jour où l'un d'eux l'oublie, on perd un refus, on n'en
   * invente pas un.
   */
  basesAutorisees?: readonly string[],
): VerdictProposition {
  const chemin = (p.path ?? "").trim();
  if (!chemin) return { ouvrable: false, motif: "aucun écran indiqué" };

  // 1. Chemin interne uniquement.
  if (!chemin.startsWith("/") || chemin.startsWith("//")) {
    return { ouvrable: false, motif: "chemin hors du logiciel" };
  }

  // 2. L'écran doit exister. Le premier segment est l'application, le second le
  //    slug de la ressource ; `/erp` seul (l'accueil d'une application) est
  //    légitime et n'a pas de slug à résoudre.
  const segments = chemin.split("?")[0].split("/").filter(Boolean);
  const [base, slug] = segments;
  if (!base) return { ouvrable: false, motif: "chemin vide" };

  // ⚠️  LA BASE EST CONTRÔLÉE MÊME SANS SLUG. Le contrôle vivait entièrement
  //     sous `if (slug)` : tout chemin à UN segment était donc déclaré ouvrable
  //     sans la moindre vérification. Étaient « ouvrables » `/crm` — servi par
  //     Frappe, jamais par cette application — et `/mail`, une maquette sans
  //     route d'API, plus n'importe quelle faute de frappe répondant 404.
  //
  //     C'est littéralement le refus n° 2 que ce module dit appliquer.
  if (!BASES_OUVRABLES.includes(base)) {
    return { ouvrable: false, motif: "écran inconnu" };
  }

  // 2 bis. Le logiciel doit être dans le forfait du client.
  if (basesAutorisees && basesAutorisees.length > 0 && !basesAutorisees.includes(base)) {
    return { ouvrable: false, motif: "logiciel absent de votre forfait" };
  }

  // `/sessions/<identifiant>` est une route réelle, mais son second segment
  // n'est pas un slug de registre : on l'accepte nommément plutôt que de le
  // faire échouer sur une résolution qui n'a pas lieu d'être.
  if (base === "sessions" || base === "mail") {
    return { ouvrable: true, href: avecParametres(chemin, p.defaults) };
  }

  if (slug) {
    const ressource = ressourceParSlug(slug);
    if (!ressource) return { ouvrable: false, motif: "écran inconnu" };
    if (ressource.base !== base) {
      // `/rh/clients` : le slug existe, mais pas sous cette application. La page
      // répondrait 404 — le registre ERP ne cherche que dans ses propres
      // ressources.
      return { ouvrable: false, motif: "écran inconnu dans cette application" };
    }

    // 3. Écran retiré à cette personne, ou masqué pour réserve réglementaire.
    //
    // ⚠️  La liste vient du SERVEUR, par `ecransRetires`. Ne pas rappeler
    //     `cheminsMasquesParConformite()` ici : elle lit
    //     `process.env.NODE_OS_MODULES_NON_CONFORMES`, une variable SANS
    //     préfixe `NEXT_PUBLIC_`. Next.js ne l'inline donc pas dans le paquet du
    //     navigateur, et l'appel rendrait toujours `[]` — un masquage
    //     silencieusement inopérant, ce qui est pire que pas de masquage.
    //     Les gabarits, eux, l'évaluent côté serveur et la joignent à la liste.
    const cle = `${ressource.base}/${ressource.slug}`;
    if (ecransRetires.includes(cle)) {
      return { ouvrable: false, motif: "écran non accessible" };
    }
  }

  return { ouvrable: true, href: avecParametres(chemin, p.defaults) };
}

/**
 * Applications dont un écran peut être proposé.
 *
 * ⚠️  Liste FERMÉE, et volontairement courte : une maquette marquée « à venir »
 *     n'y entre pas — proposer un écran vide à quelqu'un est pire que ne rien
 *     proposer.
 *
 * ⚠️  `crm` en était EXCLU, au motif que `/crm` était servi par Frappe. C'était
 *     vrai jusqu'au 05/09/2026 ; depuis, le CRM a ses écrans ici, et l'exclusion
 *     restée en place grisait TOUTES les propositions de son copilote — « écran
 *     inconnu » sur une piste à ouvrir comme sur une fiche à ajouter. Constaté
 *     le 15/09/2026 avec une liste de prospects déposée dans l'assistant.
 */
// ⚠️  `mail` est traité comme `sessions` juste au-dessus : son second segment
//     est un identifiant de Communication (« 3f7a1c… »), pas un slug de
//     registre. Le résoudre échouerait sur toutes les propositions de l'agent
//     Messagerie — et le refus se lirait « écran inconnu », c'est-à-dire un
//     défaut de notre côté présenté comme une erreur de l'utilisateur.
const BASES_OUVRABLES = ["erp", "rh", "gantt", "sessions", "mail", "crm"];

/**
 * Les `defaults` deviennent des paramètres d'URL.
 *
 * Une valeur vide est retirée plutôt qu'envoyée : `?customer=` poserait une
 * chaîne vide dans le champ, ce qui n'est pas la même chose que ne rien poser.
 */
function avecParametres(chemin: string, defaults?: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(defaults ?? {})) {
    if (valeur !== null && valeur !== undefined && valeur !== "") {
      params.set(cle, String(valeur));
    }
  }
  const requete = params.toString();
  return requete ? `${chemin}?${requete}` : chemin;
}

/**
 * Ce que le bouton annonce.
 *
 * ⚠️  JAMAIS « Créer » ni « Enregistrer ». L'assistant n'écrit rien : il ouvre
 *     un écran. Un bouton qui dit « Créer la facture » ferait croire à
 *     l'utilisateur que la facture existe — alors qu'elle n'existera qu'après
 *     qu'il aura relu le formulaire et cliqué lui-même sur Enregistrer.
 *
 *     Le champ `type` était déclaré dans les quatre copilotes et relu dans
 *     aucun. C'est ici, et seulement ici, qu'il sert.
 */
export function libelleProposition(p: Proposition): string {
  switch (natureProposition(p)) {
    case "execution":
      // ⚠️  ICI, ET SEULEMENT ICI, « Créer » est le mot juste — et la règle
      //     ci-dessus s'inverse pour la même raison qui la fondait. Elle
      //     interdisait « Créer » parce que le bouton n'écrivait rien : il
      //     ouvrait un écran, et promettre une création qui n'a pas lieu est le
      //     pire des mensonges d'interface.
      //
      //     Ce bouton-ci CRÉE. Écrire « Y aller » serait le mensonge inverse,
      //     et le plus grave des deux : la personne cliquerait sans savoir
      //     qu'elle écrit dans son logiciel.
      if (p.type === "CreerPiste") return "Ajouter la piste";
      if (p.type === "CreerEntreprise") return "Ajouter l'entreprise";
      if (p.type === "CreerRelance") return "Créer la relance";
      if (p.type === "ConvertirPiste") return "Convertir en affaire";
      return "Créer la tâche";
    case "formulaire":
      return estBrouillonDeMessage(p) ? "Ouvrir le message prérempli" : "Ouvrir le formulaire prérempli";
    default:
      return "Ouvrir l'écran";
  }
}

/**
 * Le bouton qui confirme d'un geste les créations d'une même réponse.
 *
 * Il nomme ce qu'il crée quand c'est d'un seul type — « Ajouter les 12
 * pistes » — pour la même raison que chaque carte : on ne clique pas sur un
 * bouton qui écrit sans savoir ce qu'il écrit.
 */
export function libelleToutConfirmer(propositions: Proposition[], nombre: number): string {
  const types = new Set(
    propositions.filter((p) => natureProposition(p) === "execution").map((p) => p.type),
  );
  if (types.size === 1) {
    if (types.has("CreerPiste")) return `Ajouter les ${nombre} pistes`;
    if (types.has("CreerEntreprise")) return `Ajouter les ${nombre} entreprises`;
    if (types.has("CreerTache")) return `Créer les ${nombre} tâches`;
    if (types.has("CreerRelance")) return `Créer les ${nombre} relances`;
    if (types.has("ConvertirPiste")) return `Convertir les ${nombre} pistes`;
  }
  return `Tout ajouter (${nombre})`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce que le CRM fait de mieux, et qui manquait ici
// ═══════════════════════════════════════════════════════════════════════════
//
// ── Le constat du propriétaire ─────────────────────────────────────────────
//
// « Les propositions du CRM sont bien présentées, inspire-toi de son système
// pour les autres logiciels. » Il a raison, et la différence n'est pas
// cosmétique :
//
//   • le CRM affiche CE QU'IL VA FAIRE — le texte du commentaire, le titre de
//     la tâche, son échéance — puis demande « Confirmer » ou « Ignorer », et
//     marque la carte « Confirmé » ensuite ;
//   • le launcher affichait un intitulé, LE CHEMIN BRUT (« /rh/conges »), et un
//     unique bouton qui se contentait de naviguer. Rien ne disait ce qui allait
//     se passer, et un bouton grisé portant « écran inconnu » se lit comme un
//     logiciel cassé.
//
// ── Trois natures, et elles ne se confondent pas ───────────────────────────
//
//   `navigation`  on ouvre un écran. Rien n'est écrit.
//   `formulaire`  on ouvre un écran PRÉ-REMPLI. Rien n'est écrit tant que la
//                 personne n'a pas relu et enregistré elle-même — c'est la
//                 règle pour tout document qui engage : devis, facture, congé.
//   `execution`   on ÉCRIT, après confirmation explicite. Réservé à ce qui est
//                 anodin et réversible — une tâche, un commentaire.
//
// ⚠️  Ne jamais faire glisser un devis ou une facture vers `execution`. Le CRM
//     ne le fait pas non plus : il exécute des commentaires et des tâches, et
//     rien qui porte un montant.

export type NatureProposition = "navigation" | "formulaire" | "execution";

/**
 * L'écran auquel une proposition se rattache, pour la faire valider.
 *
 * ⚠️  Une EXÉCUTION n'a pas de `path` — elle n'ouvre rien — mais elle écrit
 *     quelque part, et ce quelque part appartient à un logiciel. Une tâche vit
 *     dans les Projets : la valider contre `/gantt/taches` fait passer
 *     l'exécution par les MÊMES refus que la navigation — forfait, écran retiré,
 *     réserve réglementaire — au lieu d'une seconde garde à maintenir à part.
 */
export function cheminDeValidation(p: Proposition): string {
  if (natureProposition(p) !== "execution") return p.path ?? "";
  return ECRAN_DES_EXECUTIONS[p.type as TypeExecution];
}

/**
 * Les créations qu'un bouton exécute, et l'écran où chacune écrit.
 *
 * ⚠️  Une piste et une entreprise ne portent aucun montant et se suppriment
 *     d'un clic : elles ont la propriété qui autorise l'exécution d'une tâche.
 *     Le 15/09/2026, le propriétaire demandait qu'une liste de prospects déposée
 *     dans l'assistant donne « des boutons pour ajouter » — douze formulaires
 *     préremplis à ouvrir, enregistrer et refermer un par un n'en étaient pas.
 *     Une AFFAIRE, qui porte un montant attendu, reste en formulaire.
 */
export const ECRAN_DES_EXECUTIONS = {
  CreerTache: "/gantt/taches",
  CreerPiste: "/crm/pistes",
  CreerEntreprise: "/crm/entreprises",
  // Une relance est une tâche du CRM : anodine, défaisable d'un clic.
  CreerRelance: "/crm/relances",
  // Convertir une piste ouvre une affaire — sans montant tant qu'on n'en
  // donne pas — et inscrit l'entreprise au carnet : c'est le geste que la fiche
  // offre d'un bouton, et l'assistant le propose au même titre.
  ConvertirPiste: "/crm/affaires",
} as const;

export type TypeExecution = keyof typeof ECRAN_DES_EXECUTIONS;

export function natureProposition(p: Proposition): NatureProposition {
  if (p.type && Object.hasOwn(ECRAN_DES_EXECUTIONS, p.type)) return "execution";
  if (p.type === "CreateDraft") return "formulaire";
  return "navigation";
}

/** Une ligne de la carte : « Échéance — 12/09/2026 ». */
export interface DetailProposition {
  libelle: string;
  valeur: string;
}

export interface DescriptionProposition {
  /** Nom d'icône lucide, choisi par la NATURE et non par le modèle. */
  icone: "navigation" | "formulaire" | "tache" | "piste" | "entreprise" | "relance" | "affaire";
  titre: string;
  details: DetailProposition[];
}

/**
 * Ce que la carte affiche AVANT que la personne ne décide.
 *
 * ── Pourquoi le chemin brut disparaît ──────────────────────────────────────
 *
 * ⚠️  La carte affichait « /rh/conges » sous l'intitulé. C'est une adresse
 *     technique : elle n'apprend rien à un dirigeant de PME, et elle occupe la
 *     place de ce qu'il voudrait vraiment savoir — quel écran, avec quelles
 *     valeurs déjà remplies. On nomme donc l'écran, et on liste les valeurs.
 */
export function decrireProposition(p: Proposition): DescriptionProposition {
  const nature = natureProposition(p);
  const details: DetailProposition[] = [];

  if (nature === "execution" && (p.type === "CreerPiste" || p.type === "CreerEntreprise")) {
    // Les valeurs que la création retiendra, et elles seules : une valeur
    // montrée ici puis écartée à l'écriture serait une promesse non tenue.
    const piste = p.type === "CreerPiste";
    const d = p.defaults ?? {};
    const lignes: [string, unknown][] = piste
      ? [
          ["Entreprise", d.organization],
          ["E-mail", d.email],
          ["Téléphone", d.mobile_no],
          ["Site web", d.website],
          ["Fonction", d.job_title],
          // Gardés dans une note attachée à la piste — voir `donnees-execution`.
          ["Adresse", d.adresse],
          ["Secteur", d.secteur],
        ]
      : [["Site web", d.website]];
    for (const [libelle, valeur] of lignes) {
      if (typeof valeur === "string" && valeur.trim()) {
        details.push({ libelle, valeur: valeur.trim() });
      }
    }
    const nom = piste
      ? [d.first_name, d.last_name].filter((v) => typeof v === "string" && v.trim()).join(" ")
      : typeof d.organization_name === "string"
        ? d.organization_name
        : "";
    details.unshift({ libelle: "Écran", valeur: piste ? "CRM → Pistes" : "CRM → Entreprises" });
    return {
      icone: piste ? "piste" : "entreprise",
      titre: String(nom).trim() || p.subject?.trim() || (piste ? "Nouvelle piste" : "Nouvelle entreprise"),
      details,
    };
  }

  if (nature === "execution" && p.type === "ConvertirPiste") {
    const d = p.defaults ?? {};
    if (typeof d.piste === "string" && d.piste.trim()) details.push({ libelle: "Piste", valeur: d.piste.trim() });
    if (Number(d.montant) > 0) details.push({ libelle: "Montant attendu", valeur: `${Number(d.montant).toLocaleString("fr-FR")} €` });
    if (typeof d.echeance === "string" && d.echeance.trim()) details.push({ libelle: "Échéance", valeur: dateLisible(d.echeance) });
    details.push({ libelle: "Écran", valeur: "CRM → Affaires" });
    return { icone: "affaire", titre: p.subject?.trim() || "Convertir la piste en affaire", details };
  }

  if (nature === "execution" && p.type === "CreerRelance") {
    const d = p.defaults ?? {};
    if (typeof d.echeance === "string" && d.echeance.trim()) details.push({ libelle: "Échéance", valeur: dateLisible(d.echeance) });
    if (typeof d.fiche === "string" && d.fiche.trim()) details.push({ libelle: "Rattachée à", valeur: d.fiche.trim() });
    details.push({ libelle: "Écran", valeur: "CRM → Relances" });
    return { icone: "relance", titre: p.subject?.trim() || "Nouvelle relance", details };
  }

  if (nature === "execution") {
    const d = p.defaults ?? {};
    if (typeof d.description === "string" && d.description.trim()) {
      details.push({ libelle: "Description", valeur: d.description.trim() });
    }
    if (typeof d.echeance === "string" && d.echeance.trim()) {
      details.push({ libelle: "Échéance", valeur: dateLisible(d.echeance) });
    }
    if (typeof d.projet === "string" && d.projet.trim()) {
      details.push({ libelle: "Projet", valeur: d.projet.trim() });
    }
    // ⚠️  La priorité est ACCEPTÉE par l'exécution : ne pas l'afficher ferait
    //     créer une tâche « Urgent » sans que personne ne l'ait vu passer.
    //     Traduite : « High » ne veut rien dire pour un dirigeant français.
    const PRIORITES: Record<string, string> = {
      Low: "Basse",
      Medium: "Moyenne",
      High: "Haute",
      Urgent: "Urgente",
    };
    if (typeof d.priorite === "string" && PRIORITES[d.priorite]) {
      details.push({ libelle: "Priorité", valeur: PRIORITES[d.priorite] });
    }
    return {
      icone: "tache",
      titre: p.subject?.trim() || "Nouvelle tâche",
      details,
    };
  }

  // ── Un message à écrire (assistants CRM et Messagerie) ────────────────────
  //
  // La carte montrait les clés de l'adresse — « a », « objet », « corps » —
  // comme des champs de formulaire. Elle montre désormais le message : à qui,
  // son objet, son texte. Rien ne part : le bouton ouvre la messagerie avec ce
  // brouillon, et c'est la personne qui envoie (30/09/2026).
  if (nature === "formulaire" && estBrouillonDeMessage(p)) {
    const d = p.defaults ?? {};
    const lu = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const a = lu(d.a);
    const objet = lu(d.objet);
    const corps = lu(d.corps);
    details.push({ libelle: "Écran", valeur: "Messagerie → Nouveau message" });
    details.push({ libelle: "À", valeur: a || "adresse à compléter dans la messagerie" });
    if (objet) details.push({ libelle: "Objet", valeur: objet });
    if (corps) details.push({ libelle: "Message", valeur: corps.length > 600 ? `${corps.slice(0, 600).trimEnd()}…` : corps });
    return { icone: "formulaire", titre: p.subject?.trim() || (a ? `Écrire à ${a}` : "Nouveau message"), details };
  }

  // Navigation et formulaire : on NOMME l'écran plutôt que d'afficher son URL.
  const ecran = nomDeLEcran(p.path ?? "");
  if (ecran) details.push({ libelle: "Écran", valeur: ecran });

  if (nature === "formulaire") {
    for (const [cle, valeur] of Object.entries(p.defaults ?? {})) {
      if (valeur === null || valeur === undefined || valeur === "") continue;
      // `composer` et consorts pilotent l'écran, ils ne sont pas des données à
      // montrer : les afficher ferait lire « composer — 1 » à l'utilisateur.
      if (cle === "composer") continue;
      details.push({ libelle: cle, valeur: String(valeur) });
    }
  }

  return {
    icone: nature === "formulaire" ? "formulaire" : "navigation",
    titre: p.subject?.trim() || (nature === "formulaire" ? "Formulaire prérempli" : "Ouvrir un écran"),
    details,
  };
}

/** Un brouillon de message : la messagerie, ouverte sur sa fenêtre de rédaction. */
export function estBrouillonDeMessage(p: Proposition): boolean {
  const chemin = (p.path ?? "").split("?")[0].replace(/\/+$/, "");
  return chemin === "/mail" && String(p.defaults?.composer ?? "") === "1";
}

/** Le nom lisible d'un écran, depuis son chemin. */
function nomDeLEcran(chemin: string): string | null {
  const segments = chemin.split("?")[0].split("/").filter(Boolean);
  const [base, slug] = segments;
  if (!base) return null;

  const APPS: Record<string, string> = {
    erp: "Gestion",
    rh: "Ressources humaines",
    gantt: "Projets",
    sessions: "Sessions IA",
    mail: "Messagerie",
    crm: "CRM",
  };
  const app = APPS[base] ?? base;
  if (!slug) return app;

  const ressource = ressourceParSlug(slug);
  // Un slug inconnu n'est pas une raison de ne rien dire : `verdictProposition`
  // refusera de toute façon, et la carte doit rester lisible.
  return ressource ? `${app} → ${ressource.libelle}` : app;
}

/** `2026-09-12` → `12/09/2026`. Rendue telle quelle si elle n'est pas une date. */
function dateLisible(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}
