"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { PAS_DU_POULS_MS, poulsDeLOnglet } from "@/lib/admin/presence";

/**
 * Le pouls d'un onglet de NØDE OS : chaque minute, « je suis ouvert, et l'on
 * s'en sert » (ou non). C'est ce qui fait le temps passé et le « en ligne » de
 * /admin — voir `lib/admin/presence.ts`.
 *
 * ── Quand l'onglet se tait ──────────────────────────────────────────────────
 *
 *   • personne n'est connecté ;
 *   • l'onglet est caché (autre onglet, fenêtre réduite) ;
 *   • aucun geste depuis cinq minutes : une page oubliée ouverte n'est pas
 *     quelqu'un qui travaille ;
 *   • on est dans /admin : regarder l'exploitation n'est pas se servir du
 *     logiciel, l'éditeur se compterait lui-même en ligne.
 *
 * Rien n'est gardé dans le navigateur, et le pouls ne porte qu'un booléen.
 */
export function Pouls() {
  const { status } = useAuth();
  const chemin = usePathname() ?? "";
  const horsMesure = chemin === "/admin" || chemin.startsWith("/admin/");

  useEffect(() => {
    if (status !== "authenticated" || horsMesure) return;

    let derniereInteraction = Date.now();
    const geste = () => {
      derniereInteraction = Date.now();
    };
    const evenements = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
    for (const e of evenements) window.addEventListener(e, geste, { passive: true, capture: true });

    const battre = () => {
      const pouls = poulsDeLOnglet({
        visible: document.visibilityState === "visible",
        derniereInteraction,
        maintenant: Date.now(),
      });
      if (!pouls) return;
      void fetch("/api/telemetrie/pouls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pouls),
        keepalive: true,
      }).catch(() => {
        // Silencieux : une minute perdue ne doit jamais se voir à l'écran.
      });
    };

    // Un premier pouls tout de suite : sans lui, une personne n'apparaîtrait
    // « en ligne » qu'une minute après son arrivée.
    battre();
    const minuteur = window.setInterval(battre, PAS_DU_POULS_MS);
    // Revenir sur l'onglet compte comme un geste, et se signale aussitôt.
    const auRetour = () => {
      if (document.visibilityState === "visible") {
        geste();
        battre();
      }
    };
    document.addEventListener("visibilitychange", auRetour);

    return () => {
      window.clearInterval(minuteur);
      document.removeEventListener("visibilitychange", auRetour);
      for (const e of evenements) window.removeEventListener(e, geste, { capture: true });
    };
  }, [status, horsMesure]);

  return null;
}
