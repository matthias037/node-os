import "server-only";

import { createDocOnTarget, getDocOnTarget, listDocsOnTarget, setFrappeUserRoles } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import type { FicheProposee, NatureFiche } from "@/config/onboarding-fiches";

/**
 * Écriture des fiches validées dans ERPNext.
 *
 * ── Appelée seulement après relecture ───────────────────────────────────────
 *
 * Ce module ne décide rien : il reçoit ce que le client a coché à l'écran. La
 * proposition vient du modèle, la validation vient de l'humain, l'écriture vient
 * d'ici. Les trois sont séparés exprès.
 *
 * ── Chaque fiche est écrite INDÉPENDAMMENT ──────────────────────────────────
 *
 * Pas de transaction d'ensemble : ERPNext refuse une fiche pour des raisons qui
 * lui sont propres (doublon de nom, champ obligatoire d'un module installé).
 * Tout annuler parce qu'une ligne sur cinquante déplaît ferait recommencer le
 * client depuis zéro. On écrit donc ce qui passe, et on rend le compte exact de
 * ce qui a échoué.
 */

export interface ResultatImport {
  crees: number;
  echecs: { nom: string; raison: string }[];
  /**
   * Fiches CRÉÉES, mais avec quelque chose à reprendre à la main : un poste qui
   * n'a pas pu être rattaché, une date posée d'office. Ce n'est pas un échec —
   * la fiche existe — mais le taire ferait croire qu'elle est complète.
   */
  reserves: { nom: string; raison: string }[];
}

/** Le compte de service de chaque site — `SERVICE_USER_EMAIL` du provisionneur. */
const COMPTE_DE_SERVICE = "nodeos-service@nodeos.local";

/**
 * Le rôle Frappe qui lit et crée les postes.
 *
 * ── Ce qu'un vrai Frappe a montré (essai du 11/10/2026) ──────────────────────
 *
 * `Employee.designation` n'est pas un texte : c'est un LIEN vers le doctype
 * `Designation`. « gérant », « chef d'atelier » — tout poste absent de cette
 * liste faisait refuser le salarié (`LinkValidationError`), et un classeur n'en
 * contient par nature aucun que le logiciel connaisse : sept salariés envoyés,
 * sept refusés. Le défaut datait du premier jour ; il ne s'était jamais vu
 * parce que l'import n'avait été éprouvé que sur des clients.
 *
 * Or `Designation` n'est lisible et créable que par « HR User ». Le compte de
 * service porte « HR Manager », qui ne l'inclut pas. On lui donne donc ce rôle
 * au premier import qui en a besoin — sur SON compte, sans toucher à aucune
 * règle de permission du site, et sans rien ouvrir à personne d'autre : il est
 * déjà « System Manager », qui peut s'attribuer n'importe quel rôle.
 */
const ROLE_DES_POSTES = "HR User";

/** Une personne plutôt qu'une société : ERPNext tient ses comptes de tiers différemment. */
const CIVILITE = /^(?:m\.|mr\.?|mme\.?|mlle\.?|dr\.?|vve\.?|famille|monsieur|madame|mademoiselle)\s/i;

/** Correspondance nature → doctype et champs ERPNext. */
const VERS_ERPNEXT: Record<
  NatureFiche,
  { doctype: string; construire: (c: Record<string, string>) => Record<string, unknown> }
> = {
  client: {
    doctype: "Customer",
    construire: (c) => ({
      customer_name: c.nom,
      // Une société par défaut : une PME facture surtout des entreprises, et ce
      // champ conditionne le compte de tiers. Un nom qui commence par une
      // civilité (« Mme Guérin », « M. et Mme Lefèvre », « Famille Hébert »)
      // désigne un particulier — avant le 11/10/2026 ils étaient tous créés en
      // sociétés.
      customer_type: CIVILITE.test(c.nom ?? "") ? "Individual" : "Company",
      ...(c.email ? { email_id: c.email } : {}),
      ...(c.telephone ? { mobile_no: c.telephone } : {}),
      ...(c.siret ? { tax_id: c.siret } : {}),
    }),
  },
  fournisseur: {
    doctype: "Supplier",
    construire: (c) => ({
      supplier_name: c.nom,
      supplier_type: "Company",
      ...(c.email ? { email_id: c.email } : {}),
      ...(c.telephone ? { mobile_no: c.telephone } : {}),
    }),
  },
  article: {
    doctype: "Item",
    construire: (c) => ({
      item_name: c.nom,
      // `item_code` sert de clé : sans référence fournie, on retombe sur le nom,
      // qu'ERPNext sait rendre unique lui-même.
      item_code: c.reference || c.nom,
      item_group: "All Item Groups",
      stock_uom: uniteErpnext(c.unite),
      is_stock_item: 0,
      ...(c.prix && Number.isFinite(Number(c.prix))
        ? { standard_rate: Number(c.prix) }
        : {}),
    }),
  },
  salarie: {
    doctype: "Employee",
    construire: (c) => ({
      first_name: c.prenom || c.nom,
      ...(c.prenom && c.nom ? { last_name: c.nom } : {}),
      ...(c.poste ? { designation: c.poste } : {}),
      // « E-mail professionnel », dit la fiche : c'est `company_email`. Il
      // partait dans `personal_email`, l'adresse PERSONNELLE du salarié.
      ...(c.email ? { company_email: c.email } : {}),
      // ERPNext exige un genre et une date de naissance à la création. On ne les
      // invente pas : « Ne se prononce pas » est une valeur réelle du doctype
      // (semée par le provisionneur), et la date reste à compléter par le client.
      gender: "Ne se prononce pas",
      date_of_joining: new Date().toISOString().slice(0, 10),
      date_of_birth: "1990-01-01",
    }),
  },
};

/** Unités françaises courantes → unités ERPNext. */
function uniteErpnext(saisie: string | undefined): string {
  const u = (saisie ?? "").trim().toLowerCase();
  const table: Record<string, string> = {
    "": "Unit",
    piece: "Unit",
    pièce: "Unit",
    pce: "Unit",
    u: "Unit",
    unite: "Unit",
    unité: "Unit",
    heure: "Hour",
    h: "Hour",
    kg: "Kg",
    kilo: "Kg",
    g: "Gram",
    m: "Meter",
    metre: "Meter",
    mètre: "Meter",
    m2: "Square Meter",
    "m²": "Square Meter",
    l: "Litre",
    litre: "Litre",
  };
  return table[u] ?? "Unit";
}

/**
 * Les postes que les salariés à créer peuvent porter : ceux qui existent déjà,
 * et ceux qu'on vient de créer.
 *
 * ⚠️  Au mieux. Si le rôle ne se laisse pas poser, ou si un poste ne se laisse
 *     pas créer, le salarié est créé SANS poste et la réserve le dit — un
 *     salarié sans intitulé vaut mieux qu'un salarié refusé.
 */
async function assurerLesPostes(target: FrappeTarget, voulus: string[]): Promise<Set<string>> {
  const postes = [...new Set(voulus.map((p) => p.trim()).filter(Boolean))];
  const utilisables = new Set<string>();
  if (postes.length === 0) return utilisables;

  try {
    const compte = await getDocOnTarget<{ roles?: { role: string }[] }>(target, "User", COMPTE_DE_SERVICE);
    const roles = (compte?.roles ?? []).map((r) => r.role);
    if (roles.length > 0 && !roles.includes(ROLE_DES_POSTES)) {
      // `setFrappeUserRoles` REMPLACE la table : on rend les rôles existants
      // avec le nouveau, sinon le compte perdrait tout ce qu'il a.
      await setFrappeUserRoles(target, COMPTE_DE_SERVICE, [...roles, ROLE_DES_POSTES]);
    }

    // Par une LISTE et non un par un : un poste comme « secrétariat / compta »
    // porte une barre oblique, que l'adresse d'un document ne sait pas dire.
    const existants = await listDocsOnTarget<{ name: string }>(target, "Designation", {
      fields: ["name"],
      filters: [["name", "in", postes]],
      limit: postes.length,
    });
    // La base ne distingue ni la casse ni les accents de fin : « Gérant » existant vaut « gérant ».
    const connus = new Set(existants.map((e) => e.name.toLowerCase()));
    for (const poste of postes) {
      if (connus.has(poste.toLowerCase())) {
        utilisables.add(poste);
        continue;
      }
      try {
        await createDocOnTarget(target, "Designation", { designation_name: poste });
        utilisables.add(poste);
      } catch (err) {
        console.error(`[onboarding] poste « ${poste} » non créé`, err instanceof Error ? err.message : err);
      }
    }
  } catch (err) {
    console.error("[onboarding] postes non vérifiés : les salariés seront créés sans", err instanceof Error ? err.message : err);
  }
  return utilisables;
}

/**
 * La société du site — celle que le salarié rejoint.
 *
 * `Employee.company` est obligatoire. Frappe ne le remplit de lui-même que si
 * une société par défaut est réglée POUR L'UTILISATEUR qui écrit : le compte
 * de service n'en a pas (essai du 11/10/2026 : « MandatoryError: company » pour
 * chaque salarié, une fois le poste accepté). Un site de client porte sa
 * société ; à plusieurs, c'est la première créée — celle du provisionnement.
 */
async function societeDuSite(target: FrappeTarget): Promise<string | null> {
  try {
    const societes = await listDocsOnTarget<{ name: string }>(target, "Company", {
      fields: ["name"],
      limit: 1,
      orderBy: "creation asc",
    });
    return societes[0]?.name ?? null;
  } catch (err) {
    console.error("[onboarding] société du site illisible", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function importer(
  // La CIBLE d'abord : le site et la clé du tenant, résolus par l'appelant. Sans
  // elle, l'écriture retombait sur le site partagé — cf. `createDocOnTarget`.
  target: FrappeTarget,
  fiches: FicheProposee[],
): Promise<ResultatImport> {
  const resultat: ResultatImport = { crees: 0, echecs: [], reserves: [] };

  const salaries = fiches.filter((f) => f.nature === "salarie");
  const postes = await assurerLesPostes(
    target,
    salaries.map((f) => f.champs.poste ?? ""),
  );
  const societe = salaries.length > 0 ? await societeDuSite(target) : null;

  for (const fiche of fiches) {
    const plan = VERS_ERPNEXT[fiche.nature];
    // Un salarié se reconnaît à son prénom ET son nom : deux « Lebrun » dans la
    // liste des refus ne disaient pas lequel.
    const nom =
      (fiche.nature === "salarie" ? `${fiche.champs.prenom ?? ""} ${fiche.champs.nom ?? ""}`.trim() : fiche.champs.nom) ||
      fiche.champs.nom ||
      "(sans nom)";

    if (!plan) {
      resultat.echecs.push({ nom, raison: "Type de fiche inconnu." });
      continue;
    }

    const champs = { ...fiche.champs };
    const posteVoulu = fiche.nature === "salarie" ? (champs.poste ?? "").trim() : "";
    if (posteVoulu && !postes.has(posteVoulu)) champs.poste = "";

    try {
      const valeurs = plan.construire(champs);
      if (fiche.nature === "salarie" && societe) valeurs.company = societe;
      await createDocOnTarget(target, plan.doctype, valeurs);
      resultat.crees += 1;
      if (fiche.nature === "salarie") {
        // ERPNext exige un genre et deux dates : ils sont posés d'office, et
        // la personne doit le SAVOIR — une date de naissance fausse dans un
        // dossier de salarié n'est pas un détail.
        resultat.reserves.push({
          nom,
          raison:
            (posteVoulu && !postes.has(posteVoulu) ? `Poste « ${posteVoulu} » non repris : choisissez-le dans sa fiche. ` : "") +
            "Genre, date de naissance et date d'entrée sont provisoires : à corriger dans sa fiche.",
        });
      }
    } catch (err) {
      // Le message d'ERPNext est en anglais et truffé de HTML : on le nettoie
      // pour que le client comprenne pourquoi CETTE ligne n'est pas passée.
      const brut = err instanceof Error ? err.message : String(err);
      resultat.echecs.push({ nom, raison: lisible(brut) });
    }
  }

  return resultat;
}

function lisible(message: string): string {
  const nettoye = message
    .replace(/<[^>]+>/g, " ")
    // « Frappe a répondu 417 — frappe.exceptions.LinkValidationError: » : le
    // nom d'une exception Python n'apprend rien à un dirigeant.
    .replace(/^Frappe a répondu \d+\s*[—-]\s*/i, "")
    .replace(/^(?:[a-z_]+\.)+[A-Za-z]+(?:Error|Exception)?:\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/duplicate|already exists|existe déjà/i.test(message)) {
    return "Une fiche portant ce nom existe déjà.";
  }
  if (/mandatory|obligatoire/i.test(message)) {
    return "Un champ obligatoire manque pour ce type de fiche.";
  }
  if (/LinkValidationError|Impossible de trouver|Could not find/i.test(message)) {
    return `Une valeur de cette fiche n'existe pas dans le logiciel : ${nettoye.slice(0, 120)}`;
  }
  return nettoye.slice(0, 160) || "Refusée par le logiciel de gestion.";
}
