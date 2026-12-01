"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, SearchCheck } from "lucide-react";
import { Section } from "@/components/erp/section";
import { Field, Input, inputClasses } from "@/components/erp/field";
import { COUT_ETUDE, ETAPES_TOTAL, SECTIONS_ETUDE } from "@/config/marketseek";

/**
 * Le formulaire de lancement.
 *
 * ── Trois questions, pas un cahier des charges ──────────────────────────────
 *
 * Quoi, où, pour décider quoi. C'est ce dont le plan de recherche a besoin ;
 * le reste — la structure du rapport, les sections, les requêtes — est décidé
 * par le module, toujours de la même façon. Un formulaire plus long ferait
 * hésiter, et une étude qu'on ne lance pas ne sert à rien.
 *
 * ── Le prix, avant le clic ─────────────────────────────────────────────────
 *
 * Fixe, affiché, et comparé au solde : un bouton qui débite sans le dire est
 * le geste qu'on reproche à tous les logiciels à crédits.
 */
export function NouvelleEtude({
  donneesPossibles,
  solde,
}: {
  donneesPossibles: boolean;
  solde: number;
}) {
  const router = useRouter();
  const [sujet, setSujet] = useState("");
  const [perimetre, setPerimetre] = useState("");
  const [objectif, setObjectif] = useState("");
  const [avecDonnees, setAvecDonnees] = useState(donneesPossibles);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  const insuffisant = solde < COUT_ETUDE;

  async function lancer() {
    setRefus(null);
    if (sujet.trim().length < 3) {
      setRefus("Dites-nous quel marché étudier — un produit, un service, un secteur.");
      return;
    }
    setEnvoi(true);
    try {
      const r = await fetch("/api/marketseek", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sujet, perimetre, objectif, avecDonnees }),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRefus(c?.message ?? c?.error ?? "L'étude n'a pas pu être lancée.");
        return;
      }
      router.push(`/marketseek/${c.id}`);
    } catch {
      setRefus("L'étude n'a pas pu être lancée.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="space-y-6">
      <Section title="Le marché à étudier" visite="marketseek-sujet">
        <div className="space-y-4">
          <Field label="Sujet" required hint="Un produit, un service ou un secteur. Précis : « fenêtres aluminium sur mesure » vaut mieux que « menuiserie ».">
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                value={sujet}
                onChange={(e) => setSujet(e.target.value)}
                placeholder="Ex. : fenêtres aluminium sur mesure pour les particuliers"
                maxLength={200}
              />
            )}
          </Field>
          <Field label="Périmètre" hint="Une zone, un pays, une région. Vide : la France.">
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                value={perimetre}
                onChange={(e) => setPerimetre(e.target.value)}
                placeholder="Ex. : Normandie et Bretagne"
                maxLength={200}
              />
            )}
          </Field>
          <Field
            label="La décision à éclairer"
            hint="Ce que vous voulez trancher. Les recommandations y répondront directement."
          >
            {({ id, invalid }) => (
              <textarea
                id={id}
                rows={3}
                value={objectif}
                onChange={(e) => setObjectif(e.target.value)}
                placeholder="Ex. : faut-il ouvrir une deuxième agence à Caen l'an prochain ?"
                maxLength={2000}
                className={`${inputClasses(invalid)} resize-y`}
              />
            )}
          </Field>
        </div>
      </Section>

      {donneesPossibles ? (
        <Section title="Vos données">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={avecDonnees}
              onChange={(e) => setAvecDonnees(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--color-accent)]"
            />
            <span>
              <span className="font-medium">Croiser avec les données de mon entreprise</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                Douze mois de facturation, vos principaux clients et articles, votre pipeline —
                agrégés, lus avec vos droits, jamais ligne par ligne. La synthèse dira où vous
                vous situez face à ce marché.
              </span>
            </span>
          </label>
        </Section>
      ) : null}

      <Section title="Ce que vous recevrez">
        <ul className="grid gap-1.5 text-sm text-ink-muted sm:grid-cols-2">
          {SECTIONS_ETUDE.map((s) => (
            <li key={s.cle} className="flex items-center gap-2">
              <s.icone className="size-4 shrink-0 text-accent" />
              {s.titre}
            </li>
          ))}
          <li className="flex items-center gap-2">
            <SearchCheck className="size-4 shrink-0 text-accent" />
            Synthèse, SWOT et recommandations
          </li>
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-ink-muted">
          {ETAPES_TOTAL} étapes, chacune documentée sur des pages réellement consultées. Chaque
          chiffre porte sa source ; ce qui n&apos;est pas trouvé est dit non trouvé. Comptez
          une heure au plus — vous pouvez fermer la page, l&apos;étude continue.
        </p>
      </Section>

      {refus ? (
        <p className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-ink">
          {refus}
        </p>
      ) : null}

      <div data-visite="marketseek-lancer" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-muted">
          <span className="font-semibold text-ink">{COUT_ETUDE} crédits</span>, débités
          maintenant et remboursés si l&apos;étude échoue.
          {insuffisant ? (
            <span className="block text-[var(--color-danger)]">
              Il vous en reste {solde} : rechargez avant de lancer.
            </span>
          ) : (
            <span className="block text-xs text-ink-faint">Solde actuel : {solde} crédits.</span>
          )}
        </p>
        <button
          type="button"
          onClick={() => void lancer()}
          disabled={envoi || insuffisant || sujet.trim().length < 3}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          {envoi ? <Loader2 className="size-4 animate-spin" /> : <SearchCheck className="size-4" />}
          Lancer l&apos;étude
        </button>
      </div>
    </div>
  );
}
