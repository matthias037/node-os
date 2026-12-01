"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  CheckCircle2,
  CircleDot,
  Clock,
  LifeBuoy,
  Loader2,
  Lock,
  Send,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  LIBELLES_EXPLOITANT,
  ONGLETS_FILE,
  accepteReponse,
  peutSupprimer,
  type StatutTicket,
} from "@/lib/support/statuts";
import { basculerChoix, conserverExistants, toutOuRien } from "@/lib/selection";
import { Button } from "@/components/erp/button";
import {
  BarreSelection,
  CaseSelection,
  ConfirmationGroupee,
  useActionGroupee,
} from "@/components/ui/selection-groupee";

/**
 * La file du support, côté exploitation.
 *
 * ── Ce qu'elle montre en premier ────────────────────────────────────────────
 *
 * Les demandes EN ATTENTE, puis celles en cours. Les résolues, les closes et
 * les archivées ont chacune leur onglet : un ticket terminé n'a plus rien à
 * réclamer, et le laisser en tête obligerait à faire défiler pour trouver le
 * travail.
 *
 * ── Clôturer, archiver, supprimer (16/09/2026) ──────────────────────────────
 *
 * « Résolu » reste un constat réversible (le client qui répond rouvre).
 * « Clos » ferme : le client lit, n'écrit plus. « Archivé » range hors de la
 * file. La suppression est définitive et n'est possible que sur une demande
 * close ou archivée — le serveur le vérifie aussi. Tout cela se fait ticket
 * par ticket, ou d'un coup sur une sélection.
 *
 * ⚠️  L'ENTREPRISE N'EST JAMAIS ENVOYÉE AU SERVEUR. Elle est affichée, mais la
 *     route la relit dans la base à partir de l'identifiant du ticket. La
 *     recevoir du navigateur permettrait de désigner une autre entreprise que
 *     celle du ticket — et d'y écrire.
 */

interface Message {
  id: string;
  deLexploitant: boolean;
  auteurNom: string;
  corps: string;
  creeLe: string;
}

interface Ticket {
  id: string;
  entreprise: string;
  sujet: string;
  categorie: string;
  statut: StatutTicket;
  auteurNom: string;
  auteurEmail: string;
  ecran: string | null;
  creeLe: string;
  majLe: string;
  messages: Message[];
}

const CATEGORIES: Record<string, string> = {
  probleme: "Problème",
  question: "Question",
  suggestion: "Suggestion",
  facturation: "Facturation",
};

const ETATS: Record<StatutTicket, { classes: string; icone: LucideIcon }> = {
  ouvert: { classes: "bg-[var(--color-warn)]/10 text-[var(--color-warn)]", icone: CircleDot },
  en_cours: { classes: "bg-accent-soft text-accent-strong", icone: Clock },
  resolu: { classes: "bg-[var(--color-ok)]/10 text-[var(--color-ok)]", icone: CheckCircle2 },
  clos: { classes: "bg-surface-2 text-ink-muted", icone: Lock },
  archive: { classes: "bg-surface-2 text-ink-faint", icone: Archive },
};

const NOM = { un: "demande", des: "demandes", feminin: true };

function quand(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

async function agirSur(corps: Record<string, unknown>): Promise<void> {
  const r = await fetch("/api/admin/support", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  if (!r.ok) {
    const c = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(c?.error ?? "L'opération n'a pas abouti.");
  }
}

export function SupportPanneau() {
  const [chargement, setChargement] = useState(true);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState(ONGLETS_FILE[0].cle);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [reponse, setReponse] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [suppressionDemandee, setSuppressionDemandee] = useState<string | null>(null);

  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());
  const [confirmation, setConfirmation] = useState<"clos" | "archive" | "supprimer" | null>(null);
  const groupe = useActionGroupee();

  // Voir le commentaire du même motif dans `/settings/support` : pas de bloc
  // `catch` autour de `fetch`, dont le corps serait atteignable synchronément.
  const charger = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/support?archives=1", { cache: "no-store" }).catch(() => null);
      if (!r) {
        setErreur("La file n'a pas pu être lue.");
        return;
      }
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErreur(c?.error ?? "La file n'a pas pu être lue.");
        return;
      }
      const liste: Ticket[] = c.tickets ?? [];
      setTickets(liste);
      setChoisis((ch) => conserverExistants(ch, liste.map((t) => t.id)));
      setErreur(null);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function agir(corps: Record<string, unknown>) {
    setOccupe(true);
    try {
      await agirSur(corps);
      setErreur(null);
      await charger();
      return true;
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "L'opération n'a pas abouti.");
      return false;
    } finally {
      setOccupe(false);
    }
  }

  const comptes = Object.fromEntries(
    ONGLETS_FILE.map((o) => [o.cle, tickets.filter((t) => o.statuts.includes(t.statut)).length]),
  ) as Record<string, number>;
  const ongletActif = ONGLETS_FILE.find((o) => o.cle === onglet) ?? ONGLETS_FILE[0];
  const visibles = tickets.filter((t) => ongletActif.statuts.includes(t.statut));
  const ordre = visibles.map((t) => t.id);
  const selectionnes = tickets.filter((t) => choisis.has(t.id));
  const supprimables = selectionnes.filter((t) => peutSupprimer(t.statut)).map((t) => t.id);
  const aResoudre = selectionnes.filter((t) => t.statut === "ouvert" || t.statut === "en_cours").map((t) => t.id);
  const aClore = selectionnes.filter((t) => t.statut !== "clos" && t.statut !== "archive").map((t) => t.id);
  const aArchiver = selectionnes.filter((t) => t.statut !== "archive").map((t) => t.id);
  const visiblesChoisis = ordre.filter((id) => choisis.has(id)).length;

  async function gesteGroupe(ids: string[], corps: Record<string, unknown>, mots: { verbe: string; participe: string; suite?: string }) {
    setConfirmation(null);
    const bilan = await groupe.lancer(ids, (id) => agirSur({ ...corps, ticket: id }), { ...mots, nom: NOM });
    setChoisis(new Set(bilan.refus.map((r) => r.id)));
    await charger();
  }

  return (
    <section className="rounded-2xl border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <span className="text-ink-muted">
            <LifeBuoy className="size-4" />
          </span>
          Demandes des clients
        </h2>
        <span className="text-xs text-ink-muted">
          {comptes.a_traiter > 0 ? `${comptes.a_traiter} à traiter` : "Rien à traiter"}
        </span>
      </header>

      <div role="tablist" aria-label="Filtrer par état" className="flex flex-wrap gap-1.5 border-b border-line px-5 py-3">
        {ONGLETS_FILE.map((o) => {
          const actif = o.cle === onglet;
          return (
            <button
              key={o.cle}
              type="button"
              role="tab"
              aria-selected={actif}
              onClick={() => {
                setOnglet(o.cle);
                setChoisis(new Set());
                setConfirmation(null);
              }}
              className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                actif ? "bg-accent text-white" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {o.libelle}
              <span className={`ml-1.5 tabular-nums ${actif ? "text-white/70" : "text-ink-faint"}`}>{comptes[o.cle] ?? 0}</span>
            </button>
          );
        })}
      </div>

      {visibles.length > 0 ? (
        <div className="flex items-center gap-2 border-b border-line px-3 py-1">
          <CaseSelection
            coche={visiblesChoisis === ordre.length}
            partiel={visiblesChoisis > 0}
            libelle={visiblesChoisis === ordre.length ? "Tout désélectionner" : "Tout sélectionner"}
            onChange={() => setChoisis(toutOuRien(choisis, ordre))}
          />
          <span className="text-[11px] text-ink-faint">{choisis.size === 0 ? "Cochez pour agir sur plusieurs demandes" : ""}</span>
        </div>
      ) : null}

      <BarreSelection
        nombre={choisis.size}
        nom={NOM}
        onVider={() => {
          setChoisis(new Set());
          setConfirmation(null);
        }}
        avancement={groupe.avancement}
        avis={groupe.avis}
        onFermerAvis={groupe.fermerAvis}
        actions={
          <>
            {aResoudre.length > 0 ? (
              <Button
                variant="ghost"
                icon={CheckCircle2}
                onClick={() => void gesteGroupe(aResoudre, { action: "statut", statut: "resolu" }, { verbe: "Résolution", participe: "marqué", suite: "résolue(s)" })}
              >
                Marquer résolu ({aResoudre.length})
              </Button>
            ) : null}
            {aClore.length > 0 ? (
              <Button variant={confirmation === "clos" ? "secondary" : "ghost"} icon={Lock} onClick={() => setConfirmation((c) => (c === "clos" ? null : "clos"))}>
                Clôturer ({aClore.length})
              </Button>
            ) : null}
            {aArchiver.length > 0 ? (
              <Button variant={confirmation === "archive" ? "secondary" : "ghost"} icon={Archive} onClick={() => setConfirmation((c) => (c === "archive" ? null : "archive"))}>
                Archiver ({aArchiver.length})
              </Button>
            ) : null}
            {supprimables.length > 0 ? (
              <Button variant="danger" icon={Trash2} onClick={() => setConfirmation((c) => (c === "supprimer" ? null : "supprimer"))}>
                Supprimer ({supprimables.length})
              </Button>
            ) : null}
          </>
        }
        panneau={
          confirmation === "clos" ? (
            <ConfirmationGroupee
              question={`Clôturer ${aClore.length} demande${aClore.length > 1 ? "s" : ""} ?`}
              precision="Le client pourra encore les lire, mais plus y répondre : une suite sera une nouvelle demande."
              libelleConfirmer="Clôturer"
              enCours={Boolean(groupe.avancement)}
              onConfirmer={() => void gesteGroupe(aClore, { action: "statut", statut: "clos" }, { verbe: "Clôture", participe: "clôturé" })}
              onRenoncer={() => setConfirmation(null)}
            />
          ) : confirmation === "archive" ? (
            <ConfirmationGroupee
              question={`Archiver ${aArchiver.length} demande${aArchiver.length > 1 ? "s" : ""} ?`}
              precision="Rangées hors de la file, sans être supprimées. Le client les lit comme des demandes clôturées."
              libelleConfirmer="Archiver"
              enCours={Boolean(groupe.avancement)}
              onConfirmer={() => void gesteGroupe(aArchiver, { action: "statut", statut: "archive" }, { verbe: "Archivage", participe: "archivé" })}
              onRenoncer={() => setConfirmation(null)}
            />
          ) : confirmation === "supprimer" ? (
            <ConfirmationGroupee
              question={`Supprimer ${supprimables.length} demande${supprimables.length > 1 ? "s" : ""} ?`}
              precision={`${
                selectionnes.length > supprimables.length
                  ? `${selectionnes.length - supprimables.length} ${selectionnes.length - supprimables.length > 1 ? "sont écartées" : "est écartée"} (seule une demande close ou archivée se supprime). `
                  : ""
              }Les messages disparaissent avec. Cette action ne se défait pas.`}
              libelleConfirmer="Oui, supprimer"
              danger
              enCours={Boolean(groupe.avancement)}
              onConfirmer={() => void gesteGroupe(supprimables, { action: "supprimer" }, { verbe: "Suppression", participe: "supprimé" })}
              onRenoncer={() => setConfirmation(null)}
            />
          ) : undefined
        }
      />

      <div className="p-5">
        {erreur ? (
          <p className="mb-3 rounded-lg border border-danger/40 bg-danger-soft p-3 text-xs text-ink">{erreur}</p>
        ) : null}

        {chargement ? (
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" /> Chargement…
          </p>
        ) : visibles.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {tickets.length === 0
              ? "Aucune demande. Les tickets ouverts depuis « Réglages → Support client » arrivent ici."
              : `Aucune demande dans « ${ongletActif.libelle} ».`}
          </p>
        ) : (
          <ul className="space-y-2">
            {visibles.map((t) => {
              const etat = ETATS[t.statut];
              const Icone = etat.icone;
              const deplie = ouvert === t.id;
              const coche = choisis.has(t.id);
              return (
                <li key={t.id} className={`overflow-hidden rounded-xl border transition-colors ${coche ? "border-accent/40 bg-accent-soft/40" : "border-line"}`}>
                  <div className="flex items-center gap-1 pl-2">
                    <CaseSelection coche={coche} libelle={`Sélectionner « ${t.sujet} »`} onChange={() => setChoisis(basculerChoix(choisis, t.id))} />
                    <button
                      type="button"
                      onClick={() => {
                        setOuvert(deplie ? null : t.id);
                        setReponse("");
                        setSuppressionDemandee(null);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-3 text-left transition-colors hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">{t.sujet}</span>
                        <span className="mt-0.5 block truncate text-xs text-ink-muted">
                          {t.entreprise} · {t.auteurNom} · {CATEGORIES[t.categorie] ?? t.categorie} · {quand(t.majLe)}
                        </span>
                      </span>
                      <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${etat.classes}`}>
                        <Icone className="size-3.5" />
                        {LIBELLES_EXPLOITANT[t.statut]}
                      </span>
                    </button>
                  </div>

                  {deplie ? (
                    <div className="space-y-3 border-t border-line bg-surface-2/50 p-3">
                      {/* ⚠️  L'écran d'origine et l'adresse sont affichés : ce sont
                              les deux choses qu'on redemande sinon, et chaque
                              aller-retour coûte une journée au client. */}
                      <p className="text-xs text-ink-faint">
                        {t.auteurEmail}
                        {t.ecran ? ` · depuis ${t.ecran}` : ""} · ouvert le {quand(t.creeLe)}
                      </p>

                      {t.messages.map((m) => (
                        <div key={m.id} className={`rounded-lg border p-3 ${m.deLexploitant ? "border-accent/30 bg-accent-soft" : "border-line bg-surface"}`}>
                          <p className="text-xs font-semibold text-ink-muted">
                            {m.auteurNom} · {quand(m.creeLe)}
                          </p>
                          <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-wrap text-ink">{m.corps}</p>
                        </div>
                      ))}

                      <textarea
                        value={reponse}
                        onChange={(e) => setReponse(e.target.value)}
                        rows={3}
                        maxLength={5000}
                        placeholder={accepteReponse(t.statut) ? "Votre réponse au client…" : "Un dernier mot au client (la demande reste close)…"}
                        className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={occupe || reponse.trim().length < 2}
                          onClick={async () => {
                            const ok = await agir({ action: "repondre", ticket: t.id, message: reponse });
                            if (ok) setReponse("");
                          }}
                          className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-40"
                        >
                          <Send className="size-3.5" /> Répondre
                        </button>

                        {/* Une seule action colorée par bloc : les changements
                            d'état restent discrets, la réponse est le geste attendu. */}
                        {(["ouvert", "en_cours", "resolu", "clos", "archive"] as const).map((s) =>
                          s === t.statut ? null : (
                            <button
                              key={s}
                              type="button"
                              disabled={occupe}
                              onClick={() => void agir({ action: "statut", ticket: t.id, statut: s })}
                              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40"
                            >
                              {s === "clos" ? "Clôturer" : s === "archive" ? "Archiver" : `Marquer « ${LIBELLES_EXPLOITANT[s]} »`}
                            </button>
                          ),
                        )}

                        {peutSupprimer(t.statut) ? (
                          <button
                            type="button"
                            disabled={occupe}
                            onClick={() => setSuppressionDemandee((d) => (d === t.id ? null : t.id))}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-transparent bg-[var(--color-danger-soft)] px-3 py-1.5 text-xs font-medium text-[var(--color-danger)] transition-colors hover:bg-[var(--color-danger)] hover:text-white disabled:opacity-40"
                          >
                            <Trash2 className="size-3.5" /> Supprimer
                          </button>
                        ) : null}
                      </div>

                      {suppressionDemandee === t.id ? (
                        <div className="rounded-lg border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] p-3">
                          <ConfirmationGroupee
                            question="Supprimer définitivement cette demande ?"
                            precision="Ses messages disparaissent avec. Cette action ne se défait pas."
                            libelleConfirmer="Oui, supprimer"
                            danger
                            enCours={occupe}
                            onConfirmer={async () => {
                              const ok = await agir({ action: "supprimer", ticket: t.id });
                              if (ok) {
                                setSuppressionDemandee(null);
                                setOuvert(null);
                              }
                            }}
                            onRenoncer={() => setSuppressionDemandee(null)}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
