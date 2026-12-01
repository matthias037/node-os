/**
 * Les états de Frappe/ERPNext/CRM, dans les mots du client.
 *
 * Hors composant : la pastille de la liste ET l'export CSV lisent la même
 * table, pour qu'un « À encaisser » à l'écran ne devienne pas « Unpaid » dans
 * le fichier remis au comptable.
 */
export type StatusTone = "neutral" | "ok" | "warn" | "danger";

export const ETATS: Record<string, { label: string; tone: StatusTone }> = {
  // Comptabilité & finance
  Draft: { label: "Brouillon", tone: "neutral" },
  Submitted: { label: "Validé", tone: "ok" },
  Paid: { label: "Payée", tone: "ok" },
  Unpaid: { label: "À encaisser", tone: "warn" },
  "Partly Paid": { label: "Partiellement payée", tone: "warn" },
  Overdue: { label: "En retard", tone: "danger" },
  Cancelled: { label: "Annulée", tone: "danger" },
  Return: { label: "Avoir", tone: "neutral" },

  // Logistique & stock
  "To Deliver": { label: "À livrer", tone: "warn" },
  "To Bill": { label: "À facturer", tone: "warn" },
  "To Deliver and Bill": { label: "À livrer et facturer", tone: "warn" },
  "To Receive": { label: "À recevoir", tone: "warn" },
  "To Receive and Bill": { label: "À recevoir et facturer", tone: "warn" },
  Completed: { label: "Terminé", tone: "ok" },
  Closed: { label: "Clos", tone: "neutral" },
  "On Hold": { label: "En attente", tone: "neutral" },
  Delivered: { label: "Livrée", tone: "ok" },
  "Credit Note Issued": { label: "Avoir émis", tone: "neutral" },
  "Debit Note Issued": { label: "Avoir reçu", tone: "neutral" },
  "Unpaid and Discounted": { label: "À encaisser", tone: "warn" },
  "Partly Paid and Discounted": { label: "Partiellement payée", tone: "warn" },
  "Overdue and Discounted": { label: "En retard", tone: "danger" },
  "Internal Transfer": { label: "Transfert interne", tone: "neutral" },
  "In Transit": { label: "En transit", tone: "neutral" },

  // Production
  "Not Started": { label: "Non démarré", tone: "neutral" },
  "In Process": { label: "En cours", tone: "warn" },
  Stopped: { label: "Arrêté", tone: "danger" },

  // ── Cycle de vie d'un devis ───────────────────────────────────────────────
  //
  // ⚠️  Ce sont les VRAIS états d'ERPNext, relevés sur une instance en service
  //     le 31/08/2026 : Draft · Open · Replied · Partially Ordered · Ordered ·
  //     Lost · Cancelled · Expired. Ils ne correspondent pas au vocabulaire
  //     commercial spontané (« envoyé », « accepté », « facturé ») et il ne faut
  //     surtout pas inventer les clés manquantes : une valeur absente est rendue
  //     telle quelle, en anglais, et le filtre cesserait de fonctionner.
  //
  // Traduction retenue :
  //   Open    → « Envoyé » — un devis validé est parti chez le client, c'est ce
  //             que le dirigeant a en tête ; « Ouvert » ne lui dirait rien.
  //   Ordered → « Accepté » — ERPNext le pose quand une commande ou une facture
  //             en découle. Du point de vue du client, le devis est signé.
  // ── CRM ───────────────────────────────────────────────────────────────────
  //
  // ⚠️  Les états de PISTE et d'AFFAIRE se lisent comme une progression, pas
  //     comme une alerte : ils restent donc neutres jusqu'à la conclusion. Une
  //     affaire en négociation n'est pas un problème — la peindre en orange
  //     ferait de tout un portefeuille un tableau d'anomalies.
  New: { label: "Nouvelle", tone: "neutral" },
  Contacted: { label: "Contactée", tone: "neutral" },
  Nurture: { label: "À entretenir", tone: "neutral" },
  Qualified: { label: "Qualifiée", tone: "ok" },
  Unqualified: { label: "Non qualifiée", tone: "neutral" },
  Junk: { label: "Sans suite", tone: "neutral" },
  Converted: { label: "Convertie", tone: "ok" },

  Qualification: { label: "Qualification", tone: "neutral" },
  "Demo/Making": { label: "Démonstration", tone: "neutral" },
  "Proposal/Quotation": { label: "Proposition", tone: "neutral" },
  Negotiation: { label: "Négociation", tone: "neutral" },
  "Ready to Close": { label: "Prête à conclure", tone: "warn" },
  Won: { label: "Gagnée", tone: "ok" },

  // Relances. ⚠️  Un seul L à « Canceled » : c'est l'orthographe de `CRM Task`,
  //     distincte du « Cancelled » d'ERPNext plus haut.
  Backlog: { label: "En réserve", tone: "neutral" },
  Todo: { label: "À faire", tone: "warn" },
  "In Progress": { label: "En cours", tone: "warn" },
  Done: { label: "Fait", tone: "ok" },
  Canceled: { label: "Annulée", tone: "neutral" },

  // Journal d'appels.
  Initiated: { label: "Lancé", tone: "neutral" },
  Ringing: { label: "Sonne", tone: "neutral" },
  Failed: { label: "Échoué", tone: "danger" },
  Busy: { label: "Occupé", tone: "warn" },
  "No Answer": { label: "Sans réponse", tone: "warn" },
  Queued: { label: "En file", tone: "neutral" },

  Open: { label: "Envoyé", tone: "warn" },
  Replied: { label: "Réponse reçue", tone: "warn" },
  "Partially Ordered": { label: "Partiellement accepté", tone: "warn" },
  Ordered: { label: "Accepté", tone: "ok" },
  Lost: { label: "Perdu", tone: "danger" },
  Expired: { label: "Expiré", tone: "danger" },
};

/**
 * Les états qui ne veulent PAS dire la même chose d'un type de document à
 * l'autre (13/10/2026).
 *
 * La table du dessus est rangée par mot : « Open » y vaut « Envoyé », parce
 * qu'un devis ouvert est parti chez le client. Une fiche de travail « Open »
 * n'est partie nulle part : elle est À FAIRE. Sans cette seconde table, toute
 * la liste des fiches d'un atelier s'affichait « Envoyé ».
 *
 * Consultée d'abord, quand le type est connu ; sinon la table générale répond,
 * comme avant.
 */
export const ETATS_PAR_DOCTYPE: Record<string, Record<string, { label: string; tone: StatusTone }>> = {
  "Job Card": {
    Open: { label: "À faire", tone: "neutral" },
    "Work In Progress": { label: "En cours", tone: "warn" },
    "Material Transferred": { label: "Matière prête", tone: "neutral" },
    Submitted: { label: "Terminée", tone: "ok" },
    Completed: { label: "Terminée", tone: "ok" },
  },
  // Un ordre en brouillon n'est pas une saisie à relire : c'est une fabrication
  // qui attend d'être lancée — le mot de l'onglet, et celui du bouton.
  "Work Order": {
    Draft: { label: "À lancer", tone: "neutral" },
    // Un ordre arrêté par nos écrans est une PAUSE : il se reprend (17/10/2026).
    Stopped: { label: "En pause", tone: "warn" },
  },
  // Une demande de congé « Open » attend la décision du Dirigeant : le mot de
  // l'onglet « À statuer » (`config/rh.ts`), pas le « Envoyé » d'un devis. Vu
  // en anglais sur le tableau de bord RH de l'espace de démo (21/10/2026).
  "Leave Application": {
    Open: { label: "À statuer", tone: "warn" },
    Approved: { label: "Approuvée", tone: "ok" },
    Rejected: { label: "Refusée", tone: "danger" },
    Cancelled: { label: "Annulée", tone: "neutral" },
  },
  // Une affaire est féminine : « Perdue » (« Gagnée » est déjà dans la table générale).
  "CRM Deal": {
    Lost: { label: "Perdue", tone: "danger" },
  },
};

/** L'état d'un document, dans les mots de SON type — ou `undefined` s'il est inconnu. */
export function etatDe(status: string, doctype?: string): { label: string; tone: StatusTone } | undefined {
  return (doctype ? ETATS_PAR_DOCTYPE[doctype]?.[status] : undefined) ?? ETATS[status];
}

/** Le libellé d'un état, tel quel s'il est inconnu. */
export function libelleEtat(status: string, doctype?: string): string {
  return etatDe(status, doctype)?.label ?? status;
}
