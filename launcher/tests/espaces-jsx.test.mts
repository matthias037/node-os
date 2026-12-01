import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * L'espace qui disparaît entre une expression et le texte qui la suit.
 *
 * ── Ce qui a été mesuré, le 12/09/2026 ──────────────────────────────────────
 *
 * Un texte JSX qui SUIT une expression, porte une entité (`&apos;`, `&nbsp;`…)
 * ET va jusqu'au bout de la ligne perd son espace de tête à la compilation.
 * Rendu mesuré sur l'accueil : « et 7sur l'intelligence artificielle ».
 *
 * LES DEUX CONDITIONS COMPTENT, chacune vérifiée dans un navigateur :
 *
 *   • sans entité, l'espace tient — « {siegesAvant} sièges » rend « 10 sièges » ;
 *   • sans fin de ligne, il tient aussi — « Essayez {l.nom} dès aujourd'hui. »
 *     suivi de `</span>` rend « Essayez CRM dès aujourd'hui ».
 *
 * D'où un défaut qui ne se voit qu'à l'œil, sur certaines phrases seulement, et
 * que ni le typage ni le lint ne signalent. Trouvé en corrigeant « Retirer Hugo
 * Exemplede l'équipe ? » dans la confirmation de retrait.
 *
 * La parade tient en trois caractères : `{" "}` juste après l'expression.
 */

const SRC = path.resolve(import.meta.dirname, "..", "src");

function fichiersTsx(dossier: string): string[] {
  const trouves: string[] = [];
  for (const entree of readdirSync(dossier)) {
    const chemin = path.join(dossier, entree);
    if (statSync(chemin).isDirectory()) trouves.push(...fichiersTsx(chemin));
    else if (chemin.endsWith(".tsx")) trouves.push(chemin);
  }
  return trouves;
}

/**
 * `}`, une espace, un texte porteur d'entité, et RIEN d'autre jusqu'au bout de
 * la ligne. Ne pas élargir ce motif sans mesurer le rendu : il ferait écrire
 * des `{" "}` inutiles là où l'espace tient très bien tout seul.
 */
const MOTIF = /\}[ \t]+[^\s<>{}][^\n<>{}]*&[a-z]+;[^\n<>{}]*$/;

describe("les espaces perdus du JSX", () => {
  test("aucun texte à entité ne suit une expression sans espace explicite", () => {
    const fautes: string[] = [];

    for (const fichier of fichiersTsx(SRC)) {
      const lignes = readFileSync(fichier, "utf8").split("\n");
      lignes.forEach((ligne, index) => {
        const nu = ligne.trim();
        // Les commentaires et les gabarits (`…`) ne produisent pas de texte JSX.
        if (nu.startsWith("//") || nu.startsWith("*") || nu.startsWith("{/*")) return;
        if (ligne.includes("`")) return;
        // Le FRAGMENT fautif, pas le début de la ligne : sur une ligne longue,
        // le début ne montre pas ce qu'il faut corriger.
        const trouve = ligne.match(MOTIF);
        if (trouve) {
          fautes.push(`${path.relative(SRC, fichier)}:${index + 1}  …${trouve[0].slice(0, 70)}`);
        }
      });
    }

    assert.deepEqual(
      fautes,
      [],
      `Espace de tête perdu à la compilation. Écrire {" "} après l'expression :\n${fautes.join("\n")}`,
    );
  });
});
