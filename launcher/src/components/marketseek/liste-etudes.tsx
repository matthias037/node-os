"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SearchCheck, Trash2 } from "lucide-react";
import { STATUTS_ETUDE } from "@/config/marketseek";
import type { ResumeEtude } from "@/lib/marketseek/types";
import { Button } from "@/components/erp/button";
import {
  BarreSelection,
  CaseSelection,
  ConfirmationGroupee,
  useActionGroupee,
} from "@/components/ui/selection-groupee";
import { basculerChoix, conserverExistants, etendreChoix, toutOuRien } from "@/lib/selection";

const TEINTES = {
  warn: "bg-[color-mix(in_oklab,var(--color-warn)_12%,transparent)] text-[var(--color-warn)]",
  ok: "bg-[color-mix(in_oklab,var(--color-ok)_12%,transparent)] text-[var(--color-ok)]",
  danger: "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
} as const;

const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });

const NOM = { un: "étude", des: "études", feminin: true };

async function supprimerEtude(id: string) {
  const r = await fetch(`/api/marketseek/${id}`, { method: "DELETE" });
  if (!r.ok) {
    const d = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(d?.error ?? "La suppression a échoué.");
  }
}

/**
 * La liste des études — un tableau maison, comme celui des sessions : une
 * étude n'est pas une ressource de registre, et `DataTable` n'aurait rien à
 * en dire. Côté client depuis le 16/09/2026, pour la sélection multiple ; les
 * études arrivent du serveur et se relisent par `router.refresh()`.
 */
export function ListeEtudes({ etudes }: { etudes: ResumeEtude[] }) {
  const router = useRouter();
  const [, demarrer] = useTransition();
  const groupe = useActionGroupee();
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());
  const [dernier, setDernier] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);

  const ordre = etudes.map((e) => e.id);
  const empreinte = ordre.join(",");
  const [empreintePrecedente, setEmpreintePrecedente] = useState(empreinte);
  if (empreinte !== empreintePrecedente) {
    setEmpreintePrecedente(empreinte);
    setChoisis((c) => conserverExistants(c, ordre));
  }

  if (etudes.length === 0) {
    return (
      <div className="space-y-3">
        <BarreSelection nombre={0} nom={NOM} onVider={() => undefined} avancement={null} avis={groupe.avis} onFermerAvis={groupe.fermerAvis} />
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-10 text-center">
          <span className="grid size-10 place-items-center rounded-xl bg-surface-2 text-ink-muted">
            <SearchCheck className="size-5" />
          </span>
          <p className="text-sm font-medium text-ink">Aucune étude pour l&apos;instant</p>
          <p className="max-w-sm text-xs leading-relaxed text-ink-muted">
            Décrivez un marché — un produit, un secteur, une zone — et l&apos;étude se
            documente toute seule, sources à l&apos;appui.
          </p>
          <Link
            href="/marketseek/nouvelle"
            className="mt-1 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-hover"
          >
            <SearchCheck className="size-4" />
            Lancer une étude
          </Link>
        </div>
      </div>
    );
  }

  const visiblesChoisis = ordre.filter((id) => choisis.has(id)).length;
  const toutChoisi = visiblesChoisis === ordre.length;

  async function supprimerSelection() {
    setConfirmation(false);
    const bilan = await groupe.lancer([...choisis], supprimerEtude, {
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
          {choisis.size === 0 ? "Cochez pour agir sur plusieurs études" : ""}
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
              question={`Supprimer ${choisis.size} étude${choisis.size > 1 ? "s" : ""} ?`}
              precision="Le rapport et ses sources disparaissent. Une étude en cours s'arrête. Cette action ne se défait pas."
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
        {etudes.map((e) => {
          const statut = STATUTS_ETUDE[e.statut];
          const avancement = e.etapesTotal > 0 ? Math.round((e.etape / e.etapesTotal) * 100) : 0;
          const coche = choisis.has(e.id);
          return (
            <div
              key={e.id}
              className={`flex items-center gap-2 pl-3 transition-colors ${coche ? "bg-accent-soft/60" : ""}`}
            >
              <CaseSelection
                coche={coche}
                libelle={`Sélectionner « ${e.sujet} »`}
                onChange={(etendre) => {
                  setChoisis(
                    etendre ? etendreChoix(choisis, ordre, dernier, e.id) : basculerChoix(choisis, e.id),
                  );
                  setDernier(e.id);
                }}
              />
              <Link
                href={`/marketseek/${e.id}`}
                className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pr-4 transition-colors hover:bg-surface-2"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted">
                  <SearchCheck className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{e.sujet}</p>
                  <p className="truncate text-xs text-ink-muted">
                    {e.perimetre ? `${e.perimetre} · ` : ""}
                    {dateCourte.format(new Date(e.creeLe))}
                    {e.auteurNom ? ` · ${e.auteurNom}` : ""}
                    {e.nbSources > 0 ? ` · ${e.nbSources} source${e.nbSources > 1 ? "s" : ""}` : ""}
                  </p>
                </div>
                {e.statut === "en_cours" ? (
                  <span className="hidden shrink-0 text-xs tabular-nums text-ink-muted sm:block">
                    {avancement} %
                  </span>
                ) : null}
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
