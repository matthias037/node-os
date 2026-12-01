import "server-only";

import { withoutTenant } from "@/lib/db/tenant";
import { envoyerDemandeEssai } from "@/lib/mail/essai-node-cad";
import type { CompteNodeCad } from "@/lib/node-cad/compte";
import { accesIa } from "@/lib/node-cad/ia";

/**
 * Demander un essai gratuit de NØDE IA — depuis le logiciel (`/api/cad/ia/essai`)
 * ou depuis la page (`/cad/abonnement`).
 *
 * L'essai n'est PAS ouvert ici : Matthias l'accorde à la main
 * (`ops/node-cad/accorder-essai.sh`), et ce geste ne fait que le prévenir
 * (`NODE_OS_ADMIN_EMAILS`). Une demande par jour au plus ; un compte abonné, en
 * essai, ou dont l'essai est fini n'a rien à demander.
 */
const ENTRE_DEUX_DEMANDES_MS = 24 * 60 * 60 * 1000;

export type Demande = { ok: true; message: string } | { ok: false; status: number; code: string; message: string };

export async function demanderEssai(compte: CompteNodeCad, maintenant: Date): Promise<Demande> {
  if (accesIa(compte, maintenant).ouvert) {
    return { ok: true, message: "NØDE IA est déjà ouvert sur ce compte." };
  }
  if (compte.essai_fin) {
    return {
      ok: false,
      status: 409,
      code: "essai_deja_utilise",
      message: "L'essai de NØDE IA a déjà été utilisé sur ce compte. Abonnez-vous sur node-os.fr/cad pour continuer.",
    };
  }
  const recent = compte.essai_demande_le && maintenant.getTime() - compte.essai_demande_le.getTime() < ENTRE_DEUX_DEMANDES_MS;
  if (!recent) {
    await withoutTenant((tx) => tx.query("UPDATE node_cad_comptes SET essai_demande_le = now() WHERE id = $1", [compte.id]));
    const exploitants = (process.env.NODE_OS_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
    if (exploitants.length === 0) console.error("[node-cad ia] NODE_OS_ADMIN_EMAILS vide : la demande d'essai n'est envoyée à personne.");
    for (const exploitant of exploitants) await envoyerDemandeEssai(exploitant, compte.email);
  }
  return {
    ok: true,
    message: "Votre demande est envoyée. NØDE IA s'ouvrira dans le logiciel dès que l'essai sera accordé, en général sous un jour ouvré.",
  };
}
