"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, CornerDownLeft, FileText, LayoutDashboard, Loader2, Plus, Search } from "lucide-react";

import { RESSOURCES_ERP } from "@/config/erp";
import {
  RECHERCHE_DOCUMENTS,
  correspond,
  creations,
  filtresDeRecherche,
  lireListeRecents,
  menuErp,
  ajouterRecent,
  type DocumentRecent,
} from "@/config/erp-navigation";
import { listerDocuments } from "@/lib/erp/api";
import { CLES, ecrirePreference, lirePreference, usePreferenceLocale } from "@/lib/erp/preference-locale";
import { useMetier } from "@/lib/metier/contexte";
import { ressourcePourLeMetier } from "@/lib/metier/mots";

/**
 * La recherche de l'ERP, Ctrl+K ou ⌘K (26/10/2026).
 *
 * Un seul champ pour aller partout : un écran (« factures »), une création
 * (« nouveau devis »), un document par son numéro ou son tiers (« FV-0180 »,
 * « Cornu »). Vide, elle montre les documents ouverts récemment.
 *
 * ⚠️  Les documents sont lus chez ERPNext avec les droits de la personne :
 *     un type qu'elle ne peut pas lire est simplement absent des résultats,
 *     jamais une erreur. Les écrans retirés (Dirigeant, métier) n'y sont pas.
 */

const EVENEMENT_OUVRIR = "nodeos-erp-recherche";

export function ouvrirRecherche(): void {
  window.dispatchEvent(new Event(EVENEMENT_OUVRIR));
}

const AUCUN_RECENT: DocumentRecent[] = [];

/** Note un document ouvert, pour la recherche et le tableau de bord. */
export function noterRecent(doc: DocumentRecent): void {
  ecrirePreference(CLES.recents, ajouterRecent(lireListeRecents(lirePreference(CLES.recents)), doc));
}

export function useRecents(): DocumentRecent[] {
  return usePreferenceLocale(CLES.recents, lireListeRecents, AUCUN_RECENT)[0];
}

interface Resultat {
  cle: string;
  href: string;
  titre: string;
  detail?: string;
  icone: React.ComponentType<{ className?: string }>;
  groupe: "Récents" | "Écrans" | "Créer" | "Documents";
}

const ATTENTE_MS = 220;

export function RechercheErp() {
  const router = useRouter();
  const { metier, retires } = useMetier();
  const [ouverte, setOuverte] = useState(false);
  const [texte, setTexte] = useState("");
  const [documents, setDocuments] = useState<{ pour: string; liste: Resultat[] } | null>(null);
  const [indice, setIndice] = useState(0);
  const champ = useRef<HTMLInputElement>(null);
  const recents = useRecents();

  const horsMenu = useMemo(() => new Set(retires), [retires]);

  // Ctrl+K / ⌘K partout dans l'ERP, et l'évènement des boutons « Rechercher ».
  useEffect(() => {
    const ouvrir = () => {
      setTexte("");
      setIndice(0);
      setOuverte(true);
    };
    const clavier = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ouvrir();
      }
    };
    window.addEventListener(EVENEMENT_OUVRIR, ouvrir);
    window.addEventListener("keydown", clavier);
    return () => {
      window.removeEventListener(EVENEMENT_OUVRIR, ouvrir);
      window.removeEventListener("keydown", clavier);
    };
  }, []);

  useEffect(() => {
    if (ouverte) champ.current?.focus();
  }, [ouverte]);

  // Les documents : après une courte pause de frappe, deux lettres au moins.
  const recherche = texte.trim();
  useEffect(() => {
    if (!ouverte || recherche.length < 2) return;
    let vivant = true;
    const minuterie = window.setTimeout(() => {
      const specs = RECHERCHE_DOCUMENTS.filter((r) => !horsMenu.has(`erp/${r.slug}`));
      void Promise.allSettled(
        specs.map(async (r) => {
          const ressource = RESSOURCES_ERP.find((x) => x.slug === r.slug);
          const docs = await listerDocuments(r.doctype, {
            champs: [...new Set([r.titre, ...(r.sous ? [r.sous] : [])])],
            ouFiltres: filtresDeRecherche(r, recherche),
            triPar: "modified",
            sens: "desc",
            limite: 4,
          });
          return docs.map<Resultat>((d) => ({
            cle: `${r.slug}/${d.name}`,
            href: `/erp/${r.slug}/${encodeURIComponent(d.name)}`,
            titre: String(d[r.titre] ?? d.name) || d.name,
            detail: [ressource ? ressourcePourLeMetier(ressource, metier).libelleSingulier : "", r.sous ? String(d[r.sous] ?? "") : ""]
              .filter(Boolean)
              .join(" · "),
            icone: ressource?.icone ?? FileText,
            groupe: "Documents",
          }));
        }),
      ).then((lus) => {
        if (!vivant) return;
        const liste = lus.flatMap((l) => (l.status === "fulfilled" ? l.value : []));
        setDocuments({ pour: recherche, liste });
      });
    }, ATTENTE_MS);
    return () => {
      vivant = false;
      window.clearTimeout(minuterie);
    };
  }, [ouverte, recherche, horsMenu, metier]);

  const resultats = useMemo<Resultat[]>(() => {
    if (!recherche) {
      return [
        ...recents.map<Resultat>((d) => ({ cle: `r-${d.href}`, href: d.href, titre: d.titre, detail: d.genre, icone: Clock, groupe: "Récents" })),
        ...creations(horsMenu)
          .slice(0, 4)
          .map<Resultat>((c) => ({ cle: `c-${c.href}`, href: c.href, titre: c.libelle, icone: Plus, groupe: "Créer" })),
      ];
    }
    const ecrans = [
      { href: "/erp", libelle: "Tableau de bord", icone: LayoutDashboard },
      ...menuErp(horsMenu, (r) => ressourcePourLeMetier(r, metier).libelle).flatMap((g) => g.entrees),
    ]
      .filter((e) => correspond(recherche, e.libelle))
      .slice(0, 6)
      .map<Resultat>((e) => ({ cle: `e-${e.href}`, href: e.href, titre: e.libelle, icone: e.icone, groupe: "Écrans" }));
    const aCreer = creations(horsMenu)
      .filter((c) => correspond(recherche, c.libelle, "nouveau nouvelle créer ajouter"))
      .slice(0, 4)
      .map<Resultat>((c) => ({ cle: `c-${c.href}`, href: c.href, titre: c.libelle, icone: Plus, groupe: "Créer" }));
    const docs = documents?.pour === recherche ? documents.liste : [];
    return [...ecrans, ...aCreer, ...docs];
  }, [recherche, recents, horsMenu, metier, documents]);

  const chargement = recherche.length >= 2 && documents?.pour !== recherche;
  const choisi = Math.min(indice, Math.max(0, resultats.length - 1));

  const aller = useCallback(
    (r: Resultat | undefined) => {
      if (!r) return;
      setOuverte(false);
      router.push(r.href);
    },
    [router],
  );

  if (!ouverte) return null;

  const touche = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setOuverte(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndice((choisi + 1) % Math.max(1, resultats.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndice((choisi - 1 + resultats.length) % Math.max(1, resultats.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      aller(resultats[choisi]);
    }
  };

  let groupePrecedent = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Rechercher dans l'ERP">
      <button type="button" aria-label="Fermer" onClick={() => setOuverte(false)} className="animate-fade absolute inset-0 cursor-default bg-ink/30 backdrop-blur-sm" />
      <div className="animate-rise relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-ecran" onKeyDown={touche}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          {chargement ? <Loader2 className="size-5 shrink-0 animate-spin text-ink-faint" /> : <Search className="size-5 shrink-0 text-ink-faint" />}
          <input
            ref={champ}
            value={texte}
            onChange={(e) => {
              setTexte(e.target.value);
              setIndice(0);
            }}
            placeholder="Un client, un numéro, un écran, « nouveau devis »…"
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
          />
          <kbd className="hidden rounded border border-line px-1.5 py-0.5 text-[10px] text-ink-faint sm:inline">Échap</kbd>
        </div>

        <ul className="max-h-[60vh] overflow-y-auto p-2">
          {resultats.length === 0 ? (
            <li className="px-3 py-8 text-center text-sm text-ink-muted">
              {chargement ? "Recherche…" : recherche ? "Rien trouvé." : "Tapez ce que vous cherchez."}
            </li>
          ) : (
            resultats.map((r, i) => {
              const titreDeGroupe = r.groupe !== groupePrecedent ? r.groupe : null;
              groupePrecedent = r.groupe;
              return (
                <li key={r.cle}>
                  {titreDeGroupe ? (
                    <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-ink-faint first:pt-1">{titreDeGroupe}</p>
                  ) : null}
                  <button
                    type="button"
                    onMouseMove={() => setIndice(i)}
                    onClick={() => aller(r)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${i === choisi ? "bg-accent-soft" : ""}`}
                  >
                    <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${i === choisi ? "bg-surface text-accent" : "bg-surface-2 text-ink-muted"}`}>
                      <r.icone className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{r.titre}</span>
                      {r.detail ? <span className="block truncate text-xs text-ink-muted">{r.detail}</span> : null}
                    </span>
                    {i === choisi ? <CornerDownLeft className="size-4 shrink-0 text-ink-faint" /> : <ArrowRight className="size-4 shrink-0 text-transparent" />}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
