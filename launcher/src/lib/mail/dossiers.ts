import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { callMethodOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget, type FrappeTarget } from "@/lib/tenancy/frappe-target";
import { boitesRelevees, type Boite } from "@/lib/mail/depot";
import { assurerEcritureMessages } from "@/lib/mail/droit-ecriture";
import {
  dossiersPoses,
  etiquetteDepuisId,
  nomDeDossier,
  trierDossiers,
} from "@/lib/mail/dossiers-regles";
import type { AccesMail } from "@/lib/mail/visibilite";

/**
 * Les dossiers de la messagerie (18/10/2026) — voir la migration 088.
 *
 * ── Le cloisonnement, en une règle ──────────────────────────────────────────
 *
 * On ne voit, ne crée, ne renomme et ne range que dans les dossiers des boîtes
 * qu'on LIT (`boitesRelevees`). Un message n'entre que dans un dossier de SA
 * boîte : le filtre `email_account = boîte du dossier` est posé à la lecture
 * des messages, avant toute écriture — un identifiant d'une autre boîte est
 * ignoré, jamais rangé.
 *
 * ── Ce que « ranger » écrit ─────────────────────────────────────────────────
 *
 * L'étiquette du dossier, posée chez Frappe par le compte de service — comme
 * les onglets (`lib/mail/tri.ts`). Les autres étiquettes de dossier du message
 * sont retirées d'abord : un message n'est que dans UN dossier. La réception
 * exclut tout message qui en porte une (`filtresListe`).
 *
 * ⚠️  Ces dossiers n'existent que dans NØDE OS : ni Gmail ni Outlook ne les
 *     voient, comme notre corbeille. L'écran le dit.
 */

export interface DossierMail {
  id: string;
  nom: string;
  etiquette: string;
  boiteId: string;
  /** Le libellé de la boîte, pour le rail quand il y en a plusieurs. */
  boiteLibelle: string;
  /** `Email Account` chez Frappe : la seule boîte dont les messages y entrent. */
  compteFrappe: string | null;
}

interface LigneDossier {
  id: string;
  nom: string;
  etiquette: string;
  boite_id: string;
}

function avecBoite(l: LigneDossier, boites: ReadonlyMap<string, Boite>): DossierMail | null {
  const b = boites.get(l.boite_id);
  if (!b) return null;
  return {
    id: l.id,
    nom: l.nom,
    etiquette: l.etiquette,
    boiteId: b.id,
    boiteLibelle: b.libelle,
    compteFrappe: b.compteFrappe,
  };
}

/** Les dossiers des boîtes que la personne lit, triés par nom. */
export async function dossiersVisibles(tenantId: string, acces: AccesMail): Promise<DossierMail[]> {
  const boites = await boitesRelevees(tenantId, acces);
  if (boites.length === 0) return [];
  const parId = new Map(boites.map((b) => [b.id, b]));
  const lignes = await withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<LigneDossier>(
      `SELECT id, nom, etiquette, boite_id FROM mail_dossiers
        WHERE tenant_id = app_current_tenant() AND boite_id = ANY($1::uuid[])`,
      [boites.map((b) => b.id)],
    );
    return rows;
  });
  return trierDossiers(lignes.map((l) => avecBoite(l, parId)).filter((d): d is DossierMail => d !== null));
}

/** Un dossier, s'il est dans une boîte que la personne lit. */
export async function dossierVisible(tenantId: string, acces: AccesMail, id: string): Promise<DossierMail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await dossiersVisibles(tenantId, acces)).find((d) => d.id === id) ?? null;
}

export type Refus = { erreur: string; statut: number };

export async function creerDossier(
  tenantId: string,
  acces: AccesMail,
  boiteId: string,
  saisie: unknown,
): Promise<DossierMail | Refus> {
  const n = nomDeDossier(saisie);
  if ("erreur" in n) return { erreur: n.erreur, statut: 400 };
  const boites = await boitesRelevees(tenantId, acces);
  const boite = boites.find((b) => b.id === boiteId);
  if (!boite) return { erreur: "Cette boîte n'est pas l'une des vôtres.", statut: 404 };

  const id = crypto.randomUUID();
  try {
    await withTenant(tenantId, (tx) =>
      tx.query(
        `INSERT INTO mail_dossiers (id, tenant_id, boite_id, nom, etiquette, cree_par)
         VALUES ($1, app_current_tenant(), $2, $3, $4, $5)`,
        [id, boite.id, n.nom, etiquetteDepuisId(id), acces.userId],
      ),
    );
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      return { erreur: `Un dossier « ${n.nom} » existe déjà dans cette boîte.`, statut: 409 };
    }
    throw e;
  }
  return { id, nom: n.nom, etiquette: etiquetteDepuisId(id), boiteId: boite.id, boiteLibelle: boite.libelle, compteFrappe: boite.compteFrappe };
}

export async function renommerDossier(
  tenantId: string,
  acces: AccesMail,
  id: string,
  saisie: unknown,
): Promise<DossierMail | Refus> {
  const n = nomDeDossier(saisie);
  if ("erreur" in n) return { erreur: n.erreur, statut: 400 };
  const dossier = await dossierVisible(tenantId, acces, id);
  if (!dossier) return { erreur: "Dossier introuvable.", statut: 404 };
  try {
    await withTenant(tenantId, (tx) =>
      tx.query(`UPDATE mail_dossiers SET nom = $2 WHERE tenant_id = app_current_tenant() AND id = $1`, [id, n.nom]),
    );
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      return { erreur: `Un dossier « ${n.nom} » existe déjà dans cette boîte.`, statut: 409 };
    }
    throw e;
  }
  return { ...dossier, nom: n.nom };
}

interface LigneMessage {
  name: string;
  _user_tags: string | null;
}

async function retirerEtiquette(target: FrappeTarget, etiquette: string, message: string): Promise<void> {
  await callMethodOnTarget(target, "frappe.desk.doctype.tag.tag.remove_tag", {
    tag: etiquette,
    dt: "Communication",
    dn: message,
  });
}

/** Quelques écritures de front, jamais toutes : le site du client sert aussi ses écrans. */
async function parCinq(taches: Array<() => Promise<void>>): Promise<number> {
  let curseur = 0;
  let faites = 0;
  await Promise.all(
    Array.from({ length: Math.min(5, taches.length) }, async () => {
      while (curseur < taches.length) {
        const i = curseur++;
        try {
          await taches[i]();
          faites++;
        } catch (err) {
          console.error("[mail-dossiers] écriture refusée", err);
        }
      }
    }),
  );
  return faites;
}

/**
 * Supprime un dossier. Ses messages REVIENNENT en réception : on retire leur
 * étiquette avant d'effacer le dossier — l'inverse les laisserait cachés pour
 * toujours (la réception exclut toute étiquette de dossier).
 */
export async function supprimerDossier(
  tenantId: string,
  acces: AccesMail,
  id: string,
): Promise<{ rendus: number } | Refus> {
  const dossier = await dossierVisible(tenantId, acces, id);
  if (!dossier) return { erreur: "Dossier introuvable.", statut: 404 };

  let rendus = 0;
  if (dossier.compteFrappe) {
    const target = await resolveTenantTarget(tenantId);
    const lignes = await listDocsOnTarget<LigneMessage>(target, "Communication", {
      fields: ["name", "_user_tags"],
      filters: [
        ["email_account", "=", dossier.compteFrappe],
        ["_user_tags", "like", `%${dossier.etiquette}%`],
      ],
      limit: 2000,
    });
    if (lignes.length > 0) {
      await assurerEcritureMessages(target);
      rendus = await parCinq(lignes.map((l) => () => retirerEtiquette(target, dossier.etiquette, l.name)));
      if (rendus < lignes.length) {
        return {
          erreur: `${lignes.length - rendus} message${lignes.length - rendus > 1 ? "s n'ont" : " n'a"} pas pu être remis en réception : le dossier est gardé. Réessayez.`,
          statut: 502,
        };
      }
    }
  }
  await withTenant(tenantId, (tx) =>
    tx.query(`DELETE FROM mail_dossiers WHERE tenant_id = app_current_tenant() AND id = $1`, [id]),
  );
  return { rendus };
}

export interface ResultatRangementDossier {
  faits: number;
  /** Messages écartés : hors des boîtes de la personne, ou d'une autre boîte que le dossier. */
  ignores: number;
}

/**
 * Range des messages dans un dossier — ou, avec `null`, les SORT de tout
 * dossier (retour en réception).
 */
export async function rangerDansDossier(
  tenantId: string,
  acces: AccesMail,
  ids: string[],
  dossierId: string | null,
): Promise<ResultatRangementDossier | Refus> {
  const demandes = [...new Set(ids.map((i) => i.trim()).filter(Boolean))].slice(0, 50);
  if (demandes.length === 0) return { erreur: "Aucun message désigné.", statut: 400 };

  const dossiers = await dossiersVisibles(tenantId, acces);
  const cible = dossierId ? dossiers.find((d) => d.id === dossierId) : null;
  if (dossierId && !cible) return { erreur: "Dossier introuvable.", statut: 404 };
  if (cible && !cible.compteFrappe) return { erreur: "Cette boîte n'est pas encore relevée.", statut: 409 };

  // Les boîtes où l'on peut agir : celle du dossier, ou — pour sortir d'un
  // dossier — toutes celles qu'on lit et qui en ont.
  const comptes = cible
    ? [cible.compteFrappe as string]
    : [...new Set(dossiers.map((d) => d.compteFrappe).filter((c): c is string => Boolean(c)))];
  if (comptes.length === 0) return { faits: 0, ignores: demandes.length };

  const target = await resolveTenantTarget(tenantId);
  const lignes = await listDocsOnTarget<LigneMessage>(target, "Communication", {
    fields: ["name", "_user_tags"],
    filters: [
      ["name", "in", demandes],
      ["email_account", "in", comptes],
    ],
    limit: demandes.length,
  });
  if (lignes.length === 0) return { faits: 0, ignores: demandes.length };

  await assurerEcritureMessages(target);

  // D'abord retirer les AUTRES dossiers : un message n'est que dans un seul.
  await parCinq(
    lignes.flatMap((l) =>
      dossiersPoses(l._user_tags)
        .filter((e) => e !== cible?.etiquette)
        .map((e) => () => retirerEtiquette(target, e, l.name)),
    ),
  );

  let faits = lignes.length;
  if (cible) {
    const aPoser = lignes.filter((l) => !dossiersPoses(l._user_tags).includes(cible.etiquette)).map((l) => l.name);
    if (aPoser.length > 0) {
      faits = lignes.length - aPoser.length;
      faits += await parCinq(
        aPoser.map((name) => () =>
          callMethodOnTarget(target, "frappe.desk.doctype.tag.tag.add_tags", {
            tags: [cible.etiquette],
            dt: "Communication",
            docs: [name],
          }).then(() => undefined),
        ),
      );
    }
  }
  return { faits, ignores: demandes.length - lignes.length };
}
