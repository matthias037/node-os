/**
 * Rendu Markdown minimal, pour les réponses de l'agent.
 *
 * ── Pourquoi pas une bibliothèque ───────────────────────────────────────────
 *
 * Le launcher n'en embarque aucune. En ajouter une (`react-markdown` et ses
 * dépendances) pour quatre balises alourdirait chaque page du produit, alors
 * que le prompt de l'agent ne lui demande QUE cela : des titres, du gras, des
 * listes et des tableaux.
 *
 * ── Ce que ça corrige ───────────────────────────────────────────────────────
 *
 * Sans rendu, la réponse s'affichait telle quelle :
 *
 *     ### Clients ayant une dette
 *     | **Facture** | **Client** | **Montant dû (€)** |
 *     |-------------|------------|--------------------|
 *
 * Un tableau de créances illisible, dans l'écran censé remplacer une interface
 * qu'on trouvait justement illisible.
 *
 * ⚠️  Le texte n'est JAMAIS injecté en HTML. Tout passe par des nœuds React :
 *     une réponse de modèle est du contenu non maîtrisé, et `dangerouslySet-
 *     InnerHTML` y ouvrirait une injection.
 */

/**
 * Découpe le gras `**…**` — et, sur demande, les références `[n]` — en
 * fragments.
 *
 * ⚠️  Les renvois ne sont activés QUE par `citations` : une réponse d'agent
 *     qui contiendrait « [3] » par hasard n'a pas à devenir un lien vers une
 *     source qui n'existe pas sur cette page.
 */
function avecGras(texte: string, cle: string, citations = false): React.ReactNode[] {
  const motif = citations ? /(\*\*[^*]+\*\*|\[\d{1,3}\])/g : /(\*\*[^*]+\*\*)/g;
  return texte.split(motif).map((morceau, i) => {
    if (morceau.startsWith("**") && morceau.endsWith("**")) {
      return (
        <strong key={`${cle}-${i}`} className="font-semibold text-ink">
          {morceau.slice(2, -2)}
        </strong>
      );
    }
    if (citations && /^\[\d{1,3}\]$/.test(morceau)) {
      const n = morceau.slice(1, -1);
      return (
        <sup key={`${cle}-${i}`} className="ml-0.5">
          <a href={`#source-${n}`} className="font-medium text-accent no-underline hover:underline">
            {n}
          </a>
        </sup>
      );
    }
    return <span key={`${cle}-${i}`}>{morceau}</span>;
  });
}

/** Une ligne de tableau Markdown, sans les barres extérieures. */
function cellules(ligne: string): string[] {
  return ligne
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());
}

const estSeparateur = (l: string) => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(l) && l.includes("-");

export function MarkdownSimple({
  texte,
  citations = false,
}: {
  texte: string;
  /** Rend chaque `[n]` en renvoi vers l'ancre `#source-n` de la page. */
  citations?: boolean;
}) {
  const gras = (t: string, cle: string) => avecGras(t, cle, citations);
  const lignes = texte.split("\n");
  const blocs: React.ReactNode[] = [];
  let i = 0;

  while (i < lignes.length) {
    const ligne = lignes[i];

    // ── Tableau ────────────────────────────────────────────────────────────
    if (ligne.trim().startsWith("|") && estSeparateur(lignes[i + 1] ?? "")) {
      const entetes = cellules(ligne);
      const corps: string[][] = [];
      i += 2;
      while (i < lignes.length && lignes[i].trim().startsWith("|")) {
        corps.push(cellules(lignes[i]));
        i += 1;
      }
      blocs.push(
        <div key={`t-${i}`} className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                {entetes.map((h, n) => (
                  <th
                    key={n}
                    className="whitespace-nowrap px-2 py-1.5 text-left font-semibold text-ink-faint"
                  >
                    {gras(h, `h${n}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {corps.map((rangee, r) => (
                <tr key={r} className="border-b border-line last:border-0">
                  {rangee.map((c, n) => (
                    <td key={n} className="px-2 py-1.5 align-top text-ink">
                      {gras(c, `c${r}-${n}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // ── Titre ──────────────────────────────────────────────────────────────
    const titre = ligne.match(/^(#{1,4})\s+(.*)$/);
    if (titre) {
      blocs.push(
        <p key={`h-${i}`} className="mt-3 text-[13px] font-semibold text-ink first:mt-0">
          {gras(titre[2], `t${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    // ── Liste à puces ──────────────────────────────────────────────────────
    if (/^\s*[-*]\s+/.test(ligne)) {
      const items: string[] = [];
      while (i < lignes.length && /^\s*[-*]\s+/.test(lignes[i])) {
        items.push(lignes[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      blocs.push(
        <ul key={`l-${i}`} className="my-1.5 list-disc space-y-1 pl-4">
          {items.map((it, n) => (
            <li key={n}>{gras(it, `li${n}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // ── Paragraphe (les lignes vides séparent, elles ne s'affichent pas) ────
    if (ligne.trim()) {
      blocs.push(
        <p key={`p-${i}`} className="my-1.5">
          {gras(ligne, `p${i}`)}
        </p>,
      );
    }
    i += 1;
  }

  return <div className="[&>*:first-child]:mt-0">{blocs}</div>;
}
