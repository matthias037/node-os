import { NextResponse, type NextRequest } from "next/server";
import { adresseDuJeton, imageDePiece, telechargerImage } from "@/lib/mail/images-relais-serveur";

/**
 * Le relais des images d'un e-mail (voir `lib/mail/images-relais.ts`).
 *
 * ── Pourquoi aucune session n'est exigée ────────────────────────────────────
 *
 * ⚠️  La demande vient du cadre du message, dont l'origine est OPAQUE (bac à
 *     sable sans `allow-same-origin`). Pour le navigateur, c'est une demande
 *     inter-sites : le cookie `sid` (SameSite=Lax) n'y est pas joint. Exiger
 *     une session rendrait toutes les images cassées.
 *
 *     Ce qui autorise est la SIGNATURE du jeton : seul le serveur, en rendant
 *     un message à une personne qui a le droit de le lire, en fabrique. Une
 *     adresse recopiée ne sert que cette image, huit jours au plus — rien de
 *     plus que ce que l'expéditeur publie déjà.
 *
 *     Pour une image RANGÉE dans le message (pièce jointe, donc privée), le
 *     jeton nomme aussi le lecteur, et le serveur revérifie qu'il peut encore
 *     lire ce message (`imageDePiece`). Une adresse recopiée ne sert rien de
 *     plus que ce que son lecteur voit déjà à l'écran.
 */

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, ctx: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await ctx.params;

  // Deux genres de jeton : une image distante (`<exp>.<sig>.<adresse>`), ou
  // une image rangée dans le message (`p.<exp>.<sig>.<lecteur et fichier>`),
  // dont le droit de lecture est revérifié à chaque demande.
  let image;
  if (jeton.startsWith("p.")) {
    image = await imageDePiece(jeton);
  } else {
    const url = adresseDuJeton(jeton);
    if (!url) return new NextResponse(null, { status: 404 });
    image = await telechargerImage(url);
  }
  // ⚠️  Un seul cas de sortie : « refusé » ne se distingue pas d'« absent ».
  if (!image) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(image.octets), {
    status: 200,
    headers: {
      // Le type reconnu aux octets, jamais celui annoncé par l'expéditeur.
      "Content-Type": image.type,
      "Content-Length": String(image.octets.length),
      "X-Content-Type-Options": "nosniff",
      // Ouverte seule dans un onglet, l'image ne peut rien exécuter.
      "Content-Security-Policy": "default-src 'none'; sandbox",
      // ⚠️  `cross-origin` et non `same-origin` : le cadre du message a une
      //     origine opaque, `same-origin` y bloquerait toutes les images.
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Referrer-Policy": "no-referrer",
      // Même adresse toute la journée (expiration arrondie au jour) : le
      // navigateur la garde, l'expéditeur n'est pas re-sollicité.
      "Cache-Control": "private, max-age=86400",
    },
  });
}
