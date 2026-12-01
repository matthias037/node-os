"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";

/**
 * L'étoile d'un message — un marque-page PERSONNEL.
 *
 * ── Elle ne dit pas la même chose qu'un dossier ─────────────────────────────
 *
 * Mettre à la corbeille change le message pour tous ceux qui relèvent la boîte.
 * L'étoile n'appartient qu'à celui qui la pose : deux collègues sur une boîte
 * partagée ont chacun la leur. C'est pour cela qu'elle vit dans PostgreSQL et
 * non chez Frappe — voir la migration 035.
 *
 * ── L'état bascule AVANT la réponse du serveur ──────────────────────────────
 *
 * Un aller-retour prend deux à trois cents millisecondes. Attendre pour
 * repeindre l'étoile donne l'impression que le clic n'a pas pris, et l'on
 * reclique — ce qui la remet dans son état initial.
 *
 * ⚠️  Mais l'affichage optimiste doit se DÉFAIRE en cas d'échec, sinon
 *     l'utilisateur repart avec une étoile qui n'existe que sur son écran, et
 *     la retrouvera absente au prochain chargement sans comprendre pourquoi.
 */
export function Etoile({
  messageId,
  suiviInitial,
}: {
  messageId: string;
  suiviInitial: boolean;
}) {
  const [suivi, setSuivi] = useState(suiviInitial);
  const [enCours, setEnCours] = useState(false);
  const [, demarrer] = useTransition();
  const router = useRouter();

  async function basculer(e: React.MouseEvent) {
    // ⚠️  La ligne entière est un lien vers le message. Sans ces deux appels,
    //     cliquer l'étoile ouvrirait aussi le message — geste que personne ne
    //     demandait, et qui fait perdre la sélection en cours.
    e.preventDefault();
    e.stopPropagation();
    if (enCours) return;

    const avant = suivi;
    setSuivi(!avant);
    setEnCours(true);
    try {
      const r = await fetch("/api/mail/marquage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geste: "suivi", message: messageId }),
      });
      if (!r.ok) throw new Error("refus");
      const d = (await r.json()) as { suivi?: boolean };
      // La base tranche : deux clics rapides ne doivent pas laisser l'écran
      // désaccordé du serveur.
      setSuivi(d.suivi === true);
      // La vue « suivis » est rendue par le serveur : sans ce rafraîchissement,
      // retirer une étoile depuis cette vue y laisserait la ligne affichée.
      demarrer(() => router.refresh());
    } catch {
      setSuivi(avant);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <button
      type="button"
      onClick={basculer}
      aria-pressed={suivi}
      aria-label={suivi ? "Ne plus suivre ce message" : "Suivre ce message"}
      title={suivi ? "Ne plus suivre" : "Suivre"}
      className="shrink-0 rounded p-0.5 text-ink-faint transition-colors hover:text-ink"
    >
      <Star
        className={`size-3.5 ${suivi ? "fill-amber-400 text-amber-500" : ""}`}
      />
    </button>
  );
}
