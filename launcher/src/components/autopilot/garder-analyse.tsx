"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { ressembleAUneAnalyse } from "@/lib/autopilot/analyse";

/**
 * La question posée sous une analyse de l'atelier (26/10/2026) : « garder ce
 * document pour la suivre ? ». Oui : un document Word est créé et rangé dans
 * Documents d'entreprise › Analyses d'Autopilot. Non : la question disparaît
 * pour cette réponse.
 *
 * Elle ne se pose qu'au Dirigeant (déposer lui est réservé), là où les
 * Documents d'entreprise sont ouverts, et sous une réponse qui ressemble à une
 * analyse — pas sous « c'est fait » ou une question de l'agent.
 */

let possibleEnCache: Promise<boolean> | null = null;
function estPossible(): Promise<boolean> {
  possibleEnCache ??= fetch("/api/autopilot/analyses", { cache: "no-store" })
    .then(async (r) => (r.ok ? Boolean(((await r.json()) as { possible?: boolean }).possible) : false))
    .catch(() => false);
  return possibleEnCache;
}


type Etat = "question" | "creation" | "fait" | "refus" | "non";

export function GarderAnalyse({ consigne, texte }: { consigne: string; texte: string }) {
  const [possible, setPossible] = useState(false);
  const [etat, setEtat] = useState<Etat>("question");
  const [message, setMessage] = useState("");
  const [vu, setVu] = useState(texte);

  // Une nouvelle réponse repose la question.
  if (vu !== texte) {
    setVu(texte);
    setEtat("question");
    setMessage("");
  }

  useEffect(() => {
    let vivant = true;
    void estPossible().then((p) => vivant && setPossible(p));
    return () => {
      vivant = false;
    };
  }, []);

  if (!possible || etat === "non" || !ressembleAUneAnalyse(texte)) return null;

  async function creer() {
    setEtat("creation");
    try {
      const r = await fetch("/api/autopilot/analyses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consigne, texte }),
      });
      const d = (await r.json().catch(() => ({}))) as { nom?: string; dossier?: string; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Le document n'a pas pu être créé.");
      setMessage(`« ${d.nom} » est rangé dans Documents d'entreprise › ${d.dossier}.`);
      setEtat("fait");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Le document n'a pas pu être créé.");
      setEtat("refus");
    }
  }

  if (etat === "fait") {
    return (
      <div className="animate-rise flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <FileText className="mt-0.5 size-4 shrink-0 text-emerald-600" />
        <span>
          {message}{" "}
          <Link href="/ia/documents" className="font-semibold underline">Ouvrir mes documents</Link>
        </span>
      </div>
    );
  }

  return (
    <div className="animate-rise flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2.5 text-sm text-amber-950">
        <FileText className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <span>
          <strong>Garder cette analyse ?</strong> J&apos;en fais un document daté, rangé dans vos Documents d&apos;entreprise,
          pour la retrouver et la comparer la prochaine fois.
          {etat === "refus" ? <span className="mt-1 block text-red-700">{message}</span> : null}
        </span>
      </p>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={() => void creer()}
          disabled={etat === "creation"}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-60"
        >
          {etat === "creation" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Oui, créer le document
        </button>
        <button
          type="button"
          onClick={() => setEtat("non")}
          className="rounded-xl px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
        >
          Non merci
        </button>
      </div>
    </div>
  );
}
