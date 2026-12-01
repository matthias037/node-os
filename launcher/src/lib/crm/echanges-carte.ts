import "server-only";

import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { comptesAutorises } from "@/lib/mail/messages";
import { boitesRelevees } from "@/lib/mail/depot";
import type { AccesMail } from "@/lib/mail/visibilite";
import { adresseNette, type EchangeAdresse } from "@/lib/crm/liens-carte";

/**
 * Le courrier de la personne, compté par correspondant — pour les liens de la
 * carte du CRM (`lib/crm/liens-carte.ts`).
 *
 * ⚠️  Au droit des BOÎTES, comme toute la messagerie : seulement les boîtes que
 *     la personne lit ou depuis lesquelles elle envoie (`comptesAutorises`).
 *     Un commercial ne voit donc pas les échanges de la boîte du Dirigeant —
 *     la carte ne doit pas trahir ce que la messagerie cache.
 *
 * Rend des adresses, des nombres et les pistes de rattachement, jamais un objet ni un contenu.
 */

const JOURS = 365;
const PLAFOND = 5000;

interface Ligne {
  sender: string | null;
  recipients: string | null;
  cc: string | null;
  sent_or_received: string | null;
  communication_date: string | null;
  reference_doctype?: string | null;
  reference_name?: string | null;
}

function adressesDe(liste: string | null): string[] {
  return (liste ?? "")
    .split(/[,;]/)
    .map(adresseNette)
    .filter((a): a is string => a !== null);
}

/** Le tableau des correspondants, ce qu'on leur a envoyé et reçu d'eux. Pur : testable. */
export function compterEchanges(lignes: readonly Ligne[], nosAdresses: ReadonlySet<string>): EchangeAdresse[] {
  const parAdresse = new Map<string, EchangeAdresse>();
  const noter = (adresse: string, sens: "recus" | "envoyes", jour: string, piste: string | null) => {
    if (nosAdresses.has(adresse)) return;
    const e = parAdresse.get(adresse) ?? { adresse, recus: 0, envoyes: 0, dernier: "" };
    e[sens] += 1;
    if (jour > e.dernier) e.dernier = jour;
    if (piste && !(e.pistes ??= []).includes(piste)) e.pistes.push(piste);
    parAdresse.set(adresse, e);
  };
  for (const l of lignes) {
    const jour = (l.communication_date ?? "").slice(0, 10);
    // Le message rattaché à une piste la relie, même si sa fiche n'a pas l'adresse.
    const piste = l.reference_doctype === "CRM Lead" && l.reference_name ? l.reference_name : null;
    if (l.sent_or_received === "Received") {
      const de = adresseNette(l.sender);
      if (de) noter(de, "recus", jour, piste);
    } else if (l.sent_or_received === "Sent") {
      for (const a of [...adressesDe(l.recipients), ...adressesDe(l.cc)]) noter(a, "envoyes", jour, piste);
    }
  }
  return [...parAdresse.values()];
}

export async function echangesDeLaPersonne(tenantId: string, acces: AccesMail): Promise<EchangeAdresse[]> {
  const comptes = await comptesAutorises(tenantId, acces);
  if (comptes.length === 0) return [];
  const depuis = new Date(Date.now() - JOURS * 86_400_000).toISOString().slice(0, 10);
  const target = await resolveTenantTarget(tenantId);
  const [lignes, boites] = await Promise.all([
    listDocsOnTarget<Ligne>(target, "Communication", {
      fields: ["sender", "recipients", "cc", "sent_or_received", "communication_date", "reference_doctype", "reference_name"],
      filters: [
        ["communication_type", "=", "Communication"],
        ["communication_medium", "=", "Email"],
        ["email_account", "in", comptes],
        ["communication_date", ">=", `${depuis} 00:00:00`],
      ],
      orderBy: "communication_date desc",
      limit: PLAFOND,
    }),
    boitesRelevees(tenantId, acces),
  ]);
  // Nos propres adresses ne sont pas des correspondants : un message envoyé
  // en copie à contact@ ne relie pas l'entreprise à elle-même.
  const nos = new Set(boites.map((b) => adresseNette(b.adresse)).filter((a): a is string => a !== null));
  return compterEchanges(lignes, nos);
}
