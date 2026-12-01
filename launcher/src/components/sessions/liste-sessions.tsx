"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mic, Trash2 } from "lucide-react";
import { MODELES_SESSION, STATUTS_SESSION, type TypeSession } from "@/config/sessions";
import { dureeLisible } from "@/components/sessions/enregistreur";
import { Button } from "@/components/erp/button";
import {
  BarreSelection,
  CaseSelection,
  ConfirmationGroupee,
  useActionGroupee,
} from "@/components/ui/selection-groupee";
import { basculerChoix, conserverExistants, etendreChoix, toutOuRien } from "@/lib/selection";
import type { ResumeSession } from "@/lib/sessions/depot";

/**
 * Liste des sessions.
 *
 * ── Un tableau maison plutôt que `DataTable` ────────────────────────────────
 *
 * `DataTable` sait afficher des colonnes issues d'un registre de ressources
 * Frappe. Une session n'en est pas une : elle a un état d'avancement, une durée
 * et un type qui appellent chacun un rendu propre. Le composant générique aurait
 * demandé plus de configuration que ces quarante lignes.
 *
 * ── Côté client depuis le 16/09/2026 ────────────────────────────────────────
 *
 * La sélection multiple (cocher, puis supprimer d'un coup) est un état qui
 * n'existe que dans le navigateur. Les sessions arrivent toujours du serveur,
 * en propriétés ; après une suppression, `router.refresh()` les relit.
 */

const dateHeure = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const TEINTES: Record<string, string> = {
  neutre: "bg-surface-2 text-ink-muted",
  encours: "bg-accent-soft text-accent",
  ok: "bg-[var(--color-ok)]/10 text-[var(--color-ok)]",
  alerte: "bg-danger-soft text-danger",
};

const NOM = { un: "session", des: "sessions", feminin: true };

async function supprimerSession(id: string) {
  const r = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
  if (!r.ok) {
    const d = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(d?.error ?? "La suppression a échoué.");
  }
}

export function ListeSessions({
  sessions,
  vide,
}: {
  sessions: ResumeSession[];
  vide?: { titre: string; description: string };
}) {
  const router = useRouter();
  const [, demarrer] = useTransition();
  const groupe = useActionGroupee();
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());
  const [dernier, setDernier] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);

  // Après un rechargement, ce qui n'existe plus n'est plus coché — ajusté
  // pendant le rendu, comme le recommande React pour réagir à une propriété.
  const ordre = sessions.map((s) => s.id);
  const empreinte = ordre.join(",");
  const [empreintePrecedente, setEmpreintePrecedente] = useState(empreinte);
  if (empreinte !== empreintePrecedente) {
    setEmpreintePrecedente(empreinte);
    setChoisis((c) => conserverExistants(c, ordre));
  }

  if (sessions.length === 0) {
    return (
      <div className="space-y-3">
        <BarreSelection
          nombre={0}
          nom={NOM}
          onVider={() => undefined}
          avancement={null}
          avis={groupe.avis}
          onFermerAvis={groupe.fermerAvis}
        />
        <div className="rounded-2xl border border-dashed border-line bg-surface px-6 py-12 text-center">
          <span className="mx-auto grid size-11 place-items-center rounded-full bg-surface-2 text-ink-faint">
            <Mic className="size-5" />
          </span>
          <p className="mt-3 text-sm font-medium text-ink">
            {vide?.titre ?? "Aucune session"}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-ink-muted">
            {vide?.description ??
              "Enregistrez une réunion, un entretien ou un audit : la transcription et le compte-rendu sont produits automatiquement."}
          </p>
          <Link
            href="/sessions/nouvelle"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-accent-strong"
          >
            <Mic className="size-4" />
            Nouvel enregistrement
          </Link>
        </div>
      </div>
    );
  }

  const visiblesChoisis = ordre.filter((id) => choisis.has(id)).length;
  const toutChoisi = visiblesChoisis === ordre.length;

  async function supprimerSelection() {
    setConfirmation(false);
    const bilan = await groupe.lancer([...choisis], supprimerSession, {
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
          {choisis.size === 0 ? "Cochez pour agir sur plusieurs sessions" : ""}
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
              question={`Supprimer ${choisis.size} session${choisis.size > 1 ? "s" : ""} ?`}
              precision="L'enregistrement, la transcription et le compte-rendu disparaissent. Cette action ne se défait pas."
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
        {sessions.map((s) => {
          const modele = MODELES_SESSION[s.type as TypeSession];
          const statut = STATUTS_SESSION[s.statut] ?? {
            libelle: s.statut,
            ton: "neutre" as const,
          };
          const Icone = modele?.icone ?? Mic;
          const coche = choisis.has(s.id);

          return (
            <div
              key={s.id}
              className={`flex items-center gap-2 pl-3 transition-colors ${coche ? "bg-accent-soft/60" : ""}`}
            >
              <CaseSelection
                coche={coche}
                libelle={`Sélectionner « ${s.titre} »`}
                onChange={(etendre) => {
                  setChoisis(
                    etendre ? etendreChoix(choisis, ordre, dernier, s.id) : basculerChoix(choisis, s.id),
                  );
                  setDernier(s.id);
                }}
              />
              <Link
                href={`/sessions/${s.id}`}
                className="flex min-w-0 flex-1 items-center gap-4 py-3.5 pr-4 transition-colors hover:bg-surface-2"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted">
                  <Icone className="size-4" />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{s.titre}</p>
                  <p className="truncate text-xs text-ink-muted">
                    {modele?.libelleSingulier ?? s.type}
                    {" · "}
                    {dateHeure.format(new Date(s.creeLe))}
                    {s.auteur ? ` · ${s.auteur}` : ""}
                  </p>
                </div>

                {/* La durée n'existe qu'après transcription : afficher « 00:00 »
                    avant donnerait à croire à un enregistrement vide. */}
                {s.dureeMs ? (
                  <span className="hidden shrink-0 text-xs tabular-nums text-ink-muted sm:block">
                    {dureeLisible(s.dureeMs)}
                  </span>
                ) : null}

                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${TEINTES[statut.ton]}`}
                >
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
