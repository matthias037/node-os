import "server-only";

import { withoutTenant } from "@/lib/db/tenant";
import { createDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { confirmerAuDemandeur, prevenirLEditeur } from "@/lib/mail/demo";
import { ficheDePiste, noteDeLaDemande, relanceDeConfirmation, type DemandeDemo } from "@/lib/demo/demande";

/**
 * Le traitement d'une demande de démo, dans cet ordre :
 *
 *   1. ENREGISTRÉE — rien après ne doit pouvoir la perdre ;
 *   2. portée au CRM de l'éditeur : une piste, la note des réponses, la
 *      relance « Confirmer la démo » ;
 *   3. l'éditeur prévenu, puis le demandeur.
 *
 * Seule la première étape peut faire échouer la requête. Les suivantes sont
 * notées sur la ligne (`piste`, `erreur`, `prevenu_le`, `confirme_le`) : un
 * CRM injoignable ou un e-mail refusé se constatent après coup, sans que le
 * visiteur reçoive une erreur pour une demande qui, elle, est bien arrivée.
 */

/**
 * L'espace de l'éditeur, où naissent les pistes : celui que le serveur désigne
 * déjà comme propriétaire (`SUPERPDP_ESPACE_PROPRIETAIRE`). Un réglage du
 * serveur, jamais une donnée venue du formulaire : un visiteur ne peut pas
 * choisir dans quel CRM sa demande s'écrit.
 */
export function espaceDeLEditeur(env: NodeJS.ProcessEnv = process.env): string | null {
  const id = (env.SUPERPDP_ESPACE_PROPRIETAIRE ?? "").trim();
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

async function enregistrer(d: DemandeDemo): Promise<string> {
  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO demandes_demo (reponses, email, entreprise) VALUES ($1, $2, $3) RETURNING id`,
      [JSON.stringify(d), d.email, d.entreprise],
    );
    return rows[0].id;
  });
}

async function noter(id: string, champs: { piste?: string | null; erreur?: string | null; prevenu?: boolean; confirme?: boolean }) {
  await withoutTenant((tx) =>
    tx.query(
      `UPDATE demandes_demo
          SET piste = COALESCE($2, piste),
              erreur = $3,
              prevenu_le = CASE WHEN $4 THEN now() ELSE prevenu_le END,
              confirme_le = CASE WHEN $5 THEN now() ELSE confirme_le END
        WHERE id = $1`,
      [id, champs.piste ?? null, champs.erreur ?? null, champs.prevenu === true, champs.confirme === true],
    ),
  ).catch((err) => console.error("[demo] ligne non mise à jour :", err instanceof Error ? err.message : err));
}

/** Crée la piste, sa note et sa relance ; rend le nom de la piste et son adresse. */
async function porterAuCrm(d: DemandeDemo): Promise<{ nom: string; lien: string }> {
  const espace = espaceDeLEditeur();
  if (!espace) throw new Error("espace de l'éditeur non réglé (SUPERPDP_ESPACE_PROPRIETAIRE)");
  const cible = await resolveTenantTarget(espace);

  const nom = await createDocOnTarget(cible, "CRM Lead", ficheDePiste(d));
  if (!nom) throw new Error("Frappe n'a pas rendu le nom de la piste");

  // La note et la relance sont un plus : leur échec n'annule pas la piste.
  const note = noteDeLaDemande(d);
  await createDocOnTarget(cible, "FCRM Note", { ...note, reference_doctype: "CRM Lead", reference_docname: nom }).catch((err) =>
    console.error("[demo] note non créée :", err instanceof Error ? err.message : err),
  );
  await createDocOnTarget(cible, "CRM Task", relanceDeConfirmation(d, nom)).catch((err) =>
    console.error("[demo] relance non créée :", err instanceof Error ? err.message : err),
  );

  const hote = cible.site ?? "";
  return { nom, lien: hote ? `https://${hote}/crm/pistes/${encodeURIComponent(nom)}` : "" };
}

export async function traiterDemande(d: DemandeDemo): Promise<void> {
  const id = await enregistrer(d);

  let piste: { nom: string; lien: string } | null = null;
  let erreur: string | null = null;
  try {
    piste = await porterAuCrm(d);
  } catch (err) {
    erreur = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    console.error(`[demo] demande ${id} : piste non créée — ${erreur}`);
  }

  const prevenu = await prevenirLEditeur(d, piste?.lien ? { lien: piste.lien } : null, erreur);
  const confirme = await confirmerAuDemandeur(d);
  await noter(id, { piste: piste?.nom ?? null, erreur, prevenu, confirme });
}
