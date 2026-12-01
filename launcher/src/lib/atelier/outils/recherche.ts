import "server-only";

import { callMethodOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import {
  enregistrerOutil,
  outilsPour,
  peutLire,
  OutilRefuseError,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { ecranRetire, ressourceDe } from "@/lib/atelier/comme-l-ecran";

/**
 * Retrouver une fiche par un NOM.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE DÉFAUT QUE CET OUTIL FERME
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 30/09/2026, à « prépare un mail à SAS PAUL LEGRAND », l'assistant du CRM a
 * proposé de CRÉER une piste « Paul Legrand » — elle existait, parmi 455. Il ne
 * l'avait pas cherchée : il ne savait lire que les trente premières pistes.
 *
 * Avec des outils, le modèle pouvait déjà filtrer une liste — mais il lui
 * fallait deviner le bon type, le bon champ, et l'écriture exacte du nom. Trois
 * devinettes, trois tours facturés, et un « introuvable » au bout quand la fiche
 * s'appelle « LEGRAND PAUL ».
 *
 * Ici : un nom, une recherche dans tous les types où un nom se trouve, tolérante
 * à l'ordre des mots et aux formes juridiques. Un tour, et la réponse est sûre.
 */

interface Cible {
  doctype: string;
  /** Les champs où un nom peut se trouver. */
  ou: readonly string[];
  /** Ce qu'on rapporte : de quoi reconnaître la fiche, et l'ouvrir. */
  rendre: readonly string[];
  /** Le logiciel auquel ce type appartient : hors forfait, il n'est pas cherché. */
  base: string;
  /** Le champ qui porte l'adresse e-mail, quand ce type en a une. */
  email?: string;
}

// Les champs du CRM sont ceux vérifiés sur le vrai site le 30/09/2026 ; ceux de
// l'ERP, du RH et des projets sont les champs de titre d'ERPNext.
const CIBLES: readonly Cible[] = [
  {
    doctype: "CRM Lead",
    ou: ["organization", "lead_name", "email"],
    rendre: ["name", "lead_name", "organization", "email", "mobile_no", "job_title", "status"],
    base: "crm",
    email: "email",
  },
  {
    doctype: "CRM Deal",
    ou: ["organization", "lead_name", "email"],
    rendre: ["name", "organization", "lead_name", "email", "mobile_no", "status"],
    base: "crm",
    email: "email",
  },
  {
    doctype: "CRM Organization",
    ou: ["organization_name"],
    rendre: ["name", "organization_name", "website"],
    base: "crm",
  },
  {
    doctype: "Contact",
    ou: ["full_name", "company_name", "email_id"],
    rendre: ["name", "full_name", "company_name", "email_id", "mobile_no"],
    base: "crm",
    email: "email_id",
  },
  {
    doctype: "Customer",
    ou: ["customer_name"],
    rendre: ["name", "customer_name", "customer_type", "email_id"],
    base: "erp",
    email: "email_id",
  },
  {
    doctype: "Supplier",
    ou: ["supplier_name"],
    rendre: ["name", "supplier_name"],
    base: "erp",
  },
  {
    doctype: "Item",
    ou: ["item_name", "item_code"],
    rendre: ["name", "item_name", "item_group", "standard_rate"],
    base: "erp",
  },
  {
    doctype: "Quotation",
    ou: ["customer_name", "party_name"],
    rendre: ["name", "customer_name", "transaction_date", "grand_total", "status"],
    base: "erp",
  },
  {
    doctype: "Sales Invoice",
    ou: ["customer_name"],
    rendre: ["name", "customer_name", "posting_date", "grand_total", "outstanding_amount", "status"],
    base: "erp",
  },
  {
    doctype: "Purchase Invoice",
    ou: ["supplier_name"],
    rendre: ["name", "supplier_name", "posting_date", "grand_total", "outstanding_amount", "status"],
    base: "erp",
  },
  {
    doctype: "Employee",
    ou: ["employee_name"],
    rendre: ["name", "employee_name", "designation", "department", "status"],
    base: "rh",
  },
  {
    doctype: "Project",
    ou: ["project_name"],
    rendre: ["name", "project_name", "status", "expected_end_date"],
    base: "gantt",
  },
  {
    doctype: "Task",
    ou: ["subject"],
    rendre: ["name", "subject", "status", "project", "exp_end_date"],
    base: "gantt",
  },
];

/**
 * Une fiche trouvée, telle qu'elle est rendue au modèle.
 *
 * ⚠️  UNE ADRESSE ABSENTE EST DITE. Les champs vides étaient simplement omis :
 *     le modèle ne voyait pas d'adresse, n'en concluait rien, relisait la
 *     fiche, puis cherchait l'adresse dans les clients, les devis, les
 *     factures, les messages — cinq tours facturés pour apprendre ce que la
 *     première recherche savait déjà (banc d'essai du 01/10/2026). Quand un
 *     type porte une adresse et qu'elle est vide, on l'écrit en toutes lettres.
 */
export function presenterFiche(doctype: string, ligne: Record<string, unknown>): Record<string, unknown> {
  const cible = CIBLES.find((c) => c.doctype === doctype);
  const fiche: Record<string, unknown> = {
    type_document: doctype,
    fiche: ressourceDe(doctype)?.libelleSingulier ?? doctype,
    ...Object.fromEntries(
      Object.entries(ligne).filter(([k, v]) => v !== null && v !== "" && (!cible || k === "name" || cible.rendre.includes(k))),
    ),
  };
  if (cible?.email && !String(ligne[cible.email] ?? "").trim()) {
    fiche.adresse_email = "AUCUNE sur cette fiche";
  }
  return fiche;
}

/** Ce que la recherche a couvert — dit au modèle pour qu'il ne le refasse pas à la main. */
export const PORTEE_DE_LA_RECHERCHE =
  "Ce nom a été cherché dans TOUTES les fiches : pistes, affaires, entreprises, interlocuteurs, clients, " +
  "fournisseurs, articles, devis, factures, salariés, projets et tâches. Inutile de le chercher ailleurs : " +
  "ce qui n'est pas ici n'existe pas sous ce nom.";

/** Les types où un nom est cherché — pour le banc d'essai, qui simule la même portée. */
export const TYPES_CHERCHES: readonly string[] = CIBLES.map((c) => c.doctype);

/**
 * Ce qu'il reste à faire quand AUCUNE des fiches trouvées ne porte d'adresse.
 *
 * ── Ce que le banc d'essai a montré (01/10/2026) ───────────────────────────
 *
 * À « prépare un mail de relance à SAS PAUL LEGRAND », la piste est trouvée au
 * premier tour, sans adresse — et c'est écrit sur la fiche rendue. Le modèle
 * est quand même reparti la chercher : clients, entreprises, interlocuteurs,
 * devis, factures, un type par tour, jusqu'à dix tours facturés, pour finir sans
 * brouillon. Dire qu'une chose manque ne lui suffit pas : il faut lui dire quoi
 * FAIRE de ce manque. Le résultat d'un outil est ce qu'il écoute le mieux —
 * c'est donc là que la suite est écrite.
 *
 * ⚠️  Rendu seulement quand la recherche a tout couvert. Si un type n'a pas pu
 *     être lu, l'adresse s'y trouve peut-être : on ne dit pas qu'elle n'existe pas.
 */
export function conseilSansAdresse(fiches: readonly Record<string, unknown>[], messagerie: boolean): string | null {
  const champDe = (f: Record<string, unknown>) => CIBLES.find((c) => c.doctype === f.type_document)?.email;
  const porteuses = fiches.filter((f) => champDe(f));
  if (porteuses.length === 0) return null;
  if (porteuses.some((f) => String(f[champDe(f) as string] ?? "").trim())) return null;
  return (
    "AUCUNE adresse e-mail n'est enregistrée pour ce nom, sur aucune fiche. Ne la cherche pas ailleurs : " +
    "clients, interlocuteurs, devis et factures viennent d'être cherchés. S'il faut lui écrire, " +
    (messagerie
      ? "appelle tout de suite « preparer_message » SANS destinataire — la personne saisira l'adresse " +
        "dans le brouillon — et dis-lui que l'adresse manque sur la fiche."
      : "dis à la personne que l'adresse manque sur la fiche, et demande-la-lui.")
  );
}

/**
 * Le résultat rendu au modèle, composé en UN seul endroit.
 *
 * ⚠️  Le banc d'essai simule le site, pas l'outil : il compose son résultat par
 *     cette même fonction. Écrit deux fois, le résultat du banc aurait fini par
 *     différer de celui du produit — et le banc aurait mesuré autre chose.
 */
/**
 * Le mot cherché est aussi une VILLE de pistes — ce qu'on dit au modèle. PUR.
 *
 * ⚠️  Relevé le 14/10/2026 : « toutes mes pistes dont l'adresse est à Bayeux » —
 *     l'assistant a cherché « Bayeux » dans les NOMS, trouvé BAYEUX-BOISERIES-TEST,
 *     et répondu « seule piste trouvée à Bayeux ». Treize pistes y sont situées
 *     (champ « nodeos_ville »). Le dire dans la consigne ne suffit pas : c'est le
 *     résultat de SA recherche qui le lui dit.
 */
export function indiceDeVille(terme: string, nombre: number, avecLaCarte = true): string {
  const t = terme.trim();
  const lire = avecLaCarte
    ? `appelle « pistes_autour_de » avec le lieu « ${t} » : comme la carte, il compte aussi les communes collées`
    : `lis « CRM Lead » avec {"nodeos_ville":["like","%${t}%"]}`;
  return (
    `« ${t} » est aussi une VILLE : ${nombre} piste${nombre > 1 ? "s y sont situées" : " y est située"} (champ ` +
    `« nodeos_ville »). Si la personne parle des pistes SITUÉES à ${t} — « à ${t} », « de ${t} », « dont ` +
    `l'adresse est à ${t} » —, ${lire}. Chercher le mot dans les noms n'en trouve que quelques-unes.`
  );
}

/** Cet assistant a-t-il l'outil de la carte ? */
export function aLaCarte(ctx: Pick<ContexteOutil, "origine" | "basesAutorisees">): boolean {
  return outilsPour(ctx.origine, ctx.basesAutorisees).some((o) => o.nom === "pistes_autour_de");
}

/** Combien de pistes sont situées dans la ville que ce mot nomme — 0 si aucune, ou si on ne peut pas le lire. */
export async function pistesDeLaVille(ctx: ContexteOutil, terme: string): Promise<number> {
  const mot = terme.replace(/%/g, "").trim();
  // Un identifiant de document, un mot trop court : pas une ville.
  if (mot.length < 3 || /\d{4}-\d{3,}/.test(mot)) return 0;
  return callMethodOnTarget<number>(ctx.cible, "frappe.client.get_count", {
    doctype: "CRM Lead",
    filters: [["nodeos_ville", "like", `%${mot}%`]],
  })
    .then((n) => (Number.isFinite(Number(n)) ? Number(n) : 0))
    .catch(() => 0);
}

export function resultatDeRecherche(
  nom: string,
  fiches: Record<string, unknown>[],
  o: { cherches: readonly string[]; nonCherches?: readonly string[]; messagerie: boolean; pistesDeLaVille?: number; avecLaCarte?: boolean },
): ResultatOutil {
  const nonCherches = o.nonCherches ?? [];
  const toutCouvert = nonCherches.length === 0;
  const conseil = toutCouvert ? conseilSansAdresse(fiches, o.messagerie) : null;
  return {
    donnee: {
      recherche: nom,
      nombre: fiches.length,
      fiches,
      ...(toutCouvert ? { portee: PORTEE_DE_LA_RECHERCHE } : {}),
      ...(conseil ? { conseil } : {}),
      ...(fiches.length === 0
        ? {
            constat:
              `Aucune fiche ne correspond à « ${nom} » — cherché dans : ` +
              `${o.cherches.map((d) => ressourceDe(d)?.libelle ?? d).join(", ") || "aucun type"}.`,
          }
        : {}),
      ...(nonCherches.length ? { non_cherches: [...nonCherches] } : {}),
      ...(o.pistesDeLaVille ? { aussi_une_ville: indiceDeVille(nom, o.pistesDeLaVille, o.avecLaCarte ?? true) } : {}),
    },
    resume:
      fiches.length === 0
        ? `Aucune fiche ne correspond à « ${nom} ».`
        : `${fiches.length} fiche${fiches.length > 1 ? "s" : ""} pour « ${nom} ».`,
  };
}

const FORMES_JURIDIQUES = new Set([
  "sas", "sasu", "sarl", "eurl", "sa", "sci", "snc", "scop", "sel", "selarl", "ets", "ste",
  "societe", "société", "entreprise", "entreprises", "cie", "et", "fils", "freres", "frères",
  "monsieur", "madame", "m", "mme", "mr",
]);

/**
 * Le motif de recherche : « SAS PAUL LEGRAND » → « %PAUL%LEGRAND% ».
 *
 * Les formes juridiques sont retirées — la fiche s'appelle rarement comme le
 * Kbis — et les mots restants sont liés par des jokers : un prénom au milieu ou
 * une double espace ne font plus manquer la fiche.
 *
 * ⚠️  Pas d'échappement des `%` et `_` : Frappe double lui-même les antislashs
 *     d'un `LIKE`, et un motif échappé ne rend plus RIEN (vérifié le
 *     23/09/2026 sur la messagerie). Un joker tapé élargit la recherche, il ne
 *     l'injecte pas : Frappe paramètre la requête.
 */
export function motifDeRecherche(texte: string): string | null {
  const mots = texte
    .trim()
    .slice(0, 120)
    .split(/\s+/)
    .filter(Boolean);
  const utiles = mots.filter((m) => !FORMES_JURIDIQUES.has(m.toLowerCase().replace(/[.,]/g, "")));
  const retenus = utiles.length > 0 ? utiles : mots;
  if (retenus.join("").length < 2) return null;
  return `%${retenus.join("%")}%`;
}

const CHERCHER: Outil = {
  nom: "chercher_fiche",
  titre: "Chercher une fiche",
  lecture: true,
  description:
    "Retrouve une fiche à partir d'un NOM — une personne, une entreprise, un client, un article, " +
    "un projet — ou d'un numéro de document. Cherche PARTOUT où ce nom peut se trouver (pistes, " +
    "affaires, entreprises, interlocuteurs, clients, fournisseurs, articles, devis, factures, " +
    "salariés, projets, tâches) et rend les fiches correspondantes avec leur identifiant. " +
    "⚠️ À APPELER dès qu'une demande désigne quelqu'un ou quelque chose par son nom, et TOUJOURS " +
    "avant de proposer de créer une fiche.",
  // ⚠️  UN SEUL PARAMÈTRE, et c'est voulu. L'outil acceptait une liste de
  //     « types » où chercher : au premier passage du banc d'essai, le modèle y
  //     a mis six types en oubliant les pistes — et a répondu « aucune fiche »
  //     sur une piste qui existait (01/10/2026). Un paramètre qui permet de mal
  //     chercher sera utilisé pour mal chercher : on cherche donc partout.
  parametres: {
    type: "object",
    properties: {
      nom: {
        type: "string",
        description:
          "Le nom cherché, tel que la personne l'a écrit, sans la forme juridique. " +
          "Ex. « Paul Legrand », « Durand ».",
      },
    },
    required: ["nom"],
  },
  portee: () => "reversible",
  apercu: (p) => `Chercher « ${String(p.nom ?? "")} »`,

  async executer(p, ctx): Promise<ResultatOutil> {
    const nom = String(p.nom ?? "").trim();
    const motif = motifDeRecherche(nom);
    if (!motif) {
      throw new OutilRefuseError("Le nom à chercher est trop court : donnez au moins deux caractères.");
    }

    const cibles = CIBLES.filter(
      (c) =>
        peutLire(c.doctype) &&
        !ecranRetire(c.doctype, ctx.ecransRetires) &&
        (ctx.basesAutorisees.length === 0 || ctx.basesAutorisees.includes(c.base)),
    );

    const fiches: Record<string, unknown>[] = [];
    const nonCherches: string[] = [];

    // En parallèle : une douzaine de lectures courtes, chacune bornée à cinq
    // fiches. Un type refusé à cette personne (403) est noté, pas fatal.
    await Promise.all(
      cibles.map(async (c) => {
        try {
          const lignes = await listDocsOnTarget<Record<string, unknown>>(ctx.cible, c.doctype, {
            fields: [...c.rendre],
            orFilters: [...c.ou.map((champ) => [champ, "like", motif]), ["name", "like", motif]],
            orderBy: "modified desc",
            limit: 5,
          });
          for (const l of lignes) fiches.push(presenterFiche(c.doctype, l));
        } catch {
          nonCherches.push(c.doctype);
        }
      }),
    );

    // Dans l'ordre du registre, pas dans celui des réponses : les pistes et les
    // affaires d'abord, quel que soit le site qui a répondu le plus vite.
    const ordre = new Map(CIBLES.map((c, i) => [c.doctype, i]));
    fiches.sort((a, b) => (ordre.get(String(a.type_document)) ?? 0) - (ordre.get(String(b.type_document)) ?? 0));

    return resultatDeRecherche(nom, fiches, {
      cherches: cibles.filter((c) => !nonCherches.includes(c.doctype)).map((c) => c.doctype),
      nonCherches,
      // Le brouillon s'ouvre dans la messagerie : hors forfait, on ne le propose pas.
      messagerie: ctx.basesAutorisees.length === 0 || ctx.basesAutorisees.includes("mail"),
      // Le mot est aussi une ville : combien de pistes y sont situées.
      pistesDeLaVille: cibles.some((c) => c.doctype === "CRM Lead") ? await pistesDeLaVille(ctx, nom) : 0,
      avecLaCarte: aLaCarte(ctx),
    });
  },
};

enregistrerOutil(CHERCHER);
