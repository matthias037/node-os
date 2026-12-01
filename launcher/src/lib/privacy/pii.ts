/**
 * Moteur de masquage PII — implémentation UNIQUE.
 *
 * ── Ce que ce module remplace ────────────────────────────────────────────────
 *
 * Il existait DEUX implémentations divergentes :
 *   • `lib/orchestrator/privacy-shield.ts` — jetons `__PII_EMAIL_1__`
 *   • `lib/pii-filter.ts`                  — jetons `[EMAIL_1]`, sans appelant
 *
 * Deux jeux de motifs à maintenir en parallèle, dont un mort : la garantie
 * dépendait de quel module l'appelant importait. C'est le genre de duplication
 * qui finit par laisser passer une catégorie de PII dans l'une des deux voies.
 *
 * ── Le masquage est INCRÉMENTAL, et c'est le point clé ───────────────────────
 *
 * L'ancien `maskQuery` masquait le prompt de l'utilisateur, puis le contexte
 * ajouté ensuite par les outils partait EN CLAIR. Concrètement, `web-search.ts`
 * moissonne les e-mails et téléphones des sites visités et les injecte dans les
 * extraits (« Email(s) certifiés: … ») : ces PII de tiers étaient transmises
 * telles quelles au fournisseur LLM, après l'étape de masquage.
 *
 * Un `PiiShield` est donc un objet à ÉTAT : chaque `mask()` enrichit la même
 * table de correspondance. Tout ce qui entre dans la requête sortante — prompt,
 * historique, résultats d'outils, instructions système — passe par le même
 * bouclier, et `unmask()` sait tout restituer.
 */

export type PiiKind = "EMAIL" | "PHONE" | "IBAN" | "APIKEY";

interface PiiPattern {
  kind: PiiKind;
  regex: RegExp;
  /** Filtre optionnel : évite de masquer ce qui ressemble sans en être. */
  accept?: (match: string) => boolean;
}

/**
 * Motifs de détection.
 *
 * ⚠️  Chaque regex doit porter le drapeau `g` : elles sont utilisées avec
 *     `replace` global et avec `test` de vérification. `lastIndex` est remis à
 *     zéro à chaque usage (cf. `resetRegex`), sinon un `RegExp` global partagé
 *     reprend la recherche là où il s'était arrêté et rate des occurrences.
 */
const PATTERNS: PiiPattern[] = [
  {
    kind: "EMAIL",
    regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  },
  {
    kind: "PHONE",
    // Numéros français, format national ou international.
    regex: /\b(?:(?:\+|00)33[\s.-]?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4}\b/g,
    accept: (match) => {
      // Écarte SIREN (9 chiffres), SIRET (14) et codes postaux (5), qui
      // déclencheraient le motif sans être des numéros de téléphone.
      const digits = match.replace(/\D/g, "");
      return digits.length === 10 || (digits.length === 11 && digits.startsWith("33"));
    },
  },
  {
    kind: "IBAN",
    regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
  },
  {
    kind: "APIKEY",
    regex: /\b(?:sk-[a-zA-Z0-9]{20,}|bearer\s+[a-zA-Z0-9._-]{20,})\b/gi,
  },
];

function resetRegex(re: RegExp): RegExp {
  re.lastIndex = 0;
  return re;
}

/** Table jeton → valeur réelle. */
export type PiiMap = Record<string, string>;

export class PiiShield {
  private readonly map: PiiMap = {};
  /** Valeur réelle → jeton, pour réutiliser le même jeton partout. */
  private readonly reverse = new Map<string, string>();
  private counter = 1;

  /**
   * Masque un texte et enrichit la table. Une même valeur rencontrée deux fois
   * reçoit le MÊME jeton — sinon le modèle verrait deux entités distinctes là où
   * il n'y en a qu'une, et le raisonnement s'en trouverait faussé.
   */
  public mask(text: string): string {
    if (!text) return text;

    let out = text;
    for (const pattern of PATTERNS) {
      out = out.replace(resetRegex(pattern.regex), (match) => {
        if (pattern.accept && !pattern.accept(match)) return match;

        const existing = this.reverse.get(match);
        if (existing) return existing;

        const token = `__PII_${pattern.kind}_${this.counter++}__`;
        this.map[token] = match;
        this.reverse.set(match, token);
        return token;
      });
    }
    return out;
  }

  /**
   * Masque chaque élément d'une liste de messages — contenu ET arguments des
   * outils.
   *
   * ⚠️  Les arguments d'outil ÉTAIENT oubliés (relevé le 30/09/2026). L'atelier
   *     les enregistre démasqués — il le faut, pour exécuter —, puis les rend au
   *     fournisseur à chaque tour dans `tool_calls` : un e-mail ou un téléphone
   *     passé à un outil repartait en clair chez Mistral dès le tour suivant.
   *     Un jeton est fait de lettres, de chiffres et de `_` : il traverse un
   *     texte JSON sans en casser la syntaxe.
   */
  public maskMessages<
    T extends { role: string; content: string; tool_calls?: { function: { name: string; arguments: string } }[] },
  >(messages: T[]): T[] {
    return messages.map((m) => ({
      ...m,
      content: this.mask(m.content),
      ...(m.tool_calls
        ? {
            tool_calls: m.tool_calls.map((a) => ({
              ...a,
              function: { ...a.function, arguments: this.mask(a.function.arguments) },
            })),
          }
        : {}),
    }));
  }

  /**
   * Restitue les valeurs réelles.
   *
   * La correspondance floue est nécessaire : les modèles reformatent les jetons
   * (`__ PII _ EMAIL _ 1 __`, `[PII_EMAIL_1]`, `PII_EMAIL_1`). Sans elle, un
   * jeton légèrement altéré resterait affiché tel quel à l'utilisateur.
   */
  public unmask(text: string): string {
    if (!text || Object.keys(this.map).length === 0) return text;

    let out = text;
    for (const [token, real] of Object.entries(this.map)) {
      out = out.replaceAll(token, real);

      const parsed = token.match(/PII_([A-Z]+)_(\d+)/);
      if (parsed) {
        const [, kind, id] = parsed;
        // ⚠️  `(?!\d)` : sans lui, le jeton n° 1 mordait sur le n° 12 — avec les
        //     deux présents, « __PII_EMAIL_12__ » devenait « <e-mail n° 1>2__ »
        //     (relevé le 30/09/2026).
        const fuzzy = new RegExp(
          `(?:\\b__|\\[)?\\s*PII[\\s_-]*${kind}[\\s_-]*${id}(?!\\d)\\s*(?:__\\b|\\])?`,
          "gi",
        );
        out = out.replace(fuzzy, real);
      }
    }
    return out;
  }

  /** Nombre de valeurs masquées, pour la journalisation (jamais les valeurs). */
  /**
   * Les jetons posés, pour un démasquage EN FLUX.
   *
   * Jamais les valeurs — seulement les étiquettes. `DemasqueurEnFlux` en a
   * besoin pour savoir quel suffixe retenir : sans la liste réelle, il faudrait
   * deviner la forme d'un jeton par expression régulière, et c'est exactement
   * ce qui coupait les jetons en deux.
   */
  public get tokens(): string[] {
    return Object.keys(this.map);
  }

  public get size(): number {
    return Object.keys(this.map).length;
  }

  /** Copie de la table. À ne jamais journaliser ni renvoyer au client. */
  public snapshot(): PiiMap {
    return { ...this.map };
  }
}

export interface PiiFinding {
  kind: PiiKind;
  /** Position dans le texte. La VALEUR n'est jamais retournée. */
  index: number;
}

/**
 * Détecte des PII résiduelles dans un texte.
 *
 * Utilisé comme filet de sécurité juste avant l'envoi à un fournisseur externe
 * (cf. `lib/llm/egress.ts`). Les motifs sont les mêmes que ceux du masquage :
 * ce qui est trouvé ici est donc, par construction, ce que le masquage aurait dû
 * attraper. Une détection signale un chemin qui a contourné le bouclier.
 *
 * Ne renvoie jamais la valeur trouvée : ce serait la recopier dans les logs.
 */
export function findResidualPii(text: string): PiiFinding[] {
  const findings: PiiFinding[] = [];
  if (!text) return findings;

  for (const pattern of PATTERNS) {
    const re = resetRegex(new RegExp(pattern.regex.source, pattern.regex.flags));
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (pattern.accept && !pattern.accept(m[0])) continue;
      findings.push({ kind: pattern.kind, index: m.index });
    }
  }
  return findings;
}

/**
 * Rend un texte journalisable en neutralisant les PII.
 *
 * Les logs applicatifs partaient dans les logs Docker non rotés avec les adresses
 * en clair (`[Provisioning] User marie@exemple.fr …`). Un e-mail devient
 * `m***@exemple.fr` : assez pour diagnostiquer, insuffisant pour constituer un
 * fichier de données personnelles.
 */
export function redact(text: string): string {
  if (!text) return text;

  return text
    .replace(resetRegex(PATTERNS[0].regex), (email) => {
      const [local, domain] = email.split("@");
      return `${local.slice(0, 1)}***@${domain}`;
    })
    .replace(resetRegex(PATTERNS[1].regex), (phone) => {
      const digits = phone.replace(/\D/g, "");
      if (digits.length !== 10 && !(digits.length === 11 && digits.startsWith("33"))) {
        return phone;
      }
      return `${phone.slice(0, 2)}…${phone.slice(-2)}`;
    })
    .replace(resetRegex(PATTERNS[2].regex), (iban) => `${iban.slice(0, 4)}…`)
    .replace(resetRegex(PATTERNS[3].regex), () => "[clé masquée]");
}

/** Raccourci : masque un e-mail seul, pour les messages de log. */
export function redactEmail(email: string): string {
  return redact(email);
}

/**
 * Les jetons restés dans un texte APRÈS le démasquage : ceux qu'aucune valeur ne
 * remplace. PUR.
 *
 * ── Ce que cela attrape (relevé le 17/10/2026, dans sa vraie conversation) ──
 *
 * Un envoi préparé par l'assistant du CRM avait pour destinataire
 * « __PII_EMAIL_102__ ». Le bouclier ne rend que les jetons qu'il a posés dans
 * CE tour : un jeton qu'il n'a pas posé — un numéro voisin, ou celui d'un autre
 * type (le compteur est commun : l'e-mail d'une piste peut être le 101 et son
 * téléphone le 102) — traverse le démasquage tel quel. C'est la seule voie que
 * la lecture du code laisse ; la conversation elle-même n'a pas été relue. Le
 * geste n'échouait que plus loin, sur « Aucune adresse de destinataire » : le
 * modèle ne savait pas ce qu'il avait mal fait, et la personne lisait un jeton.
 * Un jeton non résolu se reconnaît ici, et se dit pour ce qu'il est.
 */
export function jetonsNonResolus(texte: string): string[] {
  if (!texte) return [];
  const trouves = texte.match(/(?:__)?\[?\s*PII[\s_-]*(?:EMAIL|PHONE|IBAN|APIKEY)[\s_-]*\d+\s*\]?(?:__)?/gi) ?? [];
  return [...new Set(trouves.map((j) => j.trim()))];
}
