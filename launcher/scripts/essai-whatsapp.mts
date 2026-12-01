/**
 * Essai de WHATSAPP (prévenir l'équipe) contre une VRAIE base, hors session.
 *
 * `npm test` éprouve la logique contre des doubles en mémoire : il ne voit ni
 * une faute de SQL, ni une contrainte trop large, ni le cloisonnement, ni ce
 * que le rôle d'exploitation peut réellement lire. Ici c'est le vrai code
 * (`lib/connecteurs/whatsapp`, `lib/connecteurs/passe`) qui écrit dans
 * PostgreSQL, sous les vrais rôles et la RLS forcée.
 *
 * Restent des doubles : Meta (`tests/donnees/faux-meta.ts`) et Frappe. Ce que
 * le vrai WhatsApp répond se constate sur un vrai téléphone (`ops/WHATSAPP.md`).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=whatsapp ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

import { MAX_CANAUX, type EvenementId } from "@/config/connecteurs";
import { canalOuvert, canauxDe, canauxEnService, creerCanal, modifierCanal, supprimerCanal } from "@/lib/connecteurs/depot";
import { essayerWhatsApp, executerPasse } from "@/lib/connecteurs/passe";
import type { Lire } from "@/lib/connecteurs/releve";
import { registreDe } from "@/lib/connecteurs/service";
import { declarerModele } from "@/lib/connecteurs/whatsapp/api";
import { afficherCode, texteDInvitation, tirerCode } from "@/lib/connecteurs/whatsapp/codes";
import {
  APERCU_EFFACE,
  INVITATIONS_MAX,
  accepterInvitation,
  annulerInvitation,
  creerInvitation,
  envoyesCeMois,
  examinerInvitation,
  invitationDe,
  invitationParCode,
  journaliser,
} from "@/lib/connecteurs/whatsapp/depot";
import { MOTIF_ARRET, traiterEtat, traiterMessage } from "@/lib/connecteurs/whatsapp/reception";
import { MODELE_PAR_DEFAUT, reglagesWhatsApp } from "@/lib/connecteurs/whatsapp/reglages";
import { empreinteDuCode, empreintesDuDestinataire } from "@/lib/connecteurs/whatsapp/sceau";
import { envoyeurWhatsApp, etatWhatsApp, receptionReelle } from "@/lib/connecteurs/whatsapp/service";
import { decryptSecret } from "@/lib/crypto/secret-box";
import { withTenant } from "@/lib/db/tenant";
import { RATE_LIMITS, consumeRateLimit, rateLimitExceeded } from "@/lib/rate-limit";
import { REGLAGES_META, fauxMeta } from "../tests/donnees/faux-meta";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });

const A = randomUUID();
const B = randomUUID();
const DIRIGEANTE = randomUUID();
const DIRIGEANT_B = randomUUID();
const MARQUE = `essai-whatsapp-${A.slice(0, 8)}`;
const SITE_A = `${MARQUE}-a.node-os.fr`;

Object.assign(process.env, REGLAGES_META);
// ⚠️  WhatsApp n'est ouvert qu'à A.
process.env.WHATSAPP_ESPACES = A;
delete process.env.WHATSAPP_PLAFOND_MENSUEL;
delete process.env.WHATSAPP_MODELE;

const MARC = "33612345678";
const LEA = "33799999999";
const EVENEMENTS: EvenementId[] = ["piste_creee", "affaire_gagnee"];

const meta = fauxMeta();
const reception = receptionReelle({ transport: meta.transport });
const recu = (de: string, texte: string) => ({ id: `wamid.recu.${randomUUID()}`, de: { tel: de }, texte });
const refuseParLaBase = (motif: string | RegExp) => (err: unknown) =>
  err instanceof Error && (typeof motif === "string" ? err.message.includes(motif) : motif.test(err.message));

const un = async <T = Record<string, unknown>,>(sql: string, params: unknown[] = []) => (await racine.query(sql, params)).rows[0] as T | undefined;
const nombre = async (sql: string, params: unknown[] = []) => Number((await racine.query(sql, params)).rows[0].n);
const canalWhatsApp = (tenantId = A) => un<Record<string, unknown>>(`SELECT * FROM connecteurs_canaux WHERE tenant_id = $1 AND genre = 'whatsapp' ORDER BY cree_le DESC LIMIT 1`, [tenantId]);

/** Le Dirigeant crée une invitation, comme le fait la route : le code part une fois, la base n'en garde que l'empreinte. */
async function inviter(tenantId: string, creePar: string, evenements: EvenementId[] = EVENEMENTS, libelle = "Marc — atelier") {
  const code = tirerCode();
  const creation = await creerInvitation(tenantId, { empreinte: empreinteDuCode(code), libelle, evenements, creePar });
  return { code, creation };
}

/** La personne s'inscrit : elle envoie le code depuis son téléphone. */
async function inscrire(tenantId: string, creePar: string, de: string, evenements: EvenementId[] = EVENEMENTS) {
  const { code, creation } = await inviter(tenantId, creePar, evenements);
  assert.ok(creation.ok);
  const issue = await traiterMessage(recu(de, texteDInvitation("Atelier Essai", code)), reception);
  return { code, issue, invitation: creation.invitation };
}

// ── Un Frappe en mémoire ────────────────────────────────────────────────────
type Ligne = Record<string, unknown>;
const tables: Record<string, Ligne[]> = { "CRM Lead": [{ name: "ANCIENNE", lead_name: "Piste d'avant", creation: "2026-10-06 09:00:00.000000" }] };
const lire: Lire = async <T,>(doctype: string, params: { fields: string[]; filters?: unknown; limit?: number; orderBy?: string; offset?: number }) => {
  const filtres = (params.filters ?? []) as unknown[][];
  let lignes = (tables[doctype] ?? []).filter((l) =>
    filtres.every(([champ, op, valeur]) => {
      const v = l[champ as string];
      if (op === "=") return v === valeur;
      if (op === ">=") return v !== null && v !== undefined && String(v) >= String(valeur);
      if (op === "in") return (valeur as unknown[]).includes(v);
      throw new Error(`opérateur non simulé : ${String(op)}`);
    }),
  );
  if (params.orderBy) {
    const criteres = params.orderBy.split(",").map((c) => c.trim().split(" "));
    lignes = [...lignes].sort((x, y) => {
      for (const [champ, sens] of criteres) {
        const ordre = String(x[champ]).localeCompare(String(y[champ])) * (sens === "desc" ? -1 : 1);
        if (ordre !== 0) return ordre;
      }
      return 0;
    });
  }
  const debut = params.offset ?? 0;
  return lignes.slice(debut, debut + (params.limit ?? 100)).map((l) => Object.fromEntries(params.fields.map((c) => [c, l[c]]))) as T[];
};
const passe = () =>
  executerPasse(
    { registre: registreDe(A), lire, poster: async () => ({ statut: 200, corps: "ok", attendreS: null }), lienDe: (site, chemin) => `https://${site}${chemin}`, whatsapp: envoyeurWhatsApp(A, { transport: meta.transport }) },
    new Date(),
  );

async function main(): Promise<void> {
  await racine.connect();
  await exploitation.connect();
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'starter', $4)`, [A, B, SITE_A, `${MARQUE}-b.node-os.fr`]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES ($1, $3, $5, 'Marie Durand', 'manager'), ($2, $4, $6, 'Autre Dirigeant', 'manager')`,
    [DIRIGEANTE, DIRIGEANT_B, A, B, `marie@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );

  // Le modèle de notification, déclaré puis approuvé par (le faux) Meta.
  const declaration = await declarerModele(reglagesWhatsApp()!, MODELE_PAR_DEFAUT, meta.transport);
  assert.equal(declaration.statut, 200, declaration.corps);
  meta.relire(MODELE_PAR_DEFAUT, "APPROVED");

  try {
    // ═══════════════════════════════ ce que la base admet ═══════════════════
    console.log("   — ce que la base admet");

    await verifier("le genre « whatsapp » est admis ; un genre que rien ne sait servir, toujours pas ; et un canal WhatsApp n'a pas de clé", async () => {
      const insertion = (genre: string, cle: string | null) =>
        racine.query(
          `INSERT INTO connecteurs_canaux (tenant_id, genre, libelle, adresse_chiffree, adresse_apercu, cle_chiffree) VALUES ($1, $2, 'x', 'a', 'b', $3) RETURNING id`,
          [B, genre, cle],
        );
      const { rows } = await insertion("whatsapp", null);
      await racine.query(`DELETE FROM connecteurs_canaux WHERE id = $1`, [rows[0].id]);
      await assert.rejects(insertion("telegram", null), refuseParLaBase("connecteurs_canaux_genre_check"));
      await assert.rejects(insertion("whatsapp", "une-cle"), refuseParLaBase("connecteurs_canaux_whatsapp_sans_cle"));
      // La règle ne vaut que pour WhatsApp : une automatisation garde sa clé de signature.
      const automatisation = await insertion("webhook", "une-cle");
      await racine.query(`DELETE FROM connecteurs_canaux WHERE id = $1`, [automatisation.rows[0].id]);
    });

    await verifier("⚠️  une invitation ne peut pas valoir plus d'une heure, ni ne suivre aucun événement — et deux ne partagent pas un code", async () => {
      const insertion = (empreinte: string, duree: string, evenements: string[]) =>
        racine.query(
          `INSERT INTO whatsapp_invitations (tenant_id, code_empreinte, libelle, evenements, expire_le) VALUES ($1, $2, 'x', $3, now() + $4::interval) RETURNING id`,
          [B, empreinte, evenements, duree],
        );
      await assert.rejects(insertion("e1", "61 minutes", ["piste_creee"]), refuseParLaBase("whatsapp_invitations_duree"));
      await assert.rejects(insertion("e1", "10 years", ["piste_creee"]), refuseParLaBase("whatsapp_invitations_duree"));
      await assert.rejects(insertion("e1", "-1 minute", ["piste_creee"]), refuseParLaBase("whatsapp_invitations_duree"));
      await assert.rejects(insertion("e1", "15 minutes", []), refuseParLaBase("whatsapp_invitations_evenements_check"));
      const { rows } = await insertion("e1", "15 minutes", ["piste_creee"]);
      await assert.rejects(insertion("e1", "15 minutes", ["piste_creee"]), refuseParLaBase("whatsapp_invitations_code_empreinte_key"));
      await racine.query(`DELETE FROM whatsapp_invitations WHERE id = $1`, [rows[0].id]);
    });

    await verifier("le journal n'admet ni un état « lu », ni une nature inconnue, ni deux fois le même message", async () => {
      const insertion = (wamid: string, nature: string, etat: string) =>
        racine.query(`INSERT INTO whatsapp_messages (tenant_id, wamid, nature, etat) VALUES ($1, $2, $3, $4)`, [B, wamid, nature, etat]);
      await assert.rejects(insertion("w1", "evenement", "lu"), refuseParLaBase("whatsapp_messages_etat_check"));
      await assert.rejects(insertion("w1", "publicite", "accepte"), refuseParLaBase("whatsapp_messages_nature_check"));
      await insertion("w1", "evenement", "accepte");
      await assert.rejects(insertion("w1", "evenement", "accepte"), refuseParLaBase("whatsapp_messages_wamid_key"));
      await racine.query(`DELETE FROM whatsapp_messages WHERE wamid = 'w1'`);
    });

    await verifier("⚠️  le frein de la réception : vingt signatures fausses, et l'adresse n'est plus écoutée — sans que LIRE la limite la consomme", async () => {
      const adresse = `essai-${A}`;
      const limite = RATE_LIMITS.whatsappSignature.limit;
      assert.equal(limite, 20);
      const compte = async () => Number((await un<{ n: string }>(`SELECT COALESCE(sum(hits), 0)::text AS n FROM rate_limits WHERE bucket = $1`, [`whatsappSignature:${adresse}`]))?.n);
      assert.equal(await rateLimitExceeded("whatsappSignature", adresse), false, "rien n'a encore été compté");
      for (let i = 1; i < limite; i++) await consumeRateLimit("whatsappSignature", adresse);
      assert.equal(await rateLimitExceeded("whatsappSignature", adresse), false, "dix-neuf : encore écoutée");
      await consumeRateLimit("whatsappSignature", adresse);
      assert.equal(await rateLimitExceeded("whatsappSignature", adresse), true, "vingt : plus écoutée");
      // Lire ne consomme rien : dix lectures plus tard, le compte est le même.
      for (let i = 0; i < 10; i++) await rateLimitExceeded("whatsappSignature", adresse);
      assert.equal(await compte(), limite);
      // Une autre adresse — celle de Meta, par exemple — n'est pas touchée.
      assert.equal(await rateLimitExceeded("whatsappSignature", `essai-${B}`), false);
      await racine.query(`DELETE FROM rate_limits WHERE bucket LIKE 'whatsappSignature:essai-%'`);
    });

    // ═══════════════════════════════ l'invitation ═══════════════════════════
    console.log("   — l'invitation, puis l'inscription depuis le téléphone");

    let premier = { code: "", id: "" };
    await verifier("le code n'est écrit nulle part : la base n'en garde que l'empreinte, et une échéance d'un quart d'heure", async () => {
      const { code, creation } = await inviter(A, DIRIGEANTE);
      assert.ok(creation.ok);
      premier = { code, id: creation.invitation.id };
      const l = await un<Record<string, unknown>>(`SELECT *, extract(epoch FROM expire_le - cree_le)::int AS duree FROM whatsapp_invitations WHERE id = $1`, [premier.id]);
      assert.equal(l?.code_empreinte, empreinteDuCode(code));
      assert.equal(l?.duree, 900);
      const tout = JSON.stringify(l);
      assert.equal(tout.includes(code) || tout.includes(afficherCode(code)), false, "ni le code, ni sa forme affichée");
      assert.deepEqual([(await invitationDe(A, premier.id))?.libelle, (await invitationDe(A, premier.id))?.accepteeLe], ["Marc — atelier", null]);
      // L'entreprise d'à côté ne la voit pas ; la recherche par code, elle, la retrouve — sans rien en dire d'autre.
      assert.equal(await invitationDe(B, premier.id), null);
      assert.deepEqual(await invitationParCode([empreinteDuCode(code)]), { id: premier.id, tenantId: A });
      assert.equal(await invitationParCode([empreinteDuCode("AAAABBBB")]), null);
      assert.equal(await invitationParCode([]), null);
    });

    await verifier("⚠️  la personne envoie le code : le canal naît — son numéro est chiffré, son empreinte n'est pas son numéro", async () => {
      const issue = await traiterMessage(recu(MARC, texteDInvitation("Atelier Essai", premier.code)), reception);
      assert.equal(issue, "inscrit");
      const c = await canalWhatsApp();
      assert.deepEqual([c?.genre, c?.libelle, c?.evenements, c?.actif, c?.adresse_apercu, c?.cle_chiffree, c?.cree_par], ["whatsapp", "Marc — atelier", EVENEMENTS, true, "numéro en …5678", null, DIRIGEANTE]);
      assert.equal(String(c?.adresse_chiffree).includes(MARC), false, "le numéro ne se lit pas dans la table");
      assert.equal(decryptSecret(String(c?.adresse_chiffree)), `{"tel":"${MARC}"}`);
      const d = (await racine.query(`SELECT empreinte, tenant_id FROM whatsapp_destinataires WHERE canal_id = $1`, [c?.id])).rows;
      assert.deepEqual(d, [{ empreinte: empreintesDuDestinataire({ tel: MARC })[0], tenant_id: A }]);
      assert.equal(d[0].empreinte.includes(MARC), false);
      // L'invitation a servi, et désigne le canal.
      const inv = await invitationDe(A, premier.id);
      assert.ok(inv?.accepteeLe);
      assert.equal(inv?.canalId, c?.id);
      // Notre réponse est partie — une réponse libre, au numéro que WhatsApp nous a donné — et elle est au journal.
      assert.deepEqual(meta.reponses().map((p) => p.tel), [MARC]);
      assert.match(meta.reponses()[0].texte ?? "", /^✅ C'est noté\. Vous recevrez ici les notifications NØDE OS de Atelier Essai : nouvelle piste, affaire gagnée\./);
      const j = (await racine.query(`SELECT canal_id, nature, etat, wamid FROM whatsapp_messages WHERE tenant_id = $1`, [A])).rows;
      assert.deepEqual(j, [{ canal_id: c?.id, nature: "reponse", etat: "accepte", wamid: meta.reponses()[0].wamid }]);
      assert.match(String(c?.dernier_detail), /s'est inscrite depuis son téléphone/);
    });

    await verifier("un code ne sert qu'une fois ; un code inconnu ne crée rien", async () => {
      assert.equal(await traiterMessage(recu(LEA, afficherCode(premier.code)), reception), "code_refuse");
      assert.equal(await traiterMessage(recu(LEA, "AAAA-BBBB"), reception), "code_refuse");
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE genre = 'whatsapp'`), 1);
      assert.equal(await invitationParCode([empreinteDuCode(premier.code)]), null, "une invitation servie ne désigne plus personne");
      // Même en s'adressant droit à la base, sans passer par la recherche du code.
      const lea = empreintesDuDestinataire({ tel: LEA });
      assert.deepEqual(await examinerInvitation(A, premier.id, lea), { ok: false, motif: "expiree" });
      assert.deepEqual(await accepterInvitation(A, premier.id, { tel: LEA }, lea, "x"), { ok: false, motif: "expiree" });
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE genre = 'whatsapp'`), 1);
      // Et l'annuler ne la retire pas : elle a fait naître un canal, elle en est la trace.
      assert.equal(await annulerInvitation(A, premier.id), false);
      assert.ok((await invitationDe(A, premier.id))?.accepteeLe);
    });

    await verifier("⚠️  un espace où la fonction est fermée : son invitation ne fait naître aucun canal", async () => {
      const { code, creation } = await inviter(B, DIRIGEANT_B);
      assert.ok(creation.ok);
      assert.equal(await traiterMessage(recu(LEA, afficherCode(code)), reception), "code_refuse");
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE tenant_id = $1`, [B]), 0);
      assert.equal((await invitationDe(B, creation.invitation.id))?.accepteeLe, null);
      assert.equal(await annulerInvitation(B, creation.invitation.id), true);
      assert.equal(await etatWhatsApp(B), null, "l'écran de B ne le propose pas");
    });

    await verifier("la même personne, invitée de nouveau : UN canal, mis à jour — pas deux messages par événement", async () => {
      const { issue } = await inscrire(A, DIRIGEANTE, MARC, ["paiement_recu"]);
      assert.equal(issue, "inscrit");
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE tenant_id = $1 AND genre = 'whatsapp'`, [A]), 1);
      assert.deepEqual((await canalWhatsApp())?.evenements, ["paiement_recu"]);
      assert.equal(await nombre(`SELECT count(*) AS n FROM whatsapp_destinataires WHERE tenant_id = $1`, [A]), 1);
      // Mis en pause par le Dirigeant, puis invité de nouveau : c'est la personne qui le remet en service.
      await modifierCanal(A, String((await canalWhatsApp())?.id), { actif: false });
      assert.equal((await canalWhatsApp())?.actif, false);
      assert.equal((await inscrire(A, DIRIGEANTE, MARC, ["piste_creee"])).issue, "inscrit");
      const remis = await canalWhatsApp();
      assert.deepEqual([remis?.actif, remis?.coupe_motif, remis?.evenements, remis?.adresse_apercu], [true, null, ["piste_creee"], "numéro en …5678"]);
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE tenant_id = $1 AND genre = 'whatsapp'`, [A]), 1);
      // La base elle-même refuse un second canal vers le même téléphone, dans la même entreprise.
      const { rows } = await racine.query(
        `INSERT INTO connecteurs_canaux (tenant_id, genre, libelle, adresse_chiffree, adresse_apercu) VALUES ($1, 'whatsapp', 'doublon', 'a', 'b') RETURNING id`,
        [A],
      );
      await assert.rejects(
        racine.query(`INSERT INTO whatsapp_destinataires (canal_id, tenant_id, empreinte) VALUES ($1, $2, $3)`, [rows[0].id, A, empreintesDuDestinataire({ tel: MARC })[0]]),
        refuseParLaBase("whatsapp_destinataires_un_par_entreprise"),
      );
      await racine.query(`DELETE FROM connecteurs_canaux WHERE id = $1`, [rows[0].id]);
      await modifierCanal(A, String((await canalWhatsApp())?.id), { evenements: EVENEMENTS });
    });

    await verifier("⚠️  un destinataire ne peut pas désigner le canal d'une AUTRE entreprise", async () => {
      const c = await canalWhatsApp();
      await assert.rejects(
        racine.query(`INSERT INTO whatsapp_destinataires (canal_id, tenant_id, empreinte) VALUES ($1, $2, 'empreinte-de-b')`, [c?.id, B]),
        refuseParLaBase("whatsapp_destinataires_canal_fk"),
      );
      await assert.rejects(
        racine.query(`INSERT INTO whatsapp_messages (tenant_id, canal_id, wamid, nature) VALUES ($1, $2, 'w-croise', 'evenement')`, [B, c?.id]),
        refuseParLaBase("whatsapp_messages_canal_fk"),
      );
    });

    // ═══════════════════════════════ le cloisonnement ═══════════════════════
    console.log("   — qui voit quoi");

    await verifier("l'entreprise d'à côté ne voit ni le canal, ni l'invitation, ni l'empreinte, ni le journal", async () => {
      assert.deepEqual(await canauxDe(B), []);
      const vus = await withTenant(B, async (tx) => {
        const comptes: Record<string, number> = {};
        for (const table of ["whatsapp_invitations", "whatsapp_destinataires", "whatsapp_messages"]) {
          comptes[table] = Number((await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table}`)).rows[0].n);
        }
        return comptes;
      });
      assert.deepEqual(vus, { whatsapp_invitations: 0, whatsapp_destinataires: 0, whatsapp_messages: 0 });
      // Et elle ne peut rien y écrire au nom de A.
      await assert.rejects(
        withTenant(B, (tx) => tx.query(`INSERT INTO whatsapp_messages (tenant_id, wamid, nature) VALUES ($1, 'w-intrus', 'evenement')`, [A])),
        refuseParLaBase("row-level security"),
      );
    });

    await verifier("⚠️  le rôle d'exploitation lit de quoi retrouver une entreprise — et rien d'autre, sans rien pouvoir écrire", async () => {
      const refus = refuseParLaBase("permission denied");
      // Ce qui lui est accordé.
      await exploitation.query(`SELECT id, tenant_id, code_empreinte, expire_le, acceptee_le FROM whatsapp_invitations`);
      await exploitation.query(`SELECT canal_id, tenant_id, empreinte FROM whatsapp_destinataires`);
      await exploitation.query(`SELECT id, tenant_id, wamid FROM whatsapp_messages`);
      // Ce qui ne l'est pas : le nom donné au canal, les événements, l'état de remise, la catégorie — et le numéro chiffré.
      for (const requete of [
        `SELECT * FROM whatsapp_invitations`,
        `SELECT libelle FROM whatsapp_invitations`,
        `SELECT evenements FROM whatsapp_invitations`,
        `SELECT detail FROM whatsapp_invitations`,
        `SELECT * FROM whatsapp_destinataires`,
        `SELECT * FROM whatsapp_messages`,
        `SELECT etat FROM whatsapp_messages`,
        `SELECT canal_id FROM whatsapp_messages`,
        `SELECT erreur FROM whatsapp_messages`,
        `SELECT adresse_chiffree FROM connecteurs_canaux`,
        `SELECT adresse_apercu FROM connecteurs_canaux`,
        `SELECT libelle FROM connecteurs_canaux`,
      ]) {
        await assert.rejects(exploitation.query(requete), refus, requete);
      }
      for (const requete of [
        `DELETE FROM whatsapp_invitations`,
        `DELETE FROM whatsapp_destinataires`,
        `DELETE FROM whatsapp_messages`,
        `UPDATE whatsapp_messages SET etat = 'remis'`,
        `UPDATE whatsapp_invitations SET acceptee_le = NULL`,
        `INSERT INTO whatsapp_destinataires (canal_id, tenant_id, empreinte) VALUES (gen_random_uuid(), gen_random_uuid(), 'x')`,
      ]) {
        await assert.rejects(exploitation.query(requete), refus, requete);
      }
    });

    // ═══════════════════════════════ l'envoi ════════════════════════════════
    console.log("   — l'envoi, le plafond du mois");

    const envoyer = envoyeurWhatsApp(A, { transport: meta.transport });
    const contexte = { espace: "Atelier Essai", lienDe: (chemin: string) => `https://${SITE_A}${chemin}` };
    const canalA = async () => (await canauxEnService(A)).find((c) => c.genre === "whatsapp")!;

    await verifier("un essai part par le modèle, au numéro du canal — et compte dans le mois ; l'accueil, lui, ne compte pas", async () => {
      assert.equal(await envoyesCeMois(A), 0, "une réponse libre n'est pas une notification");
      const verdict = await essayerWhatsApp(envoyer, await canalA(), contexte);
      assert.equal(verdict.succes, true, verdict.detail);
      const [parti] = meta.notifications();
      assert.deepEqual([parti.tel, parti.modele], [MARC, MODELE_PAR_DEFAUT]);
      assert.deepEqual(Object.keys(parti.valeurs).sort(), ["espace", "lien", "resume"]);
      assert.equal(parti.valeurs.espace, "Atelier Essai");
      assert.equal(await envoyesCeMois(A), 1);
      assert.deepEqual(await etatWhatsApp(A), { envoyes: 1, plafond: 300 });
      assert.equal((await un(`SELECT nature FROM whatsapp_messages WHERE wamid = $1`, [parti.wamid]))?.nature, "essai");
      // Inscrit une seconde fois (un rejeu) : ni erreur, ni message compté deux fois.
      await journaliser(A, { canalId: null, wamid: parti.wamid, nature: "evenement" });
      assert.equal(await envoyesCeMois(A), 1);
      assert.equal((await un(`SELECT nature FROM whatsapp_messages WHERE wamid = $1`, [parti.wamid]))?.nature, "essai");
    });

    await verifier("⚠️  le plafond du mois : au-delà, RIEN n'est demandé à Meta — et le refus n'accuse pas le téléphone", async () => {
      process.env.WHATSAPP_PLAFOND_MENSUEL = "2";
      const avant = meta.notifications().length;
      assert.equal((await essayerWhatsApp(envoyer, await canalA(), contexte)).succes, true);
      assert.equal(await envoyesCeMois(A), 2);
      const refus = await essayerWhatsApp(envoyer, await canalA(), contexte);
      assert.deepEqual([refus.succes, refus.origine, refus.definitif], [false, "limite", false]);
      assert.match(refus.detail, /^Le plafond de 2 messages WhatsApp par mois est atteint pour votre espace/);
      assert.equal(meta.notifications().length, avant + 1, "le troisième n'est jamais parti");
      assert.equal(await envoyesCeMois(A), 2);
    });

    await verifier("ne comptent ni les messages du mois dernier, ni ceux que WhatsApp a finalement refusés", async () => {
      await racine.query(
        `INSERT INTO whatsapp_messages (tenant_id, wamid, nature, envoye_le, etat) VALUES
           ($1, 'w-mois-dernier', 'evenement', date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris' - interval '1 second', 'remis'),
           ($1, 'w-refuse', 'evenement', now(), 'echec'),
           ($1, 'w-ce-mois', 'evenement', date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris', 'remis')`,
        [A],
      );
      assert.equal(await envoyesCeMois(A), 3, "seul le troisième s'ajoute : il est du mois, et il est parti");
      await racine.query(`DELETE FROM whatsapp_messages WHERE wamid IN ('w-mois-dernier', 'w-refuse', 'w-ce-mois')`);
      // Le plafond d'une entreprise n'est pas celui d'une autre.
      assert.equal(await envoyesCeMois(B), 0);
      delete process.env.WHATSAPP_PLAFOND_MENSUEL;
    });

    await verifier("la fonction refermée à l'espace : rien ne part, sans que le canal soit touché", async () => {
      const avant = meta.notifications().length;
      process.env.WHATSAPP_ESPACES = "";
      const refus = await essayerWhatsApp(envoyer, await canalA(), contexte);
      assert.deepEqual([refus.succes, refus.origine], [false, "limite"]);
      assert.equal(meta.notifications().length, avant);
      assert.equal(await etatWhatsApp(A), null);
      process.env.WHATSAPP_ESPACES = A;
      assert.equal((await canalWhatsApp())?.actif, true);
    });

    // ═══════════════════════════════ les états de remise ════════════════════
    console.log("   — les états de remise");

    await verifier("« remis » : la preuve s'écrit sur le canal, la catégorie facturée au journal — et un état ne recule pas", async () => {
      const dernier = meta.notifications().at(-1)!.wamid;
      const e = (etat: "envoye" | "remis" | "echec", codeErreur: number | null = null) => ({ wamid: dernier, etat, codeErreur, categorie: "utility", facturable: true });
      assert.equal(await traiterEtat(e("remis"), reception, new Date()), "note");
      assert.equal((await canalWhatsApp())?.dernier_detail, "Remis sur le téléphone.");
      assert.deepEqual(await un(`SELECT etat, categorie, facturable, erreur FROM whatsapp_messages WHERE wamid = $1`, [dernier]), { etat: "remis", categorie: "utility", facturable: true, erreur: null });
      // Le même état, livré deux fois par Meta : rien ne change, et rien n'est réécrit sur le canal.
      await racine.query(`UPDATE connecteurs_canaux SET dernier_detail = 'entre deux livraisons' WHERE tenant_id = $1 AND genre = 'whatsapp'`, [A]);
      assert.equal(await traiterEtat(e("remis"), reception, new Date()), "sans_effet");
      assert.equal((await canalWhatsApp())?.dernier_detail, "entre deux livraisons");
      assert.equal(await traiterEtat(e("envoye"), reception, new Date()), "sans_effet");
      assert.equal(await traiterEtat(e("echec", 131026), reception, new Date()), "sans_effet");
      assert.equal((await un(`SELECT etat FROM whatsapp_messages WHERE wamid = $1`, [dernier]))?.etat, "remis");
      assert.equal(await traiterEtat({ wamid: "wamid.inconnu", etat: "remis", codeErreur: null, categorie: null, facturable: null }, reception, new Date()), "inconnu");
    });

    await verifier("⚠️  la remise tardive d'un vieux message ne recouvre pas ce que dit le plus récent", async () => {
      const [ancien, , recent] = meta.notifications().map((p) => p.wamid);
      await traiterEtat({ wamid: recent, etat: "remis", codeErreur: null, categorie: null, facturable: null }, reception, new Date());
      await racine.query(`UPDATE connecteurs_canaux SET dernier_detail = 'ce que dit le plus récent' WHERE tenant_id = $1 AND genre = 'whatsapp'`, [A]);
      assert.equal(await traiterEtat({ wamid: ancien, etat: "remis", codeErreur: null, categorie: null, facturable: null }, reception, new Date()), "note");
      assert.equal((await canalWhatsApp())?.dernier_detail, "ce que dit le plus récent");
    });

    await verifier("un refus de CE téléphone est compté ; un refus de NOTRE compte est dit, sans être compté", async () => {
      process.env.WHATSAPP_PLAFOND_MENSUEL = "50";
      const refuse = async (code: number) => {
        assert.equal((await essayerWhatsApp(envoyer, await canalA(), contexte)).succes, true);
        await traiterEtat({ wamid: meta.notifications().at(-1)!.wamid, etat: "echec", codeErreur: code, categorie: null, facturable: null }, reception, new Date());
        return canalWhatsApp();
      };
      const apresTelephone = await refuse(131026);
      assert.equal(apresTelephone?.echecs_de_suite, 1);
      assert.match(String(apresTelephone?.dernier_detail), /n'est plus sur WhatsApp/);
      // Un message refusé l'est pour de bon : une « remise » qui arriverait ensuite ne le ressuscite pas.
      const refuse1 = meta.notifications().at(-1)!.wamid;
      assert.equal(await traiterEtat({ wamid: refuse1, etat: "remis", codeErreur: null, categorie: null, facturable: null }, reception, new Date()), "sans_effet");
      assert.equal((await un(`SELECT etat FROM whatsapp_messages WHERE wamid = $1`, [refuse1]))?.etat, "echec");
      const avantSignal = await canalWhatsApp();
      const apresNous = await refuse(131042);
      assert.equal(apresNous?.echecs_de_suite, 1, "inchangé");
      assert.match(String(apresNous?.dernier_detail), /suspendu de notre côté \(code 131042\)/);
      assert.equal(apresNous?.actif, true);
      // ⚠️  Signalé, pas réussi : la date du dernier envoi a avancé, PAS celle du dernier succès — c'est ce que l'écran lit pour dire « envoi suspendu ».
      assert.ok((apresNous?.dernier_envoi_le as Date) > (avantSignal?.dernier_envoi_le as Date), "le message signalé est daté");
      assert.equal((apresNous?.dernier_succes_le as Date).getTime(), (avantSignal?.dernier_succes_le as Date).getTime(), "et il ne passe pas pour un succès");
      assert.ok((apresNous?.dernier_succes_le as Date) < (apresNous?.dernier_envoi_le as Date));
      // Le journal garde NOTRE cause ; un message refusé ne compte plus dans le mois.
      assert.match(String((await un(`SELECT erreur FROM whatsapp_messages WHERE wamid = $1`, [meta.notifications().at(-1)!.wamid]))?.erreur), /paiement/);
      assert.equal(await envoyesCeMois(A), 2);
      // Un message enfin remis : le compteur d'échecs repart de zéro, et le succès est daté.
      assert.equal((await essayerWhatsApp(envoyer, await canalA(), contexte)).succes, true);
      await traiterEtat({ wamid: meta.notifications().at(-1)!.wamid, etat: "remis", codeErreur: null, categorie: null, facturable: null }, reception, new Date());
      const repare = await canalWhatsApp();
      assert.deepEqual([repare?.echecs_de_suite, repare?.dernier_detail], [0, "Remis sur le téléphone."]);
      assert.ok((repare?.dernier_succes_le as Date) >= (repare?.dernier_envoi_le as Date));
    });

    // ═══════════════════════════════ la passe ═══════════════════════════════
    console.log("   — une passe entière, comptes tenus en base");

    await verifier("une piste créée : UN message sur le téléphone, l'envoi noté, le journal tenu", async () => {
      assert.deepEqual(await passe(), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 }, "l'amorçage n'annonce rien de ce qui existe");
      tables["CRM Lead"].push({ name: "NOUVELLE", lead_name: "Jeanne Martin", organization: "Menuiserie Martin", email: "jeanne@exemple.fr", mobile_no: "0611223344", creation: "2026-10-06 14:01:00.000000" });
      const avant = meta.notifications().length;
      assert.deepEqual(await passe(), { reperes: 1, envoyes: 1, echecs: 0, coupes: 0, erreurs: 0 });
      const parti = meta.notifications().at(-1)!;
      assert.equal(meta.notifications().length, avant + 1);
      assert.deepEqual(parti.valeurs, { espace: "Atelier Essai", resume: "🆕 Nouvelle piste — Jeanne Martin · Menuiserie Martin", lien: `https://${SITE_A}/crm/pistes/NOUVELLE` });
      assert.equal(/jeanne@|0611223344/.test(JSON.stringify(parti)), false, "ni adresse e-mail ni téléphone de la piste");
      assert.deepEqual(await un(`SELECT etat, tentatives FROM connecteurs_envois WHERE tenant_id = $1`, [A]), { etat: "envoye", tentatives: 1 });
      assert.equal((await un(`SELECT nature FROM whatsapp_messages WHERE wamid = $1`, [parti.wamid]))?.nature, "evenement");
      assert.deepEqual(await passe(), { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 }, "et rien à la passe suivante");
    });

    await verifier("⚠️  Meta refuse notre jeton : UNE erreur de chez nous, l'envoi reste à faire, le canal n'a aucun échec de plus", async () => {
      const echecsAvant = Number((await canalWhatsApp())?.echecs_de_suite);
      tables["CRM Lead"].push({ name: "SUIVANTE", lead_name: "Paul Henry", creation: "2026-10-06 14:05:00.000000" });
      meta.refusera(190);
      assert.deepEqual(await passe(), { reperes: 1, envoyes: 0, echecs: 1, coupes: 0, erreurs: 1 });
      const c = await canalWhatsApp();
      assert.equal(c?.echecs_de_suite, echecsAvant);
      assert.match(String(c?.dernier_detail), /suspendu de notre côté \(code 190\)/);
      assert.deepEqual(
        (await racine.query(`SELECT e.etat, e.tentatives FROM connecteurs_envois e JOIN connecteurs_occurrences o ON o.id = e.occurrence_id WHERE o.document = 'SUIVANTE'`)).rows,
        [{ etat: "attente", tentatives: 1 }],
      );
    });

    // ═══════════════════════════════ les limites ════════════════════════════
    console.log("   — les limites de l'espace");

    await verifier(`pas plus de ${INVITATIONS_MAX} invitations en attente ; au complet (${MAX_CANAUX} canaux), plus aucune`, async () => {
      const posees: string[] = [];
      for (let i = 0; i < INVITATIONS_MAX; i++) {
        const { creation } = await inviter(A, DIRIGEANTE);
        assert.ok(creation.ok, `invitation ${i + 1}`);
        posees.push(creation.invitation.id);
      }
      assert.deepEqual((await inviter(A, DIRIGEANTE)).creation, { ok: false, motif: "trop" });
      for (const id of posees.slice(1)) assert.equal(await annulerInvitation(A, id), true);

      const autres: string[] = [];
      for (let i = 0; i < MAX_CANAUX - 1; i++) {
        const c = await creerCanal(A, { genre: "slack", libelle: `salon ${i}`, adresse: `https://hooks.slack.com/services/T/B/${i}`, apercu: "x", cle: null, evenements: ["piste_creee"], creePar: DIRIGEANTE, detail: "ok" });
        autres.push(c.id);
      }
      assert.deepEqual((await inviter(A, DIRIGEANTE)).creation, { ok: false, motif: "plein" });
      // L'invitation posée AVANT que l'espace soit plein : quelqu'un de nouveau est refusé, quelqu'un de déjà inscrit ne l'est pas.
      assert.deepEqual(await examinerInvitation(A, posees[0], empreintesDuDestinataire({ tel: LEA })), { ok: false, motif: "plein" });
      assert.deepEqual(await examinerInvitation(A, posees[0], empreintesDuDestinataire({ tel: MARC })), { ok: true, evenements: EVENEMENTS });
      // Même sans passer par l'examen : la base ne laisse pas naître un onzième canal.
      assert.deepEqual(await accepterInvitation(A, posees[0], { tel: LEA }, empreintesDuDestinataire({ tel: LEA }), "x"), { ok: false, motif: "plein" });
      assert.equal((await invitationDe(A, posees[0]))?.accepteeLe, null, "et l'invitation n'est pas brûlée");
      assert.equal(await traiterMessage(recu(LEA, afficherCode("ZZZZZZZZ")), reception), "code_refuse");
      for (const id of autres) await supprimerCanal(A, id);
      await annulerInvitation(A, posees[0]);
    });

    await verifier("une invitation annulée ou échue ne désigne plus personne ; les échues de la veille sont retirées au passage", async () => {
      const { code, creation } = await inviter(A, DIRIGEANTE);
      assert.ok(creation.ok);
      await racine.query(`UPDATE whatsapp_invitations SET cree_le = now() - interval '2 days', expire_le = now() - interval '2 days' + interval '15 minutes' WHERE id = $1`, [creation.invitation.id]);
      assert.equal(await invitationParCode([empreinteDuCode(code)]), null);
      assert.equal(await traiterMessage(recu(LEA, afficherCode(code)), reception), "code_refuse");
      // Droit à la base, sans passer par la recherche du code : elle ne vaut plus non plus.
      const lea = empreintesDuDestinataire({ tel: LEA });
      assert.deepEqual(await examinerInvitation(A, creation.invitation.id, lea), { ok: false, motif: "expiree" });
      assert.deepEqual(await accepterInvitation(A, creation.invitation.id, { tel: LEA }, lea, "x"), { ok: false, motif: "expiree" });
      const suivante = await inviter(A, DIRIGEANTE);
      assert.ok(suivante.creation.ok);
      assert.equal(await invitationDe(A, creation.invitation.id), null, "retirée à la création de la suivante");
      assert.equal(await annulerInvitation(A, suivante.creation.invitation.id), true);
      assert.equal(await invitationParCode([empreinteDuCode(suivante.code)]), null);
    });

    // ═══════════════════════════════ STOP ═══════════════════════════════════
    console.log("   — « STOP »");

    await verifier("⚠️  STOP : tous ses canaux coupés, dans les deux entreprises — son numéro et ses empreintes effacés, ce qui attendait abandonné", async () => {
      process.env.WHATSAPP_ESPACES = `${A},${B}`;
      assert.equal((await inscrire(B, DIRIGEANT_B, MARC)).issue, "inscrit");
      assert.equal((await inscrire(A, DIRIGEANTE, LEA)).issue, "inscrit");
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE genre = 'whatsapp' AND actif`), 3);
      const enAttente = await nombre(`SELECT count(*) AS n FROM connecteurs_envois e JOIN connecteurs_canaux c ON c.id = e.canal_id WHERE c.adresse_apercu = 'numéro en …5678' AND e.etat = 'attente'`);
      assert.equal(enAttente, 1, "l'envoi que la panne de jeton avait laissé");

      assert.equal(await traiterMessage(recu(MARC, "Stop"), reception), "arret");
      const coupes = (await racine.query(`SELECT tenant_id, actif, coupe_motif, adresse_chiffree, adresse_apercu, libelle FROM connecteurs_canaux WHERE genre = 'whatsapp' AND NOT actif`)).rows;
      assert.deepEqual(coupes.map((c) => c.tenant_id).sort(), [A, B].sort());
      for (const c of coupes) {
        assert.equal(c.coupe_motif, MOTIF_ARRET);
        assert.equal(c.adresse_apercu, APERCU_EFFACE);
        assert.equal(decryptSecret(c.adresse_chiffree), "{}", "il ne reste aucun numéro");
        assert.equal(c.libelle, "Marc — atelier", "le Dirigeant sait encore de qui il s'agissait");
      }
      assert.equal(await nombre(`SELECT count(*) AS n FROM whatsapp_destinataires WHERE empreinte = $1`, [empreintesDuDestinataire({ tel: MARC })[0]]), 0);
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_envois WHERE etat = 'attente'`), 0);
      // L'autre personne n'est pas touchée.
      assert.deepEqual((await canauxEnService(A)).map((c) => c.apercu), ["numéro en …9999"]);
      assert.match(meta.reponses().at(-1)!.texte ?? "", /vous ne recevrez plus de notifications NØDE OS/);
      // Un second STOP : plus rien à couper.
      assert.equal(await traiterMessage(recu(MARC, "STOP"), reception), "rien_a_arreter");
    });

    await verifier("⚠️  un canal coupé par STOP n'a plus personne à qui écrire — même si on le forçait", async () => {
      const coupe = await un<{ id: string }>(`SELECT id FROM connecteurs_canaux WHERE tenant_id = $1 AND genre = 'whatsapp' AND NOT actif`, [A]);
      const ouvert = await canalOuvert(A, coupe!.id);
      const avant = meta.notifications().length;
      const verdict = await essayerWhatsApp(envoyer, ouvert!, contexte);
      assert.deepEqual([verdict.succes, verdict.definitif, verdict.origine], [false, true, "destinataire"]);
      assert.equal(meta.notifications().length, avant, "rien n'est parti");
    });

    await verifier("après un STOP, une nouvelle invitation ramène la personne — sur un canal neuf", async () => {
      assert.equal((await inscrire(A, DIRIGEANTE, MARC)).issue, "inscrit");
      const lignes = (await racine.query(`SELECT actif, adresse_apercu FROM connecteurs_canaux WHERE tenant_id = $1 AND genre = 'whatsapp' ORDER BY cree_le`, [A])).rows;
      assert.deepEqual(lignes, [{ actif: false, adresse_apercu: APERCU_EFFACE }, { actif: true, adresse_apercu: "numéro en …9999" }, { actif: true, adresse_apercu: "numéro en …5678" }]);
    });

    await verifier("⚠️  le journal survit au canal : le supprimer ne remet pas le compteur du mois à zéro", async () => {
      const avant = await envoyesCeMois(A);
      assert.ok(avant >= 2);
      const lignesAvant = await nombre(`SELECT count(*) AS n FROM whatsapp_messages WHERE tenant_id = $1`, [A]);
      for (const c of await canauxDe(A)) await supprimerCanal(A, c.id);
      assert.equal(await envoyesCeMois(A), avant);
      assert.equal(await nombre(`SELECT count(*) AS n FROM whatsapp_messages WHERE tenant_id = $1`, [A]), lignesAvant);
      assert.equal(await nombre(`SELECT count(*) AS n FROM whatsapp_messages WHERE tenant_id = $1 AND canal_id IS NOT NULL`, [A]), 0);
      // Les empreintes, elles, partent avec le canal.
      assert.equal(await nombre(`SELECT count(*) AS n FROM whatsapp_destinataires WHERE tenant_id = $1`, [A]), 0);
    });

    // ═══════════════════════════════ purge, retour arrière ══════════════════
    console.log("   — la purge, et le retour arrière");

    await verifier("la purge retire la trace de plus de 90 jours et les invitations échues depuis plus d'un jour — les requêtes du script, telles quelles", async () => {
      const script = readFileSync(path.join(import.meta.dirname, "..", "..", "ops", "purger-donnees-perimees.sh"), "utf8");
      assert.match(script, /whatsapp_messages:envoye_le < now\(\) - interval '\$WHATSAPP_JOURS days'/);
      assert.match(script, /whatsapp_invitations:expire_le < now\(\) - interval '1 day'/);
      await racine.query(`INSERT INTO whatsapp_messages (tenant_id, wamid, nature, envoye_le) VALUES ($1, 'w-vieux', 'evenement', now() - interval '91 days'), ($1, 'w-recent', 'evenement', now() - interval '89 days')`, [B]);
      await racine.query(`INSERT INTO whatsapp_invitations (tenant_id, code_empreinte, libelle, evenements, cree_le, expire_le) VALUES ($1, 'e-vieille', 'x', '{piste_creee}', now() - interval '3 days', now() - interval '3 days' + interval '15 minutes')`, [B]);
      const purge = async (table: string, condition: string) =>
        Number((await racine.query(`WITH partis AS (DELETE FROM ${table} WHERE ${condition} RETURNING 1) SELECT count(*) AS n FROM partis`)).rows[0].n);
      assert.equal(await purge("whatsapp_messages", "envoye_le < now() - interval '90 days'"), 1);
      assert.equal(await purge("whatsapp_invitations", "expire_le < now() - interval '1 day'"), 1);
      assert.equal(await nombre(`SELECT count(*) AS n FROM whatsapp_messages WHERE wamid = 'w-recent'`), 1);
      await racine.query(`DELETE FROM whatsapp_messages WHERE wamid = 'w-recent'`);
    });

    await verifier("⚠️  le retour arrière ÉCHOUE tant qu'un canal WhatsApp existe ; une fois retirés, il rend la base d'avant", async () => {
      const descente = readFileSync(path.join(import.meta.dirname, "..", "migrations", "069_whatsapp.down.sql"), "utf8");
      const etat = async () => ({
        genres: String((await un<{ d: string }>(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'connecteurs_canaux_genre_check'`))?.d),
        tables: await nombre(`SELECT count(*) AS n FROM pg_tables WHERE tablename LIKE 'whatsapp_%'`),
        lien: await nombre(`SELECT count(*) AS n FROM pg_constraint WHERE conname IN ('connecteurs_canaux_id_tenant_key', 'connecteurs_canaux_whatsapp_sans_cle')`),
      });
      assert.equal(await nombre(`SELECT count(*) AS n FROM connecteurs_canaux WHERE genre = 'whatsapp'`), 1, "celui de B");

      await racine.query("BEGIN");
      try {
        await racine.query("SET LOCAL ROLE nodeos_owner");
        // Le rôle de migration ne VOIT aucun canal (cloisonnement forcé) : sa suppression ne retire rien, et la contrainte refuse.
        await assert.rejects(racine.query(descente), refuseParLaBase("connecteurs_canaux_genre_check"));
      } finally {
        await racine.query("ROLLBACK");
      }
      assert.deepEqual(await etat(), { genres: (await etat()).genres, tables: 3, lien: 2 }, "rien n'a bougé");
      assert.match((await etat()).genres, /whatsapp/);

      await racine.query("BEGIN");
      try {
        // Ce que dit la procédure : les retirer d'abord, sous le rôle d'amorçage.
        await racine.query(`DELETE FROM connecteurs_canaux WHERE genre = 'whatsapp'`);
        await racine.query("SET LOCAL ROLE nodeos_owner");
        await racine.query(descente);
        await racine.query("RESET ROLE");
        const apres = await etat();
        assert.equal(/whatsapp/.test(apres.genres), false);
        assert.match(apres.genres, /slack.*discord.*google_chat.*teams.*webhook/);
        assert.deepEqual([apres.tables, apres.lien], [0, 0]);
      } finally {
        await racine.query("ROLLBACK");
      }
      // L'essai se termine sur la base telle qu'elle était.
      assert.equal((await etat()).tables, 3);
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM connecteurs_canaux WHERE tenant_id = ANY($1::uuid[])) AS canaux,
              (SELECT count(*)::int FROM whatsapp_invitations WHERE tenant_id = ANY($1::uuid[])) AS invitations,
              (SELECT count(*)::int FROM whatsapp_destinataires WHERE tenant_id = ANY($1::uuid[])) AS destinataires,
              (SELECT count(*)::int FROM whatsapp_messages WHERE tenant_id = ANY($1::uuid[])) AS messages`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    assert.deepEqual(rows[0], { canaux: 0, invitations: 0, destinataires: 0, messages: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses canaux, ses invitations, ses empreintes et son journal");
    reussies += 1;
  }
}

main().then(
  () => {
    console.log(`\n${reussies} vérifications réussies contre PostgreSQL.`);
    process.exit(0);
  },
  (err) => {
    console.error(`\n✘ ÉCHEC après ${reussies} vérification(s) réussie(s) :`);
    console.error(err);
    process.exit(1);
  },
);
