"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Compte l'ouverture d'un écran.
 *
 * ── Pourquoi un composant client et pas le gabarit serveur ──────────────────
 *
 * Les gabarits ne se réexécutent pas lors d'une navigation côté client : posé
 * là, le compteur n'aurait vu que le premier écran de chaque session. `usePathname`
 * change à chaque navigation, y compris sans rechargement.
 *
 * ── Ce qui est envoyé ───────────────────────────────────────────────────────
 *
 * L'application et l'écran, rien d'autre. Le serveur y ajoute le tenant et la
 * date du jour. Aucun identifiant d'utilisateur ne circule ni n'est stocké —
 * cf. `lib/admin/mesure.ts`.
 *
 * ⚠️  Le chemin peut contenir un identifiant de document
 *     (`/erp/devis/SAL-QTN-2026-00003`). On ne garde que le SLUG : le numéro
 *     d'un devis est une donnée du client, elle n'a rien à faire dans une
 *     statistique d'usage.
 */
export function SuiviEcran({ application }: { application: string }) {
  const chemin = usePathname();

  useEffect(() => {
    if (!chemin) return;

    // `/erp/devis/SAL-QTN-…/modifier` → `devis`. Le premier segment est
    // l'application, le deuxième l'écran ; le reste est du contenu client.
    const segments = chemin.split("/").filter(Boolean);
    const ecran = segments[1] ?? "accueil";

    // `keepalive` : la requête survit à la navigation qui la déclenche. Sans
    // lui, changer d'écran rapidement annule la mesure de celui qu'on quitte.
    void fetch("/api/telemetrie/vue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ application, ecran }),
      keepalive: true,
    }).catch(() => {
      // Silencieux : une mesure perdue ne doit jamais se voir à l'écran.
    });
  }, [chemin, application]);

  return null;
}
