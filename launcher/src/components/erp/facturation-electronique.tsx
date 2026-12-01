"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, FlaskConical, Send } from "lucide-react";

import { Button } from "@/components/erp/button";
import { PastilleFacture } from "@/components/erp/pastille-facture";
import { Section } from "@/components/erp/section";
import { decrireEtat } from "@/lib/facturation-electronique/etats";
import type { ConnexionPlateforme } from "@/lib/facturation-electronique/connexion";
import type { FactureSuivie } from "@/lib/facturation-electronique/depot";

/**
 * Le bloc « facturation électronique » de la fiche d'une facture de vente.
 *
 * ── Il ne s'affiche que s'il a quelque chose à dire ─────────────────────────
 *
 * Plateforme non branchée sur le serveur, forfait sans gestion : le bloc est
 * ABSENT. Un bouton qui mènerait à un refus serait une fausse promesse, et la
 * fiche d'une facture n'est pas l'endroit où vendre une option.
 *
 * ── Un refus se lit, il ne se devine pas ────────────────────────────────────
 *
 * Quand la facture ne peut pas partir, chaque raison est listée dans la langue
 * de celui qui doit la corriger : le SIREN du client manque, la société n'a pas
 * dit ce qu'elle vend… C'est ce que la plateforme, elle, répondrait par un code
 * de règle et un chemin XPath.
 */

interface Etat {
  configuree: boolean;
  dirigeant: boolean;
  connexion: ConnexionPlateforme | null;
  facture: FactureSuivie | null;
}

const dateHeure = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function FacturationElectroniqueFiche({ nom, validee }: { nom: string; validee: boolean }) {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [problemes, setProblemes] = useState<string[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [unites, setUnites] = useState<string[]>([]);

  /** Lit l'état sans rien écrire : c'est l'appelant qui décide quoi en faire. */
  const lire = useCallback(async (): Promise<Etat | null> => {
    try {
      const res = await fetch(
        `/api/facturation-electronique/etat?document=${encodeURIComponent(nom)}`,
        { cache: "no-store" },
      );
      // 403 : forfait sans gestion. Le bloc reste absent, sans message.
      return res.ok ? ((await res.json()) as Etat) : null;
    } catch {
      // Un bloc d'appoint ne casse pas la fiche.
      return null;
    }
  }, [nom]);

  useEffect(() => {
    let annule = false;
    lire().then((e) => {
      if (!annule && e) setEtat(e);
    });
    return () => {
      annule = true;
    };
  }, [lire]);

  const envoyer = useCallback(async () => {
    setEnvoi(true);
    setProblemes([]);
    setErreur(null);
    try {
      const res = await fetch("/api/facturation-electronique/envoyer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facture: nom }),
      });
      const j = (await res.json()) as {
        message?: string;
        problemes?: string[];
        unitesInconnues?: string[];
      };
      if (!res.ok) {
        if (Array.isArray(j.problemes) && j.problemes.length) setProblemes(j.problemes);
        setErreur(j.message ?? "L'envoi n'a pas abouti.");
        return;
      }
      setUnites(j.unitesInconnues ?? []);
      const frais = await lire();
      if (frais) setEtat(frais);
    } catch {
      setErreur("L'envoi n'a pas abouti. Vérifiez votre connexion et réessayez.");
    } finally {
      setEnvoi(false);
    }
  }, [lire, nom]);

  if (!etat || !etat.configuree) return null;
  const { connexion, facture } = etat;

  // Pas encore reliée : on le dit une fois, sobrement, à qui peut y remédier.
  if (!connexion) {
    if (!validee) return null;
    return (
      <Section title="Facturation électronique" delay={1}>
        <p className="text-sm leading-relaxed text-ink-muted">
          Votre espace n&apos;est pas relié à une plateforme agréée : cette facture ne peut
          pas encore partir par ce canal.{" "}
          {etat.dirigeant ? (
            <Link href="/settings/facturation-electronique" className="font-medium text-ink underline underline-offset-2">
              Relier l&apos;espace
            </Link>
          ) : (
            "Votre Dirigeant peut le relier depuis les paramètres."
          )}
        </p>
      </Section>
    );
  }

  const bacASable = connexion.environnement === "sandbox";

  return (
    <Section
      title="Facturation électronique"
      description={
        facture
          ? "Transmise par la plateforme agréée. Les étapes se mettent à jour toutes les quelques minutes."
          : "Envoyez cette facture à votre client par la plateforme agréée : elle y est contrôlée, acheminée, et déclarée à l'administration."
      }
      action={facture ? <PastilleFacture etat={facture.etat} /> : undefined}
      delay={1}
    >
      <div className="space-y-3">
        {bacASable ? (
          <p className="flex items-start gap-2 rounded-xl border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/5 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            <span>
              <strong className="font-medium">Bac à sable.</strong> L&apos;envoi part entre les
              entreprises fictives de la plateforme, sous leur nom : vos lignes, votre TVA
              et vos totaux y sont jugés, mais rien n&apos;arrive à votre client.
            </span>
          </p>
        ) : null}

        {facture ? (
          <>
            <p className="text-[13px] text-ink-muted">
              N° {facture.idPlateforme} chez la plateforme · {facture.numero}
            </p>
            {facture.evenements.length ? (
              <ol className="space-y-1.5">
                {facture.evenements.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                    <span className="tabular-nums text-ink-faint">{dateHeure.format(new Date(e.le))}</span>
                    <span className="text-ink">{decrireEtat(e.code, e.texte).libelle}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-ink-muted">Déposée. Les étapes suivantes arrivent sous peu.</p>
            )}
          </>
        ) : validee ? (
          <Button variant="primary" icon={Send} disabled={envoi} onClick={() => void envoyer()}>
            {envoi ? "Contrôle et envoi…" : "Envoyer par la plateforme agréée"}
          </Button>
        ) : (
          <p className="text-[13px] text-ink-muted">
            Validez la facture pour pouvoir l&apos;envoyer : un brouillon n&apos;est pas encore une facture.
          </p>
        )}

        {erreur ? (
          <div className="rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-3.5 py-3 text-[13px] text-ink">
            <p className="flex items-start gap-2 font-medium">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
              {erreur}
            </p>
            {problemes.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-9 leading-relaxed">
                {problemes.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {unites.length ? (
          <p className="text-[13px] text-[var(--color-warn)]">
            Partie en « unité » faute de traduction : {unites.join(", ")}. Les quantités et les
            prix sont exacts ; écrivez-nous pour que l&apos;unité soit reconnue.
          </p>
        ) : null}
      </div>
    </Section>
  );
}
