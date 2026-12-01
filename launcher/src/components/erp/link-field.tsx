"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Plus } from "lucide-react";
import { chercherLien, creerDocument, listerDocuments, type SuggestionLien } from "@/lib/erp/api";
import { inputClasses } from "@/components/erp/field";
import { libelleSansSuffixe, type CreationRapideErp } from "@/config/erp";
import { nomLivre, nomsLivresCorrespondant } from "@/lib/erp/lexique";

/**
 * Champ de liaison vers un autre document — client, article, entrepôt, compte…
 *
 * ── Pourquoi ce composant décide de la crédibilité des écrans ───────────────
 *
 * C'est le seul endroit où l'on ne peut pas tricher. Une facture se saisit en
 * choisissant un client et des articles ; si ces champs sont de simples zones
 * de texte, le client tape un nom approximatif, ERPNext refuse, et l'écran
 * devient pire que le Desk qu'il remplace.
 *
 * La recherche passe par `frappe.desk.search.search_link`, l'endpoint du Desk :
 * mêmes permissions, mêmes champs de recherche que Frappe. Un article se trouve
 * donc par sa désignation autant que par son code, comme partout ailleurs.
 *
 * ── Deux choix de comportement ──────────────────────────────────────────────
 *
 * La liste s'ouvre au FOCUS, avant toute frappe, avec les premiers résultats.
 * Sur un fichier de dix clients, personne ne devrait avoir à deviner la
 * première lettre.
 *
 * La valeur retenue est toujours un identifiant Frappe existant. Le champ ne
 * conserve JAMAIS une saisie libre : ce qui n'a pas été choisi dans la liste
 * est effacé à la sortie du champ, faute de quoi on enverrait au serveur un
 * client qui n'existe pas.
 *
 * ── Créer ce qui manque, sans quitter le champ (16/09/2026) ─────────────────
 *
 * Avec `creation`, la liste propose « Créer « FABREX » » quand rien ne
 * correspond, et « Depuis vos pistes » pour les valeurs qui existent ailleurs
 * sous forme de texte. Le document est créé au clic, puis sélectionné : la
 * règle « toujours un identifiant existant » tient, parce qu'il existe
 * désormais.
 */
export function LinkField({
  doctype,
  valeur,
  onChange,
  filtres,
  invalid = false,
  id: idExterne,
  placeholder = "Rechercher…",
  sansSuffixe = false,
  creation,
}: {
  doctype: string;
  valeur: string;
  onChange: (valeur: string) => void;
  filtres?: Record<string, unknown>;
  invalid?: boolean;
  id?: string;
  placeholder?: string;
  /**
   * Masque le suffixe de société d'ERPNext dans ce qui est AFFICHÉ.
   *
   * ⚠️  La valeur remontée par `onChange` reste le nom complet. Le champ montre
   *     « TVA 20 % », ERPNext reçoit « TVA 20 % - NT » — l'amputer produirait un
   *     lien introuvable.
   */
  sansSuffixe?: boolean;
  /** Création à la volée du document cible — voir `CreationRapideErp`. */
  creation?: CreationRapideErp;
}) {
  /**
   * Ce que le client lit, par opposition à ce qu'ERPNext reçoit.
   *
   * Mémoïsée : elle est lue par l'effet de fermeture au clic extérieur, qui
   * réattacherait son écouteur à chaque rendu si l'identité de la fonction
   * changeait.
   */
  const afficher = useCallback(
    // « Unit » se lit « Pièce », « Finished Goods - NT » « Produits finis » :
    // les noms livrés par ERPNext, traduits à l'affichage seulement.
    (v: string) => (sansSuffixe ? libelleSansSuffixe(nomLivre(doctype, v)) : nomLivre(doctype, v)),
    [sansSuffixe, doctype],
  );
  const idAuto = useId();
  const id = idExterne ?? idAuto;
  // `role="combobox"` exige `aria-controls` : sans lui, un lecteur d'écran
  // annonce un champ à liste déroulante sans jamais désigner la liste.
  const idListe = `${id}-suggestions`;

  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState(() => afficher(valeur));
  const [suggestions, setSuggestions] = useState<SuggestionLien[]>([]);
  /** Valeurs venues d'ailleurs (« Depuis vos pistes »), à créer d'un clic. */
  const [depuis, setDepuis] = useState<string[]>([]);
  const [chargement, setChargement] = useState(false);
  const [creationEnCours, setCreationEnCours] = useState<string | null>(null);
  const [refusCreation, setRefusCreation] = useState<string | null>(null);
  const conteneur = useRef<HTMLDivElement>(null);

  // La valeur peut changer en dehors du champ (réinitialisation du formulaire,
  // ligne dupliquée) : sans cette synchronisation, l'affichage resterait figé
  // sur l'ancienne saisie. Faite pendant le RENDU et non dans un effet, où un
  // `setState` synchrone afficherait brièvement l'ancienne valeur.
  const [valeurSuivie, setValeurSuivie] = useState(valeur);
  if (valeurSuivie !== valeur) {
    setValeurSuivie(valeur);
    setSaisie(afficher(valeur));
  }

  // Recherche différée : 250 ms sans frappe. Sans ce délai, saisir « Menuiserie »
  // déclenchait dix requêtes dont neuf périmées à l'arrivée.
  useEffect(() => {
    if (!ouvert) return;

    let annule = false;
    // `setChargement` est appelé DANS le callback différé, pas dans le corps de
    // l'effet : un `setState` synchrone y provoquerait un rendu en cascade à
    // chaque frappe.
    const minuteur = setTimeout(() => {
      if (!annule) setChargement(true);
      const source = creation?.suggererDepuis;
      // « mètre » cherche aussi « Meter » : Frappe ne connaît que le nom
      // anglais des unités, familles et entrepôts qu'il a livrés.
      const anglais = nomsLivresCorrespondant(doctype, saisie);
      Promise.all([
        Promise.all([saisie, ...anglais].map((t) => chercherLien(doctype, t, filtres))).then((listes) => {
          const vues = new Set<string>();
          return listes.flat().filter((s) => !vues.has(s.valeur) && Boolean(vues.add(s.valeur)));
        }),
        source
          ? listerDocuments(source.doctype, {
              champs: [source.champ],
              filtres: saisie.trim() ? { [source.champ]: ["like", `%${saisie.trim()}%`] } : undefined,
              limite: 40,
            }).catch(() => [])
          : Promise.resolve([]),
      ])
        .then(([trouves, ailleurs]) => {
          if (annule) return;
          setSuggestions(trouves);
          // Distinctes, non vides, et pas déjà dans le carnet — sinon la même
          // entreprise apparaîtrait deux fois, dont une « à créer ».
          const connues = new Set(trouves.map((t) => t.valeur.toLowerCase()));
          const vues = new Set<string>();
          const candidates: string[] = [];
          for (const d of ailleurs) {
            const v = String(d[source!.champ] ?? "").trim();
            const cle = v.toLowerCase();
            if (!v || connues.has(cle) || vues.has(cle)) continue;
            vues.add(cle);
            candidates.push(v);
            if (candidates.length >= 6) break;
          }
          setDepuis(candidates);
        })
        .finally(() => {
          if (!annule) setChargement(false);
        });
    }, 250);

    return () => {
      annule = true;
      clearTimeout(minuteur);
    };
    // `filtres` est un objet littéral recréé à chaque rendu du parent : le
    // sérialiser évite une boucle de requêtes infinie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, saisie, ouvert, JSON.stringify(filtres ?? null), creation?.suggererDepuis]);

  // Fermeture au clic extérieur.
  useEffect(() => {
    if (!ouvert) return;

    function auClic(evenement: MouseEvent) {
      if (!conteneur.current?.contains(evenement.target as Node)) {
        setOuvert(false);
        setRefusCreation(null);
        // Saisie libre non validée : on rétablit la dernière valeur réelle.
        setSaisie(afficher(valeur));
      }
    }
    document.addEventListener("mousedown", auClic);
    return () => document.removeEventListener("mousedown", auClic);
  }, [ouvert, valeur, afficher]);

  function choisir(suggestion: SuggestionLien) {
    onChange(suggestion.valeur);
    setSaisie(afficher(suggestion.valeur));
    setOuvert(false);
    setRefusCreation(null);
  }

  /**
   * Crée le document cible depuis le texte, puis le sélectionne.
   *
   * Un document qui existe déjà sous ce nom (créé entre-temps, ou cherché avec
   * une casse différente) est simplement sélectionné : le refus de Frappe dit
   * « existe déjà », et c'est exactement ce que l'on voulait.
   */
  async function creer(texte: string) {
    if (!creation || creationEnCours) return;
    const nom = texte.trim();
    if (!nom) return;
    setCreationEnCours(nom);
    setRefusCreation(null);
    try {
      const donnees = creation.construire?.(nom) ?? { [creation.champNom]: nom };
      const cree = await creerDocument(doctype, donnees);
      choisir({ valeur: cree.name, description: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (/existe déjà|already exists|duplicate/i.test(message)) {
        choisir({ valeur: nom, description: null });
      } else {
        setRefusCreation(message || "La création a été refusée.");
      }
    } finally {
      setCreationEnCours(null);
    }
  }

  const saisieNette = saisie.trim();
  const dejaConnue =
    suggestions.some((s) =>
      [s.valeur, afficher(s.valeur)].some((v) => v.toLowerCase() === saisieNette.toLowerCase()),
    ) ||
    depuis.some((d) => d.toLowerCase() === saisieNette.toLowerCase());
  const proposerCreation = Boolean(creation) && saisieNette.length > 0 && !dejaConnue && !chargement;
  const rienDuTout = suggestions.length === 0 && depuis.length === 0 && !proposerCreation;

  return (
    <div ref={conteneur} className="relative">
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={ouvert}
          aria-controls={idListe}
          aria-autocomplete="list"
          value={saisie}
          placeholder={placeholder}
          onFocus={() => setOuvert(true)}
          onChange={(e) => {
            setSaisie(e.target.value);
            setOuvert(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOuvert(false);
              setSaisie(afficher(valeur));
            }
            if (e.key === "Enter" && ouvert) {
              e.preventDefault();
              if (suggestions.length > 0) choisir(suggestions[0]);
              else if (proposerCreation) void creer(saisieNette);
            }
          }}
          className={`${inputClasses(invalid)} pr-8`}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-faint">
          {(chargement || creationEnCours) && ouvert ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ChevronDown className="size-4" />
          )}
        </span>
      </div>

      {ouvert ? (
        <ul
          id={idListe}
          role="listbox"
          className="animate-pop absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-[0_12px_32px_rgba(16,24,40,0.12)]"
        >
          {rienDuTout ? (
            <li className="px-3 py-2 text-[13px] text-ink-muted">
              {chargement ? "Recherche…" : "Aucun résultat"}
            </li>
          ) : null}

          {suggestions.map((s) => (
            <li key={s.valeur}>
              <button
                type="button"
                role="option"
                aria-selected={s.valeur === valeur}
                // `onMouseDown` et non `onClick` : le clic ferme d'abord la
                // liste via le `blur`, et le `click` n'atteindrait jamais sa
                // cible.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choisir(s);
                }}
                className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-ink">{afficher(s.valeur)}</span>
                  {s.description ? (
                    <span className="block truncate text-xs text-ink-muted">
                      {s.description}
                    </span>
                  ) : null}
                </span>
                {s.valeur === valeur ? (
                  <Check className="mt-0.5 size-3.5 shrink-0 text-accent" />
                ) : null}
              </button>
            </li>
          ))}

          {/* ── Ce qui existe ailleurs, et ce qui n'existe pas encore ──────────
              Après les vrais résultats, séparés d'un trait : un clic ici ÉCRIT
              un document, et cela ne doit pas se confondre avec un choix. */}
          {depuis.length > 0 && creation?.suggererDepuis ? (
            <li className="mt-1 border-t border-line pt-1">
              <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                {creation.suggererDepuis.libelle}
              </p>
              <ul>
                {depuis.map((d) => (
                  <li key={d}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      disabled={creationEnCours !== null}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void creer(d);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
                    >
                      <Plus className="size-3.5 shrink-0 text-ink-faint" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{d}</span>
                      <span className="shrink-0 text-xs text-ink-muted">
                        {creationEnCours === d ? "Création…" : "créer"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ) : null}

          {proposerCreation ? (
            <li className={suggestions.length > 0 || depuis.length > 0 ? "mt-1 border-t border-line pt-1" : ""}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                disabled={creationEnCours !== null}
                onMouseDown={(e) => {
                  e.preventDefault();
                  void creer(saisieNette);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
              >
                <Plus className="size-3.5 shrink-0 text-accent" />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                  {creationEnCours === saisieNette ? "Création…" : `Créer « ${saisieNette} »`}
                </span>
              </button>
            </li>
          ) : null}

          {refusCreation ? (
            <li className="px-3 py-2 text-xs text-[var(--color-danger)]">{refusCreation}</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
