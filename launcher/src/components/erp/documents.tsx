"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Eye, FilePlus2, FileText, Image as ImageIcon, Loader2, Paperclip, Plus, Printer, Trash2, Upload } from "lucide-react";

import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { inputClasses } from "@/components/erp/field";
import { formaterDate } from "@/components/erp/liste-view";
import { metierDe, profilIndustriel } from "@/config/metiers";
import { useMetier } from "@/lib/metier/contexte";
import type { DocumentFrappe } from "@/lib/erp/api";
import {
  CATEGORIES,
  categoriesProposees,
  conformiteDeCote,
  estUneCategorie,
  libelleCategorie,
  modelesPour,
  nomDuDocumentCree,
  rendreDocument,
  tailleLisible,
  verdictDesCotes,
  type CategorieDocument,
  type DonneesDocument,
  type Modele,
} from "@/lib/erp/documents";
import { creerDocumentDepuisModele, documentsDe, joindreDocument, preremplir, retirerDocument, type DocumentJoint } from "@/lib/erp/documents-api";

/**
 * Les documents d'une fiche — sur TOUTES les fiches de l'ERP, et sur un lot.
 *
 * Deux gestes, un panneau à la fois :
 *   Joindre   un fichier (bouton ou glisser-déposer), avec sa catégorie ;
 *   Créer     un document depuis un modèle (fiche suiveuse, PV de contrôle,
 *             certificat de conformité, étiquette de lot, document libre),
 *             prérempli depuis la fiche, relu, puis rangé en PDF.
 *
 * Les catégories et les modèles du MÉTIER de l'entreprise passent en premier
 * (`ProfilIndustriel`) : un usineur voit « Plan » et « Programme CN » avant
 * « Analyse ».
 */

function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Vue = { quoi: "liste" } | { quoi: "choix" } | { quoi: "modele"; modele: Modele; donnees: DonneesDocument | null };

export function PanneauDocuments({ doctype, doc, delay = 6 }: { doctype: string; doc: DocumentFrappe; delay?: number }) {
  const { metier } = useMetier();
  const profil = profilIndustriel(metier);
  // Un métier qui ne fabrique pas dit ses documents ailleurs (la carrosserie : photos, expertise, carte grise).
  const duMetier = profil?.documents ?? (metier ? metierDe(metier).documents : undefined);
  const categories = useMemo(() => categoriesProposees(duMetier), [duMetier]);
  const modeles = useMemo(() => modelesPour(doctype, profil?.modeles), [doctype, profil]);

  const [version, setVersion] = useState(0);
  const [lus, setLus] = useState<{ pour: string; liste: DocumentJoint[] } | null>(null);
  const [erreurLecture, setErreurLecture] = useState<string | null>(null);
  const [vue, setVue] = useState<Vue>({ quoi: "liste" });
  const [categorie, setCategorie] = useState<CategorieDocument>(categories[0] ?? "autre");
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ton: "ok" | "erreur"; texte: string } | null>(null);
  const [survol, setSurvol] = useState(false);
  const entree = useRef<HTMLInputElement>(null);
  const cle = `${doctype}/${doc.name}:${version}`;

  useEffect(() => {
    let annule = false;
    documentsDe(doctype, doc.name)
      .then((liste) => !annule && setLus({ pour: cle, liste }))
      .catch((e: unknown) => !annule && setErreurLecture(e instanceof Error ? e.message : "Lecture impossible."));
    return () => {
      annule = true;
    };
  }, [doctype, doc.name, cle]);

  const liste = lus?.pour === cle ? lus.liste : null;

  const joindre = async (fichiers: FileList | File[]) => {
    setMessage(null);
    for (const f of Array.from(fichiers)) {
      setEnvoi(f.name);
      try {
        await joindreDocument(f, f.name, doctype, doc.name, categorie);
      } catch (e) {
        setMessage({ ton: "erreur", texte: `${f.name} : ${e instanceof Error ? e.message : "refusé."}` });
        setEnvoi(null);
        setVersion((v) => v + 1);
        return;
      }
    }
    setEnvoi(null);
    setMessage({ ton: "ok", texte: fichiers.length > 1 ? `${fichiers.length} documents joints.` : "Document joint." });
    setVersion((v) => v + 1);
  };

  const retirer = async (d: DocumentJoint) => {
    if (!window.confirm(`Retirer « ${d.fichier} » ? Le fichier sera supprimé.`)) return;
    try {
      await retirerDocument(d.nom);
      setVersion((v) => v + 1);
    } catch (e) {
      setMessage({ ton: "erreur", texte: e instanceof Error ? e.message : "Suppression refusée." });
    }
  };

  const ouvrirModele = (modele: Modele) => {
    setVue({ quoi: "modele", modele, donnees: null });
    void preremplir(modele.id, doctype, doc, aujourdhui())
      .then((donnees) => setVue((v) => (v.quoi === "modele" && v.modele.id === modele.id ? { ...v, donnees } : v)))
      .catch(() => setVue((v) => (v.quoi === "modele" && v.modele.id === modele.id ? { ...v, donnees: { ...videAvecDate() } } : v)));
  };

  if (vue.quoi === "modele") {
    return (
      <EditeurDeModele
        modele={vue.modele}
        donnees={vue.donnees}
        onChange={(donnees) => setVue({ ...vue, donnees })}
        onRetour={() => setVue({ quoi: "choix" })}
        onCree={(fichier) => {
          setVue({ quoi: "liste" });
          setMessage({ ton: "ok", texte: `« ${fichier} » créé et rangé avec la fiche.` });
          setVersion((v) => v + 1);
        }}
        doctype={doctype}
        nom={doc.name}
        delay={delay}
      />
    );
  }

  return (
    <Section
      title="Documents"
      description="Plans, certificats, PV, photos… joints à cette fiche, ou créés depuis un modèle."
      delay={delay}
      action={
        vue.quoi === "liste" ? (
          <span className="flex gap-2">
            <Button icon={FilePlus2} onClick={() => setVue({ quoi: "choix" })}>
              Créer
            </Button>
            <Button icon={Upload} onClick={() => entree.current?.click()} disabled={envoi !== null}>
              Joindre
            </Button>
          </span>
        ) : (
          <Button variant="ghost" icon={ArrowLeft} onClick={() => setVue({ quoi: "liste" })}>
            Retour
          </Button>
        )
      }
    >
      <input
        ref={entree}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void joindre(e.target.files);
          e.target.value = "";
        }}
      />

      {vue.quoi === "choix" ? (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {modeles.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => ouvrirModele(m)}
                className="flex h-full w-full items-start gap-3 rounded-xl border border-line p-3 text-left transition-colors hover:border-line-strong hover:bg-surface-2"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
                  <FileText className="size-4" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold text-ink">{m.libelle}</span>
                  <span className="block text-[12px] text-ink-muted">{m.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => {
            e.preventDefault();
            setSurvol(false);
            if (e.dataTransfer.files.length) void joindre(e.dataTransfer.files);
          }}
          className={`rounded-xl transition-colors ${survol ? "bg-accent-soft ring-2 ring-accent/40" : ""}`}
        >
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
            <label htmlFor={`categorie-${doc.name}`}>Catégorie des prochains fichiers :</label>
            <select
              id={`categorie-${doc.name}`}
              value={categorie}
              onChange={(e) => estUneCategorie(e.target.value) && setCategorie(e.target.value)}
              className="rounded-lg border border-line bg-surface px-2 py-1 text-[12px] text-ink"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORIES[c]}
                </option>
              ))}
            </select>
            {envoi ? (
              <span className="inline-flex items-center gap-1">
                <Loader2 className="size-3.5 animate-spin" /> {envoi}…
              </span>
            ) : null}
          </div>

          {erreurLecture ? (
            <p className="text-[13px] text-ink-muted">{erreurLecture}</p>
          ) : !liste ? (
            <p className="text-[13px] text-ink-muted">Lecture…</p>
          ) : liste.length === 0 ? (
            <button
              type="button"
              onClick={() => entree.current?.click()}
              className="flex w-full flex-col items-center gap-1 rounded-xl border border-dashed border-line px-4 py-6 text-[13px] text-ink-muted hover:border-line-strong hover:bg-surface-2"
            >
              <Paperclip className="size-5 text-ink-faint" />
              Glissez un fichier ici, ou cliquez pour en joindre un.
            </button>
          ) : (
            <ul className="divide-y divide-line">
              {liste.map((d) => (
                <li key={d.nom} className="flex items-center gap-3 py-2">
                  {/\.(png|jpe?g|gif|webp|heic)$/i.test(d.fichier) ? (
                    <ImageIcon className="size-4 shrink-0 text-ink-faint" />
                  ) : (
                    <FileText className="size-4 shrink-0 text-ink-faint" />
                  )}
                  <span className="min-w-0 flex-1">
                    <a href={d.url} target="_blank" rel="noreferrer" className="block truncate text-[13px] font-medium text-ink hover:text-accent">
                      {d.fichier}
                    </a>
                    <span className="block text-[11px] text-ink-muted">
                      {d.categorie ? `${libelleCategorie(d.categorie)} · ` : ""}
                      {tailleLisible(d.taille)} · {formaterDate(d.date)}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Retirer ${d.fichier}`}
                    onClick={() => void retirer(d)}
                    className="grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {message ? (
        <p role="status" className={`mt-3 text-[12px] ${message.ton === "ok" ? "text-[var(--color-ok)]" : "text-[var(--color-danger)]"}`}>
          {message.texte}
        </p>
      ) : null}
    </Section>
  );
}

function videAvecDate(): DonneesDocument {
  return {
    titre: "",
    entreprise: "",
    date: aujourdhui().split("-").reverse().join("/"),
    reference: "",
    article: "",
    designation: "",
    quantite: "",
    client: "",
    commande: "",
    livraison: "",
    lot: "",
    dateLimite: "",
    signataire: "",
    texte: "",
    operations: [],
    matiere: [],
    cotes: [{ caracteristique: "", nominal: "", mini: "", maxi: "", mesure: "" }],
  };
}

// ── Créer depuis un modèle ──────────────────────────────────────────────────

function EditeurDeModele({
  modele,
  donnees,
  onChange,
  onRetour,
  onCree,
  doctype,
  nom,
  delay,
}: {
  modele: Modele;
  donnees: DonneesDocument | null;
  onChange: (d: DonneesDocument) => void;
  onRetour: () => void;
  onCree: (fichier: string) => void;
  doctype: string;
  nom: string;
  delay: number;
}) {
  const [apercu, setApercu] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const html = useMemo(() => (donnees ? rendreDocument(modele.id, donnees) : ""), [modele.id, donnees]);

  const creer = async () => {
    if (!donnees) return;
    setEnvoi(true);
    setErreur(null);
    const fichier = nomDuDocumentCree(modele, donnees);
    try {
      await creerDocumentDepuisModele(html, fichier, modele.orientation, doctype, nom, modele.categorie);
      onCree(fichier);
    } catch (e) {
      setErreur(`${e instanceof Error ? e.message : "Le PDF n'a pas pu être créé."} Vous pouvez l'imprimer, ou l'enregistrer en PDF depuis l'impression.`);
    } finally {
      setEnvoi(false);
    }
  };

  const imprimer = () => {
    const fenetre = window.open("", "_blank");
    if (!fenetre) return;
    fenetre.document.write(html);
    fenetre.document.close();
    fenetre.focus();
    fenetre.print();
  };

  return (
    <Section
      title={modele.libelle}
      description={modele.description}
      delay={delay}
      action={
        <Button variant="ghost" icon={ArrowLeft} onClick={onRetour}>
          Modèles
        </Button>
      }
    >
      {!donnees ? (
        <p className="flex items-center gap-2 text-[13px] text-ink-muted">
          <Loader2 className="size-4 animate-spin" /> Préremplissage depuis la fiche…
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {modele.champs.map((c) => (
              <label key={c.cle} className={`block text-[12px] text-ink-muted ${c.zone ? "sm:col-span-2" : ""}`}>
                {c.libelle}
                {c.zone ? (
                  <textarea rows={3} value={donnees[c.cle]} onChange={(e) => onChange({ ...donnees, [c.cle]: e.target.value })} className={`${inputClasses(false)} mt-1`} />
                ) : (
                  <input value={donnees[c.cle]} onChange={(e) => onChange({ ...donnees, [c.cle]: e.target.value })} className={`${inputClasses(false)} mt-1`} />
                )}
              </label>
            ))}
          </div>

          {modele.cotes ? <Cotes donnees={donnees} onChange={onChange} /> : null}

          {modele.id === "fiche-suiveuse" ? (
            <p className="text-[12px] text-ink-muted">
              {donnees.operations.length > 0
                ? `${donnees.operations.length} opération${donnees.operations.length > 1 ? "s" : ""}, avec le numéro à taper à la borne.`
                : "Cet ordre n'a pas encore de fiches de travail : lancez-le pour qu'elles figurent sur la fiche suiveuse."}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="ghost" icon={Eye} onClick={() => setApercu((v) => !v)}>
              {apercu ? "Masquer l'aperçu" : "Aperçu"}
            </Button>
            <Button icon={Printer} onClick={imprimer}>
              Imprimer
            </Button>
            <Button variant="primary" icon={FilePlus2} onClick={() => void creer()} disabled={envoi}>
              {envoi ? "Création…" : "Créer le PDF"}
            </Button>
          </div>
          {erreur ? <p className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}
          {apercu ? (
            <iframe title={`Aperçu — ${modele.libelle}`} srcDoc={html} sandbox="" className="h-[560px] w-full rounded-xl border border-line bg-white" />
          ) : null}
        </div>
      )}
    </Section>
  );
}

function Cotes({ donnees, onChange }: { donnees: DonneesDocument; onChange: (d: DonneesDocument) => void }) {
  const verdict = verdictDesCotes(donnees.cotes);
  const poser = (i: number, cle: keyof DonneesDocument["cotes"][number], v: string) =>
    onChange({ ...donnees, cotes: donnees.cotes.map((c, j) => (j === i ? { ...c, [cle]: v } : c)) });
  const teinte = {
    conforme: "bg-emerald-500/15 text-[var(--color-ok)]",
    "non-conforme": "bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
    incomplet: "bg-surface-2 text-ink-muted",
    vide: "bg-surface-2 text-ink-muted",
  }[verdict];
  const mot = { conforme: "Conforme", "non-conforme": "Non conforme", incomplet: "À compléter", vide: "Aucune cote" }[verdict];
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-ink-faint">Cotes relevées</span>
        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${teinte}`}>{mot}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-ink-faint">
              <th className="pb-1 font-semibold">Caractéristique</th>
              <th className="pb-1 font-semibold">Nominal</th>
              <th className="pb-1 font-semibold">Mini</th>
              <th className="pb-1 font-semibold">Maxi</th>
              <th className="pb-1 font-semibold">Mesuré</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {donnees.cotes.map((c, i) => {
              const avis = conformiteDeCote(c);
              return (
                <tr key={i}>
                  {(["caracteristique", "nominal", "mini", "maxi", "mesure"] as const).map((k) => (
                    <td key={k} className="py-1 pr-1.5">
                      <input
                        value={c[k]}
                        inputMode={k === "caracteristique" ? undefined : "decimal"}
                        aria-label={`${k} ligne ${i + 1}`}
                        onChange={(e) => poser(i, k, e.target.value)}
                        className={`w-full rounded-lg border bg-surface px-2 py-1.5 text-[13px] ${
                          k === "mesure" && avis === false ? "border-[var(--color-danger)] text-[var(--color-danger)]" : k === "mesure" && avis === true ? "border-emerald-500" : "border-line"
                        }`}
                      />
                    </td>
                  ))}
                  <td className="py-1">
                    <button
                      type="button"
                      aria-label={`Retirer la ligne ${i + 1}`}
                      onClick={() => onChange({ ...donnees, cotes: donnees.cotes.filter((_, j) => j !== i) })}
                      className="grid size-8 place-items-center rounded-lg text-ink-faint hover:text-[var(--color-danger)]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" icon={Plus} onClick={() => onChange({ ...donnees, cotes: [...donnees.cotes, { caracteristique: "", nominal: "", mini: "", maxi: "", mesure: "" }] })}>
        Ajouter une cote
      </Button>
    </div>
  );
}
