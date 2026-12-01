"use client";

import { useState } from "react";
import Link from "next/link";
import { Inbox, Trash2 } from "lucide-react";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { toApiError, errorMessage } from "@/lib/api-errors";
import type { RegleTri } from "@/lib/mail/tri";
import { LIBELLES_CATEGORIES } from "@/lib/mail/tri-regles";

/**
 * Les règles de tri de la messagerie : les lire, en retirer.
 *
 * ── Pourquoi on ne peut pas en AJOUTER ici ─────────────────────────────────
 *
 * Une règle se pose depuis la liste des messages, sur un message qu'on a sous
 * les yeux : on coche, « Ranger dans… », et la case « faire de même pour cet
 * expéditeur ». Un formulaire à froid ferait taper une adresse de mémoire —
 * avec une faute, la règle ne s'appliquerait jamais, et rien ne le dirait.
 * L'écran vide explique ce chemin plutôt que d'offrir un champ.
 *
 * ── Ce que « supprimer » fait aux messages déjà reçus ──────────────────────
 *
 * Ils REVIENNENT au tri automatique, tout de suite : sans cela l'écran dirait
 * « plus de règle » et rien ne bougerait dans la boîte. C'est écrit dans la
 * confirmation, parce que c'est la seule conséquence qui surprendrait.
 */
export function ReglesTri({
  initiales,
  dates,
  plusieursBoites,
}: {
  initiales: RegleTri[];
  /**
   * Les dates, déjà mises en forme PAR LE SERVEUR, indexées par règle.
   *
   * ⚠️  Pas de `toLocaleDateString` ici : ce composant est aussi rendu côté
   *     serveur, et un fuseau ou une locale différents entre les deux rendus
   *     produiraient deux textes — donc une erreur d'hydratation, visible
   *     dans la console et parfois à l'écran.
   */
  dates: Record<string, string>;
  plusieursBoites: boolean;
}) {
  const [regles, setRegles] = useState(initiales);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const cle = (r: RegleTri) => `${r.compteFrappe}\n${r.expediteur}`;

  async function supprimer(r: RegleTri) {
    if (
      !window.confirm(
        `Supprimer la règle pour ${r.expediteur} ? Ses messages, reçus et à venir, reviennent au tri automatique.`,
      )
    ) {
      return;
    }
    setEnCours(cle(r));
    setErreur(null);
    setMessage(null);
    try {
      const res = await fetch("/api/mail/regles-tri", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ compteFrappe: r.compteFrappe, expediteur: r.expediteur }),
      });
      if (!res.ok) throw await toApiError(res);
      setRegles((liste) => liste.filter((x) => cle(x) !== cle(r)));
      setMessage(
        `Règle supprimée. Les messages de ${r.expediteur} reviennent au tri automatique — comptez quelques secondes.`,
      );
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnCours(null);
    }
  }

  // Groupées par boîte, dans l'ordre rendu par le serveur (libellé, puis compte).
  const groupes = new Map<string, { titre: string; sousTitre: string | null; regles: RegleTri[] }>();
  for (const r of regles) {
    const g = groupes.get(r.compteFrappe) ?? {
      titre: r.boiteLibelle ?? r.compteFrappe,
      sousTitre: r.boiteLibelle ? r.boiteAdresse : "boîte retirée — la règle reste enregistrée",
      regles: [],
    };
    g.regles.push(r);
    groupes.set(r.compteFrappe, g);
  }

  return (
    <div className="space-y-6">
      {erreur ? (
        <p role="alert" className="rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/5 px-4 py-3 text-sm text-[var(--color-danger)]">
          {erreur}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-muted">
          {message}
        </p>
      ) : null}

      {regles.length === 0 ? (
        <Section title="Aucune règle pour l'instant">
          <div className="space-y-3 text-sm leading-relaxed text-ink-muted">
            <p>
              Le tri de votre boîte de réception est automatique : les personnes qui
              vous écrivent restent en Principale ; les confirmations, les factures
              en ligne et les alertes vont en Notifications ; les lettres
              d&apos;information en Promotions ; LinkedIn et les autres réseaux en
              Réseaux.
            </p>
            <p>
              Quand il se trompe, corrigez-le depuis vos messages : cochez un ou
              plusieurs messages, choisissez « Ranger dans un autre onglet », et
              laissez cochée la case « faire de même pour cet expéditeur ». La règle
              apparaîtra ici, et vous pourrez la supprimer.
            </p>
            <Link
              href="/mail"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-2"
            >
              <Inbox className="size-3.5" />
              Ouvrir ma messagerie
            </Link>
          </div>
        </Section>
      ) : (
        [...groupes.entries()].map(([compte, g]) => (
          <Section
            key={compte}
            title={plusieursBoites || !g.regles[0]?.boiteLibelle ? g.titre : "Vos règles"}
            description={
              plusieursBoites
                ? (g.sousTitre ?? undefined)
                : "Chaque règle vaut pour tous les messages de cet expéditeur, reçus et à venir, dans cette boîte."
            }
            flush
          >
            <ul className="divide-y divide-line">
              {g.regles.map((r) => {
                const k = cle(r);
                const date = dates[k];
                return (
                  <li key={k} className="flex items-start gap-4 px-5 py-3.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-medium text-ink">{r.expediteur}</p>
                      <p className="text-xs text-ink-muted">
                        Rangé dans{" "}
                        <span className="text-ink">{LIBELLES_CATEGORIES[r.categorie].libelle}</span>
                        {r.creeParNom ? ` — par ${r.creeParNom}` : ""}
                        {date ? `, le ${date}` : ""}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      onClick={() => void supprimer(r)}
                      disabled={enCours !== null}
                      aria-label={`Supprimer la règle pour ${r.expediteur}`}
                    >
                      <Trash2 className="size-3.5" />
                      {enCours === k ? "Suppression…" : "Supprimer"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </Section>
        ))
      )}
    </div>
  );
}
