import { pisteDuContact, type ContactDeCarnet } from "@/lib/contacts/carnet";

/**
 * Ajouter aux pistes les contacts cochés d'un carnet relu : l'ordre des gestes,
 * sans rien qui tienne à l'écran.
 *
 * ⚠️  Lu par le navigateur : aucun import serveur. La création elle-même est
 *     passée en argument — c'est le navigateur qui écrit dans le CRM, avec la
 *     session de la personne (`lib/agents/executer-proposition.ts`).
 *
 * ── Trois règles ───────────────────────────────────────────────────────────
 *
 *   • L'UN APRÈS L'AUTRE, et un refus n'arrête pas la suite : une fiche que le
 *     CRM refuse (un numéro illisible) ne doit pas retenir les quarante autres.
 *   • MAIS plusieurs refus DE SUITE arrêtent tout : c'est alors la cause qui est
 *     commune (plus de session, pas le droit de créer une piste, serveur qui
 *     demande de ralentir), et insister ne ferait qu'aggraver — un serveur qui
 *     répond « ralentissez » vingt fois de suite finit par bloquer l'adresse.
 *   • UN REFUS N'EST PAS DÉFINITIF : le contact reste coché, on peut réessayer.
 *     Seul ce qui est dans le CRM (ajouté à l'instant, ou déjà là) est réglé.
 */

/** Ce qu'il est advenu d'un contact que la personne a demandé d'ajouter. */
export interface Sort {
  etat: "ajoutee" | "deja" | "refusee";
  /** Ce que le CRM en a dit, tel quel : c'est la ligne qui le montre. */
  message: string;
}

/** Combien de refus de suite arrêtent l'ajout. */
export const REFUS_DE_SUITE_MAX = 5;

/** Le contact est dans le CRM : il n'y a plus rien à faire de lui. */
export const estRegle = (sort: Sort | undefined): boolean => sort !== undefined && sort.etat !== "refusee";

/** Les contacts cochés qui restent à ajouter — refusés compris — dans l'ordre du carnet. */
export function resteAAjouter(coches: ReadonlySet<number>, sorts: ReadonlyMap<number, Sort>): number[] {
  return [...coches].filter((rang) => !estRegle(sorts.get(rang))).sort((a, b) => a - b);
}

/** Ce que rend la création d'une piste — la forme de `executerProposition`. */
export interface ResultatDeCreation {
  ok: boolean;
  existant?: boolean;
  message: string;
}

export interface Bilan {
  ajoutees: number;
  deja: number;
  refusees: number;
  /** Pourquoi l'ajout s'est arrêté avant la fin du lot — ou `null` s'il est allé au bout. */
  arret: "demande" | "refus" | null;
  /** Combien du lot n'ont pas été tentés. */
  nonTentes: number;
}

export async function ajouterLesPistes(o: {
  /** Les rangs à ajouter, dans l'ordre. */
  lot: readonly number[];
  contacts: readonly ContactDeCarnet[];
  creer: (valeurs: Record<string, string>) => Promise<ResultatDeCreation>;
  /** Appelé après chaque contact : l'écran montre son sort tout de suite. */
  surSort?: (rang: number, sort: Sort, faits: number) => void;
  /** La personne a-t-elle demandé d'arrêter ? Relu avant chaque contact. */
  arretDemande?: () => boolean;
}): Promise<Bilan> {
  const bilan: Bilan = { ajoutees: 0, deja: 0, refusees: 0, arret: null, nonTentes: 0 };
  let refusDeSuite = 0;
  let faits = 0;

  for (const rang of o.lot) {
    if (o.arretDemande?.()) {
      bilan.arret = "demande";
      break;
    }
    if (refusDeSuite >= REFUS_DE_SUITE_MAX) {
      bilan.arret = "refus";
      break;
    }
    const contact = o.contacts[rang];
    let sort: Sort;
    if (!contact) {
      sort = { etat: "refusee", message: "Ce contact n'est plus dans le carnet relu." };
    } else {
      try {
        const r = await o.creer(pisteDuContact(contact));
        sort = { etat: !r.ok ? "refusee" : r.existant ? "deja" : "ajoutee", message: r.message };
      } catch (err) {
        // La création ne doit jamais interrompre le lot en levant : on le note comme un refus.
        sort = { etat: "refusee", message: `La piste n'a pas été ajoutée : ${err instanceof Error ? err.message : "cause inconnue"}` };
      }
    }
    if (sort.etat === "ajoutee") bilan.ajoutees += 1;
    else if (sort.etat === "deja") bilan.deja += 1;
    else bilan.refusees += 1;
    refusDeSuite = sort.etat === "refusee" ? refusDeSuite + 1 : 0;
    faits += 1;
    o.surSort?.(rang, sort, faits);
  }

  bilan.nonTentes = o.lot.length - faits;
  return bilan;
}

const s = (n: number) => (n > 1 ? "s" : "");
const contacts = (n: number) => `${n} contact${s(n)}`;

/**
 * Ce que l'écran montre une fois le lot passé.
 *
 *   • `ok`      tout ce qui a été tenté est dans le CRM ;
 *   • `mitige`  une partie est entrée, une autre non (refus, ou arrêt demandé) ;
 *   • `erreur`  rien n'est entré, ou l'ajout s'est arrêté de lui-même.
 */
export interface PresentationDuBilan {
  ton: "ok" | "mitige" | "erreur";
  /** Une ligne, le fait principal : c'est elle qu'on lit en premier. */
  titre: string;
  /** Ce qu'il y a à savoir ou à faire ensuite. Vide quand il n'y a rien à ajouter. */
  detail: string;
}

/** `resteCoche` : ce qui est encore coché sans être dans le CRM. */
export function presenterLeBilan(b: Bilan, resteCoche: number): PresentationDuBilan {
  const entres = b.ajoutees + b.deja;
  const deja = b.deja > 0 && b.ajoutees > 0 ? `${b.deja} y étai${b.deja > 1 ? "ent" : "t"} déjà : rien n'a été dédoublé.` : "";
  // Les refusés de ce lot restent cochés, et la consigne le dit déjà : on n'annonce « il en reste » que s'il y en a d'AUTRES.
  const autres = resteCoche - b.refusees;
  const reste = autres > 0 ? `${contacts(resteCoche)} coché${s(resteCoche)} reste${resteCoche > 1 ? "nt" : ""} à ajouter.` : "";
  const phrases = (...morceaux: string[]) => morceaux.filter(Boolean).join(" ");

  if (b.arret === "refus") {
    return {
      ton: "erreur",
      titre: `L'ajout s'est arrêté après ${REFUS_DE_SUITE_MAX} refus de suite`,
      detail: phrases(
        b.ajoutees > 0 ? `${contacts(b.ajoutees)} ajouté${s(b.ajoutees)} avant l'arrêt.` : "",
        "Quand tout est refusé, la cause est la même pour tous : lisez le motif sous un contact, puis réessayez.",
        reste,
      ),
    };
  }
  if (b.arret === "demande") {
    return {
      ton: "mitige",
      titre: `Arrêté : ${contacts(b.ajoutees)} ajouté${s(b.ajoutees)} à vos pistes`,
      detail: phrases(deja, b.refusees > 0 ? `${b.refusees} refusé${s(b.refusees)} : le motif est sous chaque contact.` : "", reste),
    };
  }
  if (b.refusees > 0) {
    const consigne =
      b.refusees > 1
        ? "Le motif est écrit sous chaque contact refusé. Ils restent cochés : corrigez, puis réessayez."
        : "Le motif est écrit sous le contact refusé. Il reste coché : corrigez, puis réessayez.";
    return entres === 0
      ? { ton: "erreur", titre: b.refusees > 1 ? "Aucun contact n'a pu être ajouté" : "Ce contact n'a pas pu être ajouté", detail: phrases(consigne, reste) }
      : {
          ton: "mitige",
          titre: `${contacts(b.ajoutees)} ajouté${s(b.ajoutees)}, ${b.refusees} refusé${s(b.refusees)}`,
          detail: phrases(deja, b.ajoutees === 0 ? `${contacts(b.deja)} étai${b.deja > 1 ? "ent" : "t"} déjà dans vos pistes.` : "", consigne, reste),
        };
  }
  if (b.ajoutees === 0) {
    return {
      ton: "ok",
      titre: b.deja > 1 ? "Ces contacts étaient déjà dans vos pistes" : "Ce contact était déjà dans vos pistes",
      detail: phrases("Rien n'a été dédoublé.", reste),
    };
  }
  return { ton: "ok", titre: `${contacts(b.ajoutees)} ajouté${s(b.ajoutees)} à vos pistes`, detail: phrases(deja, reste) };
}
