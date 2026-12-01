"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, Trash2 } from "lucide-react";
import { STATUTS_SEQUENCE, audienceParCle } from "@/config/growth";
import type { ResumeSequence } from "@/lib/growth/types";
import { Button } from "@/components/erp/button";
import {
  BarreSelection,
  CaseSelection,
  ConfirmationGroupee,
  useActionGroupee,
} from "@/components/ui/selection-groupee";
import { basculerChoix, conserverExistants, etendreChoix, toutOuRien } from "@/lib/selection";

export const TEINTES = {
  neutral: "bg-surface-2 text-ink-muted",
  warn: "bg-[color-mix(in_oklab,var(--color-warn)_12%,transparent)] text-[var(--color-warn)]",
  ok: "bg-[color-mix(in_oklab,var(--color-ok)_12%,transparent)] text-[var(--color-ok)]",
  danger: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
} as const;

const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });

const NOM = { un: "séquence", des: "séquences", feminin: true };

async function supprimerSequence(id: string) {
  const r = await fetch(`/api/growth/${id}`, { method: "DELETE" });
  if (!r.ok) {
    const d = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(d?.error ?? "La suppression a échoué.");
  }
}

/**
 * La liste des séquences. Côté client depuis le 16/09/2026, pour la sélection
 * multiple ; les séquences arrivent du serveur et se relisent par
 * `router.refresh()`. Le serveur ne laisse supprimer que l'auteur ou le
 * Dirigeant : un refus est nommé dans le bilan, et la séquence reste cochée.
 */
export function ListeSequences({ sequences }: { sequences: ResumeSequence[] }) {
  const router = useRouter();
  const [, demarrer] = useTransition();
  const groupe = useActionGroupee();
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());
  const [dernier, setDernier] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);

  const ordre = sequences.map((s) => s.id);
  const empreinte = ordre.join(",");
  const [empreintePrecedente, setEmpreintePrecedente] = useState(empreinte);
  if (empreinte !== empreintePrecedente) {
    setEmpreintePrecedente(empreinte);
    setChoisis((c) => conserverExistants(c, ordre));
  }

  if (sequences.length === 0) {
    return (
      <div className="space-y-3">
        <BarreSelection nombre={0} nom={NOM} onVider={() => undefined} avancement={null} avis={groupe.avis} onFermerAvis={groupe.fermerAvis} />
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
          <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-ink-muted">
            <Send className="size-5" />
          </span>
          <p className="text-sm font-medium text-ink">Aucune séquence pour l&apos;instant</p>
          <p className="max-w-sm text-xs leading-relaxed text-ink-muted">
            Une audience dans vos données, un à quatre messages, des règles d&apos;arrêt — et les
            relances partent de votre boîte sans que personne n&apos;y pense.
          </p>
          <Link
            href="/growth/nouvelle"
            className="mt-1 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-hover"
          >
            <Send className="size-4" />
            Créer une séquence
          </Link>
        </div>
      </div>
    );
  }

  const visiblesChoisis = ordre.filter((id) => choisis.has(id)).length;
  const toutChoisi = visiblesChoisis === ordre.length;

  async function supprimerSelection() {
    setConfirmation(false);
    const bilan = await groupe.lancer([...choisis], supprimerSequence, {
      verbe: "Suppression",
      nom: NOM,
      participe: "supprimé",
    });
    setChoisis(new Set(bilan.refus.map((r) => r.id)));
    demarrer(() => router.refresh());
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-1">
        <CaseSelection
          coche={toutChoisi}
          partiel={visiblesChoisis > 0}
          libelle={toutChoisi ? "Tout désélectionner" : "Tout sélectionner"}
          onChange={() => setChoisis(toutOuRien(choisis, ordre))}
        />
        <span className="text-[11px] text-ink-faint">
          {choisis.size === 0 ? "Cochez pour agir sur plusieurs séquences" : ""}
        </span>
      </div>
      <BarreSelection
        nombre={choisis.size}
        nom={NOM}
        onVider={() => {
          setChoisis(new Set());
          setConfirmation(false);
        }}
        avancement={groupe.avancement}
        avis={groupe.avis}
        onFermerAvis={groupe.fermerAvis}
        actions={
          <Button variant="danger" icon={Trash2} onClick={() => setConfirmation((c) => !c)}>
            Supprimer
          </Button>
        }
        panneau={
          confirmation ? (
            <ConfirmationGroupee
              question={`Supprimer ${choisis.size} séquence${choisis.size > 1 ? "s" : ""} ?`}
              precision="Les envois programmés s'arrêtent ; ce qui est déjà parti reste parti. Cette action ne se défait pas."
              libelleConfirmer="Oui, supprimer"
              danger
              enCours={Boolean(groupe.avancement)}
              onConfirmer={() => void supprimerSelection()}
              onRenoncer={() => setConfirmation(false)}
            />
          ) : undefined
        }
      />
      <div className="divide-y divide-line">
        {sequences.map((s) => {
          const statut = STATUTS_SEQUENCE[s.statut];
          const audience = audienceParCle(s.audience);
          const Icone = audience?.icone ?? Send;
          const coche = choisis.has(s.id);
          return (
            <div
              key={s.id}
              className={`flex items-center gap-2 pl-3 transition-colors ${coche ? "bg-accent-soft/60" : ""}`}
            >
              <CaseSelection
                coche={coche}
                libelle={`Sélectionner « ${s.nom} »`}
                onChange={(etendre) => {
                  setChoisis(
                    etendre ? etendreChoix(choisis, ordre, dernier, s.id) : basculerChoix(choisis, s.id),
                  );
                  setDernier(s.id);
                }}
              />
              <Link
                href={`/growth/${s.id}`}
                className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pr-4 transition-colors hover:bg-surface-2"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted">
                  <Icone className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{s.nom}</p>
                  <p className="truncate text-xs text-ink-muted">
                    {audience?.titre ?? s.audience} · {s.nbEtapes} message{s.nbEtapes > 1 ? "s" : ""} ·{" "}
                    {dateCourte.format(new Date(s.creeLe))}
                    {s.createurNom ? ` · ${s.createurNom}` : ""}
                  </p>
                </div>
                <span className="hidden shrink-0 text-xs tabular-nums text-ink-muted sm:block">
                  {s.stats.enCours} en cours · {s.stats.envoyes} envoyé{s.stats.envoyes > 1 ? "s" : ""} · {s.stats.repondus} réponse{s.stats.repondus > 1 ? "s" : ""}
                </span>
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${TEINTES[statut.ton]}`}>
                  {statut.libelle}
                </span>
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
