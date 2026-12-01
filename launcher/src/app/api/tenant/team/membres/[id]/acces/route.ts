import { NextResponse } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/rate-limit";
import { withTenant } from "@/lib/db/tenant";
import { creerDemande } from "@/lib/auth/password-reset";
import { envoyerReinitialisation } from "@/lib/mail/reinitialisation";
import { mailPret } from "@/lib/mail/mailer";

/** Forme d'un UUID v1–v5, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * POST /api/tenant/team/membres/[id]/acces — envoyer un lien de connexion.
 *
 * ── Le besoin, tel qu'il s'est présenté ────────────────────────────────────
 *
 * « La personne a créé son espace mais a mal cliqué sur le lien — ça lui marque
 * lien expiré. Est-ce que je peux lui renvoyer un mail de connexion ? »
 *
 * Le diagnostic est le suivant : une invitation NE SERT QU'UNE FOIS. Une fois
 * acceptée, son jeton est retiré de l'index de résolution — c'est voulu, cela
 * referme la fenêtre pendant laquelle un lien qui traîne dans une boîte reste
 * une clé de l'entreprise. Recliquer dessus donne donc « lien expiré », alors
 * que le compte, lui, existe et fonctionne.
 *
 * ⚠️  RENVOYER UNE INVITATION NE RÉPOND PAS À CE BESOIN, et échouerait : la
 *     personne A DÉJÀ un compte, le formulaire d'inscription lui demanderait
 *     d'en créer un second, et `emailTaken` le refuserait. Ce qui lui manque
 *     n'est pas une invitation, c'est un moyen d'entrer.
 *
 * ── ⚠️  LE LIEN N'EST JAMAIS RENDU AU DIRIGEANT ────────────────────────────
 *
 * C'est la décision structurante de ce fichier, et elle diffère volontairement
 * de celle prise pour les INVITATIONS, où le lien est bien rendu.
 *
 * La différence tient à ce que le lien ouvre. Une invitation ouvre la création
 * d'un compte qui n'existe pas encore : la transmettre à la main ne donne accès
 * à rien qui appartienne à quelqu'un. Un lien de réinitialisation ouvre UN
 * COMPTE EXISTANT — celui d'une personne réelle, avec sa messagerie, ses
 * documents, et surtout ses SESSIONS DE COFFRE : les enregistrements qu'un
 * salarié a faits sur lui-même, que le produit promet explicitement de ne pas
 * montrer à son Dirigeant, y compris quand celui-ci est responsable de
 * traitement.
 *
 * Rendre ce lien à un Dirigeant lui donnerait le moyen de poser le mot de passe
 * de son salarié, puis d'entrer chez lui. La promesse ne survivrait pas à cette
 * commodité. Le lien part donc À L'ADRESSE DE LA PERSONNE, et nulle part
 * ailleurs.
 *
 * Si l'envoi est impossible, on le DIT, et on renvoie vers « mot de passe
 * oublié » — que l'intéressée peut déclencher elle-même depuis l'écran de
 * connexion.
 */

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  // Même seau que l'invitation : la route déclenche un envoi depuis notre boîte
  // mutualisée, celle qui porte aussi les réinitialisations de tous les clients.
  const limited = await enforceRateLimit("invite", session.tenantId);
  if (limited) return limited;

  // ── La personne doit appartenir à CETTE équipe ────────────────────────────
  //
  // La lecture passe par la RLS : un identifiant valide appartenant à un autre
  // client ne résout rien. On ne se contente donc pas de l'adresse fournie —
  // elle n'est pas fournie du tout, elle est LUE ici.
  const membre = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{
      email: string;
      full_name: string;
      deactivated_at: Date | null;
    }>(
      "SELECT email, full_name, deactivated_at FROM users WHERE id = $1",
      [id],
    );
    return rows[0] ?? null;
  });

  if (!membre) {
    return NextResponse.json({ error: "Ce collaborateur n'existe pas." }, { status: 404 });
  }
  if (membre.deactivated_at) {
    return NextResponse.json(
      {
        error:
          "Ce collaborateur a été retiré de l'équipe : réintégrez-le d'abord, " +
          "sinon son accès resterait fermé malgré le lien.",
      },
      { status: 409 },
    );
  }

  if (!mailPret()) {
    return NextResponse.json(
      {
        error:
          "Aucune messagerie n'est configurée : le lien ne peut pas être envoyé. " +
          "La personne peut utiliser « Mot de passe oublié » depuis l'écran de connexion.",
      },
      { status: 503 },
    );
  }

  try {
    const demande = await creerDemande(membre.email);
    // `null` = adresse inconnue de l'index d'amorçage. Impossible ici puisqu'on
    // vient de lire la ligne — sauf désynchronisation de `user_directory`, qui
    // mérite alors une trace plutôt qu'un succès silencieux.
    if (!demande) {
      console.error(`[team] ${membre.email} absent de user_directory`);
      return NextResponse.json(
        { error: "Le compte de cette personne est incomplet. Contactez le support." },
        { status: 500 },
      );
    }

    const lien = `${process.env.NODE_OS_PUBLIC_URL ?? ""}/reinitialiser?jeton=${encodeURIComponent(demande.jeton)}`;

    const envoye = await envoyerReinitialisation({
      destinataire: demande.email,
      prenom: demande.fullName,
      entreprise: demande.tenantName,
      lien,
      expireLe: demande.expireLe,
    });

    if (!envoye) {
      return NextResponse.json(
        {
          error:
            "L'envoi a échoué. La personne peut utiliser « Mot de passe oublié » " +
            "depuis l'écran de connexion pour obtenir elle-même un lien.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      success: true,
      email: membre.email,
      fullName: membre.full_name,
      // ⚠️  AUCUN LIEN dans cette réponse. Voir l'en-tête : il ouvrirait le
      //     compte d'une personne réelle à qui le demande.
    });
  } catch (err) {
    console.error("[team] envoi du lien de connexion impossible", err);
    return NextResponse.json(
      { error: "Le lien n'a pas pu être envoyé." },
      { status: 500 },
    );
  }
}
