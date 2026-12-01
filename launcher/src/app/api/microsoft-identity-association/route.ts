import { NextResponse } from "next/server";
import { identifiantsComptesPersonnels } from "@/lib/microsoft365/oauth";
import { getMicrosoftCredentials } from "@/lib/oauth/microsoft";

/**
 * Preuve de propriété du domaine, pour Microsoft Entra.
 *
 * Servie à `/.well-known/microsoft-identity-association.json` — la réécriture
 * est déclarée dans `next.config.ts`, parce qu'un dossier commençant par un
 * point n'est pas un segment de route fiable.
 *
 * ── À quoi ça sert, et à quoi ça ne sert PAS ────────────────────────────────
 *
 * Entra lit ce fichier pour rattacher l'application au domaine `node-os.fr`.
 * L'écran de consentement affiche alors NOTRE domaine au lieu du nom technique
 * du locataire (`…onmicrosoft.com`), qui n'évoque rien et inquiète.
 *
 * ⚠️  Cela ne donne PAS le badge « éditeur vérifié » : celui-là exige un compte
 *     partenaire Microsoft vérifié, et une inscription faite depuis un compte
 *     professionnel. Le domaine d'éditeur en est seulement le prérequis.
 *
 * ── Pourquoi une route et non un fichier statique ───────────────────────────
 *
 * Un fichier dans `public/` porterait l'identifiant d'application en dur, à
 * côté de `MICROSOFT_OAUTH_CLIENT_ID` qui le porte déjà. Le jour où
 * l'application serait réinscrite — ce qui arrivera si l'on veut un jour le
 * badge, l'inscription actuelle ayant été faite depuis un compte personnel —
 * la clé changerait et le fichier resterait en arrière. Entra continuerait de
 * valider un domaine pour une application qui n'existe plus, sans rien dire.
 *
 * Une seule source, donc : la variable d'environnement.
 *
 * ── Deux applications, un domaine ───────────────────────────────────────────
 *
 * Les boîtes outlook.com se relient par une SECONDE inscription, réservée aux
 * comptes personnels (`MICROSOFT_OUTLOOK_CLIENT_ID`, `lib/microsoft365/oauth.ts`).
 * Elle est listée ici aussi, quand elle est posée : sans cela, son écran de
 * consentement ne pourrait pas afficher `node-os.fr`.
 *
 * ⚠️  Ce chemin contient des points, ce qui l'exclut du `matcher` de
 *     `proxy.ts` : il est servi sans session, ce qui est exactement ce qu'il
 *     faut — Microsoft le lit sans être connecté à quoi que ce soit.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const creds = getMicrosoftCredentials();

  // Sans identifiants, mieux vaut 404 qu'un document vide : Entra dirait
  // seulement « fichier introuvable », ce qui envoie chercher un problème
  // d'hébergement là où il n'y a qu'une clé pas encore posée.
  if (!creds) {
    return NextResponse.json(
      { erreur: "MICROSOFT_OAUTH_CLIENT_ID n'est pas renseigné sur ce serveur." },
      { status: 404 },
    );
  }

  const outlook = identifiantsComptesPersonnels();
  const applications = [...new Set([creds.clientId, ...(outlook ? [outlook.clientId] : [])])];

  return NextResponse.json(
    { associatedApplications: applications.map((applicationId) => ({ applicationId })) },
    {
      headers: {
        // Entra relit ce document à chaque vérification, et une clé qui change
        // doit être visible tout de suite.
        "Cache-Control": "no-store",
      },
    },
  );
}
