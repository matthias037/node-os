import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { creerDemande } from "@/lib/auth/password-reset";
import { envoyerReinitialisation } from "@/lib/mail/reinitialisation";
import { mailPret } from "@/lib/mail/mailer";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/password/forgot — demande de réinitialisation.
 *
 * ── La réponse est TOUJOURS la même ─────────────────────────────────────────
 *
 * Adresse connue ou non, compte actif ou désactivé, e-mail parti ou en échec :
 * `{ ok: true }`. Une réponse différenciée ferait de cette route un annuaire —
 * qui la sonde apprendrait quelles adresses ont un compte chez nous. Sur un
 * produit vendu à des entreprises, c'est une fuite commerciale autant qu'une
 * fuite de sécurité : on découvre qui est client.
 *
 * Le seul écart admis est le 429 du rate limiting, qui ne dit rien du compte.
 *
 * ── Non authentifiée, donc doublement limitée ───────────────────────────────
 *
 * Par IP, contre le balayage d'adresses ; et l'adresse elle-même sert de second
 * seau, pour qu'un envoi en boucle n'inonde pas la boîte d'une personne dont on
 * connaîtrait l'adresse.
 */
export async function POST(request: NextRequest) {
  const parIp = await enforceRateLimit("passwordForgot", callerIp(request));
  if (parIp) return parIp;

  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = body.email?.trim().toLowerCase() ?? "";

  // `emailActif` ne dit rien d'un compte : c'est une propriété de l'instance,
  // identique pour tout le monde. L'écran s'en sert pour ne pas promettre un
  // message quand aucune messagerie n'est configurée.
  //
  // Il est calculé UNE fois et renvoyé sur tous les chemins : une réponse à
  // deux champs pour une adresse traitée et à un seul champ pour une adresse
  // mal formée distinguerait les cas dans le corps, ce que le code HTTP se
  // garde justement de faire.
  const reponse = { ok: true, emailActif: mailPret() };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json(reponse);
  }

  const parAdresse = await enforceRateLimit("passwordForgot", `email:${email}`);
  if (parAdresse) return parAdresse;

  try {
    const demande = await creerDemande(email);
    if (demande) {
      const base = process.env.NODE_OS_PUBLIC_URL ?? "";
      await envoyerReinitialisation({
        destinataire: demande.email,
        prenom: demande.fullName,
        entreprise: demande.tenantName,
        lien: `${base}/reinitialiser?jeton=${demande.jeton}`,
        expireLe: demande.expireLe,
      });
    }
  } catch (err) {
    // Journalisé, jamais renvoyé : le message d'une panne interne décrirait le
    // compte visé. L'appelant voit le même `ok` que dans tous les autres cas.
    console.error("[auth] demande de réinitialisation en échec.", err);
  }

  return NextResponse.json(reponse);
}
