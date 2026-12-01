import "server-only";

import { notFound, redirect } from "next/navigation";
import { resoudreSuperAdmin, type SuperAdmin } from "@/lib/auth/super-admin";

/**
 * La garde de chaque page de l'espace d'exploitation.
 *
 * ── Deux gardes, et pourquoi les deux ───────────────────────────────────────
 *
 * Celle-ci empêche le RENDU de la page ; celles des routes `/api/admin/*`
 * empêchent la LECTURE des données. La seconde suffirait à protéger les
 * chiffres, mais laisserait un écran d'administration s'afficher — vide — à
 * qui n'y a pas droit, ce qui révèle déjà son existence.
 *
 * ── ⚠️  L'impasse qu'une seule page produisait ──────────────────────────────
 *
 * Elle rendait `notFound()` dans TOUS les cas de refus, y compris quand il n'y
 * avait tout simplement plus de session valide. Or le proxy ne vérifie que la
 * PRÉSENCE du cookie `sid` : avec un cookie mort, il laisse passer, et
 * l'exploitant tombait sur un 404 d'où rien ne le sortait (il ne peut pas
 * effacer un cookie `HttpOnly` lui-même). Mesuré le 03/09/2026.
 *
 * Un renvoi vers `/login` ne révèle rien de plus que ce que le proxy fait déjà
 * pour un visiteur SANS cookie. Le 404 reste pour une session valide dont
 * l'adresse n'est pas autorisée : là, il ne faut pas confirmer que la route
 * existe.
 *
 * Appelée par le gabarit ET par chaque page : un gabarit ne se réévalue pas à
 * une navigation entre ses pages, la page si.
 */
export async function exigerExploitant(depuis: string): Promise<SuperAdmin> {
  // ── Prévisualisation locale, et seulement locale ──────────────────────────
  //
  // Même drapeau que la planche de charte, mais PLUS strict : il n'ouvre rien
  // sur un serveur de production, même posé par erreur. Les routes de données
  // gardent de toute façon leur propre garde — on voit la coquille et les
  // états d'erreur, jamais un chiffre.
  if (process.env.NODE_OS_DESIGN_PREVIEW === "1" && process.env.NODE_ENV !== "production") {
    return { email: "aperçu local — aucune donnée" };
  }
  const r = await resoudreSuperAdmin();
  if (!r.ok) {
    if (r.motif === "sans_session") redirect(`/login?from=${encodeURIComponent(depuis)}`);
    notFound();
  }
  return r.admin;
}
