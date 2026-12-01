import "server-only";

import { callLlm, LlmEgressError, PiiLeakBlockedError } from "@/lib/llm/egress";
import { PiiShield } from "@/lib/privacy/pii";
import { sourcesCitees, verifierCitations } from "@/lib/marketseek/citations";
import { extraireJson } from "@/lib/marketseek/json";
import { REQUETES_PAR_SECTION, SECTIONS_ETUDE, type SectionEtude } from "@/config/marketseek";
import type {
  InstantaneInterne,
  PlanEtude,
  SectionRapport,
  SourceEtude,
  SyntheseEtude,
} from "@/lib/marketseek/types";

/**
 * Les trois appels au modèle d'une étude : le plan, une section, la synthèse.
 *
 * ── ⚠️  LA RÈGLE QUI GOUVERNE LES TROIS ────────────────────────────────────
 *
 * Le modèle n'a JAMAIS le droit d'apporter un chiffre de lui-même. Il travaille
 * sur les sources que NOUS lui donnons — numérotées — et chaque nombre du
 * rapport doit porter la référence `[n]` de celle qui le contient. Ce qu'aucune
 * source n'établit est dit « non trouvé dans les sources ». Une étude de marché
 * qui « complète » vaudrait moins que rien : un dirigeant y adosserait une
 * décision.
 *
 * Après l'appel, `verifierCitations` retire toute référence qui ne correspond
 * à aucune source transmise. Un `[12]` inventé par le modèle ne peut donc pas
 * donner à un chiffre l'apparence d'une preuve.
 *
 * ── Le bouclier PII ─────────────────────────────────────────────────────────
 *
 * Un bouclier PAR APPEL, jamais partagé. Les sources du web contiennent parfois
 * des adresses et des téléphones ; l'instantané interne contient des noms de
 * clients. Tout passe masqué, tout revient démasqué ici, et nulle part avant.
 */

export class AnalyseEtudeError extends Error {
  constructor(message: string, readonly transitoire: boolean) {
    super(message);
    this.name = "AnalyseEtudeError";
  }
}

interface Contexte {
  tenantId: string;
  userId: string | null;
  sujet: string;
  perimetre: string;
  objectif: string;
}

/** L'en-tête commun : ce dont il est question, dit une fois. */
function cadre(c: Contexte): string {
  return [
    `Sujet de l'étude : ${c.sujet}`,
    c.perimetre ? `Périmètre : ${c.perimetre}` : "Périmètre : France",
    c.objectif ? `Décision à éclairer : ${c.objectif}` : "",
    `Date du jour : ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Un texte, quelle que soit la forme rendue par le modèle.
 *
 * ⚠️  `String(objet)` donne « [object Object] » — c'est ce que la première
 *     étude de recette a affiché comme « votre position ». Un objet devient des
 *     lignes « clé : valeur », un tableau des lignes.
 */
function texteLibre(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(texteLibre).filter(Boolean).join("\n");
  if (typeof v === "object") {
    return Object.entries(v as Record<string, unknown>)
      .map(([cle, val]) => {
        const t = texteLibre(val);
        return t ? `**${cle}** : ${t}` : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return String(v);
}

async function appeler<T>(params: {
  contexte: Contexte;
  systeme: string;
  utilisateur: string;
  niveau: "moyen" | "fort";
  timeoutMs: number;
}): Promise<T> {
  // Deux essais : le second rappelle la consigne JSON, plus froidement. Une
  // étape entière — recherches comprises — ne doit pas se rejouer pour un
  // guillemet mal échappé.
  for (let essai = 0; essai < 2; essai += 1) {
    const shield = new PiiShield();
    let resultat;
    try {
      resultat = await callLlm({
        niveau: params.niveau,
        messages: [
          {
            role: "system",
            content:
              essai === 0
                ? params.systeme
                : `${params.systeme}\n\nTa réponse précédente n'était pas un JSON valide. Réponds par UN SEUL objet JSON strict, sans texte autour : guillemets internes échappés (\\"), retours à la ligne écrits \\n, aucune virgule finale.`,
          },
          { role: "user", content: params.utilisateur },
        ],
        temperature: essai === 0 ? 0.2 : 0.1,
        timeoutMs: params.timeoutMs,
        json: true,
        shield,
        feature: "marketseek",
        tenantId: params.contexte.tenantId,
        userId: params.contexte.userId,
      });
    } catch (err) {
      if (err instanceof PiiLeakBlockedError) {
        throw new AnalyseEtudeError(
          "Une donnée personnelle n'a pas pu être protégée avant l'envoi : l'étape est refusée.",
          false,
        );
      }
      if (err instanceof LlmEgressError) {
        throw new AnalyseEtudeError("Le service d'analyse est momentanément indisponible.", true);
      }
      throw err;
    }
    const brut = shield.unmask(resultat.maskedContent);
    const objet = extraireJson<T>(brut);
    if (objet) return objet;

    // Journalisé MASQUÉ (jamais le texte démasqué) : sans cela, un échec
    // « résultat inexploitable » ne dit pas si le modèle a tronqué, enrobé ou
    // cassé son JSON — et l'étape est retentée à l'aveugle.
    const m = resultat.maskedContent;
    console.warn(
      `[marketseek] réponse inexploitable (essai ${essai + 1}, ${m.length} car., ${resultat.completionTokens} jetons, ${resultat.model}) : début « ${m.slice(0, 300).replace(/\s+/g, " ")} » … fin « ${m.slice(-200).replace(/\s+/g, " ")} »`,
    );
  }
  throw new AnalyseEtudeError("Le modèle n'a pas rendu un résultat exploitable.", true);
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. Le plan de recherche
// ═══════════════════════════════════════════════════════════════════════════

export async function planifier(c: Contexte): Promise<PlanEtude> {
  const systeme = [
    "Tu prépares une étude de marché pour une PME française. Tu ne rédiges rien :",
    "tu proposes les RECHERCHES WEB à faire, section par section.",
    "",
    "Règles :",
    `- pour chaque section, exactement ${REQUETES_PAR_SECTION} requêtes, en français, courtes (4 à 9 mots), précises, telles qu'on les taperait dans un moteur de recherche ;`,
    "- une requête vise des faits datés et chiffrés : ajoute l'année en cours ou la précédente quand c'est utile, le pays ou la région du périmètre ;",
    "- varie les angles (étude, chiffres officiels, presse professionnelle, fédération du secteur, INSEE, Xerfi, syndicats professionnels) ;",
    "- jamais de requête générique (« marché », « tendances ») sans le sujet ;",
    "- réponds UNIQUEMENT par un objet JSON de la forme :",
    '{"resumeSujet":"une phrase","motsCles":["…"],"sections":[{"cle":"marche","requetes":["…","…","…"]}, …]}',
    "",
    "Les clés de section, dans cet ordre, et leur question :",
    ...SECTIONS_ETUDE.map((s) => `- ${s.cle} : ${s.question}`),
  ].join("\n");

  const plan = await appeler<PlanEtude>({
    contexte: c,
    systeme,
    utilisateur: cadre(c),
    niveau: "moyen",
    timeoutMs: 60_000,
  });

  // ── Normalisation : les clés que NOUS attendons, rien d'autre ────────────
  const parCle = new Map((plan.sections ?? []).map((s) => [String(s.cle), s]));
  const sections = SECTIONS_ETUDE.map((s) => {
    const propose = parCle.get(s.cle);
    const requetes = (propose?.requetes ?? [])
      .map((r) => String(r).trim())
      .filter((r) => r.length >= 4 && r.length <= 120)
      .slice(0, REQUETES_PAR_SECTION);
    return { cle: s.cle, requetes: requetes.length > 0 ? requetes : requetesDeRepli(s, c) };
  });

  return {
    resumeSujet: String(plan.resumeSujet ?? c.sujet).slice(0, 300),
    motsCles: (plan.motsCles ?? []).map(String).slice(0, 12),
    sections,
  };
}

/** Si le modèle n'a rien proposé d'utilisable, des requêtes évidentes. */
function requetesDeRepli(s: SectionEtude, c: Contexte): string[] {
  const ou = c.perimetre || "France";
  const annee = new Date().getFullYear();
  const base: Record<string, string[]> = {
    marche: [`marché ${c.sujet} ${ou} ${annee}`, `chiffres ${c.sujet} ${ou}`, `étude ${c.sujet} tendances`],
    clients: [`clients ${c.sujet} ${ou}`, `besoins clients ${c.sujet}`, `critères d'achat ${c.sujet}`],
    concurrence: [`principaux acteurs ${c.sujet} ${ou}`, `concurrents ${c.sujet}`, `leaders ${c.sujet} ${ou}`],
    prix: [`prix ${c.sujet} ${ou} ${annee}`, `tarifs ${c.sujet}`, `modèle économique ${c.sujet}`],
    canaux: [`distribution ${c.sujet} ${ou}`, `canaux de vente ${c.sujet}`, `vente en ligne ${c.sujet}`],
    reglementation: [`réglementation ${c.sujet} ${ou}`, `normes ${c.sujet}`, `obligations ${c.sujet} ${annee}`],
  };
  return base[s.cle] ?? [`${c.sujet} ${s.titre}`];
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Une section, à partir de ses sources
// ═══════════════════════════════════════════════════════════════════════════

const REGLES_REDACTION = [
  "Règles absolues :",
  "- tu n'utilises QUE les sources fournies, numérotées [n] ; chaque chiffre, chaque nom d'acteur, chaque affirmation factuelle porte sa référence [n] juste après ;",
  "- tu n'inventes aucun chiffre, aucune estimation, aucun exemple ; si les sources ne permettent pas de répondre à une partie de la question, tu écris « Non trouvé dans les sources consultées » et tu le notes dans « manques » ;",
  "- tu ne cites jamais un chiffre sans sa référence ; un chiffre sans source est interdit — pas d'ordre de grandeur « sectoriel », pas de « logique urbaine », pas de fourchette de mémoire : ce que les sources ne disent pas n'est pas écrit ;",
  "- les crochets [ ] ne servent QU'aux références numériques [n] : jamais de note entre crochets (« [Non trouvé] », « [source manquante] »), jamais de lien Markdown ; une information absente se dit en clair, « non trouvé dans les sources consultées », et va dans « manques » ;",
  "- tu écris en français, à l'attention d'un dirigeant de PME : phrases courtes, paragraphes brefs, listes à puces quand il y a plusieurs éléments, un tableau Markdown quand tu compares des acteurs ou des prix ;",
  "- tu dates les chiffres quand la source les date (« en 2024 ») ;",
  "- 250 à 450 mots, jamais plus de 500 : « contenu » est une chaîne JSON, ses retours à la ligne sont écrits \\n et ses guillemets internes \\\" ; préfère les guillemets « » dans le texte.",
  "",
  "Réponds UNIQUEMENT par un objet JSON de la forme :",
  '{"contenu":"markdown avec les références [n]","chiffres":[{"libelle":"…","valeur":"…","source":3}],"fiabilite":"haute|moyenne|faible","manques":["…"]}',
  "« fiabilite » dit la solidité des sources : haute si des sources officielles ou professionnelles concordent, faible si une seule source ou des sources indirectes.",
].join("\n");

function blocSources(sources: SourceEtude[], longueurMax = Infinity): string {
  return sources
    .map(
      (s) =>
        `[${s.n}] ${s.titre}\n${s.url}\n${s.lue ? "(page lue)" : "(extrait de recherche seulement)"}\n${s.extrait.slice(0, longueurMax)}`,
    )
    .join("\n\n---\n\n");
}

/** Les sources des sections précédentes : les dernières, transmises en court. */
const LONGUEUR_ANTERIEURE = 600;
const ANTERIEURES_MAX = 12;

export async function analyserSection(params: {
  contexte: Contexte;
  section: SectionEtude;
  /** Les sources trouvées pour CETTE section. */
  sources: SourceEtude[];
  /** Celles des sections précédentes — utilisables si elles répondent. */
  anterieures?: SourceEtude[];
}): Promise<SectionRapport> {
  const { contexte: c, section, sources } = params;
  const anterieures = (params.anterieures ?? []).slice(-ANTERIEURES_MAX);

  if (sources.length === 0 && anterieures.length === 0) {
    // Aucune source : on le DIT, on n'appelle pas le modèle pour qu'il brode.
    return {
      cle: section.cle,
      titre: section.titre,
      contenu: "Aucune source n'a pu être consultée pour cette section. Les moteurs de recherche n'ont rien rendu d'exploitable sur ce sujet dans ce périmètre.",
      chiffres: [],
      fiabilite: "faible",
      manques: ["Aucune source consultée."],
      nbSources: 0,
    };
  }

  const systeme = [
    "Tu rédiges UNE section d'une étude de marché pour une PME française.",
    "",
    REGLES_REDACTION,
  ].join("\n");

  const utilisateur = [
    cadre(c),
    "",
    `Section à rédiger : ${section.titre}`,
    `Question : ${section.question}`,
    "",
    sources.length > 0
      ? ["Sources trouvées pour cette section :", "", blocSources(sources)].join("\n")
      : "Les recherches propres à cette section n'ont rien rendu. Tu ne disposes que des sources des sections précédentes, ci-dessous : n'en tire que ce qui répond VRAIMENT à la question, et dis clairement ce qui reste non trouvé.",
    ...(anterieures.length > 0
      ? [
          "",
          "Sources déjà consultées pour les sections précédentes — utilisables, avec leur numéro, si elles répondent à la question :",
          "",
          blocSources(anterieures, LONGUEUR_ANTERIEURE),
        ]
      : []),
  ].join("\n");

  const brut = await appeler<Partial<SectionRapport>>({
    contexte: c,
    systeme,
    utilisateur,
    niveau: "fort",
    timeoutMs: 150_000,
  });

  // Les références admises : toutes les sources de l'étude à ce stade —
  // celles de la section, et les précédentes.
  const nMin = anterieures.length > 0 ? Math.min(anterieures[0].n, sources[0]?.n ?? Infinity) : sources[0].n;
  const nMax = Math.max(sources[sources.length - 1]?.n ?? 0, anterieures[anterieures.length - 1]?.n ?? 0);
  const contenu = verifierCitations(texteLibre(brut.contenu), nMin, nMax);
  const fiabilite = (["haute", "moyenne", "faible"] as const).includes(
    brut.fiabilite as "haute",
  )
    ? (brut.fiabilite as SectionRapport["fiabilite"])
    : "moyenne";

  const chiffres = (Array.isArray(brut.chiffres) ? brut.chiffres : [])
    .filter((x) => x && typeof x === "object")
    .map((x) => ({
      libelle: texteLibre(x.libelle).slice(0, 160),
      valeur: texteLibre(x.valeur).slice(0, 80),
      source: Number(x.source),
    }))
    .filter((x) => x.libelle && x.valeur && x.source >= nMin && x.source <= nMax)
    .slice(0, 12);

  // Le nombre de sources DISTINCTES que la section cite réellement — pas le
  // nombre de pages trouvées : une section peut s'appuyer sur celles d'avant.
  const citees = sourcesCitees(contenu);
  for (const ch of chiffres) citees.add(ch.source);

  return {
    cle: section.cle,
    titre: section.titre,
    contenu: contenu || "Non trouvé dans les sources consultées.",
    chiffres,
    // Sans aucune source citée, la solidité annoncée ne veut rien dire.
    fiabilite: citees.size === 0 ? "faible" : fiabilite,
    manques: (Array.isArray(brut.manques) ? brut.manques : [])
      .map((m) => verifierCitations(texteLibre(m), nMin, nMax).slice(0, 240))
      .filter(Boolean)
      .slice(0, 8),
    nbSources: citees.size,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. La synthèse : résumé, SWOT, recommandations, limites
// ═══════════════════════════════════════════════════════════════════════════

function blocInterne(i: InstantaneInterne): string {
  const euros = (v: number) =>
    new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
  const lignes: string[] = [`Période : ${i.periode}.`];
  if (i.facturation) {
    lignes.push(`Facturation : ${i.facturation.n} factures, ${euros(i.facturation.total)}.`);
  }
  if (i.topClients.length > 0) {
    lignes.push("Principaux clients : " + i.topClients.map((c) => `${c.nom} (${euros(c.montant)})`).join(", ") + ".");
  }
  if (i.topArticles.length > 0) {
    lignes.push("Principaux articles vendus : " + i.topArticles.map((a) => `${a.nom} (${euros(a.montant)})`).join(", ") + ".");
  }
  if (i.pipeline.length > 0) {
    lignes.push("Affaires en cours (CRM) : " + i.pipeline.map((p) => `${p.etat} : ${p.n} (${euros(p.montant)})`).join(", ") + ".");
  }
  if (i.nbClients !== null) lignes.push(`Clients en base : ${i.nbClients}.`);
  if (i.nbPistes !== null) lignes.push(`Pistes commerciales en base : ${i.nbPistes}.`);
  return lignes.join("\n");
}

export async function synthetiser(params: {
  contexte: Contexte;
  sections: SectionRapport[];
  interne: InstantaneInterne | null;
  /** Le nombre de sources de l'étude : les références admises vont de 1 à lui. */
  nbSourcesEtude: number;
}): Promise<SyntheseEtude> {
  const { contexte: c, sections, interne } = params;

  const systeme = [
    "Tu es le conseiller stratégique d'une PME française. Tu as sous les yeux les sections",
    "documentées d'une étude de marché — chacune avec ses références [n] — et, parfois,",
    "les données de l'entreprise elle-même. Tu rédiges la synthèse.",
    "",
    "Règles absolues :",
    "- tu ne reprends que ce que les sections établissent ; chaque chiffre repris garde sa référence [n] ;",
    "- tu n'ajoutes aucun chiffre, aucun acteur, aucun fait qui ne soit dans les sections ; les crochets [ ] ne servent qu'aux références numériques [n], jamais à une note ;",
    "- les recommandations sont concrètes, réalisables par une PME, et rattachées à la décision à éclairer ; trois à six, par ordre de priorité ;",
    "- ⚠️ une recommandation ne contient AUCUN montant, budget, pourcentage, effectif ou délai qui ne vienne pas des sections (avec sa référence) ou des données de l'entreprise : une action se propose sans être chiffrée ;",
    "- « position » ne s'écrit QUE si des données de l'entreprise sont fournies : un texte en prose (une chaîne, jamais un objet) qui confronte ces données au marché — concentration des clients, poids des produits, pipeline ; les chiffres de l'entreprise s'y citent sans référence, ils viennent de ses propres données — sinon la valeur est null ;",
    "- « verdict » répond à la décision à éclairer en UNE phrase de dirigeant (oui, non, ou à quelle condition), tirée des sections ; si les sources ne permettent pas de trancher, il le dit ;",
    "- « limites » dit ce que l'étude n'a pas pu établir, franchement ;",
    "- français, phrases courtes, à l'attention d'un dirigeant.",
    "",
    "Réponds UNIQUEMENT par un objet JSON de la forme :",
    '{"verdict":"une phrase","resume":"5 à 8 phrases","swot":{"forces":["…"],"faiblesses":["…"],"opportunites":["…"],"menaces":["…"]},"position":"un texte, ou null","recommandations":[{"titre":"…","detail":"…","priorite":"haute|moyenne|basse"}],"limites":["…"]}',
    "Les forces et faiblesses concernent l'ENTREPRISE (si ses données sont fournies) ou, à défaut, un nouvel entrant type ; les opportunités et menaces concernent le MARCHÉ.",
  ].join("\n");

  const utilisateur = [
    cadre(c),
    "",
    ...sections.flatMap((s) => [`## ${s.titre} (fiabilité ${s.fiabilite})`, s.contenu, ""]),
    interne ? "## Données de l'entreprise\n" + blocInterne(interne) : "## Données de l'entreprise\nAucune donnée fournie.",
  ].join("\n");

  // Les sources sont numérotées de 1 à N sur toute l'étude : au-delà de N, la
  // référence est inventée et tombe.
  const nMax = params.nbSourcesEtude;
  const brut = await appeler<Partial<SyntheseEtude>>({
    contexte: c,
    systeme,
    utilisateur,
    niveau: "fort",
    timeoutMs: 180_000,
  });

  // Chaque élément de liste est un texte libre, vérifié comme les autres : le
  // SWOT et les limites portent aussi des références.
  const liste = (v: unknown, max = 8) =>
    Array.isArray(v)
      ? v.map((x) => verifierCitations(texteLibre(x), 1, nMax).slice(0, 300)).filter(Boolean).slice(0, max)
      : [];

  const swot = (brut.swot ?? {}) as Partial<SyntheseEtude["swot"]>;
  const position = interne ? verifierCitations(texteLibre(brut.position), 1, nMax).slice(0, 2000) : "";
  const verdict = verifierCitations(texteLibre(brut.verdict), 1, nMax).slice(0, 400);
  return {
    verdict: verdict && verdict.toLowerCase() !== "null" ? verdict : null,
    resume: verifierCitations(texteLibre(brut.resume), 1, nMax).slice(0, 3000),
    swot: {
      forces: liste(swot.forces),
      faiblesses: liste(swot.faiblesses),
      opportunites: liste(swot.opportunites),
      menaces: liste(swot.menaces),
    },
    position: position && position.toLowerCase() !== "null" ? position : null,
    recommandations: (Array.isArray(brut.recommandations) ? brut.recommandations : [])
      .filter((r) => r && typeof r === "object")
      .map((r) => ({
        titre: verifierCitations(texteLibre(r.titre), 1, nMax).slice(0, 160),
        detail: verifierCitations(texteLibre(r.detail), 1, nMax).slice(0, 800),
        priorite: (["haute", "moyenne", "basse"] as const).includes(r.priorite as "haute")
          ? (r.priorite as "haute" | "moyenne" | "basse")
          : "moyenne",
      }))
      .filter((r) => r.titre)
      .slice(0, 6),
    limites: liste(brut.limites, 8),
  };
}
