import "server-only";

import { horodatageFrappe, ilYA, lireLignes, type Lecteur } from "@/lib/growth/frappe";
import type { Audience, Destinataire, Inscrit } from "@/lib/growth/types";

/**
 * Qui entre dans une séquence, et qui en sort.
 *
 * ── Tout vient des données du client, lues avec ses droits ──────────────────
 *
 * Quatre audiences, quatre lectures Frappe — jamais une liste importée. Chaque
 * lecture se fait au nom de quelqu'un (session ou clé du créateur) : un
 * commercial qui n'a pas accès aux devis ne peut pas relancer des devis.
 *
 * ── Les règles d'arrêt sont lues PAR LOTS ───────────────────────────────────
 *
 * Deux cents inscrits, une passe toutes les dix minutes : relire un document
 * par inscrit ferait vingt-huit mille lectures par jour et par séquence. On
 * relit les documents en une requête (`name in [...]`), et les réponses en une
 * autre — la boîte de réception depuis la plus ancienne inscription.
 */

const euros = (v: unknown) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(v ?? 0));

function dateFr(s: unknown): string {
  const t = String(s ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return "";
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(`${t}T12:00:00Z`),
  );
}

const MOTIF_EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

function emailPropre(v: unknown): string | null {
  const m = String(v ?? "").match(MOTIF_EMAIL);
  return m ? m[0].toLowerCase() : null;
}

function texte(v: unknown): string {
  return String(v ?? "").trim();
}

/** « Claire Martin » découpé en prénom et nom, quand on n'a qu'un affichage. */
function decouperNom(affichage: string): { prenom: string; nom: string } {
  const mots = affichage.trim().split(/\s+/).filter(Boolean);
  if (mots.length <= 1) return { prenom: "", nom: mots[0] ?? "" };
  return { prenom: mots[0], nom: mots.slice(1).join(" ") };
}

const ETATS_AFFAIRE: Record<string, string> = {
  Qualification: "Qualification",
  "Demo/Making": "Démonstration",
  "Proposal/Quotation": "Proposition",
  Negotiation: "Négociation",
  "Ready to Close": "Prête à conclure",
  Won: "Gagnée",
  Lost: "Perdue",
};

const ETATS_DEVIS: Record<string, string> = {
  Ordered: "accepté",
  "Partially Ordered": "partiellement commandé",
  Lost: "perdu",
  Expired: "expiré",
  Cancelled: "annulé",
  Replied: "en discussion",
};

const ETATS_PISTE_ARRET: Record<string, string> = {
  Qualified: "qualifiée",
  Unqualified: "non qualifiée",
  Junk: "classée sans suite",
};

export async function destinataires(l: Lecteur, a: Audience): Promise<Destinataire[]> {
  switch (a.type) {
    case "crm_pistes": {
      const filtres: unknown[] = [["email", "!=", ""], ["converted", "=", 0]];
      if (a.statuts?.length) filtres.push(["status", "in", a.statuts]);
      filtres.push(["creation", ">=", ilYA(a.joursMax ?? 90)]);
      const lignes = await lireLignes<{
        name: string; first_name?: string; last_name?: string; email?: string;
        organization?: string; status?: string;
      }>(l, "CRM Lead", ["name", "first_name", "last_name", "email", "organization", "status"], filtres, {
        orderBy: "creation desc",
      });
      return lignes.flatMap((x) => {
        const email = emailPropre(x.email);
        if (!email) return [];
        const prenom = texte(x.first_name);
        const nom = texte(x.last_name);
        const entreprise = texte(x.organization);
        return [{
          email,
          nom: `${prenom} ${nom}`.trim(),
          entreprise,
          refDoctype: "CRM Lead",
          refNom: x.name,
          donnees: { prenom, nom, entreprise, email },
        }];
      });
    }

    case "crm_affaires": {
      const jours = a.joursSansActivite ?? 14;
      const filtres: unknown[] = [
        ["email", "!=", ""],
        ["modified", "<=", horodatageFrappe(new Date(Date.now() - jours * 86_400_000))],
      ];
      if (a.statuts?.length) filtres.push(["status", "in", a.statuts]);
      else filtres.push(["status", "not in", ["Won", "Lost"]]);
      const lignes = await lireLignes<{
        name: string; organization?: string; email?: string; status?: string;
        first_name?: string; last_name?: string;
      }>(l, "CRM Deal", ["name", "organization", "email", "status", "first_name", "last_name"], filtres, {
        orderBy: "modified asc",
      });
      return lignes.flatMap((x) => {
        const email = emailPropre(x.email);
        if (!email) return [];
        const prenom = texte(x.first_name);
        const nom = texte(x.last_name);
        const entreprise = texte(x.organization);
        const etat = texte(x.status);
        return [{
          email,
          nom: `${prenom} ${nom}`.trim(),
          entreprise,
          refDoctype: "CRM Deal",
          refNom: x.name,
          donnees: {
            prenom, nom, entreprise, email,
            affaire_etat: ETATS_AFFAIRE[etat] ?? etat,
            affaire_etat_brut: etat,
          },
        }];
      });
    }

    case "erp_devis": {
      const jours = a.joursSansActivite ?? 7;
      const lignes = await lireLignes<{
        name: string; customer_name?: string; party_name?: string; contact_email?: string;
        contact_display?: string; grand_total?: number; transaction_date?: string;
      }>(
        l,
        "Quotation",
        ["name", "customer_name", "party_name", "contact_email", "contact_display", "grand_total", "transaction_date"],
        [
          ["docstatus", "=", 1],
          ["status", "=", "Open"],
          ["transaction_date", "<=", ilYA(jours)],
          ["contact_email", "!=", ""],
        ],
        { orderBy: "transaction_date asc" },
      );
      return lignes.flatMap((x) => {
        const email = emailPropre(x.contact_email);
        if (!email) return [];
        const { prenom, nom } = decouperNom(texte(x.contact_display));
        const client = texte(x.customer_name) || texte(x.party_name);
        return [{
          email,
          nom: texte(x.contact_display),
          entreprise: client,
          refDoctype: "Quotation",
          refNom: x.name,
          donnees: {
            prenom, nom, entreprise: client, email, client,
            devis_numero: x.name,
            devis_montant: euros(x.grand_total),
            // Le montant brut, pour compter ce qui est en jeu — jamais affiché tel quel.
            devis_montant_brut: String(Number(x.grand_total ?? 0)),
            devis_date: dateFr(x.transaction_date),
          },
        }];
      });
    }

    case "erp_clients_dormants": {
      const mois = a.moisSansCommande ?? 6;
      const seuil = ilYA(mois * 30);
      const [clients, factures] = await Promise.all([
        lireLignes<{ name: string; customer_name?: string; email_id?: string }>(
          l, "Customer", ["name", "customer_name", "email_id"],
          [["disabled", "=", 0], ["email_id", "!=", ""]],
          { limite: 500 },
        ),
        lireLignes<{ customer: string; derniere?: string }>(
          l, "Sales Invoice", ["customer", "max(posting_date) as derniere"],
          [["docstatus", "=", 1]],
          { groupBy: "customer", limite: 2000 },
        ),
      ]);
      const derniere = new Map(factures.map((f) => [f.customer, String(f.derniere ?? "").slice(0, 10)]));
      return clients.flatMap((c) => {
        const email = emailPropre(c.email_id);
        const d = derniere.get(c.name);
        // Un client qui n'a JAMAIS commandé n'est pas « dormant » : il n'entre pas.
        if (!email || !d || d > seuil) return [];
        const client = texte(c.customer_name) || c.name;
        return [{
          email,
          nom: "",
          entreprise: client,
          refDoctype: "Customer",
          refNom: c.name,
          donnees: { prenom: "", nom: "", entreprise: client, email, client, derniere_commande: dateFr(d) },
        }];
      });
    }
  }
}

function lots<T>(liste: T[], taille = 100): T[][] {
  const sortie: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) sortie.push(liste.slice(i, i + taille));
  return sortie;
}

/**
 * Les inscrits qu'une règle d'arrêt fait sortir, avec le motif.
 *
 * Ne relit que les documents des inscrits EN COURS ; un document introuvable
 * (supprimé) arrête aussi : on n'écrit pas au nom d'un devis qui n'existe plus.
 */
export async function arretsDus(l: Lecteur, a: Audience, inscrits: Inscrit[]): Promise<Map<string, string>> {
  const sortie = new Map<string, string>();
  const parRef = new Map(inscrits.filter((i) => i.refNom).map((i) => [i.refNom as string, i]));
  const refs = [...parRef.keys()];
  if (refs.length === 0) return sortie;

  switch (a.type) {
    case "crm_pistes": {
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ name: string; status?: string; converted?: number }>(
          l, "CRM Lead", ["name", "status", "converted"], [["name", "in", lot]], { limite: lot.length },
        );
        const vus = new Set<string>();
        for (const x of lignes) {
          vus.add(x.name);
          const i = parRef.get(x.name)!;
          if (Number(x.converted) === 1) sortie.set(i.id, "piste convertie en affaire");
          else if (x.status && ETATS_PISTE_ARRET[x.status]) sortie.set(i.id, `piste ${ETATS_PISTE_ARRET[x.status]}`);
        }
        for (const r of lot) if (!vus.has(r)) sortie.set(parRef.get(r)!.id, "piste supprimée");
      }
      return sortie;
    }
    case "crm_affaires": {
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ name: string; status?: string }>(
          l, "CRM Deal", ["name", "status"], [["name", "in", lot]], { limite: lot.length },
        );
        const vus = new Set<string>();
        for (const x of lignes) {
          vus.add(x.name);
          const i = parRef.get(x.name)!;
          const etat = texte(x.status);
          if (etat && etat !== i.donnees.affaire_etat_brut) {
            sortie.set(i.id, `affaire passée à « ${ETATS_AFFAIRE[etat] ?? etat} »`);
          }
        }
        for (const r of lot) if (!vus.has(r)) sortie.set(parRef.get(r)!.id, "affaire supprimée");
      }
      return sortie;
    }
    case "erp_devis": {
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ name: string; status?: string; docstatus?: number }>(
          l, "Quotation", ["name", "status", "docstatus"], [["name", "in", lot]], { limite: lot.length },
        );
        const vus = new Set<string>();
        for (const x of lignes) {
          vus.add(x.name);
          const i = parRef.get(x.name)!;
          const etat = texte(x.status);
          if (Number(x.docstatus) === 2) sortie.set(i.id, "devis annulé");
          else if (etat && etat !== "Open") sortie.set(i.id, `devis ${ETATS_DEVIS[etat] ?? etat}`);
        }
        for (const r of lot) if (!vus.has(r)) sortie.set(parRef.get(r)!.id, "devis supprimé");
      }
      return sortie;
    }
    case "erp_clients_dormants": {
      const plusAncienne = inscrits.reduce(
        (min, i) => (i.inscritLe < min ? i.inscritLe : min),
        inscrits[0]?.inscritLe ?? new Date().toISOString(),
      );
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ customer: string; posting_date?: string }>(
          l, "Sales Invoice", ["customer", "posting_date"],
          [["docstatus", "=", 1], ["customer", "in", lot], ["posting_date", ">=", plusAncienne.slice(0, 10)]],
          { limite: 1000 },
        );
        for (const x of lignes) {
          const i = parRef.get(x.customer);
          if (!i) continue;
          if (String(x.posting_date ?? "").slice(0, 10) >= i.inscritLe.slice(0, 10)) {
            sortie.set(i.id, "nouvelle facture émise");
          }
        }
      }
      return sortie;
    }
  }
}

/**
 * Les inscrits qui ont RÉPONDU : un message reçu de leur adresse, après leur
 * inscription, dans la boîte d'envoi de la séquence.
 */
export async function repondants(
  l: Lecteur,
  compteFrappe: string | null,
  inscrits: Inscrit[],
): Promise<Set<string>> {
  const sortie = new Set<string>();
  if (inscrits.length === 0) return sortie;
  const plusAncienne = inscrits.reduce(
    (min, i) => (i.inscritLe < min ? i.inscritLe : min),
    inscrits[0].inscritLe,
  );
  const filtres: unknown[] = [
    ["sent_or_received", "=", "Received"],
    ["communication_date", ">=", horodatageFrappe(new Date(plusAncienne))],
  ];
  if (compteFrappe) filtres.push(["email_account", "=", compteFrappe]);

  const lignes = await lireLignes<{ sender?: string; communication_date?: string }>(
    l, "Communication", ["sender", "communication_date"], filtres,
    { orderBy: "communication_date desc", limite: 1000 },
  );
  const derniere = new Map<string, string>();
  for (const x of lignes) {
    const email = emailPropre(x.sender);
    if (!email) continue;
    const d = String(x.communication_date ?? "").replace(" ", "T");
    const deja = derniere.get(email);
    if (!deja || d > deja) derniere.set(email, d);
  }
  for (const i of inscrits) {
    const d = derniere.get(i.email);
    if (d && d >= i.inscritLe.slice(0, 19)) sortie.add(i.id);
  }
  return sortie;
}
