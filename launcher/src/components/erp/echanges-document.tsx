"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Paperclip, Send } from "lucide-react";
import { Section } from "@/components/erp/section";
import { Avatar } from "@/components/mail/avatar";

/**
 * Les e-mails rattachés à un document, sur sa fiche.
 *
 * ── Pourquoi une route NØDE OS, et non `lib/erp/api.ts` ─────────────────────
 *
 * ⚠️  Le reste de la fiche interroge Frappe depuis le navigateur, avec le `sid`
 *     du client — et c'est juste, les permissions d'ERPNext y font le travail.
 *     Pas ici : le `sid` d'un salarié ne rend AUCUNE `Communication`. Les rôles
 *     sur ce doctype sont étroits (System Manager, Inbox User, « All » avec
 *     `if_owner`), et Frappe pose en outre une condition de requête qui limite
 *     la liste aux comptes e-mail de l'utilisateur.
 *
 *     Vérifié en direct : un profil `Sales User` obtient 0 ligne là où
 *     l'Administrateur en obtient une, y compris en filtrant sur un Contact
 *     qu'il a le droit de lire.
 *
 *     Branché sur le navigateur, ce bloc afficherait donc TOUT au Dirigeant et
 *     RIEN à ses salariés. Et comme les deux voient la même page, la différence
 *     passerait pour un défaut d'affichage intermittent — le genre de bug qu'on
 *     cherche des semaines.
 *
 * ── Rattachés, ET trouvés par adresse ──────────────────────────────────────
 *
 * Sur une piste, une affaire, un contact ou un client, la route ajoute aux
 * messages rattachés ceux reçus de ses adresses ou envoyés à elles — dans les
 * seules boîtes que la personne peut lire (`lib/mail/echanges.ts`). Sans eux,
 * ce bloc ne paraissait sur aucune piste : un message de client n'est presque
 * jamais rattaché.
 *
 * ── Chargé APRÈS le document ────────────────────────────────────────────────
 *
 * Un devis doit s'afficher même quand le serveur de messagerie du client est
 * lent ou en panne. Ce bloc arrive ensuite, et dit « indisponible » plutôt que
 * « aucun échange » quand il n'a pas pu regarder : affirmer qu'un client n'a
 * jamais répondu alors qu'on n'a pas su lire est précisément le genre de
 * mensonge qui déclenche une relance de trop.
 */

interface Echange {
  id: string;
  objet: string;
  expediteur: string;
  expediteurNom: string | null;
  date: string;
  recu: boolean;
  piecesJointes: boolean;
  ouvertureSignalee: boolean;
}

export function EchangesDocument({ doctype, nom }: { doctype: string; nom: string }) {
  const [etat, setEtat] = useState<"chargement" | "ok" | "indisponible">("chargement");
  const [messages, setMessages] = useState<Echange[]>([]);
  const [adresses, setAdresses] = useState<string[]>([]);

  useEffect(() => {
    let annule = false;
    const params = new URLSearchParams({ doctype, nom });
    void fetch(`/api/mail/document?${params.toString()}`, { cache: "no-store" })
      .then(async (r) => {
        if (annule) return;
        if (!r.ok) {
          setEtat("indisponible");
          return;
        }
        const d = (await r.json()) as { messages?: Echange[]; adresses?: string[] };
        setMessages(d.messages ?? []);
        setAdresses(d.adresses ?? []);
        setEtat("ok");
      })
      .catch(() => {
        if (!annule) setEtat("indisponible");
      });
    return () => {
      annule = true;
    };
  }, [doctype, nom]);

  // Rien à montrer et rien à dire : on n'affiche pas une section vide sur la
  // fiche d'un document dont personne n'a jamais parlé par e-mail.
  if (etat === "ok" && messages.length === 0) return null;
  if (etat === "chargement") return null;

  return (
    <Section title={etat === "ok" ? `Échanges · ${messages.length >= 30 ? "30 derniers" : messages.length}` : "Échanges"} delay={2}>
      {etat === "indisponible" ? (
        <p className="py-2 text-[13px] text-ink-muted">
          Les e-mails rattachés à ce document n&apos;ont pas pu être lus. Ce
          n&apos;est pas une absence d&apos;échanges : réessayez dans un instant.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {messages.map((m) => (
            <li key={m.id}>
              <Link
                href={`/mail/${encodeURIComponent(m.id)}`}
                className="-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-2.5 transition-colors hover:bg-surface-2"
              >
                {/* La pastille du correspondant, à sa couleur — la même que dans NØDE Mail. */}
                {m.recu ? (
                  <Avatar nom={m.expediteurNom} adresse={m.expediteur} />
                ) : (
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">
                    <Send className="size-3.5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[13px] font-semibold text-ink">
                      {m.recu ? m.expediteurNom || m.expediteur : "Envoyé"}
                    </span>
                    {m.piecesJointes ? (
                      <Paperclip className="size-3 shrink-0 text-ink-faint" />
                    ) : null}
                    {/* Le signal d'ouverture, résumé — la fiche du message porte la
                        phrase complète, qui dit ce que ce signal vaut vraiment. */}
                    {!m.recu && m.ouvertureSignalee ? (
                      <span className="text-[11px] text-[var(--color-ok)]">
                        ouverture signalée
                      </span>
                    ) : null}
                    <span className="ml-auto shrink-0 text-[11px] tabular-nums text-ink-faint">
                      {quand(m.date)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-ink-muted">{m.objet}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {etat === "ok" && adresses[0] ? (
        <Link
          href={`/mail?${new URLSearchParams({ cat: "tous", q: adresses[0] }).toString()}`}
          className="mt-2 inline-flex text-[12px] font-medium text-ink-muted hover:text-ink hover:underline"
        >
          Tout voir dans NØDE Mail
        </Link>
      ) : null}
    </Section>
  );
}

function quand(iso: string): string {
  const d = new Date(iso.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "2-digit" });
}
