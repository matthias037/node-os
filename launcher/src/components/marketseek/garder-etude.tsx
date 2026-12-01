"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileText, Loader2 } from "lucide-react";

/**
 * « Garder l'étude » (26/10/2026) : un document Word daté, rangé dans les
 * Documents d'entreprise › Études de marché. Montré au Dirigeant seulement,
 * là où les Documents d'entreprise sont ouverts.
 */
export function GarderEtude({ id }: { id: string }) {
  const [possible, setPossible] = useState(false);
  const [etat, setEtat] = useState<"pret" | "creation" | "fait" | "refus">("pret");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let vivant = true;
    fetch(`/api/marketseek/${id}/document`, { cache: "no-store" })
      .then(async (r) => (r.ok ? Boolean(((await r.json()) as { possible?: boolean }).possible) : false))
      .then((p) => vivant && setPossible(p))
      .catch(() => {});
    return () => {
      vivant = false;
    };
  }, [id]);

  if (!possible) return null;

  async function garder() {
    setEtat("creation");
    try {
      const r = await fetch(`/api/marketseek/${id}/document`, { method: "POST" });
      const d = (await r.json().catch(() => ({}))) as { nom?: string; dossier?: string; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Le document n'a pas pu être créé.");
      setMessage(`Rangée dans Documents d'entreprise › ${d.dossier}.`);
      setEtat("fait");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Le document n'a pas pu être créé.");
      setEtat("refus");
    }
  }

  if (etat === "fait") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3.5 py-2 text-[13px] font-medium text-emerald-800">
        <FileText className="size-4" /> {message}{" "}
        <Link href="/ia/documents" className="underline">Ouvrir</Link>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void garder()}
        disabled={etat === "creation"}
        className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover disabled:opacity-50"
      >
        {etat === "creation" ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
        Garder dans mes documents
      </button>
      {etat === "refus" ? <span className="text-xs text-[var(--color-danger)]">{message}</span> : null}
    </span>
  );
}
