"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, GripVertical } from "lucide-react";

import type { KanbanErp, RessourceErp } from "@/config/erp";
import { formaterEuros } from "@/components/erp/line-items";
import { Pastille, formaterDate } from "@/components/erp/liste-view";
import { traduireTerme } from "@/lib/erp/lexique";
import { mettreAJourDocument, type DocumentFrappe } from "@/lib/erp/api";
import { DialogueMotifPerte } from "@/components/erp/motif-perte";
import { PointImportance } from "@/components/erp/importance";

/**
 * Le tableau — un kanban, sur l'état qui progresse.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI IL VIT DANS LE KIT, ET NON DANS LE CRM
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Une affaire passe de « Qualification » à « Gagnée ». Un devis passe de
 * « Envoyé » à « Accepté ». Un ordre de fabrication de « Non démarré » à
 * « Terminé ». C'est le même geste, sur trois logiciels : l'écrire une fois
 * dans le kit évite d'en avoir trois versions qui divergeront.
 *
 * Une ressource l'obtient en déclarant `kanban` dans son registre. Rien à
 * écrire de plus.
 *
 * ── ⚠️  LA COLONNE « AUTRES » N'EST PAS UN DÉTAIL ─────────────────────────
 *
 * Les états sont des DOCTYPES chez Frappe (`CRM Deal Status`) : le client peut
 * en ajouter. Un document dont l'état ne figure pas dans les colonnes déclarées
 * DOIT rester visible — le faire disparaître du tableau donnerait l'impression
 * qu'une affaire s'est volatilisée, et c'est le pire défaut possible sur un
 * écran qui sert à ne rien oublier.
 *
 * ── ⚠️  CE QUE LE GLISSER-DÉPOSER FAIT VRAIMENT ───────────────────────────
 *
 * Il écrit UN champ, par `PUT`, et laisse Frappe faire le reste : ses contrôles,
 * ses automatismes, son historique. On ne recopie aucune règle métier ici — une
 * affaire « Gagnée » crée un client dans l'ERP par un lien côté Frappe, pas par
 * du code d'écran.
 *
 * L'affichage est OPTIMISTE — la carte bouge tout de suite — et REVIENT à sa
 * place si le serveur refuse. Attendre la réponse rendrait le tableau mou ;
 * ne pas revenir laisserait croire à un déplacement qui n'a pas eu lieu.
 *
 * ── ⚠️  AU DOIGT, IL N'Y A PAS DE GLISSER-DÉPOSER ─────────────────────────
 *
 * Le glisser-déposer HTML5 (`draggable`, `dataTransfer`) n'existe pas sur les
 * écrans tactiles : iOS et Android n'émettent aucun événement `drag`. Sur un
 * téléphone, le tableau était donc une simple lecture — sans que rien ne le
 * dise. Chaque carte porte désormais un bouton « Déplacer » qui déroule les
 * colonnes possibles ; il est toujours visible au doigt (`pointer-coarse`), et
 * n'apparaît qu'au survol à la souris, où le glisser reste le geste naturel.
 * Les deux chemins appellent la même `deplacer` : une seule règle d'écriture.
 */

/** Ce que porte une carte, une fois le document lu. */
interface Carte {
  nom: string;
  titre: string;
  sousTitre?: string;
  montant?: number;
  echeance?: string;
  /** L'état brut, tel qu'il est en base — utile pour la colonne « Autres ». */
  etat: string;
  /** La couleur choisie par l'équipe, quand la ressource en porte une. */
  couleur?: unknown;
  /** L'importance, quand la ressource en porte une (un point de couleur). */
  importance?: unknown;
  /** Le projet auquel le document est rattaché, nommé. */
  projet?: string | null;
}

const AUTRES = "__autres__";

/**
 * Cartes montrées par colonne, avant « Afficher la suite ».
 *
 * Le tableau reçoit désormais TOUTE la liste (12/10/2026) et non plus les cent
 * documents les plus récents : une colonne « Nouveau » peut porter quatre cents
 * pistes. On en montre cinquante, on écrit combien il en reste — et l'en-tête
 * de la colonne compte toujours TOUTES ses cartes, montant compris.
 */
export const CARTES_PAR_COLONNE = 50;

export function KanbanErp({
  ressource,
  documents,
  projetDe,
  onChange,
}: {
  ressource: RessourceErp;
  documents: DocumentFrappe[];
  /** Le nom du projet d'un document, quand la ressource en a (la liste le lit). */
  projetDe?: (doc: DocumentFrappe) => string | null;
  /** Prévient la liste qu'un document a changé, pour qu'elle se resynchronise. */
  onChange: () => void;
}) {
  const router = useRouter();
  const kanban = ressource.kanban!;
  const [local, setLocal] = useState<DocumentFrappe[] | null>(null);
  const [survolee, setSurvolee] = useState<string | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  /** La carte dont la liste « Déplacer vers » est déroulée, s'il y en a une. */
  const [menuPour, setMenuPour] = useState<string | null>(null);
  /**
   * Un déplacement vers un état de PERTE, en attente de son motif.
   *
   * Frappe refuse « Perdue » sans `lost_reason` : la carte revenait à sa place
   * avec un message en anglais. On demande le motif d'abord, et la carte ne
   * bouge qu'une fois le motif connu.
   */
  const [perte, setPerte] = useState<{ nom: string; versEtat: string } | null>(null);
  const [perteEnCours, setPerteEnCours] = useState(false);
  /** Combien de cartes chaque colonne montre, une fois « la suite » demandée. */
  const [montrees, setMontrees] = useState<Record<string, number>>({});

  // `local` n'existe que le temps d'un déplacement : hors de là, c'est la liste
  // du parent qui fait foi, sinon un rechargement resterait invisible.
  const lignes = local ?? documents;

  const colonnes = useMemo(() => {
    const connues = new Set(kanban.colonnes.map((c) => c.valeur));
    const groupes = new Map<string, Carte[]>();
    for (const c of kanban.colonnes) groupes.set(c.valeur, []);

    for (const doc of lignes) {
      const etat = String(doc[kanban.champ] ?? "");
      const cle = connues.has(etat) ? etat : AUTRES;
      if (!groupes.has(cle)) groupes.set(cle, []);
      groupes.get(cle)!.push({
        nom: doc.name,
        titre: String(doc[kanban.titre] ?? doc.name),
        sousTitre: kanban.sousTitre ? String(doc[kanban.sousTitre] ?? "") : undefined,
        montant: kanban.montant ? Number(doc[kanban.montant]) || 0 : undefined,
        echeance: kanban.echeance ? (doc[kanban.echeance] as string | undefined) : undefined,
        etat,
        couleur: ressource.champCouleur ? doc[ressource.champCouleur] : undefined,
        importance: ressource.importance ? doc[ressource.importance.champ] : undefined,
        projet: projetDe?.(doc),
      });
    }

    const sortie = kanban.colonnes.map((c) => ({
      valeur: c.valeur,
      libelle: c.libelle,
      cartes: groupes.get(c.valeur) ?? [],
    }));
    const autres = groupes.get(AUTRES) ?? [];
    if (autres.length > 0) {
      sortie.push({ valeur: AUTRES, libelle: "Autres états", cartes: autres });
    }
    return sortie;
  }, [lignes, kanban, ressource.champCouleur, ressource.importance, projetDe]);

  /** Le geste du tableau : demande d'abord le motif si l'état visé l'exige. */
  function demanderDeplacement(nom: string, versEtat: string) {
    const doc = lignes.find((d) => d.name === nom);
    if (!doc || String(doc[kanban.champ] ?? "") === versEtat) return;
    if (ressource.motifDePerte?.etats.includes(versEtat)) {
      setRefus(null);
      setPerte({ nom, versEtat });
      return;
    }
    void deplacer(nom, versEtat);
  }

  async function deplacer(nom: string, versEtat: string, complement: Record<string, string> = {}) {
    setRefus(null);
    const doc = lignes.find((d) => d.name === nom);
    if (!doc || String(doc[kanban.champ] ?? "") === versEtat) return;

    const avant = lignes;
    setLocal(lignes.map((d) => (d.name === nom ? { ...d, [kanban.champ]: versEtat } : d)));

    try {
      await mettreAJourDocument(ressource.doctype, nom, { [kanban.champ]: versEtat, ...complement });
      setLocal(null);
      onChange();
    } catch (err) {
      // ⚠️  La carte REVIENT, et le refus se lit. Frappe refuse par exemple de
      //     conclure une affaire à laquelle il manque une pièce : la raison
      //     vient de lui, on ne la reformule pas.
      setLocal(avant);
      setRefus(err instanceof Error ? err.message : "Le déplacement a été refusé.");
    }
  }

  const carteEnPerte = perte ? lignes.find((d) => d.name === perte.nom) : undefined;
  const libelleEtatPerte = perte
    ? kanban.colonnes.find((c) => c.valeur === perte.versEtat)?.libelle ?? traduireTerme(perte.versEtat)
    : "";

  return (
    <div className="space-y-3">
      {refus ? (
        <p className="mx-4 rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-ink sm:mx-5">
          {refus}
        </p>
      ) : null}

      {perte && ressource.motifDePerte ? (
        <div className="mx-4 sm:mx-5">
          <p className="mb-2 text-[13px] font-medium text-ink">
            {String(carteEnPerte?.[kanban.titre] ?? perte.nom)}
          </p>
          <DialogueMotifPerte
            config={ressource.motifDePerte}
            libelleEtat={libelleEtatPerte}
            enCours={perteEnCours}
            onAnnuler={() => setPerte(null)}
            onConfirmer={(valeurs) => {
              setPerteEnCours(true);
              void deplacer(perte.nom, perte.versEtat, valeurs).finally(() => {
                setPerteEnCours(false);
                setPerte(null);
              });
            }}
          />
        </div>
      ) : null}

      {/* Le tableau défile HORIZONTALEMENT dans son propre cadre : la page,
          elle, ne doit jamais partir de côté. Sous 1024 px, le défilement se
          cale colonne par colonne et chaque colonne prend presque toute la
          largeur : on lit une étape entière, pas un bord de deux. Entre 600
          et 768 px — l'écran ouvert d'un pliable comme l'iPhone Duo — DEUX
          colonnes entières (25/10/2026) : à 288 px, la seconde y était coupée
          au bord. */}
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-4 sm:px-5 lg:snap-none">
        {colonnes.map((colonne) => {
          const total = colonne.cartes.reduce((s, c) => s + (c.montant ?? 0), 0);
          const cible = survolee === colonne.valeur;
          const limite = montrees[colonne.valeur] ?? CARTES_PAR_COLONNE;
          const reste = Math.max(0, colonne.cartes.length - limite);
          return (
            <section
              key={colonne.valeur}
              onDragOver={(e) => {
                if (colonne.valeur === AUTRES) return;
                e.preventDefault();
                setSurvolee(colonne.valeur);
              }}
              onDragLeave={() => setSurvolee((s) => (s === colonne.valeur ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setSurvolee(null);
                const nom = e.dataTransfer.getData("text/plain");
                if (nom && colonne.valeur !== AUTRES) demanderDeplacement(nom, colonne.valeur);
              }}
              className={`flex w-[84vw] shrink-0 snap-start flex-col rounded-2xl border transition-colors sm:w-[calc((100%-0.75rem)/2)] md:w-72 ${
                cible ? "border-accent bg-accent-soft" : "border-line bg-surface-2"
              }`}
            >
              <header className="flex items-baseline justify-between gap-2 px-3 py-2.5">
                <h3 className="truncate text-[13px] font-semibold text-ink">
                  {colonne.libelle}
                </h3>
                <span className="shrink-0 text-xs text-ink-muted tabular-nums">
                  {colonne.cartes.length}
                  {kanban.montant && total > 0 ? ` · ${formaterEuros(total)}` : ""}
                </span>
              </header>

              <div className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
                {colonne.cartes.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-ink-faint">
                    {colonne.valeur === AUTRES ? "" : "Déposez une carte ici"}
                  </p>
                ) : (
                  colonne.cartes.slice(0, limite).map((carte) => (
                    <article
                      key={carte.nom}
                      draggable={colonne.valeur !== AUTRES}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", carte.nom)}
                      onClick={() =>
                        router.push(
                          `/${ressource.base}/${ressource.slug}/${encodeURIComponent(carte.nom)}`,
                        )
                      }
                      className="group cursor-pointer rounded-xl border border-line bg-surface p-3 transition-colors hover:border-line-strong"
                    >
                      <div className="flex items-start gap-2">
                        <GripVertical className="mt-0.5 size-3.5 shrink-0 text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100" />
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                            {carte.couleur ? <Pastille valeur={carte.couleur} /> : null}
                            {ressource.importance ? (
                              <PointImportance valeur={carte.importance} importance={ressource.importance} />
                            ) : null}
                            <span className="truncate">{carte.titre}</span>
                          </p>
                          {carte.projet ? (
                            <p className="truncate text-xs font-medium text-ink-muted">{carte.projet}</p>
                          ) : null}
                          {carte.sousTitre ? (
                            <p className="truncate text-xs text-ink-muted">{carte.sousTitre}</p>
                          ) : null}
                          {carte.montant !== undefined && carte.montant > 0 ? (
                            <p className="mt-1 text-[13px] font-semibold text-ink tabular-nums">
                              {formaterEuros(carte.montant)}
                            </p>
                          ) : null}
                          {carte.echeance ? (
                            <p className="mt-0.5 text-xs text-ink-faint">
                              échéance {formaterDate(carte.echeance)}
                            </p>
                          ) : null}
                        </div>
                        {colonne.valeur !== AUTRES ? (
                          <button
                            type="button"
                            aria-label="Déplacer vers une autre colonne"
                            aria-expanded={menuPour === carte.nom}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuPour((m) => (m === carte.nom ? null : carte.nom));
                            }}
                            className="-mr-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint opacity-0 transition-opacity hover:bg-surface-2 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                          >
                            <ArrowRightLeft className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                      {menuPour === carte.nom ? (
                        <div
                          className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {kanban.colonnes
                            .filter((c) => c.valeur !== colonne.valeur)
                            .map((c) => (
                              <button
                                key={c.valeur}
                                type="button"
                                onClick={() => {
                                  setMenuPour(null);
                                  demanderDeplacement(carte.nom, c.valeur);
                                }}
                                className="rounded-full border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent"
                              >
                                → {c.libelle}
                              </button>
                            ))}
                        </div>
                      ) : null}
                      {/* ⚠️  On NOMME l'état inconnu. « Autres » sans dire lequel
                              obligerait à ouvrir la fiche pour comprendre
                              pourquoi la carte est là. */}
                      {colonne.valeur === AUTRES ? (
                        <p className="mt-2 text-xs text-ink-faint">
                          État « {traduireTerme(carte.etat) || "vide"} », hors des
                          colonnes ci-contre.
                        </p>
                      ) : null}
                    </article>
                  ))
                )}
                {reste > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setMontrees((m) => ({ ...m, [colonne.valeur]: limite + CARTES_PAR_COLONNE }))
                    }
                    className="rounded-xl border border-dashed border-line-strong px-3 py-2.5 text-[13px] font-medium text-ink-muted transition-colors hover:border-accent hover:text-accent"
                  >
                    Afficher la suite · {reste} de plus
                  </button>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
