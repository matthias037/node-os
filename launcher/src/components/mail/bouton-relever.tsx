"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/** Entre deux relèves automatiques, dans le même onglet. */
const REPOS_MS = 90_000;
const CLE_REPOS = "nodeos.mail.derniere-releve";

/**
 * Le repos est gardé dans `sessionStorage`, qui peut JETER (navigation privée,
 * stockage refusé) et revenir vide. Les deux cas valent « on peut relever » :
 * au pire une relève de plus, jamais un écran cassé.
 */
function reposEcoule(): boolean {
  try {
    return Date.now() - Number(window.sessionStorage.getItem(CLE_REPOS) ?? 0) >= REPOS_MS;
  } catch {
    return true;
  }
}

function noterLaReleve(): void {
  try {
    window.sessionStorage.setItem(CLE_REPOS, String(Date.now()));
  } catch {
    // Sans mémoire du repos, tout reste utilisable : seule l'économie est perdue.
  }
}

/**
 * « Actualiser » — aller chercher le courrier maintenant.
 *
 * ── Pourquoi ce bouton existe ───────────────────────────────────────────────
 *
 * Recharger la page relit ce que Frappe a DÉJÀ relevé : elle ne parle jamais à
 * l'hébergeur du client. Sans ce bouton, la seule façon d'avoir un message
 * plus tôt était d'attendre la tâche de fond — ce que le propriétaire a
 * signalé le 15/10/2026 en comparant avec son webmail.
 *
 * ── Et pourquoi il part aussi TOUT SEUL, une fois ───────────────────────────
 *
 * Arriver sur sa messagerie est exactement le moment où l'on veut son courrier
 * à jour. La relève part donc à l'ouverture de l'écran, puis au plus une fois
 * par minute et demie dans cet onglet : naviguer entre deux messages ne doit
 * pas rouvrir une connexion IMAP à chaque clic.
 *
 * ⚠️  **La relève automatique ne touche AUCUN état, et n'affiche aucune
 *     erreur.** Deux raisons, et la première est de dessin : personne ne l'a
 *     demandée, donc un « Relève impossible » à l'arrivée sur l'écran serait du
 *     bruit — les messages continuent d'entrer d'eux-mêmes toutes les deux
 *     minutes. La seconde est que `setState` appelé depuis un effet déclenche
 *     des rendus en cascade, ce que la règle `react-hooks/set-state-in-effect`
 *     refuse à juste titre. Le bouton, lui, dit tout : c'est un geste.
 */
export function BoutonRelever() {
  const [enCours, setEnCours] = useState(false);
  const [echec, setEchec] = useState<string | null>(null);
  const [, demarrer] = useTransition();
  const router = useRouter();
  const dejaLance = useRef(false);

  async function relever() {
    if (enCours) return;
    setEnCours(true);
    setEchec(null);
    noterLaReleve();
    try {
      const r = await fetch("/api/mail/relever", { method: "POST" });
      // 429 : la bride. Rien à dire — il vient de relever, et le fond de tâche
      // continue.
      if (r.status === 429) return;
      if (!r.ok) throw new Error("refus");

      const bilan = (await r.json()) as { relevees?: number; echecs?: number };
      setEchec(
        bilan.echecs && bilan.echecs > 0
          ? bilan.echecs > 1
            ? `${bilan.echecs} boîtes n'ont pas répondu`
            : "Une boîte n'a pas répondu"
          : null,
      );
      // La liste est rendue par le serveur : sans ce rafraîchissement, les
      // messages qui viennent d'entrer chez Frappe resteraient invisibles.
      demarrer(() => router.refresh());
    } catch {
      setEchec("Relève impossible");
    } finally {
      setEnCours(false);
    }
  }

  useEffect(() => {
    // React monte deux fois en développement : sans ce garde, l'arrivée sur
    // l'écran ouvrirait deux connexions IMAP.
    if (dejaLance.current) return;
    dejaLance.current = true;
    if (!reposEcoule()) return;
    noterLaReleve();

    // Volontairement SANS aucun `setState` : voir l'avertissement en tête.
    void (async () => {
      try {
        const r = await fetch("/api/mail/relever", { method: "POST" });
        if (r.ok) router.refresh();
      } catch {
        // Silence : la relève de fond fera le travail.
      }
    })();
  }, [router]);

  return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        onClick={() => void relever()}
        disabled={enCours}
        title="Aller chercher les nouveaux messages maintenant"
        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-60"
      >
        <RefreshCw className={`size-4 ${enCours ? "animate-spin" : ""}`} />
        <span className="hidden sm:inline">{enCours ? "Relève…" : "Actualiser"}</span>
      </button>
      {echec && (
        <span role="status" className="hidden text-[12px] text-rose-600 sm:inline">
          {echec}
        </span>
      )}
    </div>
  );
}
