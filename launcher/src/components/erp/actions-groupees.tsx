"use client";

import { useId, useState } from "react";
import { Ban, CheckCheck, Download, Eye, EyeOff, Pencil, Tags, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/erp/button";
import { Input, Select } from "@/components/erp/field";
import { LinkField } from "@/components/erp/link-field";
import { DialogueMotifPerte } from "@/components/erp/motif-perte";
import {
  BarreSelection,
  ConfirmationGroupee,
  useActionGroupee,
} from "@/components/ui/selection-groupee";
import type { ChampErp, RessourceErp } from "@/config/erp";
import {
  annulerDocument,
  documentsLies,
  mettreAJourDocument,
  soumettreDocument,
  supprimerDocument,
  supprimerRattaches,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { classerRattaches, decompteRattaches, genreDoctype } from "@/lib/erp/liens";
import {
  actionsGroupees,
  champsModifiables,
  enCsv,
  nomFichierExport,
  type ActionGroupee,
  type CleActionGroupee,
  type DroitsListe,
} from "@/lib/erp/actions-groupees";
import { libelleEtat } from "@/lib/erp/etats";
import { accorder, type NomGroupe } from "@/lib/selection";

/**
 * La barre des gestes groupés d'une liste métier : ce qu'on fait de plusieurs
 * documents cochés — valider, changer l'état, poser un champ, désactiver,
 * annuler, exporter, supprimer.
 *
 * Les RÈGLES (ce qui s'applique, ce qui s'écarte) vivent dans
 * `lib/erp/actions-groupees.ts` ; ici, seulement l'écran et les appels.
 *
 * ⚠️  Chaque geste s'exécute document par document, avec les droits de la
 *     personne. Frappe refuse ce qu'il doit refuser (un lien, un droit
 *     manquant), le bilan nomme chaque refus, et les refusés RESTENT cochés.
 */

const ICONES: Record<CleActionGroupee, LucideIcon> = {
  valider: CheckCheck,
  etat: Tags,
  modifier: Pencil,
  desactiver: EyeOff,
  reactiver: Eye,
  annuler: Ban,
  exporter: Download,
  supprimer: Trash2,
};

export function ActionsGroupees({
  ressource,
  documents,
  choisis,
  droits,
  onChoisis,
  onTermine,
}: {
  ressource: RessourceErp;
  documents: DocumentFrappe[];
  choisis: ReadonlySet<string>;
  droits: DroitsListe;
  onChoisis: (suivant: Set<string>) => void;
  /** Après un geste : la liste se relit, Frappe a pu changer plus que demandé. */
  onTermine: () => void;
}) {
  const id = useId();
  const groupe = useActionGroupee();
  const [ouverte, setOuverte] = useState<CleActionGroupee | null>(null);
  const [etat, setEtat] = useState("");
  const [motifDemande, setMotifDemande] = useState(false);
  const [champNom, setChampNom] = useState("");
  const [valeur, setValeur] = useState<unknown>("");

  const selectionnes = documents.filter((d) => choisis.has(d.name));
  const actions = actionsGroupees(ressource, selectionnes, droits);
  const nom: NomGroupe = genreDoctype(ressource.doctype) ?? {
    un: ressource.libelleSingulier,
    des: ressource.libelle.toLowerCase(),
  };
  const action = actions.find((a) => a.cle === ouverte) ?? null;
  const champs = champsModifiables(ressource);
  const champ = champs.find((c) => c.nom === champNom) ?? null;

  function fermer() {
    setOuverte(null);
    setMotifDemande(false);
  }

  async function executer(
    a: ActionGroupee,
    verbe: string,
    participe: string,
    operation: (nomDoc: string) => Promise<void>,
    suite?: string,
  ) {
    fermer();
    const bilan = await groupe.lancer(a.applicables, operation, { verbe, nom, participe, suite });
    // Les refusés restent cochés : on les voit, on les reprend. Les autres
    // ne sont plus là, ou ont changé — la liste se relit.
    onChoisis(new Set(bilan.refus.map((r) => r.id)));
    onTermine();
  }

  /**
   * Comme sur la fiche : dans le CRM, les notes, relances et appels rattachés
   * partent avec ; une affaire rattachée bloque, et elle est nommée.
   */
  async function supprimerUn(nomDoc: string) {
    if (ressource.base === "crm") {
      let rattaches = { subordonnes: [], bloquants: [] } as ReturnType<typeof classerRattaches>;
      try {
        rattaches = classerRattaches(await documentsLies(ressource.doctype, nomDoc));
      } catch {
        // Lecture impossible : on laisse tenter, Frappe refusera s'il le faut.
      }
      if (rattaches.bloquants.length > 0) {
        throw new Error(
          `Impossible de supprimer : ${decompteRattaches(rattaches.bloquants)} s'y rattache${
            rattaches.bloquants.length > 1 ? "nt" : ""
          }.`,
        );
      }
      await supprimerRattaches(rattaches.subordonnes);
    }
    await supprimerDocument(ressource.doctype, nomDoc);
  }

  function exporter(a: ActionGroupee) {
    const lignes = selectionnes.filter((d) => a.applicables.includes(d.name));
    const fichier = nomFichierExport(ressource);
    const url = URL.createObjectURL(
      new Blob([enCsv(ressource.colonnes, lignes, ressource.doctype)], { type: "text/csv;charset=utf-8" }),
    );
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = fichier;
    lien.click();
    URL.revokeObjectURL(url);
    groupe.poserAvis(`${accorder(lignes.length, nom, "exporté")} dans ${fichier}.`);
  }

  function choisir(a: ActionGroupee) {
    groupe.fermerAvis();
    if (a.cle === "exporter") {
      exporter(a);
      return;
    }
    if (a.cle === "etat") setEtat(ressource.kanban?.colonnes[0]?.valeur ?? "");
    if (a.cle === "modifier") {
      setChampNom(champs[0]?.nom ?? "");
      setValeur("");
    }
    setMotifDemande(false);
    setOuverte(a.cle);
  }

  // « 2 sont écartées (un document validé s'annule avant de se supprimer). »
  function phraseEcartes(a: ActionGroupee): string | undefined {
    const n = a.ecartes.length;
    if (n === 0) return undefined;
    return `${n} ${n > 1 ? "sont" : "est"} écarté${nom.feminin ? "e" : ""}${n > 1 ? "s" : ""}${
      a.motifEcart ? ` (${a.motifEcart})` : ""
    }.`;
  }

  const compte = (a: ActionGroupee) =>
    `${a.applicables.length} ${a.applicables.length > 1 ? nom.des : nom.un}`;

  function panneau(a: ActionGroupee): React.ReactNode {
    const enCours = Boolean(groupe.avancement);
    switch (a.cle) {
      case "valider":
        return (
          <ConfirmationGroupee
            // Le mot du métier quand la ressource en a un : on « lance » des
            // ordres de fabrication, on ne les « valide » pas (`motValider`).
            question={`${a.libelle} ${compte(a)} ?`}
            precision={[
              phraseEcartes(a),
              "Un document validé ne se modifie plus : il s'annule.",
            ]
              .filter(Boolean)
              .join(" ")}
            libelleConfirmer={`${a.libelle} ${compte(a)}`}
            enCours={enCours}
            onConfirmer={() =>
              void executer(
                a,
                ressource.motValider?.enCours.replace(/…$/, "") ?? "Validation",
                ressource.motValider?.participe ?? "validé",
                (n) => soumettreDocument(ressource.doctype, n),
              )
            }
            onRenoncer={fermer}
          />
        );
      case "annuler":
        return (
          <ConfirmationGroupee
            question={`Annuler ${compte(a)} ?`}
            precision={[
              phraseEcartes(a),
              "Les écritures et mouvements qu'ils portent sont contre-passés.",
            ]
              .filter(Boolean)
              .join(" ")}
            libelleConfirmer={`Annuler ${compte(a)}`}
            danger
            enCours={enCours}
            onConfirmer={() =>
              void executer(a, "Annulation", "annulé", (n) => annulerDocument(ressource.doctype, n))
            }
            onRenoncer={fermer}
          />
        );
      case "desactiver":
      case "reactiver": {
        const desactiver = a.cle === "desactiver";
        const champDesactivation = ressource.champDesactivation!;
        return (
          <ConfirmationGroupee
            question={`${desactiver ? "Désactiver" : "Réactiver"} ${compte(a)} ?`}
            precision={[
              phraseEcartes(a),
              desactiver
                ? "Une fiche désactivée ne se propose plus dans les nouveaux documents ; les anciens la gardent."
                : undefined,
            ]
              .filter(Boolean)
              .join(" ")}
            libelleConfirmer={desactiver ? "Désactiver" : "Réactiver"}
            enCours={enCours}
            onConfirmer={() =>
              void executer(a, desactiver ? "Désactivation" : "Réactivation", desactiver ? "désactivé" : "réactivé", (n) =>
                mettreAJourDocument(ressource.doctype, n, { [champDesactivation]: desactiver ? 1 : 0 }).then(
                  () => undefined,
                ),
              )
            }
            onRenoncer={fermer}
          />
        );
      }
      case "supprimer":
        return (
          <ConfirmationGroupee
            question={`Supprimer ${compte(a)} ?`}
            precision={[
              phraseEcartes(a),
              ressource.base === "crm"
                ? "Les notes, relances et appels rattachés partent avec. Une affaire rattachée bloque, et sera nommée."
                : "Un document que d'autres référencent sera refusé, et nommé.",
              "Cette action ne se défait pas.",
            ]
              .filter(Boolean)
              .join(" ")}
            libelleConfirmer={`Oui, supprimer ${compte(a)}`}
            danger
            enCours={enCours}
            onConfirmer={() => void executer(a, "Suppression", "supprimé", supprimerUn)}
            onRenoncer={fermer}
          />
        );
      case "etat": {
        const kanban = ressource.kanban!;
        const perte = Boolean(ressource.motifDePerte?.etats.includes(etat));
        const libelle = kanban.colonnes.find((c) => c.valeur === etat)?.libelle ?? libelleEtat(etat);
        if (motifDemande && perte && ressource.motifDePerte) {
          return (
            <DialogueMotifPerte
              config={ressource.motifDePerte}
              libelleEtat={libelle}
              enCours={enCours}
              onConfirmer={(complement) =>
                void executer(
                  a,
                  "Changement d'état",
                  "passé",
                  (n) =>
                    mettreAJourDocument(ressource.doctype, n, { [kanban.champ]: etat, ...complement }).then(
                      () => undefined,
                    ),
                  `en « ${libelle} »`,
                )
              }
              onAnnuler={() => setMotifDemande(false)}
            />
          );
        }
        return (
          <ConfirmationGroupee
            question={`Passer ${compte(a)} dans un autre état`}
            libelleConfirmer={`Passer en « ${libelle} »`}
            enCours={enCours}
            pret={Boolean(etat)}
            onConfirmer={() => {
              if (perte) {
                setMotifDemande(true);
                return;
              }
              void executer(
                a,
                "Changement d'état",
                "passé",
                (n) =>
                  mettreAJourDocument(ressource.doctype, n, { [kanban.champ]: etat }).then(() => undefined),
                `en « ${libelle} »`,
              );
            }}
            onRenoncer={fermer}
          >
            <div className="max-w-xs">
              <Select id={`${id}-etat`} invalid={false} value={etat} onChange={(e) => setEtat(e.target.value)}>
                {kanban.colonnes.map((c) => (
                  <option key={c.valeur} value={c.valeur}>
                    {c.libelle}
                  </option>
                ))}
              </Select>
            </div>
          </ConfirmationGroupee>
        );
      }
      case "modifier":
        return (
          <ConfirmationGroupee
            question={`Poser la même valeur sur ${compte(a)}`}
            precision={phraseEcartes(a)}
            libelleConfirmer={champ ? `Modifier « ${champ.libelle} »` : "Modifier"}
            enCours={enCours}
            pret={Boolean(champ) && (champ?.type === "case" || valeur !== "")}
            onConfirmer={() => {
              if (!champ) return;
              const envoye = champ.type === "case" ? (valeur ? 1 : 0) : valeur;
              void executer(a, "Modification", "modifié", (n) =>
                mettreAJourDocument(ressource.doctype, n, { [champ.nom]: envoye }).then(() => undefined),
              );
            }}
            onRenoncer={fermer}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                id={`${id}-champ`}
                invalid={false}
                value={champNom}
                onChange={(e) => {
                  setChampNom(e.target.value);
                  setValeur("");
                }}
                aria-label="Champ à modifier"
              >
                {champs.map((c) => (
                  <option key={c.nom} value={c.nom}>
                    {c.libelle}
                  </option>
                ))}
              </Select>
              {champ ? saisieValeur(champ) : null}
            </div>
          </ConfirmationGroupee>
        );
      default:
        return null;
    }
  }

  function saisieValeur(c: ChampErp): React.ReactNode {
    const idValeur = `${id}-valeur`;
    switch (c.type) {
      case "lien":
        return (
          <LinkField
            id={idValeur}
            doctype={c.lien ?? ""}
            filtres={c.filtresLien}
            sansSuffixe={c.sansSuffixeSociete}
            valeur={String(valeur ?? "")}
            onChange={setValeur}
          />
        );
      case "liste":
        return (
          <Select id={idValeur} invalid={false} value={String(valeur ?? "")} onChange={(e) => setValeur(e.target.value)} aria-label="Nouvelle valeur">
            <option value="">— Choisir —</option>
            {c.choix?.map((o) => (
              <option key={o.valeur} value={o.valeur}>
                {o.libelle}
              </option>
            ))}
          </Select>
        );
      case "case":
        return (
          <Select id={idValeur} invalid={false} value={valeur ? "1" : "0"} onChange={(e) => setValeur(e.target.value === "1")} aria-label="Nouvelle valeur">
            <option value="1">Oui</option>
            <option value="0">Non</option>
          </Select>
        );
      case "date":
        return <Input id={idValeur} invalid={false} type="date" value={String(valeur ?? "")} onChange={(e) => setValeur(e.target.value)} aria-label="Nouvelle valeur" />;
      case "nombre":
      case "montant":
        return (
          <Input
            id={idValeur}
            invalid={false}
            type="number"
            step="any"
            value={String(valeur ?? "")}
            onChange={(e) => setValeur(e.target.value === "" ? "" : Number(e.target.value))}
            aria-label="Nouvelle valeur"
          />
        );
      default:
        return <Input id={idValeur} invalid={false} value={String(valeur ?? "")} onChange={(e) => setValeur(e.target.value)} aria-label="Nouvelle valeur" />;
    }
  }

  return (
    <BarreSelection
      nombre={choisis.size}
      nom={nom}
      onVider={() => {
        fermer();
        onChoisis(new Set());
      }}
      avancement={groupe.avancement}
      avis={groupe.avis}
      onFermerAvis={groupe.fermerAvis}
      actions={actions.map((a) => (
        <Button
          key={a.cle}
          variant={a.danger ? "danger" : ouverte === a.cle ? "secondary" : "ghost"}
          icon={ICONES[a.cle]}
          onClick={() => (ouverte === a.cle ? fermer() : choisir(a))}
        >
          {a.libelle}
        </Button>
      ))}
      panneau={action ? panneau(action) : undefined}
    />
  );
}
