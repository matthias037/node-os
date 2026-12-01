"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  CircleDot,
  Clock,
  LifeBuoy,
  Loader2,
  Lock,
  Send,
} from "lucide-react";
import { LIBELLES_CLIENT, accepteReponse, type StatutTicket } from "@/lib/support/statuts";

/**
 * Support client.
 *
 * ── Pourquoi une page, et pas une adresse e-mail ────────────────────────────
 *
 * Une adresse existait déjà. Elle laissait le client sans réponse à la seule
 * question qui compte quand on est bloqué : « est-ce que quelqu'un l'a lu ? ».
 * Un ticket porte un état, un fil, une date — et la réponse arrive au même
 * endroit que la demande.
 *
 * ⚠️  UN SALARIÉ NE VOIT QUE SES PROPRES DEMANDES. Un ticket peut porter sur la
 *     facturation ou sur une gêne avec un collègue : les ouvrir à toute
 *     l'entreprise ferait du support un forum interne. Le Dirigeant voit tout —
 *     c'est lui qui répond de l'abonnement. Le tri est fait côté serveur.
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
  sujet: string;
  categorie: string;
  statut: StatutTicket;
  auteurNom: string;
  creeLe: string;
  majLe: string;
  reponseNonLue: boolean;
  messages: Message[];
}

const CATEGORIES = [
  { valeur: "probleme", libelle: "Un problème", aide: "Quelque chose ne fonctionne pas." },
  { valeur: "question", libelle: "Une question", aide: "Vous ne savez pas comment faire." },
  { valeur: "suggestion", libelle: "Une suggestion", aide: "Une idée pour NØDE OS." },
  { valeur: "facturation", libelle: "Facturation", aide: "Abonnement, crédits, paiement." },
];

const ETATS: Record<Ticket["statut"], { libelle: string; classes: string; icone: typeof Clock }> = {
  ouvert: {
    libelle: "En attente",
    classes: "bg-[var(--color-warn)]/10 text-[var(--color-warn)]",
    icone: CircleDot,
  },
  en_cours: {
    libelle: "En cours",
    classes: "bg-accent-soft text-accent-strong",
    icone: Clock,
  },
  resolu: {
    libelle: LIBELLES_CLIENT.resolu,
    classes: "bg-[var(--color-ok)]/10 text-[var(--color-ok)]",
    icone: CheckCircle2,
  },
  // Close ou archivée : pour le client, c'est la même chose — une demande
  // terminée, qu'il relit mais où il n'écrit plus.
  clos: { libelle: LIBELLES_CLIENT.clos, classes: "bg-surface-2 text-ink-muted", icone: Lock },
  archive: { libelle: LIBELLES_CLIENT.archive, classes: "bg-surface-2 text-ink-muted", icone: Lock },
};

function quand(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

export default function PageSupport() {
  const [chargement, setChargement] = useState(true);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [reponse, setReponse] = useState("");

  // Le formulaire de création.
  const [categorie, setCategorie] = useState("question");
  const [sujet, setSujet] = useState("");
  const [message, setMessage] = useState("");
  const [envoye, setEnvoye] = useState(false);

  // ⚠️  PAS DE BLOC `catch` ICI, et ce n'est pas un oubli. `fetch()` peut lever
  //     SYNCHRONEMENT ; le corps du `catch` serait donc atteignable avant le
  //     premier `await`, et un `setState` synchrone dans un effet déclenche un
  //     rendu en cascade — que le compilateur React refuse, à juste titre. Le
  //     réseau est donc rattrapé sur la promesse, après quoi tout est
  //     asynchrone. C'est le motif des autres écrans de réglages.
  const charger = useCallback(async () => {
    try {
      const r = await fetch("/api/support", { cache: "no-store" }).catch(() => null);
      if (!r) {
        setErreur("Vos demandes n'ont pas pu être lues.");
        return;
      }
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErreur(c?.error ?? "Vos demandes n'ont pas pu être lues.");
        return;
      }
      setTickets(c.tickets ?? []);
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
      const r = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErreur(c?.error ?? "L'opération n'a pas abouti.");
        return null;
      }
      setErreur(null);
      await charger();
      return c;
    } finally {
      setOccupe(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <div>
        <Link
          href="/settings"
          className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="size-4" /> Réglages
        </Link>
        <h1 className="text-xl font-bold text-ink">Support client</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Posez votre question ici. Vous suivrez la réponse au même endroit —
          inutile de surveiller votre boîte mail.
        </p>
      </div>

      {erreur ? (
        <p className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] p-3 text-sm text-ink">
          {erreur}
        </p>
      ) : null}

      {/* ── Ouvrir une demande ─────────────────────────────────────────────
          En PREMIER, et non sous la liste : quelqu'un qui ouvre cette page est
          bloqué. Lui faire d'abord parcourir son historique serait lui demander
          de patienter avant de parler. */}
      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
          <LifeBuoy className="size-4" /> Nouvelle demande
        </h2>

        {envoye ? (
          <div className="flex items-start gap-3 rounded-xl border border-[var(--color-ok)]/30 bg-[var(--color-ok)]/5 p-4">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[var(--color-ok)]" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">Votre demande est partie.</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
                Elle apparaît ci-dessous. Vous verrez la réponse ici même, et
                l&apos;état passera à « En cours » dès que nous l&apos;aurons prise.
              </p>
              <button
                type="button"
                onClick={() => setEnvoye(false)}
                className="mt-3 text-[13px] font-semibold text-accent-strong underline-offset-2 hover:underline"
              >
                Écrire une autre demande
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              {CATEGORIES.map((c) => (
                <button
                  key={c.valeur}
                  type="button"
                  onClick={() => setCategorie(c.valeur)}
                  aria-pressed={categorie === c.valeur}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    categorie === c.valeur
                      ? "border-accent bg-accent-soft"
                      : "border-line bg-surface-2 hover:border-line-strong"
                  }`}
                >
                  <span className="block text-[13px] font-semibold text-ink">{c.libelle}</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">{c.aide}</span>
                </button>
              ))}
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink-muted">Objet</span>
              <input
                value={sujet}
                onChange={(e) => setSujet(e.target.value)}
                maxLength={200}
                placeholder="En quelques mots"
                className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-ink-muted">Votre message</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={5}
                maxLength={5000}
                placeholder="Ce que vous vouliez faire, ce qui s'est passé, et sur quel écran."
                className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
            </label>

            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-ink-faint">
                Nous répondons sous un jour ouvré.
              </p>
              <button
                type="button"
                disabled={occupe || sujet.trim().length < 3 || message.trim().length < 10}
                onClick={async () => {
                  const r = await agir({
                    action: "ouvrir",
                    sujet,
                    message,
                    categorie,
                    // ⚠️  L'écran d'origine part avec la demande. C'est ce qui
                    //     évite le premier aller-retour, celui qui coûte une
                    //     journée : « sur quelle page étiez-vous ? »
                    ecran: typeof window === "undefined" ? "" : window.location.pathname,
                  });
                  if (r) {
                    setSujet("");
                    setMessage("");
                    setEnvoye(true);
                  }
                }}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-[13px] font-bold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-40"
              >
                {occupe ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                Envoyer
              </button>
            </div>
          </>
        )}
      </section>

      {/* ── Mes demandes ───────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-ink">Vos demandes</h2>

        {chargement ? (
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" /> Chargement…
          </p>
        ) : tickets.length === 0 ? (
          <p className="rounded-xl border border-line bg-surface-2 p-4 text-[13px] leading-relaxed text-ink-muted">
            Vous n&apos;avez encore rien demandé. Vos échanges avec le support
            resteront ici, avec leurs réponses.
          </p>
        ) : (
          <ul className="space-y-2">
            {tickets.map((t) => {
              const etat = ETATS[t.statut];
              const Icone = etat.icone;
              const deplie = ouvert === t.id;
              return (
                <li key={t.id} className="overflow-hidden rounded-2xl border border-line bg-surface">
                  <button
                    type="button"
                    onClick={() => {
                      const suivant = deplie ? null : t.id;
                      setOuvert(suivant);
                      setReponse("");
                      // Ouvrir le fil vaut lecture : la pastille disparaît.
                      if (suivant && t.reponseNonLue) void agir({ action: "lu", ticket: t.id });
                    }}
                    className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-ink">
                          {t.sujet}
                        </span>
                        {t.reponseNonLue ? (
                          <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-ink">
                            Réponse
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-xs text-ink-muted">
                        {quand(t.creeLe)} · {t.messages.length} message
                        {t.messages.length > 1 ? "s" : ""}
                      </span>
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${etat.classes}`}
                    >
                      <Icone className="size-3.5" />
                      {etat.libelle}
                    </span>
                  </button>

                  {deplie ? (
                    <div className="space-y-3 border-t border-line p-4">
                      {t.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl border p-3 ${
                            m.deLexploitant
                              ? "border-accent/30 bg-accent-soft"
                              : "border-line bg-surface-2"
                          }`}
                        >
                          <p className="text-xs font-semibold text-ink-muted">
                            {m.auteurNom} · {quand(m.creeLe)}
                          </p>
                          <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-wrap text-ink">
                            {m.corps}
                          </p>
                        </div>
                      ))}

                      {accepteReponse(t.statut) ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <textarea
                          value={reponse}
                          onChange={(e) => setReponse(e.target.value)}
                          rows={2}
                          maxLength={5000}
                          placeholder="Ajouter une précision…"
                          className="flex-1 resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          disabled={occupe || reponse.trim().length < 2}
                          onClick={async () => {
                            const r = await agir({
                              action: "repondre",
                              ticket: t.id,
                              message: reponse,
                            });
                            if (r) setReponse("");
                          }}
                          className="inline-flex shrink-0 items-center justify-center gap-2 self-end rounded-xl border border-line-strong px-4 py-2 text-[13px] font-semibold text-ink transition-colors hover:bg-surface-2 disabled:opacity-40"
                        >
                          <Send className="size-4" /> Répondre
                        </button>
                      </div>
                      ) : (
                        <p className="text-xs text-ink-faint">
                          Cette demande est clôturée. Pour une suite, ouvrez une nouvelle demande.
                        </p>
                      )}

                      {/* ⚠️  On ne propose PAS au client de clore lui-même sa
                              demande. « Résolu » est un constat du support, pas
                              une case à cocher : un client qui referme par
                              politesse un problème non réglé disparaît de la
                              file sans que personne ne s'en aperçoive. */}
                      {t.statut === "resolu" ? (
                        <p className="text-xs text-ink-faint">
                          Cette demande est marquée résolue. Écrivez ici si ce
                          n&apos;est pas le cas : elle rouvrira.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
