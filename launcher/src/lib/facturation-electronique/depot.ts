import "server-only";

import { withTenant } from "@/lib/db/tenant";
import {
  dateSure,
  montantSur,
  sansOctetNul,
} from "@/lib/facturation-electronique/valeurs-tierces";
import {
  etatDeSynthese,
  fusionnerEvenements,
  type EvenementFacture,
} from "@/lib/facturation-electronique/etats";

/**
 * Le registre des factures passées par la plateforme agréée (`fe_factures`).
 *
 * Tout y est cloisonné par entreprise (RLS) ET par environnement : les
 * identifiants du bac à sable et ceux de la production n'ont rien à voir, et
 * une facture envoyée en essai ne doit jamais passer pour émise.
 */

export type Environnement = "sandbox" | "production";

export interface FactureSuivie {
  id: string;
  sens: "emise" | "recue";
  environnement: Environnement;
  /** `null` tant que la plateforme n'a pas répondu : envoi en cours. */
  idPlateforme: number | null;
  numero: string;
  tiers: string | null;
  totalTTC: number | null;
  devise: string | null;
  dateFacture: string | null;
  doctype: string | null;
  document: string | null;
  etat: string;
  evenements: EvenementFacture[];
  erreur: string | null;
  creeLe: string;
}

interface Ligne {
  id: string;
  sens: "emise" | "recue";
  environnement: Environnement;
  id_plateforme: string | null;
  numero: string;
  tiers: string | null;
  total_ttc: string | null;
  devise: string | null;
  date_facture: Date | string | null;
  doctype: string | null;
  document: string | null;
  etat: string;
  evenements: EvenementFacture[];
  erreur: string | null;
  cree_le: Date;
}

const COLONNES = `id, sens, environnement, id_plateforme, numero, tiers, total_ttc, devise,
  date_facture, doctype, document, etat, evenements, erreur, cree_le`;

function versFacture(l: Ligne): FactureSuivie {
  const date =
    l.date_facture instanceof Date
      ? l.date_facture.toISOString().slice(0, 10)
      : l.date_facture
        ? String(l.date_facture).slice(0, 10)
        : null;
  return {
    id: l.id,
    sens: l.sens,
    environnement: l.environnement,
    idPlateforme: l.id_plateforme === null ? null : Number(l.id_plateforme),
    numero: l.numero,
    tiers: l.tiers,
    totalTTC: l.total_ttc === null ? null : Number(l.total_ttc),
    devise: l.devise,
    dateFacture: date,
    doctype: l.doctype,
    document: l.document,
    etat: l.etat,
    evenements: Array.isArray(l.evenements) ? l.evenements : [],
    erreur: l.erreur,
    creeLe: l.cree_le.toISOString(),
  };
}

export async function factureEmise(
  tenantId: string,
  environnement: Environnement,
  doctype: string,
  document: string,
): Promise<FactureSuivie | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES} FROM fe_factures
        WHERE tenant_id = $1 AND environnement = $2 AND sens = 'emise'
          AND doctype = $3 AND document = $4`,
      [tenantId, environnement, doctype, document],
    ),
  );
  return rows[0] ? versFacture(rows[0]) : null;
}

export async function listerFactures(
  tenantId: string,
  sens: "emise" | "recue",
  limite = 25,
): Promise<FactureSuivie[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      `SELECT ${COLONNES} FROM fe_factures
        WHERE tenant_id = $1 AND sens = $2
        ORDER BY cree_le DESC LIMIT $3`,
      [tenantId, sens, limite],
    ),
  );
  return rows.map(versFacture);
}

/**
 * Applique des événements aux factures SUIVIES. Ceux d'une facture que nous ne
 * connaissons pas (déposée depuis l'interface de la plateforme) sont ignorés.
 */
export async function appliquerEvenements(
  tenantId: string,
  environnement: Environnement,
  parFacture: Map<number, EvenementFacture[]>,
): Promise<{ touchees: number; orphelins: number[] }> {
  if (parFacture.size === 0) return { touchees: 0, orphelins: [] };
  return withTenant(tenantId, async (tx) => {
    let touchees = 0;
    // Les identifiants des événements qu'on n'a PAS su rattacher : l'appelant
    // s'en sert pour ne pas faire avancer son curseur au-delà d'eux.
    const orphelins: number[] = [];
    for (const [idPlateforme, nouveaux] of parFacture) {
      const { rows } = await tx.query<{ id: string; evenements: EvenementFacture[] }>(
        `SELECT id, evenements FROM fe_factures
          WHERE tenant_id = $1 AND environnement = $2 AND id_plateforme = $3 FOR UPDATE`,
        [tenantId, environnement, idPlateforme],
      );
      const l = rows[0];
      if (!l) {
        orphelins.push(...nouveaux.map((e) => e.id));
        continue;
      }
      const frise = fusionnerEvenements(Array.isArray(l.evenements) ? l.evenements : [], nouveaux);
      await tx.query(
        "UPDATE fe_factures SET evenements = $2::jsonb, etat = $3, maj_le = now() WHERE id = $1",
        [l.id, JSON.stringify(frise), etatDeSynthese(frise)],
      );
      touchees += 1;
    }
    return { touchees, orphelins };
  });
}

export type IssueReservation =
  | { etat: "reservee"; id: string }
  | { etat: "deja_envoyee"; facture: FactureSuivie }
  | { etat: "en_cours" };

/**
 * Réserve la place d'une facture à envoyer, AVANT tout appel à la plateforme.
 *
 * ── Pourquoi avant, et non après ───────────────────────────────────────────
 *
 * Écrire la ligne après le dépôt paraît plus simple : on n'enregistre que ce
 * qui est parti. Mais entre le « parti » et le « enregistré » il y a un réseau,
 * un processus et une transaction, et chacun peut tomber. La facture est alors
 * chez le client sans que rien ne le dise, et le prochain clic la renvoie —
 * une seconde pièce comptable chez un tiers, et un second dépôt facturé.
 *
 * La ligne posée d'abord, elle, survit à tout : c'est elle le verrou, et c'est
 * la plateforme, plus tard, qui dira ce qu'il est advenu de l'envoi.
 *
 * Le verrou consultatif ne sert qu'à sérialiser deux clics simultanés le temps
 * de cette transaction ; passé son commit, c'est la LIGNE qui tient.
 */
export async function reserverEnvoi(params: {
  tenantId: string;
  environnement: Environnement;
  doctype: string;
  document: string;
  numero: string;
  tiers: string;
  totalTTC: number;
  devise: string;
  dateFacture: string;
}): Promise<IssueReservation> {
  return withTenant(params.tenantId, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `fe:${params.tenantId}:${params.environnement}:${params.document}`,
    ]);
    const { rows } = await tx.query<Ligne>(
      `SELECT ${COLONNES} FROM fe_factures
        WHERE tenant_id = $1 AND environnement = $2 AND sens = 'emise'
          AND doctype = $3 AND document = $4
        FOR UPDATE`,
      [params.tenantId, params.environnement, params.doctype, params.document],
    );
    const l = rows[0];
    if (l && l.id_plateforme !== null) return { etat: "deja_envoyee", facture: versFacture(l) };
    if (l && l.etat === "api:envoi_en_cours") return { etat: "en_cours" };

    const valeurs = [
      params.numero.slice(0, 140),
      params.tiers.slice(0, 200),
      params.totalTTC,
      params.devise.slice(0, 3),
      params.dateFacture,
    ];
    // Un envoi précédent a échoué NET : on reprend SA ligne. Insérer à côté
    // buterait sur l'unicité par document, qui est justement ce qui garantit
    // qu'une facture n'est envoyée qu'une fois.
    if (l) {
      await tx.query(
        `UPDATE fe_factures
            SET etat = 'api:envoi_en_cours', erreur = NULL, evenements = '[]'::jsonb,
                numero = $2, tiers = $3, total_ttc = $4, devise = $5, date_facture = $6,
                cree_le = now(), maj_le = now()
          WHERE id = $1`,
        [l.id, ...valeurs],
      );
      return { etat: "reservee", id: l.id };
    }
    const ins = await tx.query<{ id: string }>(
      `INSERT INTO fe_factures (
         tenant_id, sens, environnement, numero, tiers, total_ttc, devise,
         date_facture, doctype, document, etat, evenements)
       VALUES ($1, 'emise', $2, $3, $4, $5, $6, $7, $8, $9, 'api:envoi_en_cours', '[]'::jsonb)
       RETURNING id`,
      [params.tenantId, params.environnement, ...valeurs, params.doctype, params.document],
    );
    return { etat: "reservee", id: ins.rows[0].id };
  });
}

/** La plateforme a accepté le dépôt : la réservation devient une facture émise. */
export async function confirmerEnvoi(
  tenantId: string,
  id: string,
  idPlateforme: number,
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE fe_factures
          SET id_plateforme = $3, etat = 'api:uploaded', erreur = NULL, maj_le = now()
        WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id, idPlateforme],
    ),
  );
}

/**
 * La plateforme a REFUSÉ le dépôt : rien n'est parti, la personne peut
 * réessayer une fois la cause levée.
 *
 * ⚠️  À n'appeler que sur un refus NET (4xx). Sur un délai dépassé ou une
 *     erreur de la plateforme, on ne sait pas si la facture est partie : la
 *     ligne doit rester « en cours », et c'est la réconciliation qui tranche.
 */
export async function marquerEnvoiEchoue(
  tenantId: string,
  id: string,
  message: string,
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `UPDATE fe_factures
          SET etat = 'api:echec', erreur = $3, maj_le = now()
        WHERE tenant_id = $1 AND id = $2 AND id_plateforme IS NULL`,
      [tenantId, id, message.slice(0, 600)],
    ),
  );
}

/** Les envois dont l'issue est inconnue depuis assez longtemps pour être tranchée. */
export async function envoisIncertains(
  tenantId: string,
  environnement: Environnement,
  depuisSecondes = 120,
): Promise<Array<{ id: string; document: string; creeLe: Date }>> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ id: string; document: string; cree_le: Date }>(
      `SELECT id, document, cree_le FROM fe_factures
        WHERE tenant_id = $1 AND environnement = $2 AND sens = 'emise'
          AND id_plateforme IS NULL AND etat = 'api:envoi_en_cours'
          AND cree_le < now() - make_interval(secs => $3)
        ORDER BY cree_le`,
      [tenantId, environnement, depuisSecondes],
    ),
  );
  return rows.map((l) => ({ id: l.id, document: l.document, creeLe: l.cree_le }));
}

/** Le plus grand identifiant de plateforme déjà connu, point de départ du balayage. */
export async function dernierIdEmis(
  tenantId: string,
  environnement: Environnement,
): Promise<number> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ max: string | null }>(
      `SELECT MAX(id_plateforme) AS max FROM fe_factures
        WHERE tenant_id = $1 AND environnement = $2 AND sens = 'emise'`,
      [tenantId, environnement],
    ),
  );
  return rows[0]?.max ? Number(rows[0].max) : 0;
}

/**
 * Inscrit une facture qu'on n'a PAS su lire, pour qu'elle ne soit pas perdue.
 *
 * Le strict minimum — son identifiant chez la plateforme et le motif — afin que
 * l'insertion ne puisse pas échouer à son tour. Elle apparaît à l'écran avec
 * son erreur, et reste consultable chez la plateforme.
 */
export async function enregistrerReceptionIllisible(
  tenantId: string,
  environnement: Environnement,
  idPlateforme: number,
  motif: string,
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.query(
      `INSERT INTO fe_factures (
         tenant_id, sens, environnement, id_plateforme, numero, tiers, doctype, etat, erreur)
       VALUES ($1, 'recue', $2, $3, $4, NULL, 'Purchase Invoice', 'api:received', $5)
       ON CONFLICT (tenant_id, environnement, id_plateforme) DO NOTHING`,
      [
        tenantId,
        environnement,
        idPlateforme,
        `Facture ${idPlateforme}`,
        `Cette facture n'a pas pu être lue : ${motif.slice(0, 400)}. Consultez-la chez la plateforme.`,
      ],
    ),
  );
}

/** Enregistre une facture reçue. Rend `null` si elle était déjà connue. */
export async function enregistrerReception(params: {
  tenantId: string;
  environnement: Environnement;
  idPlateforme: number;
  numero: string;
  tiers: string;
  totalTTC: number;
  devise: string;
  dateFacture: string | null;
  contenu: Record<string, unknown>;
}): Promise<string | null> {
  const { rows } = await withTenant(params.tenantId, (tx) =>
    tx.query<{ id: string }>(
      `INSERT INTO fe_factures (
         tenant_id, sens, environnement, id_plateforme, numero, tiers, total_ttc, devise,
         date_facture, doctype, etat, contenu)
       VALUES ($1, 'recue', $2, $3, $4, $5, $6, $7, $8, 'Purchase Invoice', 'api:received', $9::jsonb)
       ON CONFLICT (tenant_id, environnement, id_plateforme) DO NOTHING
       RETURNING id`,
      [
        params.tenantId,
        params.environnement,
        params.idPlateforme,
        params.numero.slice(0, 140),
        params.tiers.slice(0, 200),
        montantSur(params.totalTTC),
        params.devise.slice(0, 3),
        dateSure(params.dateFacture),
        JSON.stringify(sansOctetNul(params.contenu)),
      ],
    ),
  );
  return rows[0]?.id ?? null;
}

export async function noterFactureAchat(
  tenantId: string,
  id: string,
  issue: { document: string } | { erreur: string },
): Promise<void> {
  await withTenant(tenantId, (tx) =>
    "document" in issue
      ? tx.query(
          "UPDATE fe_factures SET document = $3, erreur = NULL, maj_le = now() WHERE tenant_id = $1 AND id = $2",
          [tenantId, id, issue.document],
        )
      : tx.query(
          "UPDATE fe_factures SET erreur = $3, maj_le = now() WHERE tenant_id = $1 AND id = $2",
          [tenantId, id, issue.erreur.slice(0, 600)],
        ),
  );
}

/** Les factures reçues dont la facture d'achat n'a pas (encore) pu être créée. */
export async function receptionsSansDocument(
  tenantId: string,
): Promise<Array<{ id: string; contenu: Record<string, unknown>; idPlateforme: number }>> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ id: string; contenu: Record<string, unknown>; id_plateforme: string }>(
      `SELECT id, contenu, id_plateforme FROM fe_factures
        WHERE tenant_id = $1 AND sens = 'recue' AND document IS NULL AND contenu IS NOT NULL
          -- Un échec ne se retente PAS tout seul : il tient presque toujours à une
          -- donnée à corriger (un avoir, un compte manquant), et le retenter à
          -- chaque minute ne ferait que marteler ERPNext. C'est le bouton de
          -- l'écran qui relance, une fois la cause levée.
          AND erreur IS NULL
        ORDER BY cree_le LIMIT 20`,
      [tenantId],
    ),
  );
  return rows.map((l) => ({ id: l.id, contenu: l.contenu, idPlateforme: Number(l.id_plateforme) }));
}

export async function receptionParId(
  tenantId: string,
  id: string,
): Promise<{
  id: string;
  contenu: Record<string, unknown>;
  document: string | null;
  environnement: Environnement;
  idPlateforme: number;
} | null> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{
      id: string;
      contenu: Record<string, unknown>;
      document: string | null;
      environnement: Environnement;
      id_plateforme: string;
    }>(
      `SELECT id, contenu, document, environnement, id_plateforme
         FROM fe_factures WHERE tenant_id = $1 AND id = $2 AND sens = 'recue'`,
      [tenantId, id],
    ),
  );
  const l = rows[0];
  return l
    ? {
        id: l.id,
        contenu: l.contenu,
        document: l.document,
        environnement: l.environnement,
        idPlateforme: Number(l.id_plateforme),
      }
    : null;
}

/**
 * Les factures ÉMISES encore en attente d'un sort, pour la passe des
 * encaissements.
 *
 * ⚠️  Le filtre porte sur l'état de SYNTHÈSE, qui tient compte des événements
 *     posés en attendant confirmation (`fusionnerEvenements`) : une facture
 *     dont l'encaissement vient d'être signalé en sort dès le tour suivant.
 *     `porteEvenement` reste vérifié côté appelant, pour le tour en cours.
 */
export async function emisesDe(
  tenantId: string,
  environnement: Environnement,
): Promise<FactureSuivie[]> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<Ligne>(
      // ── Le tri en SQL, et non un plafond arbitraire ──────────────────────
      //
      // Un `LIMIT 200` sur les plus récentes faisait sortir du champ, pour
      // toujours, une facture ancienne encore impayée : réglée un an plus tard,
      // son encaissement n'aurait jamais été déclaré. On écarte donc ici, en
      // base, celles dont le sort est déjà scellé — encaissée, refusée, rejetée
      // — et il ne reste que les factures réellement en attente.
      `SELECT ${COLONNES} FROM fe_factures
        WHERE tenant_id = $1 AND environnement = $2 AND sens = 'emise'
          AND document IS NOT NULL AND id_plateforme IS NOT NULL
          AND etat NOT IN ('fr:212', 'fr:210', 'fr:213', 'api:invalid', 'api:rejected', 'api:echec')
        ORDER BY cree_le LIMIT 200`,
      [tenantId, environnement],
    ),
  );
  return rows.map(versFacture);
}

/** Pose un événement LOCAL (identifiant négatif), en attendant sa confirmation. */
export async function poserEvenementLocal(
  tenantId: string,
  facture: FactureSuivie,
  code: string,
): Promise<void> {
  const frise = fusionnerEvenements(facture.evenements, [
    { id: -Math.max(1, facture.idPlateforme ?? 1), code, texte: null, le: new Date().toISOString() },
  ]);
  await withTenant(tenantId, (tx) =>
    tx.query(
      "UPDATE fe_factures SET evenements = $3::jsonb, etat = $4, maj_le = now() WHERE tenant_id = $1 AND id = $2",
      [tenantId, facture.id, JSON.stringify(frise), etatDeSynthese(frise)],
    ),
  );
}
