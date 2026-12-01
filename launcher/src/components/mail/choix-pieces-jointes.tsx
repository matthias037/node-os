"use client";

import { useCallback, useEffect, useRef } from "react";
import { Loader2, Paperclip, TriangleAlert, X } from "lucide-react";
import { supprimerPieceJointe, televerserPieceJointe } from "@/lib/erp/api";

/**
 * Le choix des pièces jointes, partagé par la réponse et l'envoi de documents.
 *
 * ── Un état PAR fichier, et non un compteur global ──────────────────────────
 *
 * Un fichier peut être en cours, joint, ou refusé — et le motif du refus
 * appartient à ce fichier-là. Un état global obligerait à choisir entre taire
 * l'échec d'un fichier sur cinq et bloquer les quatre autres.
 *
 * ── Le ménage des orphelins ─────────────────────────────────────────────────
 *
 * ⚠️  Aucune tâche de Frappe ne ramasse un fichier téléversé puis non envoyé :
 *     rien dans `hooks.py`. Sans ce ménage, chaque annexe retirée d'un envoi, et
 *     chaque dialogue fermé sans envoyer, laisse un fichier fantôme sur le VPS
 *     du client — invisible dans toutes les interfaces, y compris la sienne.
 *
 *     Le nettoyage au démontage passe donc par `keepalive`, seule façon qu'une
 *     requête survive à la fermeture de l'onglet.
 */

export interface FichierJoint {
  cle: string;
  nom: string;
  taille: number;
  /** Nom du document `File` chez Frappe, une fois le téléversement réussi. */
  nomFrappe: string | null;
  etat: "en_cours" | "joint" | "refuse";
  motif?: string;
}

/**
 * Plafond côté navigateur.
 *
 * ⚠️  Ce n'est PAS la limite de la requête de téléversement, mais celle du
 *     message final — et les deux diffèrent plus qu'on ne croit. Le message
 *     ajoute le PDF du document et encode l'ensemble en base64, soit environ
 *     +37 % : 15 Mo de fichiers font près de 21 Mo au départ, ce que Gmail et
 *     la plupart des serveurs refusent au-delà de 25 Mo.
 *
 *     On refuse donc AVANT tout appel réseau. Werkzeug, lui, coupe la requête à
 *     `max_content_length` sans produire de message métier exploitable.
 */
const MAX_FICHIER = 10 * 1_000_000;
const MAX_CUMUL = 15 * 1_000_000;

export function ChoixPiecesJointes({
  fichiers,
  onChange,
}: {
  fichiers: FichierJoint[];
  onChange: (f: FichierJoint[]) => void;
}) {
  const entree = useRef<HTMLInputElement>(null);

  /**
   * La liste vue par le nettoyage de démontage.
   *
   * ⚠️  Une `ref` et non la valeur capturée : sans elle, la fonction de
   *     nettoyage voit la liste telle qu'elle était au PREMIER rendu — donc
   *     vide — et ne supprime jamais rien. C'est le même piège de fermeture
   *     périmée qui avait fait perdre le titre saisi pendant un enregistrement
   *     de séance.
   */
  const actuels = useRef(fichiers);
  actuels.current = fichiers;

  useEffect(() => {
    return () => {
      for (const f of actuels.current) {
        if (f.nomFrappe) {
          // `keepalive` : la requête doit survivre à la fermeture de l'onglet,
          // qui est précisément le cas où l'orphelin se crée.
          void fetch(`/api/resource/File/${encodeURIComponent(f.nomFrappe)}`, {
            method: "DELETE",
            credentials: "include",
            keepalive: true,
          }).catch(() => {});
        }
      }
    };
  }, []);

  const ajouter = useCallback(
    async (liste: FileList | null) => {
      if (!liste?.length) return;
      const cumulActuel = fichiers.reduce((n, f) => n + f.taille, 0);

      const nouveaux: FichierJoint[] = [];
      let cumul = cumulActuel;
      for (const fichier of Array.from(liste).slice(0, 10)) {
        const cle = `${fichier.name}-${fichier.size}-${nouveaux.length}-${cumulActuel}`;
        if (fichier.size > MAX_FICHIER) {
          nouveaux.push({
            cle,
            nom: fichier.name,
            taille: fichier.size,
            nomFrappe: null,
            etat: "refuse",
            motif: `Trop volumineux (${lisible(fichier.size)}). Maximum ${lisible(MAX_FICHIER)} par fichier.`,
          });
          continue;
        }
        if (cumul + fichier.size > MAX_CUMUL) {
          nouveaux.push({
            cle,
            nom: fichier.name,
            taille: fichier.size,
            nomFrappe: null,
            etat: "refuse",
            motif: `Le total dépasserait ${lisible(MAX_CUMUL)} : la plupart des messageries refuseraient le message.`,
          });
          continue;
        }
        cumul += fichier.size;
        nouveaux.push({
          cle,
          nom: fichier.name,
          taille: fichier.size,
          nomFrappe: null,
          etat: "en_cours",
        });
      }

      const base = [...fichiers, ...nouveaux];
      onChange(base);

      for (const [i, fichier] of Array.from(liste).slice(0, 10).entries()) {
        const cible = nouveaux[i];
        if (!cible || cible.etat === "refuse") continue;
        try {
          const r = await televerserPieceJointe(fichier);
          actuels.current = actuels.current.map((f) =>
            f.cle === cible.cle
              ? { ...f, nomFrappe: r.nom, taille: r.taille || f.taille, etat: "joint" }
              : f,
          );
        } catch (err) {
          actuels.current = actuels.current.map((f) =>
            f.cle === cible.cle
              ? { ...f, etat: "refuse", motif: motifLisible(err) }
              : f,
          );
        }
        onChange([...actuels.current]);
      }
    },
    [fichiers, onChange],
  );

  const retirer = useCallback(
    (f: FichierJoint) => {
      if (f.nomFrappe) void supprimerPieceJointe(f.nomFrappe);
      onChange(fichiers.filter((x) => x.cle !== f.cle));
    },
    [fichiers, onChange],
  );

  const enCours = fichiers.some((f) => f.etat === "en_cours");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => entree.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-2"
        >
          <Paperclip className="size-3.5" />
          Joindre un fichier
        </button>
        {enCours ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <Loader2 className="size-3.5 animate-spin" />
            Téléversement…
          </span>
        ) : null}
        <input
          ref={entree}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void ajouter(e.target.files);
            // Remis à zéro : sans cela, rechoisir le même fichier après l'avoir
            // retiré ne déclenche aucun événement.
            e.target.value = "";
          }}
        />
      </div>

      {fichiers.length > 0 ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {fichiers.map((f) => (
            <li key={f.cle} className="flex items-start gap-2.5 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink">{f.nom}</span>
                {f.etat === "refuse" ? (
                  <span className="mt-0.5 flex items-start gap-1 text-xs text-[var(--color-danger)]">
                    <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                    {f.motif}
                  </span>
                ) : (
                  <span className="text-xs tabular-nums text-ink-faint">
                    {lisible(f.taille)}
                    {f.etat === "en_cours" ? " · en cours" : ""}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => retirer(f)}
                aria-label={`Retirer ${f.nom}`}
                className="shrink-0 rounded-lg p-1 text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function lisible(octets: number): string {
  if (octets < 1000) return `${octets} o`;
  if (octets < 1_000_000) return `${(octets / 1000).toFixed(0)} ko`;
  return `${(octets / 1_000_000).toFixed(1)} Mo`;
}

/**
 * Le motif d'un refus de téléversement, dans les mots du client.
 *
 * ⚠️  Frappe répond 500 avec une trace Python complète quand le fichier porte
 *     une extension qui ne correspond pas à son contenu : un `.pdf` tronqué
 *     lève `PdfStreamError`, un `.jpg` qui n'est pas une image lève
 *     `UnidentifiedImageError`. Les deux ont été reproduits en direct. Affichés
 *     bruts, ils font lire du Python à un dirigeant de PME.
 */
function motifLisible(err: unknown): string {
  const texte = err instanceof Error ? err.message : String(err);
  if (/pdfstreamerror|pypdf|stream has ended/i.test(texte)) {
    return "Ce PDF est illisible ou abîmé. Ouvrez-le pour vérifier.";
  }
  if (/unidentifiedimageerror|cannot identify image/i.test(texte)) {
    return "Ce fichier porte une extension d'image mais n'en est pas une.";
  }
  if (/413|too large|entity too large/i.test(texte)) {
    return "Fichier refusé par le serveur : trop volumineux.";
  }
  return "Ce fichier n'a pas pu être joint. Réessayez, ou choisissez-en un autre.";
}
