"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Check, FlaskConical, Link2, RefreshCw, Unplug } from "lucide-react";

import { Button } from "@/components/erp/button";
import { PastilleFacture } from "@/components/erp/pastille-facture";
import { Section, SectionLabel } from "@/components/erp/section";
import { toApiError, errorMessage } from "@/lib/api-errors";
import type { ConnexionPlateforme } from "@/lib/facturation-electronique/connexion";
import type { FactureSuivie } from "@/lib/facturation-electronique/depot";

/**
 * Facturation électronique — l'écran du Dirigeant.
 *
 * ── Ce que cet écran doit faire comprendre ──────────────────────────────────
 *
 * Trois choses, dans cet ordre : l'espace est-il RELIÉ à une plateforme agréée ;
 * l'entreprise a-t-elle dit d'elle ce que la réforme exige (SIREN, régime de
 * TVA, ce qu'elle vend) ; et que sont devenues les factures parties et arrivées.
 *
 * ⚠️  Le bac à sable est dit en toutes lettres, en tête : une facture « envoyée »
 *     en essai n'est PAS une facture émise, et personne ne doit pouvoir s'y
 *     tromper.
 */

interface Reglages {
  siren: string;
  regimeTva: string;
  natureActivite: string;
  disponibles: boolean;
}

interface Props {
  configuree: boolean;
  /** Vrai pour l'espace de l'entreprise qui détient l'application chez la plateforme. */
  proprietaire: boolean;
  connexion: ConnexionPlateforme | null;
  emises: FactureSuivie[];
  recues: FactureSuivie[];
  retour: string | null;
  reglages: Reglages;
}

const RETOURS: Record<string, { ton: "ok" | "alerte"; texte: string }> = {
  ok: { ton: "ok", texte: "Votre espace est relié à la plateforme agréée." },
  refusee: { ton: "alerte", texte: "Vous avez refusé l'accès chez la plateforme : rien n'a été relié." },
  forfait: { ton: "alerte", texte: "Votre forfait n'inclut pas le module de gestion : rien n'a été relié." },
  echec: { ton: "alerte", texte: "La connexion n'a pas abouti. Réessayez ; si cela persiste, écrivez-nous." },
  verification: {
    ton: "alerte",
    texte:
      "SUPER PDP n'a pas encore fini de vérifier votre compte ou votre entreprise. Rien n'a été relié : revenez cliquer « Relier » une fois la vérification terminée chez eux.",
  },
};

const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const dateHeure = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

function jour(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : dateCourte.format(d);
}

export function FacturationElectroniquePanneau({ configuree, proprietaire, connexion, emises, recues, retour, reglages }: Props) {
  const router = useRouter();
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const appeler = useCallback(
    async (cle: string, chemin: string, corps?: unknown): Promise<Record<string, unknown> | null> => {
      setOccupe(cle);
      setErreur(null);
      setInfo(null);
      try {
        const res = await fetch(chemin, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: corps === undefined ? undefined : JSON.stringify(corps),
        });
        if (!res.ok) throw await toApiError(res);
        const j = (await res.json()) as Record<string, unknown>;
        router.refresh();
        return j;
      } catch (err) {
        setErreur(errorMessage(err));
        return null;
      } finally {
        setOccupe(null);
      }
    },
    [router],
  );

  const message = retour ? RETOURS[retour] : null;
  const manques = [
    !reglages.siren && "le SIREN de votre entreprise",
    !reglages.regimeTva && "votre régime de TVA",
    !reglages.natureActivite && "ce que vous vendez",
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted hover:text-ink">
          <ArrowLeft className="size-3.5" />
          Paramètres
        </Link>
        <h1 className="mt-3 text-xl font-semibold tracking-tight text-ink">Facturation électronique</h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          Depuis le 1er septembre 2026, les factures entre entreprises passent par une
          plateforme agréée par l&apos;administration. NØDE OS prépare vos factures et
          range celles de vos fournisseurs ; c&apos;est la plateforme qui transmet et
          qui déclare.
        </p>
      </div>

      {message ? (
        <p
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
            message.ton === "ok"
              ? "border-[var(--color-ok)]/30 bg-[var(--color-ok)]/5 text-ink"
              : "border-[var(--color-warn)]/30 bg-[var(--color-warn)]/5 text-ink"
          }`}
        >
          {message.ton === "ok" ? <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" /> : <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />}
          {message.texte}
        </p>
      ) : null}
      {erreur ? (
        <p className="flex items-start gap-2 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-4 py-3 text-sm text-ink">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
          {erreur}
        </p>
      ) : null}
      {info ? <p className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink">{info}</p> : null}

      <SectionLabel>Connexion</SectionLabel>
      <Section
        title={connexion ? connexion.entrepriseNom : "Aucune plateforme reliée"}
        description={
          connexion
            ? `N° ${connexion.entrepriseNumero} chez SUPER PDP, reliée le ${jour(connexion.connecteLe)}.`
            : "Reliez votre entreprise à son compte SUPER PDP : vous choisissez chez eux l'entreprise à relier, et vous pouvez couper le lien à tout moment."
        }
        delay={1}
      >
        {!configuree ? (
          <p className="text-sm leading-relaxed text-ink-muted">
            La plateforme agréée n&apos;est pas encore branchée sur ce serveur. Rien à
            faire de votre côté : nous vous préviendrons à son ouverture.
          </p>
        ) : connexion ? (
          <div className="space-y-4">
            {connexion.environnement === "sandbox" ? (
              <p className="flex items-start gap-2 rounded-xl border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/5 px-4 py-3 text-sm leading-relaxed text-ink">
                <FlaskConical className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
                <span>
                  <strong className="font-medium">Bac à sable.</strong> Rien n&apos;est
                  réellement transmis : les factures partent entre les entreprises
                  fictives de la plateforme, sous leur nom. Une facture envoyée ici
                  n&apos;est pas une facture émise.
                </span>
              </p>
            ) : null}
            {connexion.rompue ? (
              <p className="flex items-start gap-2 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-4 py-3 text-sm text-ink">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
                La plateforme a refusé le renouvellement de la connexion. Reliez-la de
                nouveau : rien n&apos;est perdu, la synchronisation reprendra où elle
                s&apos;était arrêtée.
              </p>
            ) : connexion.erreur ? (
              <p className="text-[13px] text-[var(--color-warn)]">Dernière passe : {connexion.erreur}</p>
            ) : null}
            <p className="text-[13px] text-ink-muted">
              Dernière synchronisation :{" "}
              {connexion.derniereSynchro ? dateHeure.format(new Date(connexion.derniereSynchro)) : "pas encore"}
              . Elle se fait seule, toutes les quelques minutes.
            </p>
            <div className="flex flex-wrap gap-2">
              {connexion.rompue ? (
                <Button variant="primary" icon={Link2} visite="fe-relier" onClick={() => window.location.assign("/api/facturation-electronique/connecter")}>
                  Relier de nouveau
                </Button>
              ) : (
                <Button
                  icon={RefreshCw}
                  disabled={occupe !== null}
                  onClick={() =>
                    void appeler("synchro", "/api/facturation-electronique/synchroniser").then((b) => {
                      if (!b) return;
                      const n = Number(b.recues ?? 0);
                      setInfo(
                        n > 0
                          ? `${n} facture${n > 1 ? "s" : ""} reçue${n > 1 ? "s" : ""}, ${Number(b.brouillons ?? 0)} rangée${Number(b.brouillons ?? 0) > 1 ? "s" : ""} dans vos achats.`
                          : "Tout est à jour.",
                      );
                    })
                  }
                >
                  {occupe === "synchro" ? "Synchronisation…" : "Synchroniser maintenant"}
                </Button>
              )}
              <Button
                variant="ghost"
                icon={Unplug}
                disabled={occupe !== null}
                onClick={() => {
                  if (
                    window.confirm(
                      "Couper le lien avec la plateforme ? Vos factures ne partiront plus depuis NØDE OS. Votre entreprise reste inscrite à l'annuaire chez SUPER PDP : vos fournisseurs continueront de vous y adresser leurs factures.",
                    )
                  ) {
                    void appeler("couper", "/api/facturation-electronique/deconnecter");
                  }
                }}
              >
                Couper le lien
              </Button>
            </div>
          </div>
        ) : proprietaire ? (
          // ── L'espace de l'entreprise qui DÉTIENT l'application ─────────────
          //
          // L'assistant de la plateforme cherche l'entreprise par son SIREN, et
          // sa recherche ne voit pas une entreprise en diffusion restreinte.
          // Pour cette entreprise-là, l'application a son propre accès : un
          // clic suffit, sans passer chez eux.
          <div className="space-y-3">
            <Button
              variant="primary"
              icon={Link2}
              disabled={occupe !== null}
              onClick={async () => {
                const r = await appeler("direct", "/api/facturation-electronique/connecter-application");
                if (r) setInfo(`Relié à ${String(r.entreprise ?? "votre entreprise")}.`);
              }}
            >
              {occupe === "direct" ? "Liaison…" : "Relier mon entreprise"}
            </Button>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              Votre entreprise est celle qui détient l&apos;application NØDE OS chez
              SUPER PDP : elle se relie directement, sans passer par leur écran
              d&apos;autorisation.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <Button variant="primary" icon={Link2} visite="fe-relier" onClick={() => window.location.assign("/api/facturation-electronique/connecter")}>
              Relier à SUPER PDP
            </Button>
            {/* L'application de bureau n'ouvre QUE node-os.fr : le consentement
                part donc dans le navigateur, et la personne doit savoir revenir. */}
            <p className="text-[13px] leading-relaxed text-ink-muted">
              L&apos;autorisation se donne sur le site de SUPER PDP.{" "}
              <strong className="font-medium text-ink">
                Indiquez-y l&apos;adresse e-mail de votre compte SUPER PDP
              </strong>
              , qui n&apos;est pas forcément celle de NØDE OS ; sans compte, SUPER PDP vous
              en ouvre un au passage. Depuis l&apos;application de bureau, la page
              s&apos;ouvre dans votre navigateur : revenez ensuite ici et rechargez.
            </p>
          </div>
        )}
      </Section>

      <SectionLabel>Votre entreprise</SectionLabel>
      <Section
        title={manques.length ? "Il manque des réglages" : "Réglages complets"}
        description="Sans eux, aucune facture ne peut partir : le SIREN est votre adresse dans l'annuaire, le régime de TVA et ce que vous vendez décident de ce que la facture déclare."
        delay={2}
      >
        {!reglages.disponibles ? (
          <p className="text-sm text-ink-muted">
            Ces réglages ne sont pas encore disponibles sur votre espace : sa mise à niveau est en cours.
          </p>
        ) : (
          <div className="space-y-3">
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-[12px] text-ink-faint">SIREN</dt>
                <dd className="font-medium tabular-nums text-ink">{reglages.siren || "À renseigner"}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-ink-faint">Régime de TVA</dt>
                <dd className="font-medium text-ink">{reglages.regimeTva || "À renseigner"}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-ink-faint">Vous vendez</dt>
                <dd className="font-medium text-ink">{reglages.natureActivite || "À renseigner"}</dd>
              </div>
            </dl>
            {manques.length ? (
              <p className="text-[13px] text-[var(--color-warn)]">Il manque {manques.join(", ")}.</p>
            ) : null}
            <Link href="/settings/entreprise" className="inline-block text-[13px] font-medium text-ink underline underline-offset-2">
              Modifier dans les paramètres de l&apos;entreprise
            </Link>
          </div>
        )}
      </Section>

      <SectionLabel>Factures reçues</SectionLabel>
      <Section
        description="Chaque facture reçue devient une facture d'achat en brouillon, que vous relisez avant de la valider : une facture reçue n'est pas une facture acceptée."
        flush
        delay={3}
      >
        <ListeFactures
          factures={recues}
          vide="Aucune facture reçue pour l'instant."
          lien={(f) => (f.document ? `/erp/factures-achat/${encodeURIComponent(f.document)}` : null)}
          action={(f) =>
            !f.document ? (
              <Button
                disabled={occupe !== null}
                onClick={() => void appeler(`achat:${f.id}`, "/api/facturation-electronique/achat", { id: f.id })}
              >
                {occupe === `achat:${f.id}` ? "Création…" : "Créer la facture d'achat"}
              </Button>
            ) : null
          }
        />
      </Section>

      <SectionLabel>Factures envoyées</SectionLabel>
      <Section description="Elles s'envoient depuis la fiche d'une facture de vente validée." flush delay={4}>
        <ListeFactures
          factures={emises}
          vide="Aucune facture envoyée pour l'instant."
          lien={(f) => (f.document ? `/erp/factures-vente/${encodeURIComponent(f.document)}` : null)}
        />
      </Section>
    </div>
  );
}

function ListeFactures({
  factures,
  vide,
  lien,
  action,
}: {
  factures: FactureSuivie[];
  vide: string;
  lien: (f: FactureSuivie) => string | null;
  action?: (f: FactureSuivie) => React.ReactNode;
}) {
  if (factures.length === 0) return <p className="px-5 py-4 text-sm text-ink-muted">{vide}</p>;
  return (
    <ul className="divide-y divide-line">
      {factures.map((f) => {
        const href = lien(f);
        return (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                {href ? (
                  <Link href={href} className="hover:underline">
                    {f.numero}
                  </Link>
                ) : (
                  f.numero
                )}
                <PastilleFacture etat={f.etat} />
                {f.environnement === "sandbox" ? (
                  <span className="rounded-full bg-[var(--color-warn)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--color-warn)]">
                    essai
                  </span>
                ) : null}
              </p>
              <p className="text-[13px] text-ink-muted">
                {f.tiers ?? "—"} · {jour(f.dateFacture)}
                {f.totalTTC !== null ? ` · ${euros.format(f.totalTTC)}` : ""}
              </p>
              {/* Une facture reçue ne « disparaît » pas : on dit où elle est rangée. */}
              {f.sens === "recue" && f.document ? (
                <p className="text-[13px] text-ink-muted">
                  Rangée dans vos achats : {f.document}, en brouillon tant que vous ne l&apos;avez pas validée.
                </p>
              ) : null}
              {f.erreur ? <p className="text-[13px] text-[var(--color-warn)]">{f.erreur}</p> : null}
            </div>
            {action ? action(f) : null}
          </li>
        );
      })}
    </ul>
  );
}
