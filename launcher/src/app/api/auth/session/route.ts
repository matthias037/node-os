import { NextResponse } from "next/server";
import { currentUser } from "@/lib/frappe-server";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/session — « qui suis-je ? », vu du navigateur.
 *
 * ── Pourquoi passer par le launcher ─────────────────────────────────────────
 *
 * Le navigateur appelait `/api/method/frappe.auth.get_logged_user` en direct.
 * Caddy l'achemine vers Frappe en conservant l'hôte : sur un sous-domaine de
 * client, Frappe reconnaît le site ; sur le DOMAINE RACINE, il cherche un site
 * nommé `node-os.fr`, n'en trouve aucun, et rend **404**.
 *
 * Or le client ne traite comme « invité » que 401 et 403. Un 404 relevait de la
 * panne : la promesse était rejetée, et le fournisseur d'authentification
 * concluait « déconnecté » PUIS effaçait les cookies — à chaque chargement de
 * page, avec une session parfaitement valide. C'est le 404 qu'on voyait dans la
 * console, et la raison pour laquelle l'écran d'administration se comportait
 * comme s'il n'y avait personne.
 *
 * Le launcher, lui, sait quel site viser : `readAsUser` pose
 * `X-Frappe-Site-Name` d'après `currentRequestSite()`, qui retombe sur le site
 * d'exploitation quand l'hôte n'est pas celui d'un client.
 *
 * ── Réponse ────────────────────────────────────────────────────────────────
 *
 * Toujours 200, `{ user: string | null }`. « Personne n'est connecté » est une
 * réponse, pas une erreur : la distinguer par un code d'échec est précisément ce
 * qui a produit le défaut ci-dessus.
 */
export async function GET() {
  try {
    return NextResponse.json({ user: await currentUser() });
  } catch (err) {
    // Session absente, périmée, ou refusée par Frappe : invité. On ne propage
    // pas l'erreur — l'appelant n'en ferait rien d'autre que d'afficher
    // l'écran de connexion, ce que `user: null` obtient déjà.
    const statut = (err as { status?: number } | null)?.status;
    if (statut !== undefined && statut !== 401 && statut !== 403) {
      // En revanche, une vraie panne doit laisser une trace : sans cela, une
      // Frappe injoignable ressemblerait à une déconnexion générale.
      console.error("[session] lecture de la session impossible", err);
    }
    return NextResponse.json({ user: null });
  }
}
