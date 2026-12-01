"use client";

import { useEffect, useRef, useState } from "react";
import { Compass, Download, ListChecks, LogOut, Settings, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { Avatar } from "@/components/ui/avatar";
import { adressePhoto } from "@/lib/compte/photo";
import { initiales } from "@/lib/compte/profil";
import { useApplicationBureau } from "@/lib/use-application-bureau";
import { suiviDesVisites } from "@/components/visite/suivi-client";
import { demanderVisite } from "@/components/visite/visite-guidee";
import { VISITE_ACCUEIL } from "@/config/visites";
import { ouvrirAccompagnement, useAccompagnementDisponible } from "@/components/accompagnement/signal";

function initialsFor(identifier: string): string {
  const [local] = identifier.split("@");
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length >= 2 ? [parts[0][0], parts[1][0]] : [local[0]];
  return letters.join("").toUpperCase();
}

export function UserMenu() {
  const chemin = usePathname();
  const [visiteOuverte, setVisiteOuverte] = useState(false);
  /** L'accompagnement de la mise en route est proposé à cette personne (un Dirigeant). */
  const accompagnement = useAccompagnementDisponible();
  useEffect(() => {
    let annule = false;
    void suiviDesVisites().then((recu) => {
      if (!annule) setVisiteOuverte(recu !== null);
    });
    return () => {
      annule = true;
    };
  }, []);
  const { user, fullName, signOut, photoVersion } = useAuth();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const dansApplication = useApplicationBureau();

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-visite="accueil-menu"
        className="grid size-9 place-items-center rounded-full border border-line bg-surface-2 text-xs font-semibold text-ink transition-colors hover:border-line-strong hover:bg-surface-hover"
        aria-label="Menu utilisateur"
      >
        {/* La photo de profil si elle existe, les initiales sinon (16/09/2026). */}
        <Avatar
          src={adressePhoto(photoVersion)}
          initiales={fullName ? initiales(fullName) : initialsFor(user)}
          libelle={fullName ?? user}
          className="size-9 text-xs"
        />
      </button>

      {open ? (
        <div
          role="menu"
          className="animate-pop absolute right-0 z-40 mt-2 w-60 origin-top-right overflow-hidden rounded-xl border border-line bg-surface shadow-[0_12px_32px_rgba(16,24,40,0.14)]"
        >
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-sm font-medium text-ink">
              {fullName ?? user}
            </p>
            <p className="truncate text-xs text-ink-faint">{user}</p>
          </div>

          <div className="p-1.5">
            <Link
              href="/settings"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Settings className="size-4" />
              Paramètres
            </Link>
            {/* Notre page, plus celle du Desk de Frappe (16/09/2026) : le nom,
                le mot de passe et la session, dans l'interface NØDE OS. */}
            <Link
              href="/settings/profil"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <User className="size-4" />
              Mon profil
            </Link>
            {/* Revoir la visite de l'accueil. Déjà sur l'accueil, le lien ne
                change pas de page : c'est un événement qui la relance.
                Absente tant que les visites sont fermées à cet espace : un
                bouton qui ne ferait rien n'a pas à s'afficher. */}
            {visiteOuverte ? (
            <Link
              href={`/apps?visite=${VISITE_ACCUEIL}`}
              role="menuitem"
              onClick={(e) => {
                setOpen(false);
                if (chemin !== "/apps") return;
                e.preventDefault();
                demanderVisite(VISITE_ACCUEIL);
              }}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Compass className="size-4" />
              Visite guidée
            </Link>
            ) : null}
            {/* Rouvrir l'accompagnement — en pause, ou fermé par « Je n'en ai
                plus besoin » : il reprend où on l'avait laissé. */}
            {accompagnement ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  ouvrirAccompagnement();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <ListChecks className="size-4" />
                Accompagnement
              </button>
            ) : null}
            {/* Absent DANS l'application de bureau, où il proposerait d'installer
                ce qui l'est déjà. `<a>` et non `Link` : la page de
                téléchargement vit hors de la coquille du logiciel. */}
            {!dansApplication ? (
              <a
                href="/telecharger"
                role="menuitem"
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
              >
                <Download className="size-4" />
                Installer l&apos;application
              </a>
            ) : null}
          </div>

          <div className="border-t border-line p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => void signOut()}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-danger transition-colors hover:bg-danger-soft"
            >
              <LogOut className="size-4" />
              Se déconnecter
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
