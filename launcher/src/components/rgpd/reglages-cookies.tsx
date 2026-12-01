"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";

import { useConsentement } from "@/components/rgpd/consentement-provider";
import {
  COOKIES_NECESSAIRES,
  COOKIES_PAR_FINALITE,
  FINALITES,
  type Finalite,
} from "@/lib/rgpd/consentement";

/**
 * Le panneau de réglage fin, partagé par la bannière et la page « Cookies ».
 *
 * Un seul composant pour les deux : deux écrans de réglage divergeraient, et
 * c'est exactement le genre d'écart qui finit par faire enregistrer un choix
 * différent de celui qui a été affiché.
 */

function Interrupteur({
  actif,
  verrouille,
  onChange,
  libelle,
}: {
  actif: boolean;
  verrouille?: boolean;
  onChange: (v: boolean) => void;
  libelle: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={actif}
      aria-label={libelle}
      disabled={verrouille}
      onClick={() => onChange(!actif)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
        verrouille
          ? "cursor-not-allowed bg-surface-2"
          : actif
            ? "bg-accent"
            : "bg-surface-2 hover:bg-line-strong"
      }`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow-sm transition-[left] ${
          actif ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

function TableauCookies({
  cookies,
}: {
  cookies: { nom: string; emetteur: string; role: string; duree: string }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-line text-left text-ink-faint">
            <th className="py-1.5 pr-3 font-medium">Nom</th>
            <th className="py-1.5 pr-3 font-medium">Émetteur</th>
            <th className="py-1.5 pr-3 font-medium">Rôle</th>
            <th className="py-1.5 font-medium">Durée</th>
          </tr>
        </thead>
        <tbody>
          {cookies.map((c) => (
            <tr key={c.nom} className="border-b border-line last:border-0 align-top">
              <td className="py-1.5 pr-3 font-mono text-[11px] text-ink">{c.nom}</td>
              <td className="py-1.5 pr-3 text-ink-muted">{c.emetteur}</td>
              <td className="py-1.5 pr-3 text-ink-muted">{c.role}</td>
              <td className="py-1.5 whitespace-nowrap text-ink-muted">{c.duree}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReglagesCookies({
  onEnregistre,
  compact = false,
}: {
  onEnregistre?: () => void;
  /** Dans la bannière : on masque le détail des cookies, trop long. */
  compact?: boolean;
}) {
  const { actif, enregistrer, consentement } = useConsentement();
  const [brouillon, setBrouillon] = useState<Record<Finalite, boolean>>(actif);

  useEffect(() => {
    // Rejoue l'état si le choix change ailleurs (bannière et page ouvertes).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBrouillon(actif);
  }, [actif]);

  return (
    <div className="space-y-4">
      {/* ── Nécessaires : montrés, jamais négociables ─────────────────────── */}
      <div className="rounded-xl border border-line bg-surface p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Cookies strictement nécessaires
            </h3>
            <p className="mt-1 text-[13px] text-ink-muted">
              Ils font fonctionner le service : ils vous gardent connecté et
              protègent vos formulaires. Sans eux, le logiciel ne peut pas
              fonctionner ; ils ne servent à rien d&apos;autre et ne suivent
              personne.
            </p>
          </div>
          <Interrupteur
            actif
            verrouille
            onChange={() => {}}
            libelle="Cookies nécessaires, toujours actifs"
          />
        </div>
        {!compact ? (
          <div className="mt-3 border-t border-line pt-3">
            <TableauCookies cookies={COOKIES_NECESSAIRES} />
          </div>
        ) : null}
      </div>

      {/* ── Les finalités soumises à choix ────────────────────────────────── */}
      {FINALITES.map((f) => (
        <div key={f.cle} className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-ink">{f.titre}</h3>
              <p className="mt-1 text-[13px] text-ink-muted">
                {compact ? f.resume : f.detail}
              </p>
              {!f.consentementRequis ? (
                <p className="mt-1.5 text-[12px] text-ink-faint">
                  Activée par défaut : cette mesure reste interne et anonyme, ce que
                  la réglementation dispense de consentement. Vous pouvez la couper
                  ici.
                </p>
              ) : null}
            </div>
            <Interrupteur
              actif={brouillon[f.cle]}
              onChange={(v) => setBrouillon((b) => ({ ...b, [f.cle]: v }))}
              libelle={f.titre}
            />
          </div>
          {!compact ? (
            <div className="mt-3 border-t border-line pt-3">
              <TableauCookies cookies={COOKIES_PAR_FINALITE[f.cle]} />
            </div>
          ) : null}
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            enregistrer(brouillon);
            onEnregistre?.();
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
        >
          <Check className="size-4" />
          Enregistrer mes choix
        </button>
        {consentement ? (
          <span className="text-[12px] text-ink-faint">
            Dernier choix enregistré le{" "}
            {new Date(consentement.date).toLocaleDateString("fr-FR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            .
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Bouton « tout refuser », strictement au même niveau que « tout accepter ». */
export function BoutonToutRefuser({ className = "" }: { className?: string }) {
  const { toutRefuser } = useConsentement();
  return (
    <button
      type="button"
      onClick={toutRefuser}
      className={`inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-[13px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-2 ${className}`}
    >
      <X className="size-4" />
      Tout refuser
    </button>
  );
}
