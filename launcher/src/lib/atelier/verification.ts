/**
 * Vérifier une écriture : ce qui a été demandé est-il ce qui est enregistré ?
 *
 * ── Pourquoi relire après avoir écrit ───────────────────────────────────────
 *
 * Frappe répond 200 à des écritures qu'il n'applique pas telles quelles : un
 * champ qu'il recopie d'ailleurs et écrase à la validation (`email_id` d'un
 * interlocuteur), un état qu'il recalcule, un prix qu'il dérive d'un autre. Le
 * document est enregistré, il est simplement différent de ce qui était voulu —
 * et rien ne le dit.
 *
 * Un agent qui annonce « c'est fait » sur la foi d'un 200 répète donc ce
 * silence à la personne. Ici, après chaque écriture, la fiche est RELUE avec les
 * droits de la personne et comparée champ par champ. L'écart repart au modèle,
 * qui le corrige ou le dit, et s'affiche dans la trace.
 *
 * ⚠️  PUR : aucune lecture ici. L'outil relit, ce module compare. C'est ce qui
 *     le rend testable sans site.
 */

export interface Ecart {
  champ: string;
  demande: string;
  constate: string;
}

export interface Verification {
  /** Vrai si rien ne diffère parmi ce qui a pu être comparé. */
  conforme: boolean;
  ecarts: Ecart[];
  /** Combien de champs ont réellement été comparés. Zéro = rien de vérifiable. */
  verifies: number;
}

/** Posés ou recalculés par Frappe : les comparer ne dirait rien de l'écriture. */
const IGNORES = new Set([
  "name",
  "doctype",
  "naming_series",
  "docstatus",
  "owner",
  "creation",
  "modified",
  "modified_by",
  "idx",
  "parent",
  "parentfield",
  "parenttype",
  // ERPNext dérive `rate` de `price_list_rate` et de la remise : le comparer à
  // ce qui a été envoyé signalerait un écart sur chaque ligne remisée.
  "rate",
]);

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Du HTML ramené à son texte : Frappe enveloppe et assainit les champs riches. */
function texteSeul(v: string): string {
  return v
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, code: string) => {
      if (code[0] === "#") {
        const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tout;
      }
      return ENTITES[code.toLowerCase()] ?? tout;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function vide(v: unknown): boolean {
  return v === null || v === undefined || v === "";
}

/** « 2026-10-01 » et « 2026-10-01 00:00:00.000000 » désignent le même jour. */
const DATE = /^\d{4}-\d{2}-\d{2}/;

function egal(demande: unknown, constate: unknown): boolean {
  if (vide(demande) && vide(constate)) return true;
  // Une case : Frappe rend 0 ou 1, le modèle écrit volontiers true ou false.
  if (typeof demande === "boolean") return Number(constate) === (demande ? 1 : 0);
  if (typeof constate === "boolean") return Number(demande) === (constate ? 1 : 0);

  const d = String(demande ?? "").trim();
  const c = String(constate ?? "").trim();
  if (d === c) return true;

  // Deux nombres : au centime, quelle que soit leur écriture (« 12 », 12.0).
  const nd = Number(d.replace(",", "."));
  const nc = Number(c.replace(",", "."));
  if (d !== "" && c !== "" && Number.isFinite(nd) && Number.isFinite(nc)) {
    return Math.abs(nd - nc) < 0.005;
  }

  if (DATE.test(d) && DATE.test(c)) {
    // Même jour, et la même heure si la demande en portait une.
    return d.length <= 10 ? c.startsWith(d.slice(0, 10)) : c.startsWith(d) || d.startsWith(c);
  }

  return texteSeul(d).toLowerCase() === texteSeul(c).toLowerCase();
}

function lisible(v: unknown): string {
  if (vide(v)) return "(vide)";
  const t = typeof v === "string" ? texteSeul(v) : String(v);
  return t.length > 80 ? `${t.slice(0, 80)}…` : t;
}

/**
 * Compare ce qui a été demandé à ce qui est enregistré.
 *
 * Une TABLE (les lignes d'un devis) est comparée par son nombre de lignes :
 * c'est l'écart qui compte — une ligne refusée en silence — sans prétendre
 * rapprocher des lignes que Frappe renumérote et complète.
 */
export function comparer(
  demandes: Record<string, unknown>,
  constate: Record<string, unknown> | null,
): Verification {
  if (!constate) {
    return {
      conforme: false,
      ecarts: [{ champ: "document", demande: "enregistré", constate: "introuvable à la relecture" }],
      verifies: 0,
    };
  }

  const ecarts: Ecart[] = [];
  let verifies = 0;

  for (const [champ, demande] of Object.entries(demandes)) {
    if (IGNORES.has(champ)) continue;
    const present = constate[champ];

    if (Array.isArray(demande)) {
      // Une table absente de la relecture n'est pas un écart : certains champs
      // de table ne sont rendus que sur demande.
      if (!Array.isArray(present)) continue;
      verifies++;
      if (present.length !== demande.length) {
        ecarts.push({
          champ,
          demande: `${demande.length} ligne${demande.length > 1 ? "s" : ""}`,
          constate: `${present.length} ligne${present.length > 1 ? "s" : ""}`,
        });
      }
      continue;
    }
    if (demande !== null && typeof demande === "object") continue;
    // Un champ que la fiche ne rend pas du tout — nom inventé, champ virtuel —
    // ne se compare pas : le signaler ferait un faux écart à chaque écriture.
    if (!(champ in constate)) continue;

    verifies++;
    if (!egal(demande, present)) {
      ecarts.push({ champ, demande: lisible(demande), constate: lisible(present) });
    }
  }

  return { conforme: ecarts.length === 0, ecarts, verifies };
}

/** Ce que la trace affiche après une écriture vérifiée. */
export function phraseDeVerification(v: Verification): string {
  if (v.conforme) return v.verifies > 0 ? "relu, conforme" : "enregistré";
  const champs = v.ecarts.map((e) => e.champ).slice(0, 4).join(", ");
  return v.ecarts.length === 1
    ? `relu : 1 champ diffère de la demande (${champs})`
    : `relu : ${v.ecarts.length} champs diffèrent de la demande (${champs})`;
}

/**
 * Les montants d'un document qui en porte, lus sur la fiche ENREGISTRÉE.
 *
 * Ce sont eux que l'agent doit citer : un total recalculé de tête par un modèle
 * — quantité × prix, TVA comprise — est faux une fois sur deux.
 */
export function montantsDe(doc: Record<string, unknown> | null): Record<string, number> | null {
  if (!doc) return null;
  const n = (v: unknown) => (typeof v === "number" ? v : Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);
  const ht = n(doc.net_total);
  const tva = n(doc.total_taxes_and_charges);
  const ttc = n(doc.grand_total);
  if (ttc === null) return null;
  return {
    ...(ht !== null ? { total_ht: ht } : {}),
    ...(tva !== null ? { tva } : {}),
    total_ttc: ttc,
  };
}
