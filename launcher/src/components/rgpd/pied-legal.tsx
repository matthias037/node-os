"use client";

import Link from "next/link";
import { LienReglagesCookies } from "@/components/rgpd/banniere-cookies";
import { NodeMark } from "@/components/brand/node-mark";
import { InscriptionNewsletter } from "@/components/rgpd/inscription-newsletter";

/**
 * Pied de page légal.
 *
 * ── Pourquoi « Gérer les cookies » y figure toujours ────────────────────────
 *
 * Le consentement doit pouvoir se retirer aussi facilement qu'il se donne. Un
 * choix que l'on ne peut plus modifier n'est pas un consentement valable : il
 * faut donc un point d'entrée PERMANENT, présent sur toutes les pages, et non
 * seulement le bandeau du premier jour.
 */
export function PiedLegal({ sansInscription = false }: { sansInscription?: boolean } = {}) {
  const annee = new Date().getFullYear();
  return (
    <footer className="border-t border-line bg-surface">
      {/* ── L'inscription a son propre bloc, au-dessus des liens ────────────
          Et pas glissée dans un autre formulaire : le consentement à recevoir
          de la prospection doit être un acte distinct et positif. Une case
          ajoutée sous un bouton « Créer mon compte » ne vaudrait rien. */}
      {/* `sansInscription` : la page qui porte déjà son propre bloc d'inscription
          (`/nouveautes`) — deux formulaires identiques sur un écran, c'est un
          de trop. */}
      {sansInscription ? null : (
        <div className="mx-auto max-w-3xl border-b border-line px-6 py-5">
          <InscriptionNewsletter />
        </div>
      )}
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-6 py-6 text-[12px] text-ink-muted">
        <p className="flex items-center gap-2">
          <NodeMark className="size-5" />© {annee} NØDE. Tous droits réservés.
        </p>
        <nav className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/mentions-legales" className="hover:text-ink">
            Mentions légales
          </Link>
          <Link href="/politique-confidentialite" className="hover:text-ink">
            Confidentialité
          </Link>
          <Link href="/conditions-generales" className="hover:text-ink">
            Conditions générales
          </Link>
          <Link href="/cookies" className="hover:text-ink">
            Cookies
          </Link>
          <LienReglagesCookies />
        </nav>
      </div>
    </footer>
  );
}
