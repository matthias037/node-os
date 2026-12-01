import "server-only";

import { EVENEMENTS, MAX_CANAUX, type EvenementId } from "@/config/connecteurs";
import { abandonnerLAttente, canalDansTx, insererCanal, type Canal } from "@/lib/connecteurs/depot";
import { DUREE_INVITATION_S } from "@/lib/connecteurs/whatsapp/codes";
import { adresseDe, apercuDe, destinataireDe, type Destinataire } from "@/lib/connecteurs/whatsapp/identite";
import type { EtatDeRemise } from "@/lib/connecteurs/whatsapp/notification";
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret-box";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";

/**
 * Les invitations, les destinataires et le journal de WhatsApp, en base.
 *
 * ── Deux façons d'entrer, et une seule qui écrit ────────────────────────────
 *
 * Presque tout passe par `withTenant` : la base refuse elle-même de rendre ou
 * de toucher ce qui est à une autre entreprise.
 *
 * Trois LECTURES passent en travers (`withAdminRead`), parce qu'un message qui
 * arrive de WhatsApp ne dit pas à quelle entreprise il s'adresse :
 *
 *   • `invitationParCode`     — à qui est ce code ?
 *   • `canauxDuDestinataire`  — chez qui cette personne est-elle inscrite ?
 *   • `messageParWamid`       — de quelle entreprise est ce message ?
 *
 * Chacune ne rend qu'un identifiant d'entreprise et un identifiant de ligne. Ce
 * rôle n'a droit, sur ces tables, qu'aux colonnes qui servent à cela (migration
 * 069), et il ne sait pas écrire : tout ce qui s'ensuit se fait dans
 * l'entreprise trouvée.
 */

const CONNUS = new Set<string>(EVENEMENTS.map((e) => e.id));
const connus = (evenements: readonly string[]): EvenementId[] => evenements.filter((e): e is EvenementId => CONNUS.has(e));

// ─────────────────────────────────────────────────────────────────────────────
// Les invitations
// ─────────────────────────────────────────────────────────────────────────────

/** Une invitation, telle que l'écran la suit. Le code n'y est pas : il n'est écrit nulle part. */
export interface Invitation {
  id: string;
  libelle: string;
  evenements: EvenementId[];
  expireLe: string;
  accepteeLe: string | null;
  canalId: string | null;
  /** Pourquoi une tentative n'a pas abouti, quand il y en a eu une. */
  detail: string | null;
}

interface LigneInvitation {
  id: string;
  libelle: string;
  evenements: string[];
  expire_le: Date;
  acceptee_le: Date | null;
  canal_id: string | null;
  detail: string | null;
}

const COLONNES_INVITATION = "id, libelle, evenements, expire_le, acceptee_le, canal_id, detail";

const enInvitation = (l: LigneInvitation): Invitation => ({
  id: l.id,
  libelle: l.libelle,
  evenements: connus(l.evenements),
  expireLe: l.expire_le.toISOString(),
  accepteeLe: l.acceptee_le?.toISOString() ?? null,
  canalId: l.canal_id,
  detail: l.detail,
});

/** Invitations en attente qu'une entreprise peut avoir à la fois : de quoi inviter une équipe, pas de quoi essayer des codes. */
export const INVITATIONS_MAX = 5;

export type CreationDInvitation =
  | { ok: true; invitation: Invitation }
  /** `plein` : l'espace a déjà tous ses canaux. `trop` : trop d'invitations attendent déjà. */
  | { ok: false; motif: "plein" | "trop" };

export async function creerInvitation(
  tenantId: string,
  i: { empreinte: string; libelle: string; evenements: readonly EvenementId[]; creePar: string },
): Promise<CreationDInvitation> {
  return withTenant(tenantId, async (tx) => {
    // Le ménage se fait ici, au passage : une invitation n'a plus rien à dire un
    // jour après son échéance, qu'elle ait servi ou non.
    await tx.query(`DELETE FROM whatsapp_invitations WHERE expire_le < now() - interval '1 day'`);

    const { rows: compte } = await tx.query<{ canaux: string; attente: string }>(
      `SELECT (SELECT count(*) FROM connecteurs_canaux)::text AS canaux,
              (SELECT count(*) FROM whatsapp_invitations WHERE acceptee_le IS NULL AND expire_le > now())::text AS attente`,
    );
    if (Number(compte[0]?.canaux ?? 0) >= MAX_CANAUX) return { ok: false, motif: "plein" };
    if (Number(compte[0]?.attente ?? 0) >= INVITATIONS_MAX) return { ok: false, motif: "trop" };

    const { rows } = await tx.query<LigneInvitation>(
      `INSERT INTO whatsapp_invitations (tenant_id, code_empreinte, libelle, evenements, cree_par, expire_le)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(secs => $6))
       RETURNING ${COLONNES_INVITATION}`,
      [tenantId, i.empreinte, i.libelle, [...i.evenements], i.creePar, DUREE_INVITATION_S],
    );
    return { ok: true, invitation: enInvitation(rows[0]) };
  });
}

export async function invitationDe(tenantId: string, id: string): Promise<Invitation | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneInvitation>(`SELECT ${COLONNES_INVITATION} FROM whatsapp_invitations WHERE id = $1`, [id]);
    return rows[0] ? enInvitation(rows[0]) : null;
  });
}

/** Retire une invitation qui n'a pas servi : son code ne vaut plus rien. */
export async function annulerInvitation(tenantId: string, id: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(`DELETE FROM whatsapp_invitations WHERE id = $1 AND acceptee_le IS NULL`, [id]);
    return rowCount > 0;
  });
}

/**
 * À qui est ce code ? — en travers des entreprises.
 *
 * Seulement une invitation qui VAUT encore : ni servie, ni échue. Un code
 * périmé ne désigne plus personne.
 */
export async function invitationParCode(empreintes: readonly string[]): Promise<{ id: string; tenantId: string } | null> {
  if (empreintes.length === 0) return null;
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ id: string; tenant_id: string }>(
      `SELECT id, tenant_id FROM whatsapp_invitations
        WHERE code_empreinte = ANY($1::text[]) AND acceptee_le IS NULL AND expire_le > now()
        LIMIT 1`,
      [[...empreintes]],
    ),
  );
  return rows[0] ? { id: rows[0].id, tenantId: rows[0].tenant_id } : null;
}

/** Écrit sur l'invitation pourquoi une tentative n'a pas abouti : c'est ce que l'écran du Dirigeant montrera. */
export async function noterRefusDInvitation(tenantId: string, id: string, detail: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(`UPDATE whatsapp_invitations SET detail = $2 WHERE id = $1 AND acceptee_le IS NULL`, [id, detail.slice(0, 300)]);
  });
}

export type Examen =
  | { ok: true; evenements: EvenementId[] }
  | { ok: false; motif: "expiree" | "plein" };

/**
 * Ce qu'il faut savoir AVANT de répondre à la personne : l'invitation vaut-elle
 * encore, et reste-t-il une place ?
 *
 * Une personne déjà inscrite dans cette entreprise ne prend pas de place : son
 * canal sera mis à jour, pas doublé.
 */
export async function examinerInvitation(tenantId: string, id: string, empreintes: readonly string[]): Promise<Examen> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ evenements: string[] }>(
      `SELECT evenements FROM whatsapp_invitations WHERE id = $1 AND acceptee_le IS NULL AND expire_le > now()`,
      [id],
    );
    if (!rows[0]) return { ok: false, motif: "expiree" };

    const { rows: places } = await tx.query<{ canaux: string; deja: boolean }>(
      `SELECT (SELECT count(*) FROM connecteurs_canaux)::text AS canaux,
              EXISTS (SELECT 1 FROM whatsapp_destinataires WHERE empreinte = ANY($1::text[])) AS deja`,
      [[...empreintes]],
    );
    if (!places[0]?.deja && Number(places[0]?.canaux ?? 0) >= MAX_CANAUX) return { ok: false, motif: "plein" };
    return { ok: true, evenements: connus(rows[0].evenements) };
  });
}

export type Acceptation = { ok: true; canal: Canal } | { ok: false; motif: "expiree" | "plein" };

/**
 * L'invitation a servi : le canal naît — ou, si la personne en avait déjà un
 * dans cette entreprise, il est remis en service avec les nouveaux réglages.
 *
 * ── Tout, ou rien ───────────────────────────────────────────────────────────
 *
 * L'invitation marquée, le canal inscrit, les empreintes posées : une seule
 * transaction. Une invitation « acceptée » sans canal ne se rattraperait pas —
 * son code ne vaut qu'une fois.
 *
 * ⚠️  L'invitation est VERROUILLÉE dès la première lecture (`FOR UPDATE`) : deux
 *     messages portant le même code, arrivés ensemble, ne créent pas deux canaux.
 *
 * @param detail Ce que portera le canal comme « dernier envoi » : notre réponse
 *               à la personne, qui est aussi son premier message reçu.
 */
export async function accepterInvitation(
  tenantId: string,
  id: string,
  destinataire: Destinataire,
  empreintes: readonly string[],
  detail: string,
): Promise<Acceptation> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ libelle: string; evenements: string[]; cree_par: string | null }>(
      `SELECT libelle, evenements, cree_par FROM whatsapp_invitations
        WHERE id = $1 AND acceptee_le IS NULL AND expire_le > now()
        FOR UPDATE`,
      [id],
    );
    const invitation = rows[0];
    if (!invitation) return { ok: false, motif: "expiree" };
    const evenements = connus(invitation.evenements);

    const { rows: deja } = await tx.query<{ canal_id: string; adresse_chiffree: string }>(
      `SELECT d.canal_id, c.adresse_chiffree
         FROM whatsapp_destinataires d
         JOIN connecteurs_canaux c ON c.id = d.canal_id
        WHERE d.empreinte = ANY($1::text[]) AND c.genre = 'whatsapp'
        ORDER BY d.cree_le
        LIMIT 1`,
      [[...empreintes]],
    );

    let canal: Canal | null;
    if (deja[0]) {
      // La personne nous écrit peut-être aujourd'hui sous son seul identifiant
      // WhatsApp, alors que nous avions son numéro : on garde ce qu'on savait.
      let connu: Destinataire | null = null;
      try {
        connu = destinataireDe(decryptSecret(deja[0].adresse_chiffree));
      } catch {
        // Adresse illisible (clé de chiffrement changée) : ce qui arrive la remplace.
      }
      const complet: Destinataire = { ...(connu ?? {}), ...destinataire };
      await tx.query(
        `UPDATE connecteurs_canaux
            SET libelle = $2, evenements = $3, adresse_chiffree = $4, adresse_apercu = $5,
                actif = true, coupe_motif = NULL, echecs_de_suite = 0,
                dernier_envoi_le = now(), dernier_succes_le = now(), dernier_detail = $6, maj_le = now()
          WHERE id = $1`,
        [deja[0].canal_id, invitation.libelle, evenements, encryptSecret(adresseDe(complet)), apercuDe(complet), detail.slice(0, 300)],
      );
      canal = await canalDansTx(tx, deja[0].canal_id);
    } else {
      const { rows: compte } = await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM connecteurs_canaux`);
      if (Number(compte[0]?.n ?? 0) >= MAX_CANAUX) return { ok: false, motif: "plein" };
      canal = await insererCanal(tx, tenantId, {
        genre: "whatsapp",
        libelle: invitation.libelle,
        adresse: adresseDe(destinataire),
        apercu: apercuDe(destinataire),
        cle: null,
        evenements,
        creePar: invitation.cree_par,
        detail,
      });
    }
    if (!canal) return { ok: false, motif: "expiree" };

    await tx.query(
      `INSERT INTO whatsapp_destinataires (canal_id, tenant_id, empreinte)
       SELECT $1, $2, e FROM unnest($3::text[]) AS e
       ON CONFLICT DO NOTHING`,
      [canal.id, tenantId, [...empreintes]],
    );
    await tx.query(`UPDATE whatsapp_invitations SET acceptee_le = now(), canal_id = $2, detail = NULL WHERE id = $1`, [id, canal.id]);
    return { ok: true, canal };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// « STOP »
// ─────────────────────────────────────────────────────────────────────────────

/** Chez qui cette personne est-elle inscrite ? — en travers des entreprises. */
export async function canauxDuDestinataire(empreintes: readonly string[]): Promise<Array<{ tenantId: string; canalId: string }>> {
  if (empreintes.length === 0) return [];
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string; canal_id: string }>(
      `SELECT DISTINCT tenant_id, canal_id FROM whatsapp_destinataires WHERE empreinte = ANY($1::text[])`,
      [[...empreintes]],
    ),
  );
  return rows.map((r) => ({ tenantId: r.tenant_id, canalId: r.canal_id }));
}

/** Ce que l'écran montre d'un canal dont le destinataire a été effacé. */
export const APERCU_EFFACE = "numéro effacé";

/**
 * Coupe un canal WhatsApp d'office, OUBLIE son destinataire, et abandonne ce
 * qui l'attendait.
 *
 * ── Le numéro ne survit pas au « STOP » ─────────────────────────────────────
 *
 * ⚠️  La personne a retiré son accord : nous n'avons plus aucune raison de
 *     garder son numéro. Il est effacé ici — remplacé par une valeur vide — et
 *     ses empreintes avec lui. Il reste du canal son nom et son motif, pour que
 *     le Dirigeant comprenne pourquoi plus rien ne part ; à lui de le supprimer.
 *
 *     Conséquence voulue : un canal coupé d'office ne PEUT PAS être rallumé,
 *     même par erreur — il n'a plus personne à qui écrire. La personne revient
 *     par une nouvelle invitation, qui crée un nouveau canal.
 *
 * ⚠️  Le motif est écrit MÊME si le canal était déjà coupé par le Dirigeant :
 *     sans cela, un canal mis en pause la veille d'un « STOP » garderait son
 *     numéro, et pourrait être rallumé le lendemain contre la volonté de la
 *     personne.
 *
 * @returns Vrai si le canal existe et est bien un canal WhatsApp.
 */
export async function couperCanalWhatsApp(tenantId: string, canalId: string, motif: string): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const { rowCount } = await tx.query(
      `UPDATE connecteurs_canaux
          SET actif = false, coupe_motif = $2, adresse_chiffree = $3, adresse_apercu = $4, maj_le = now()
        WHERE id = $1 AND genre = 'whatsapp'`,
      [canalId, motif.slice(0, 300), encryptSecret(adresseDe({})), APERCU_EFFACE],
    );
    if (rowCount === 0) return false;
    await tx.query(`DELETE FROM whatsapp_destinataires WHERE canal_id = $1`, [canalId]);
    await abandonnerLAttente(tx, canalId, motif);
    return true;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Le journal
// ─────────────────────────────────────────────────────────────────────────────

export type Nature = "evenement" | "essai" | "reponse";

/** Inscrit un message parti. Un identifiant déjà connu n'est pas inscrit deux fois. */
export async function journaliser(tenantId: string, m: { canalId: string | null; wamid: string; nature: Nature }): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO whatsapp_messages (tenant_id, canal_id, wamid, nature) VALUES ($1, $2, $3, $4)
       ON CONFLICT (wamid) DO NOTHING`,
      [tenantId, m.canalId, m.wamid.slice(0, 200), m.nature],
    );
  });
}

/**
 * Les messages de notification partis ce mois-ci — ce que le plafond compare.
 *
 * Le mois est celui du calendrier, à l'heure de Paris. Un message que WhatsApp
 * a finalement refusé n'est pas compté : Meta ne facture que ce qui est remis.
 */
export async function envoyesCeMois(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM whatsapp_messages
        WHERE nature <> 'reponse' AND etat <> 'echec'
          AND envoye_le >= date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris'`,
    );
    return Number(rows[0]?.n ?? 0);
  });
}

/** De quelle entreprise est ce message ? — en travers des entreprises. */
export async function messageParWamid(wamid: string): Promise<{ id: string; tenantId: string } | null> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ id: string; tenant_id: string }>(`SELECT id::text, tenant_id FROM whatsapp_messages WHERE wamid = $1`, [wamid]),
  );
  return rows[0] ? { id: rows[0].id, tenantId: rows[0].tenant_id } : null;
}

export interface EtatNote {
  canalId: string | null;
  /** Ce message est-il le plus récent de son canal ? Seul celui-là change ce que l'écran dit du canal. */
  dernier: boolean;
}

/**
 * Note l'état de remise d'un message.
 *
 * ── Un état n'avance que dans un sens ───────────────────────────────────────
 *
 * WhatsApp peut annoncer « remis » avant « envoyé », ou deux fois la même
 * chose : accepté → envoyé → remis, et jamais en arrière. Un message refusé
 * l'est pour de bon ; un message déjà remis ne devient pas « refusé ».
 *
 * @returns `null` si rien n'a changé — un doublon, un état en retard.
 */
export async function noterEtat(
  tenantId: string,
  id: string,
  e: { etat: EtatDeRemise; erreur: string | null; categorie: string | null; facturable: boolean | null },
): Promise<EtatNote | null> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ canal_id: string | null; dernier: boolean }>(
      `UPDATE whatsapp_messages m
          SET etat = $2::text, etat_le = now(), erreur = $3,
              categorie = COALESCE($4, categorie), facturable = COALESCE($5, facturable)
        WHERE m.id = $1::bigint
          AND CASE WHEN $2::text = 'echec' THEN m.etat IN ('accepte', 'envoye')
                   ELSE m.etat <> 'echec'
                    AND (CASE m.etat WHEN 'accepte' THEN 0 WHEN 'envoye' THEN 1 ELSE 2 END)
                      < (CASE $2::text WHEN 'envoye' THEN 1 ELSE 2 END)
              END
        RETURNING m.canal_id,
                  NOT EXISTS (SELECT 1 FROM whatsapp_messages x WHERE x.canal_id = m.canal_id AND x.id > m.id) AS dernier`,
      [id, e.etat, e.erreur?.slice(0, 300) ?? null, e.categorie, e.facturable],
    );
    return rows[0] ? { canalId: rows[0].canal_id, dernier: rows[0].dernier } : null;
  });
}

/**
 * Le message est arrivé sur le téléphone : c'est LA preuve que le canal
 * fonctionne, et l'écran le dit.
 *
 * La date du dernier envoi ne bouge pas — c'est toujours le même message, dont
 * on apprend qu'il est arrivé.
 */
export async function noterRemise(tenantId: string, canalId: string, detail: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.query(
      `UPDATE connecteurs_canaux SET dernier_detail = $2, dernier_succes_le = now(), echecs_de_suite = 0 WHERE id = $1`,
      [canalId, detail.slice(0, 300)],
    );
  });
}
