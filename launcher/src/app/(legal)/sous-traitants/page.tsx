import type { Metadata } from "next";
import { Globe, ShieldCheck } from "lucide-react";
import { SERVICES_CONNECTES, SOUS_TRAITANTS } from "@/config/legal";
import { Section, TitrePage } from "@/components/rgpd/prose";

export const metadata: Metadata = {
  title: "Sous-traitants",
  description:
    "Liste des prestataires qui participent au traitement des données, leur rôle, leur pays et les garanties applicables.",
  alternates: { canonical: "/sous-traitants" },
};

export const dynamic = "force-dynamic";

/**
 * Liste des sous-traitants ultérieurs (RGPD, art. 28).
 *
 * ── Pourquoi une page publique, et pas une annexe contractuelle ─────────────
 *
 * Chaque entreprise cliente doit tenir son propre registre des traitements et y
 * mentionner ses sous-traitants — dont nous. Elle a donc besoin de cette liste,
 * à jour, sans avoir à la demander. La publier lui évite une démarche, et nous
 * évite d'en tenir dix versions.
 */
export default function SousTraitantsPage() {
  return (
    <>
      <TitrePage
        titre="Sous-traitants"
        chapeau="Les prestataires qui participent au fonctionnement du service, ce qu'ils voient, et où."
      />

      <Section titre="Si NØDE OS est installé chez vous">
        <p>
          Vos données sont sur votre matériel : l&apos;hébergeur et le prestataire
          de paiement ci-dessous ne vous concernent pas. Seuls reçoivent quelque
          chose les prestataires des fonctions que vous activez — l&apos;IA pour
          les assistants, les moteurs pour une recherche sur le web, la plateforme
          agréée pour la facture électronique, le géocodage pour la carte, WhatsApp
          pour les notifications. Sans ces fonctions, rien ne sort de chez vous.
        </p>
        <p>
          La liste complète vaut pour le site node-os.fr et pour les espaces
          ouverts en ligne avant le 25 novembre 2026.
        </p>
      </Section>

      <Section titre="Comment lire cette page">
        <p>
          Chacun de ces prestataires est lié par contrat et n&apos;accède
          qu&apos;aux données que sa mission exige. Aucun n&apos;est autorisé à les
          utiliser pour ses propres finalités.
        </p>
        <p>
          Si vous tenez un registre des traitements — et le RGPD vous y oblige dans
          la plupart des cas — cette liste est celle que vous devez y reporter. Tout
          ajout vous sera notifié avant sa mise en œuvre, afin que vous puissiez
          vous y opposer.
        </p>
      </Section>

      <div className="space-y-3">
        {SOUS_TRAITANTS.map((s) => (
          <div key={s.nom} className="rounded-xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">{s.nom}</h3>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  s.horsUe
                    ? "bg-[var(--color-warn)]/15 text-[var(--color-warn)]"
                    : "bg-surface-2 text-ink-muted"
                }`}
              >
                {s.horsUe ? (
                  <Globe className="size-3" />
                ) : (
                  <ShieldCheck className="size-3" />
                )}
                {s.horsUe ? "Transfert hors UE possible" : "Union européenne"}
              </span>
            </div>
            <dl className="mt-2 space-y-1 text-[13px]">
              <div className="flex flex-wrap gap-x-3">
                <dt className="w-24 shrink-0 text-ink-faint">Rôle</dt>
                <dd className="text-ink-muted">{s.role}</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="w-24 shrink-0 text-ink-faint">Données</dt>
                <dd className="text-ink-muted">{s.donnees}</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="w-24 shrink-0 text-ink-faint">Localisation</dt>
                <dd className="text-ink-muted">{s.pays}</dd>
              </div>
              {s.garantie ? (
                <div className="flex flex-wrap gap-x-3">
                  <dt className="w-24 shrink-0 text-ink-faint">Garanties</dt>
                  <dd className="text-ink-muted">{s.garantie}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        ))}
      </div>

      {/* ── Ni sous-traitants, ni passés sous silence ─────────────────────────
          Un service que le client branche lui-même n'est pas choisi par nous et
          ne reçoit rien d'office : le ranger dans la liste ci-dessus serait
          faux. Mais ses messages y transitent bel et bien une fois le
          branchement fait — le taire le serait tout autant. */}
      <div className="mt-8">
        <Section titre="Les services que vous connectez vous-même">
          <p>
            Ils ne figurent pas dans la liste ci-dessus, parce que ce n&apos;est pas
            nous qui les avons choisis : aucune donnée ne leur parvient tant que
            vous ne les avez pas branchés, et ils agissent alors sur votre
            instruction, avec le compte que vous détenez chez eux. C&apos;est à votre
            propre registre qu&apos;ils appartiennent.
          </p>
          <dl className="space-y-2 text-[13px]">
            {SERVICES_CONNECTES.map((s) => (
              <div key={s.nom}>
                <dt className="font-medium text-ink">{s.nom}</dt>
                <dd className="text-ink-muted">{s.usage}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section titre="Ce qui n'est jamais transmis">
          <p>
            Vos fichiers clients, vos devis, vos factures et vos écritures comptables
            ne sortent pas de votre base de données — sur votre matériel si NØDE OS
            est installé chez vous, en France pour un espace en ligne. Aucun de ces
            prestataires n&apos;y a accès, à la seule exception, pour un espace en
            ligne, de l&apos;hébergeur, qui héberge sans consulter.
          </p>
          <p>
            Ce que vous soumettez volontairement à un assistant fait exception : il
            est, par nature, transmis au prestataire d&apos;IA pour produire la
            réponse. Ce prestataire ne s&apos;en sert pour entraîner aucun modèle.
            L&apos;historique de la conversation, lui, reste dans votre espace, pour
            que vous le retrouviez : vous pouvez l&apos;effacer quand vous voulez.
          </p>
          <p>
            Il en va de même d&apos;une recherche sur le web : lorsqu&apos;un
            assistant ou une étude de marché cherche sur le web, les mots de la
            recherche parviennent aux moteurs interrogés, depuis le serveur
            et sans rien qui vous identifie. Rien d&apos;autre ne l&apos;accompagne.
          </p>
        </Section>
      </div>
    </>
  );
}
