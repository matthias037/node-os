import { NextResponse } from "next/server";
import { requireManager } from "@/lib/auth/session";
import {
  CollaborateurIntrouvableError,
  DernierDirigeantError,
  PlafondSiegesError,
  SoiMemeError,
  reintegrerCollaborateur,
  retirerCollaborateur,
} from "@/lib/tenancy/collaborateurs";
import { realignerSieges } from "@/lib/billing/sieges";

/** Forme d'un UUID v1–v5, telle que PostgreSQL l'accepte. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Retirer un collaborateur de l'équipe, ou l'y remettre.
 *
 * ── « Retirer » n'efface rien, et l'écran doit le dire ─────────────────────
 *
 * ⚠️  On pose `deactivated_at`. L'accès se ferme immédiatement — `requireSession`
 *     refuse déjà un compte désactivé — le siège est libéré, et les devis,
 *     factures et comptes-rendus que la personne a signés restent attribués.
 *
 *     Effacer la ligne les orphelinerait, et la comptabilité ne s'en remet pas.
 *     C'est aussi ce qui rend le geste RÉVERSIBLE, et il faut qu'il le soit :
 *     retirer quelqu'un par erreur est un clic, le rattraper doit l'être aussi.
 *
 * ── Le tenant vient de la SESSION ──────────────────────────────────────────
 *
 * Jamais d'un paramètre : l'identifiant dans l'adresse ne désigne un
 * collaborateur que DANS l'entreprise de l'appelant, la RLS s'en assurant. Un
 * identifiant valide appartenant à un autre client ne résout rien.
 */

export const dynamic = "force-dynamic";

/**
 * Aligne la facturation SANS jamais faire échouer le geste qui précède.
 *
 * ⚠️  `realignerSieges` ne lève pas sur un refus de Stripe — elle rend un
 *     verdict — mais elle PEUT lever sur une erreur de base. Or elle est
 *     appelée dans le `try` qui traduit toute exception en « le retrait n'a pas
 *     pu être enregistré ».
 *
 *     Le retrait, lui, EST déjà enregistré : l'accès est fermé. Le Dirigeant
 *     lirait donc un échec, croirait la personne encore dans l'équipe, et la
 *     retirerait une seconde fois — ou pire, la croirait toujours capable de se
 *     connecter alors qu'elle ne le peut plus. Une incompréhension sur qui a
 *     accès à quoi est plus grave qu'un écart de facturation, que
 *     `rattraperSieges` recale de toute façon.
 */
async function alignerSansRompre(tenantId: string) {
  try {
    const r = await realignerSieges(tenantId);
    return { sieges: r.apres, aligne: r.aligne, motif: r.motif ?? null };
  } catch (err) {
    console.error(`[team] facturation non alignée pour le tenant ${tenantId}`, err);
    return { sieges: null, aligne: false, motif: "erreur_interne" };
  }
}

function reponseErreur(err: unknown): NextResponse | null {
  if (err instanceof SoiMemeError) {
    return NextResponse.json({ error: err.message }, { status: 409 });
  }
  if (err instanceof DernierDirigeantError) {
    return NextResponse.json({ error: err.message }, { status: 409 });
  }
  if (err instanceof PlafondSiegesError) {
    return NextResponse.json({ error: err.message }, { status: 409 });
  }
  if (err instanceof CollaborateurIntrouvableError) {
    return NextResponse.json({ error: err.message }, { status: 404 });
  }
  return null;
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const { id } = await context.params;
  // Vérifié AVANT la requête : un identifiant mal formé ferait échouer le
  // `WHERE id = $1` sur une erreur de type PostgreSQL, moins lisible qu'un 400.
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  }

  try {
    const retire = await retirerCollaborateur({
      tenantId: session.tenantId,
      parUserId: session.userId,
      cibleUserId: id,
    });

    // ── ⚠️  LE SIÈGE LIBÉRÉ DOIT CESSER D'ÊTRE FACTURÉ ─────────────────────
    //
    //     C'était le défaut de la première version : le retrait fermait l'accès
    //     et libérait le siège au plafond, mais NE TOUCHAIT PAS À L'ABONNEMENT.
    //     Le client continuait de payer, chaque mois, un collaborateur qu'il
    //     avait lui-même retiré — et rien à l'écran ne le lui disait.
    //
    //     `always_invoice` émet l'avoir SUR-LE-CHAMP, au prorata des jours
    //     restants : quelqu'un qui retire un collaborateur le 2 du mois est
    //     remboursé le 2, pas trente jours plus tard.
    //
    // ⚠️  APRÈS l'écriture, et sans jamais la remettre en cause. Un échec chez
    //     Stripe ne doit pas annuler le retrait : garder son accès parce qu'un
    //     service de paiement ne répondait pas est un incident de sécurité,
    //     alors qu'un écart de facturation se rattrape.
    const facturation = await alignerSansRompre(session.tenantId);

    return NextResponse.json({
      success: true,
      email: retire.email,
      fullName: retire.fullName,
      // Rendu à l'écran, y compris quand l'alignement a échoué : le Dirigeant
      // doit savoir que sa facture n'a PAS encore bougé, plutôt que de le
      // découvrir à l'échéance.
      facturation,
    });
  } catch (err) {
    const connue = reponseErreur(err);
    if (connue) return connue;
    console.error("[team] retrait impossible", err);
    return NextResponse.json(
      { error: "Le retrait n'a pas pu être enregistré." },
      { status: 500 },
    );
  }
}

/** Remet dans l'équipe un collaborateur retiré, avec son identité et son travail. */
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

  try {
    const remis = await reintegrerCollaborateur({
      tenantId: session.tenantId,
      cibleUserId: id,
      maxSeats: session.maxSeats,
    });

    // Le siège est de nouveau occupé : il redevient facturable. Symétrique du
    // retrait, et pour la même raison — la facture suit l'usage réel.
    const facturation = await alignerSansRompre(session.tenantId);

    return NextResponse.json({
      success: true,
      email: remis.email,
      fullName: remis.fullName,
      facturation,
    });
  } catch (err) {
    const connue = reponseErreur(err);
    if (connue) return connue;
    console.error("[team] réintégration impossible", err);
    return NextResponse.json(
      { error: "La réintégration n'a pas pu être enregistrée." },
      { status: 500 },
    );
  }
}
