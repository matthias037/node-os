import { NextResponse, type NextRequest } from "next/server";
import { withoutTenant } from "@/lib/db/tenant";
import { siteFromHost } from "@/lib/tenancy/site-name";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { CHEMINS_PUBLICS, COOKIE_VU } from "@/lib/audience/chemins";
import { estUnRobot, sourceDeLaVisite } from "@/lib/audience/source";
import { noterSourceDeVisite } from "@/lib/admin/mesure";
import { enregistrerPageSite } from "@/lib/admin/presence-serveur";
import { COOKIE_PASSAGES, lirePassages, passageDuJour } from "@/lib/audience/passages";
import { urlPublique } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * POST /api/telemetrie/visite — compter un affichage de page publique.
 *
 * ── Ce que cette route refuse de faire ──────────────────────────────────────
 *
 * Enregistrer quoi que ce soit qui distingue les visiteurs. Pas d'adresse IP,
 * pas d'empreinte, pas d'identifiant. La base ne reçoit que des compteurs, et
 * c'est ce qui dispense ce comptage de consentement (exemption CNIL pour la
 * mesure d'audience strictement interne).
 *
 * ── Deux validations, toutes deux côté serveur ──────────────────────────────
 *
 * LE CHEMIN, contre une liste FERMÉE. On n'écrit jamais la valeur envoyée par le
 * navigateur : sans cela, n'importe qui ferait grossir la table à volonté, et
 * pourrait y déposer des chemins du logiciel — qui portent des références de
 * documents appartenant à un client.
 *
 * L'HÔTE. Sur le sous-domaine d'un client, la page de connexion est la sienne,
 * pas notre vitrine. Les mélanger fausserait le chiffre de fréquentation, qui
 * doit compter des prospects et non des salariés qui se connectent au travail.
 */
export async function POST(request: NextRequest) {
  // Seau « audience », plus large que celui du tunnel : ici, atteindre la bride
  // ne protège rien — elle sous-compte, et beaucoup de visiteurs partagent une
  // même adresse.
  const limite = await enforceRateLimit("audience", callerIp(request));
  if (limite) return limite;

  // ── L'hôte doit être la vitrine ──────────────────────────────────────────
  if (siteFromHost(request.headers.get("host")) !== null) {
    return NextResponse.json({ compte: false, raison: "hote_tenant" });
  }

  // ── Les robots ne sont pas des visites ───────────────────────────────────
  //
  // Certains exécutent les pages, donc ce comptage. Ils gonflaient la
  // fréquentation et ouvraient des « inscriptions » sans suite (11/10/2026).
  if (estUnRobot(request.headers.get("user-agent"))) {
    return NextResponse.json({ compte: false, raison: "robot" });
  }

  const corps = (await request.json().catch(() => ({}))) as { chemin?: unknown; referent?: unknown; campagne?: unknown };
  const chemin = typeof corps.chemin === "string" ? corps.chemin : "";
  if (!CHEMINS_PUBLICS.has(chemin)) {
    // 200 et non 400 : ce n'est pas une erreur d'appel, c'est une page qu'on ne
    // compte pas. Un 400 remplirait les journaux du navigateur pour rien.
    return NextResponse.json({ compte: false, raison: "chemin_non_suivi" });
  }

  // ── Première page de la visite ? ─────────────────────────────────────────
  //
  // Le témoin porte une DATE, jamais un identifiant : il dit « déjà compté
  // aujourd'hui », et ne permet de reconnaître personne — ni ici, ni ailleurs.
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const dejaVu = request.cookies.get(COOKIE_VU)?.value === aujourdhui;

  try {
    await withoutTenant((tx) =>
      tx.query(
        `INSERT INTO audience_publique (jour, chemin, vues, visites_entrantes)
         VALUES (current_date, $1, 1, $2)
         ON CONFLICT (jour, chemin) DO UPDATE
           SET vues = audience_publique.vues + 1,
               visites_entrantes =
                 audience_publique.visites_entrantes + EXCLUDED.visites_entrantes`,
        [chemin, dejaVu ? 0 : 1],
      ),
    );
  } catch (err) {
    // Silencieux pour l'appelant : une mesure perdue ne doit jamais se voir à
    // l'écran, ni empêcher la page de fonctionner.
    console.error("[audience] comptage impossible", err);
    return NextResponse.json({ compte: false });
  }

  // Le « en ce moment » de /admin : une horodate en mémoire, rien qui
  // distingue le visiteur (`lib/admin/presence.ts`).
  enregistrerPageSite(!dejaVu);

  // ── D'où arrive cette visite ─────────────────────────────────────────────
  //
  // À sa PREMIÈRE page seulement, comme `visites_entrantes` : c'est l'arrivée
  // qui a une provenance, pas chaque page lue ensuite. Le site d'origine est
  // rangé ici (`sourceDeLaVisite`) — un nom de domaine ou l'étiquette d'un de
  // nos liens, jamais la page ni la recherche.
  if (!dejaVu) {
    await noterSourceDeVisite(
      sourceDeLaVisite({ referent: corps.referent, campagne: corps.campagne, site: new URL(urlPublique()).hostname }),
    );
  }

  const reponse = NextResponse.json({ compte: true });

  // ── Déjà venu un autre jour ? ────────────────────────────────────────────
  //
  // Le témoin `nodeos_passages` ne porte qu'un nombre et deux dates : combien
  // de jours ce navigateur est venu, le dernier, le premier. De quoi séparer
  // les visiteurs DIFFÉRENTS des visites, sans rien qui reconnaisse quelqu'un
  // (`lib/audience/passages.ts`). Une fois par jour, comme `visites_entrantes`.
  if (!dejaVu) {
    const passage = passageDuJour(lirePassages(request.cookies.get(COOKIE_PASSAGES)?.value, aujourdhui), aujourdhui, Date.now());
    if (passage.ligne) {
      const { rang, ecart } = passage.ligne;
      await withoutTenant((tx) =>
        tx.query(
          `INSERT INTO audience_visiteurs (jour, rang, ecart, visites)
           VALUES ($1::date, $2, $3, 1)
           ON CONFLICT (jour, rang, ecart) DO UPDATE SET visites = audience_visiteurs.visites + 1`,
          [aujourdhui, rang, ecart],
        ),
      ).catch((err) => {
        // La table n'existe qu'à partir de la migration 102 : avant, rien ne
        // doit casser le comptage des pages.
        console.error("[audience] passage non compté", err);
      });
    }
    reponse.cookies.set(COOKIE_PASSAGES, passage.cookie, {
      path: "/",
      // 13 mois depuis le PREMIER passage, jamais prolongés (règle CNIL de
      // l'exemption pour la mesure d'audience).
      maxAge: passage.maxAgeSecondes,
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.NODE_OS_PUBLIC_URL ?? "").startsWith("https://"),
    });
  }

  if (!dejaVu) {
    reponse.cookies.set(COOKIE_VU, aujourdhui, {
      path: "/",
      // Jusqu'à demain, au plus : le lendemain, la visite est de nouveau
      // comptée. C'est ce qui fait de « visites_entrantes » un compte
      // quotidien, et non un compte de visiteurs uniques à vie — lequel
      // exigerait justement l'identifiant qu'on refuse de poser.
      maxAge: 60 * 60 * 24,
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.NODE_OS_PUBLIC_URL ?? "").startsWith("https://"),
    });
  }

  return reponse;
}
