import { after, NextResponse, type NextRequest } from "next/server";

import { dernierBilanGlobal, lancerPasseGlobale } from "@/lib/agenda/miroir-service";
import { enforceInternalToken } from "@/lib/auth/internal-token";
import { liaisonsRompues } from "@/lib/comptes-relies/depot";
import { purgerCarnetsExpires } from "@/lib/contacts/depot";
import { isAdminDbConfigured } from "@/lib/db/admin";

export const dynamic = "force-dynamic";

/**
 * La passe des agendas reliés (Outlook, Google Agenda), appelée par
 * l'ordonnanceur toutes les cinq minutes.
 *
 * Comme la relève des connecteurs : la route LANCE la passe et répond ; le
 * travail continue après la réponse (`after`). Un appel qui trouve une passe en
 * cours ne fait rien : `occupe`.
 *
 * ⚠️  Elle ne rend AUCUNE donnée d'un client : ni compte, ni échéance. Le jeton
 *     interne est partagé avec la plateforme d'agents, exposée sur Internet ;
 *     une route interne qui lit en travers des entreprises ne doit rien
 *     renvoyer d'autre que des comptes.
 */
export async function POST(request: NextRequest) {
  const refus = enforceInternalToken(request);
  if (refus) return refus;

  if (!isAdminDbConfigured()) {
    console.error("[agenda-miroir] DATABASE_URL_ADMIN absent : aucun agenda n'est tenu à jour.");
    return NextResponse.json({ error: "admin_db_not_configured" }, { status: 503 });
  }

  // Le bilan de la passe PRÉCÉDENTE part avec la réponse : c'est sur lui que
  // l'ordonnanceur alerte, pas sur le code HTTP.
  const derniere = dernierBilanGlobal();
  const rompues = await liaisonsRompues().catch(() => null);

  const passe = lancerPasseGlobale();
  if (!passe) return NextResponse.json({ declenche: false, occupe: true, derniere, rompues });

  after(async () => {
    // ── Les carnets de contacts expirés partent avec cette passe ───────────
    //
    // Un carnet importé attend la relecture de la personne vingt-quatre heures
    // au plus — c'est ce que disent les pages légales, et il faut un mécanisme
    // qui le tienne même si plus personne de l'entreprise n'ouvre l'écran. Cette
    // route est appelée toutes les cinq minutes : le retrait se fait ici,
    // plutôt que d'ajouter une tâche à l'ordonnanceur pour une seule requête.
    try {
      const retires = await purgerCarnetsExpires();
      if (retires > 0) console.log(`[contacts] ${retires} carnet(s) expiré(s) retiré(s)`);
    } catch (err) {
      console.error("[contacts] purge des carnets expirés impossible", err instanceof Error ? err.name : err);
    }

    try {
      const b = await passe;
      if (b.ecritures > 0 || b.aLaPersonne > 0 || b.passageres > 0 || b.erreurs > 0) {
        console.log(
          `[agenda-miroir] passe : ${b.miroirs} agenda(s), ${b.ecritures} écriture(s), ` +
            `${b.aLaPersonne} à la personne, ${b.passageres} report(s), ${b.erreurs} en erreur chez nous`,
        );
      }
    } catch (err) {
      console.error("[agenda-miroir] passe interrompue", err);
    }
  });

  return NextResponse.json({ declenche: true, derniere, rompues });
}
