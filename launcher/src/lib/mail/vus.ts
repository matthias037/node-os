import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { callMethodOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { boitesRelevees, type Boite } from "@/lib/mail/depot";
import { filtresListe } from "@/lib/mail/messages";
import { cumul, filtresDepuis } from "@/lib/mail/nouveautes-calcul";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import type { AccesMail } from "@/lib/mail/visibilite";

/**
 * Les nouveaux messages d'une personne : combien, et dans quelle boîte.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI UN REPÈRE À NOUS, ET PAS L'ÉTAT « LU » DE FRAPPE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demandé par le propriétaire le 15/10/2026 : « un système de notifications
 * pour les nouveaux mails ». Le module n'a volontairement aucun état « lu »
 * (`lib/mail/messages.ts` le détaille) : `Communication.seen` reçoit les
 * chaînes « SEEN »/« UNSEEN » dans un champ `Check`, que `cint()` ramène
 * toutes deux à 0 — mesuré, `SUM(seen) = 0` sur 95 messages — et `_seen` est
 * remis à zéro à chaque sauvegarde du document.
 *
 * La pastille ne dit donc pas « non lus » mais **« nouveaux depuis votre
 * dernier passage »**, ce qui est vrai, et vérifiable. Le repère vit dans
 * `mail_vus` (migration 080), PAR PERSONNE et PAR BOÎTE : trois collègues sur
 * `contact@` ont chacun le leur, et personne ne fait disparaître la pastille
 * d'un autre.
 *
 * ── Première visite : zéro, jamais « 854 » ──────────────────────────────────
 *
 * Pas de repère = la boîte est découverte maintenant. On le pose à l'heure
 * courante et on annonce zéro. Sans cette règle, un salarié qui reçoit l'accès
 * à une boîte dépouillée depuis deux ans y lirait « 854 nouveaux » — le genre
 * de compteur que ce module avait refusé d'afficher.
 *
 * ── Ce qui N'EST PAS compté ─────────────────────────────────────────────────
 *
 * Les filtres viennent de la LISTE : réception seule, ni corbeille ni
 * indésirables, et seulement les boîtes que la personne a le droit de relever.
 * Une pastille qui annonce un message introuvable dans la liste est pire que
 * pas de pastille.
 */

export interface NouveautesBoite {
  boiteId: string;
  adresse: string;
  libelle: string;
  nouveaux: number;
}

export interface NouveautesMail {
  /** La somme, pour la tuile du logiciel. */
  total: number;
  /** Le détail, pour le rail des boîtes. */
  boites: NouveautesBoite[];
}

/**
 * Les repères de cette personne, en posant ceux qui manquent.
 *
 * Une seule aller-retour en base : la pose des manquants rend leur `vu_le`,
 * donc les deux cas se traitent ensemble.
 */
async function reperes(
  tenantId: string,
  userId: string,
  boiteIds: string[],
): Promise<Map<string, Date>> {
  if (boiteIds.length === 0) return new Map();

  return withTenant(tenantId, async (tx) => {
    // ⚠️  `ON CONFLICT DO NOTHING` puis relecture : c'est la pose des manquants
    //     qui décide de la première visite, et deux onglets ouverts en même
    //     temps ne doivent pas se marcher dessus.
    await tx.query(
      `INSERT INTO mail_vus (tenant_id, user_id, boite_id)
            SELECT $1, $2, b FROM unnest($3::uuid[]) AS b
       ON CONFLICT (user_id, boite_id) DO NOTHING`,
      [tenantId, userId, boiteIds],
    );
    const { rows } = await tx.query<{ boite_id: string; vu_le: Date }>(
      `SELECT boite_id, vu_le FROM mail_vus
         WHERE user_id = $1 AND boite_id = ANY($2::uuid[])`,
      [userId, boiteIds],
    );
    return new Map(rows.map((r) => [r.boite_id, r.vu_le]));
  });
}

/** Combien de messages sont entrés dans cette boîte depuis le repère. */
async function compterDepuis(
  tenantId: string,
  boite: Boite,
  vuLe: Date,
): Promise<number> {
  if (!boite.compteFrappe) return 0;

  // ⚠️  AUCUN `catch` ICI, et c'est une décision. Rendre zéro quand Frappe ne
  //     répond pas afficherait « rien de nouveau » — une AFFIRMATION — alors
  //     qu'on ne sait pas. L'erreur remonte, la route rend 503, et l'écran
  //     garde sa dernière valeur connue : « je ne sais pas » se dit en ne
  //     changeant rien. C'est la règle de la pastille des marchés publics.
  //
  //     Et cet appel ne touche pas l'hébergeur du client : `get_count` est une
  //     requête à la base de Frappe. Une boîte au mot de passe périmé se
  //     compte donc très bien — elle n'a simplement rien de nouveau.
  const target = await resolveTenantTarget(tenantId);
  const total = await callMethodOnTarget<number>(target, "frappe.client.get_count", {
    doctype: "Communication",
    filters: filtresDepuis(
      filtresListe({
        comptes: [boite.compteFrappe],
        vue: "reception",
        categorie: null,
        recherche: null,
        idsSuivis: null,
      }),
      vuLe,
    ),
  });
  return Number(total) || 0;
}

/** Les nouveaux messages de cette personne, boîte par boîte. */
export async function nouveautesDesBoites(
  tenantId: string,
  acces: AccesMail,
): Promise<NouveautesMail> {
  const boites = (await boitesRelevees(tenantId, acces)).filter((b) => b.compteFrappe);
  if (boites.length === 0) return { total: 0, boites: [] };

  const vus = await reperes(
    tenantId,
    acces.userId,
    boites.map((b) => b.id),
  );

  const detail = await Promise.all(
    boites.map(async (b) => {
      const vuLe = vus.get(b.id);
      // Pas de repère après la pose : une boîte disparue entre-temps. Zéro.
      const nouveaux = vuLe ? await compterDepuis(tenantId, b, vuLe) : 0;
      return { boiteId: b.id, adresse: b.adresse, libelle: b.libelle, nouveaux };
    }),
  );

  return { total: cumul(detail), boites: detail };
}

/**
 * « J'ai vu ces boîtes » — leurs repères avancent à maintenant.
 *
 * Appelé par l'écran `/mail` au moment où il AFFICHE la liste : la boîte
 * ouverte, ou toutes quand la vue « Toutes » est à l'écran. Compter n'est pas
 * lire — c'est pourquoi la route de la pastille, elle, ne touche à rien.
 *
 * ⚠️  La boîte doit être l'une des SIENNES. Sans ce contrôle, n'importe quel
 *     identifiant ferait avancer un repère : inoffensif pour la lecture, mais
 *     cela permettrait d'éteindre la pastille d'une boîte qu'on ne relève pas,
 *     et la RLS seule ne l'empêche pas (elle ne borne qu'à l'entreprise).
 */
export async function marquerVues(
  tenantId: string,
  acces: AccesMail,
  boiteIds: string[],
): Promise<number> {
  if (boiteIds.length === 0) return 0;

  // ⚠️  On n'avance que SES repères. La RLS ne borne qu'à l'entreprise : sans
  //     ce filtre, un identifiant pris ailleurs éteindrait la pastille d'une
  //     boîte qu'on ne relève pas. Inoffensif pour la lecture, mais c'est une
  //     écriture sur l'état de quelqu'un d'autre.
  const siennes = new Set((await boitesRelevees(tenantId, acces)).map((b) => b.id));
  const cibles = boiteIds.filter((id) => siennes.has(id));
  if (cibles.length === 0) return 0;

  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO mail_vus (tenant_id, user_id, boite_id, vu_le)
            SELECT $1, $2, b, now() FROM unnest($3::uuid[]) AS b
       ON CONFLICT (user_id, boite_id)
       DO UPDATE SET vu_le = now()
             WHERE mail_vus.tenant_id = EXCLUDED.tenant_id`,
      [tenantId, acces.userId, cibles],
    );
  });
  return cibles.length;
}
