"use client";

import { useCallback, useState } from "react";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { TYPES_SESSION } from "@/config/sessions";
import { toApiError, errorMessage } from "@/lib/api-errors";

type Visibilite = "privee" | "entreprise";

/**
 * Ce que le Dirigeant décide pour les enregistrements de son entreprise.
 *
 * ── Une règle, pas une case à cocher par session ────────────────────────────
 *
 * Il fixe un défaut PAR TYPE, appliqué à la création. Deux raisons, et elles
 * comptent plus que la commodité :
 *
 *   • une session est lisible dès l'instant où elle est créée. S'il devait
 *     trancher après coup, la fuite aurait déjà eu lieu entre les deux ;
 *   • il n'était pas dans la pièce. Il n'a pas l'information pour décider
 *     réunion par réunion, et le lui demander produirait des choix au hasard.
 */
export function SessionsConfidentialite({
  initial,
  entretiensPartages,
}: {
  initial: {
    reunion: Visibilite;
    entretien: Visibilite;
    audit: Visibilite;
    imposee: boolean;
  };
  /** Entretiens encore visibles par toute l'entreprise, en deux populations. */
  entretiensPartages: { total: number; deviendraientCoffres: number };
}) {
  const [valeurs, setValeurs] = useState(initial);
  const [enregistre, setEnregistre] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [restants, setRestants] = useState(entretiensPartages.total);

  const enregistrer = useCallback(async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/settings/sessions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(valeurs),
      });
      if (!res.ok) throw await toApiError(res);
      setEnregistre(true);
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnvoi(false);
    }
  }, [valeurs]);

  const passerEnPrive = useCallback(async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/settings/sessions", { method: "POST" });
      if (!res.ok) throw await toApiError(res);
      const { passees } = (await res.json()) as { passees: number };
      setRestants(restants - passees);
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnvoi(false);
    }
  }, [restants]);

  return (
    <Section
      title="Confidentialité des enregistrements"
      description="Qui peut lire les comptes-rendus, par type de séance. Ce choix s'applique aux nouvelles séances."
    >
      {erreur ? (
        <p className="mb-3 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {erreur}
        </p>
      ) : null}

      <div className="space-y-3">
        {TYPES_SESSION.map((t) => {
          const cle = t.id as keyof typeof valeurs;
          const v = valeurs[cle] as Visibilite;
          return (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">{t.libelle}</span>
                <span className="mt-0.5 block text-xs text-ink-muted">{t.description}</span>
              </span>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: "entreprise" as const, libelle: "Toute l'entreprise" },
                    { id: "privee" as const, libelle: "Auteur seul" },
                  ]
                ).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setValeurs({ ...valeurs, [cle]: o.id });
                      setEnregistre(false);
                    }}
                    aria-pressed={v === o.id}
                    className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                      v === o.id
                        ? "border-accent bg-accent-soft font-medium text-accent-strong"
                        : "border-line bg-surface text-ink-muted hover:border-accent/40 hover:text-ink"
                    }`}
                  >
                    {o.libelle}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <label className="mt-4 flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={valeurs.imposee}
          onChange={(e) => {
            setValeurs({ ...valeurs, imposee: e.target.checked });
            setEnregistre(false);
          }}
          className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
        />
        <span className="text-sm text-ink">
          Imposer ces réglages
          <span className="mt-0.5 block text-xs text-ink-muted">
            Vos salariés voient le choix appliqué, sans pouvoir le modifier au
            moment d&apos;enregistrer.
          </span>
        </span>
      </label>

      {/* ── Ce que le Dirigeant peut voir, dit sans détour ────────────────────
          Une page de réglages de confidentialité qui tairait la limite de son
          propre pouvoir serait exactement le genre de silence qui se retourne
          contre l'éditeur. */}
      <p className="mt-4 rounded-xl border border-line bg-surface-2 px-4 py-3 text-xs leading-relaxed text-ink-muted">
        Vous pouvez lire les séances privées de votre entreprise — vous êtes
        responsable de ces données. <strong className="font-medium text-ink">
        Une exception :</strong> un entretien qu&apos;un salarié enregistre sur
        lui-même vous reste inaccessible. Vous en voyez l&apos;existence et
        pouvez le supprimer à sa demande, sans pouvoir l&apos;écouter. Chacune de
        vos lectures et écoutes est consignée dans le journal ci-dessous.
      </p>

      {restants > 0 ? (
        <div className="mt-4 rounded-xl border border-[var(--color-warn)]/30 bg-surface px-4 py-3">
          <p className="text-sm text-ink">
            {restants} entretien{restants > 1 ? "s" : ""} enregistré
            {restants > 1 ? "s" : ""} avant ce réglage {restants > 1 ? "restent" : "reste"}{" "}
            visible{restants > 1 ? "s" : ""}{" "}par toute l&apos;entreprise.
          </p>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Ils l&apos;étaient déjà, et ont pu être lus : les passer en privé
            maintenant ne réécrit pas le passé, mais arrête la diffusion.
          </p>
          {/* ⚠️  Dit AVANT le clic, et non découvert après. Les séances qu'un
              salarié a enregistrées sur lui-même deviendraient définitivement
              illisibles pour la direction : elles sont donc exclues du lot, et
              on explique pourquoi plutôt que de les traiter en silence. */}
          {entretiensPartages.deviendraientCoffres > 0 ? (
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              {entretiensPartages.deviendraientCoffres} d&apos;entre{" "}
              {entretiensPartages.deviendraientCoffres > 1 ? "eux ont" : "eux a"} été
              enregistré{entretiensPartages.deviendraientCoffres > 1 ? "s" : ""} par la
              personne elle-même : {entretiensPartages.deviendraientCoffres > 1 ? "ils ne seront pas basculés" : "il ne sera pas basculé"}.
              Les passer en privé vous en retirerait l&apos;accès sans retour
              possible — cela se règle avec la personne concernée.
            </p>
          ) : null}
          <Button
            variant="secondary"
            onClick={() => void passerEnPrive()}
            disabled={envoi}
          >
            Passer ces entretiens en privé
          </Button>
        </div>
      ) : null}

      <div className="mt-4 flex items-center gap-3">
        <Button onClick={() => void enregistrer()} disabled={envoi}>
          {envoi ? "Enregistrement…" : "Enregistrer"}
        </Button>
        {enregistre ? (
          <span className="text-xs text-[var(--color-ok)]">Réglages enregistrés.</span>
        ) : null}
      </div>
    </Section>
  );
}
