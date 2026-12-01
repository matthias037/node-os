"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

/**
 * La recherche, dans l'objet des messages.
 *
 * ── Pourquoi une navigation et non un filtrage local ────────────────────────
 *
 * La liste est paginée et rendue par le serveur : filtrer les cinquante lignes
 * déjà affichées donnerait une recherche qui ne trouve que dans la page
 * courante. Sur quatre-vingt-quatorze messages c'est déjà faux, et le défaut
 * grandit avec la boîte.
 *
 * La recherche pose donc `?q=` et laisse le serveur interroger l'ensemble.
 *
 * ── Elle porte sur l'objet, l'expéditeur ET les destinataires ───────────────
 *
 * ⚠️  Un commentaire affirmait ici que « objet OU expéditeur » n'était pas
 *     exprimable, faute de `or_filters` sur `/api/resource`. C'ÉTAIT FAUX, et
 *     vérifié à l'exécution : Frappe transmet tout le corps de la requête à
 *     `frappe.client.get_list`, dont la signature accepte `or_filters`. La
 *     recherche était donc restreinte pour une limitation qui n'existe pas.
 *
 *     La leçon est plus large que ce champ : une limitation supposée devient un
 *     commentaire, et le commentaire empêche quiconque de réessayer.
 */
export function RechercheMessages({
  boite,
  vue,
  dossier = null,
  valeurInitiale,
}: {
  boite: string | null;
  vue: string;
  /** Le dossier ouvert : une recherche s'y fait, sans en sortir. */
  dossier?: string | null;
  valeurInitiale: string;
}) {
  const router = useRouter();
  const [valeur, setValeur] = useState(valeurInitiale);

  function lancer(q: string) {
    const p = new URLSearchParams();
    if (boite) p.set("boite", boite);
    if (vue !== "reception") p.set("vue", vue);
    if (dossier) p.set("dossier", dossier);
    if (q.trim()) p.set("q", q.trim());
    const suite = p.toString();
    router.push(suite ? `/mail?${suite}` : "/mail");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        lancer(valeur);
      }}
      className="relative"
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
      <input
        type="search"
        value={valeur}
        onChange={(e) => setValeur(e.target.value)}
        placeholder="Rechercher un message"
        aria-label="Rechercher dans l'objet, l'expéditeur ou les destinataires"
        className="w-full rounded-xl border border-line-strong bg-surface-2 py-2 pl-9 pr-9 text-[13px] text-ink outline-none transition-colors placeholder:text-ink-muted focus:border-accent focus:bg-surface"
      />
      {valeur ? (
        <button
          type="button"
          onClick={() => {
            setValeur("");
            lancer("");
          }}
          aria-label="Effacer la recherche"
          className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </form>
  );
}
