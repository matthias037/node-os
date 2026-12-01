"use client";

import { useEffect } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";

import { useConsentement } from "@/components/rgpd/consentement-provider";
import { CHEMINS_PUBLICS } from "@/lib/audience/chemins";

/**
 * Google Analytics 4 — chargé seulement si l'utilisateur l'a accepté.
 *
 * ── La règle, et comment elle est tenue ici ─────────────────────────────────
 *
 * Aucun octet ne part chez Google tant que `mesureGoogle` n'est pas vrai. Ce
 * n'est pas obtenu par un réglage de Google mais par l'absence pure et simple du
 * `<Script>` : tant que la condition est fausse, la balise n'existe pas dans le
 * document. C'est la seule façon dont on peut répondre « non » à la question
 * « le script était-il chargé avant le consentement ? ».
 *
 * Le Consent Mode est posé malgré tout, en refus par défaut : si un jour un
 * autre script Google arrivait sur la page, il trouverait un état explicite au
 * lieu de supposer l'accord.
 *
 * ── Retrait ────────────────────────────────────────────────────────────────
 *
 * Retirer son consentement fait disparaître la balise au rendu suivant, et
 * `gtag('consent', 'update', …)` coupe la collecte immédiatement. Les cookies
 * déjà posés par Google ne peuvent pas être supprimés depuis notre domaine ;
 * la page « Cookies » explique comment les effacer depuis le navigateur.
 *
 * ── Réserve à connaître ────────────────────────────────────────────────────
 *
 * La CNIL a sanctionné des usages de Google Analytics pour transfert de données
 * vers les États-Unis. L'anonymisation d'IP et le refus par défaut réduisent le
 * risque sans l'annuler. Une solution hébergée en Europe le supprimerait.
 */

const ID_MESURE = (process.env.NEXT_PUBLIC_GA_ID ?? "").trim();

/**
 * Google ne voit QUE les pages publiques, et seulement sur le domaine racine.
 *
 * ── Pourquoi cette restriction est indispensable ────────────────────────────
 *
 * Ce composant est monté dans le gabarit racine : sans garde, il tournerait
 * aussi DANS le logiciel. Google recevrait alors deux choses qui ne lui
 * appartiennent pas :
 *
 *   • l'hôte, `acme-industries.node-os.fr` — soit le nom d'un client ;
 *   • le chemin, `/erp/devis/SAL-QTN-2026-00003` — soit le numéro d'un devis.
 *
 * La liste vient de `lib/audience/chemins` : la MÊME que celle du comptage
 * maison. Deux listes divergeraient, et l'une finirait par laisser passer un
 * chemin du logiciel.
 */

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function MesureAudience({ domaineRacine }: { domaineRacine: string }) {
  const { actif, pret } = useConsentement();
  const chemin = usePathname();

  // ── Deux verrous, et il faut les deux ─────────────────────────────────────
  //
  // L'HÔTE : uniquement le domaine racine. Sur `acme.node-os.fr`, GA4 enverrait
  // le nom d'hôte à Google de lui-même, quelle que soit la page — donc le nom du
  // client. Aucun réglage ne l'en empêche : seul le non-chargement du script y
  // parvient.
  //
  // LE CHEMIN : uniquement les pages publiques. Un chemin du logiciel porte des
  // références de documents appartenant au client.
  const surLaVitrine =
    typeof window !== "undefined" &&
    domaineRacine !== "" &&
    (window.location.hostname === domaineRacine ||
      window.location.hostname === `www.${domaineRacine}`);

  const autorise =
    pret &&
    actif.mesureGoogle &&
    ID_MESURE !== "" &&
    surLaVitrine &&
    CHEMINS_PUBLICS.has(chemin);

  // ── Le retrait doit agir TOUT DE SUITE ──────────────────────────────────
  //
  // Retirer la balise empêche les prochains chargements, mais le script déjà
  // évalué reste en mémoire jusqu'au prochain rechargement complet. On lui dit
  // donc explicitement de cesser.
  useEffect(() => {
    if (!pret || typeof window === "undefined" || !window.gtag) return;
    window.gtag("consent", "update", {
      analytics_storage: actif.mesureGoogle ? "granted" : "denied",
    });
  }, [actif.mesureGoogle, pret]);

  // Navigation côté client : sans cela, seule la première page serait comptée.
  useEffect(() => {
    if (!autorise || typeof window === "undefined" || !window.gtag) return;
    window.gtag("event", "page_view", { page_path: chemin });
  }, [chemin, autorise]);

  if (!autorise) return null;

  return (
    <>
      <Script
        id="ga-consent-mode"
        strategy="afterInteractive"
        // Posé AVANT le script de Google : il doit trouver l'état déjà défini.
        dangerouslySetInnerHTML={{
          __html: `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
window.gtag = gtag;
gtag('consent', 'default', {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  wait_for_update: 500
});
gtag('consent', 'update', { analytics_storage: 'granted' });
`.trim(),
        }}
      />
      <Script
        id="ga-src"
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ID_MESURE)}`}
      />
      <Script
        id="ga-init"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
gtag('js', new Date());
gtag('config', ${JSON.stringify(ID_MESURE)}, {
  anonymize_ip: true,
  allow_google_signals: false,
  allow_ad_personalization_signals: false
});
`.trim(),
        }}
      />
    </>
  );
}
