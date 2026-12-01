/**
 * Ce qui permet d'exécuter le code de l'application hors de Next.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI AUCUN OUTIL DE TEST N'EST INSTALLÉ
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Node exécute nativement le TypeScript et sait lancer des tests. Il ne manque
 * que deux résolutions, que ce fichier fournit en une vingtaine de lignes :
 *
 *   • l'alias `@/` → `src/`, déclaré dans `tsconfig.json` et compris de Next
 *     seul ;
 *   • `server-only`, qui N'EST PAS UN PAQUET : Next l'alias en interne, et son
 *     rôle est de faire échouer la construction si un module manipulant des
 *     secrets se retrouve dans le paquet du navigateur. Hors de Next, l'import
 *     ne se résout pas du tout.
 *
 * ⚠️  `Dockerfile` fait `npm install` SANS écarter les dépendances de
 *     développement : tout paquet ajouté ici entrerait dans l'image de
 *     production, sur un serveur qui héberge les données comptables de clients.
 *     Vingt lignes valent mieux qu'une chaîne de dépendances de plus.
 *
 * ⚠️  LE STUB NE RELÂCHE AUCUNE GARDE. `server-only` continue de s'appliquer à
 *     la construction de l'application ; il n'est neutralisé que pour ce
 *     processus de test, qui n'émet aucun paquet navigateur.
 */

import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const racine = path.resolve(import.meta.dirname, "..");
const stub = pathToFileURL(path.join(racine, "scripts", "server-only.stub.ts")).href;

/** Les suffixes essayés, dans l'ordre où TypeScript les essaie lui-même. */
const SUFFIXES = [".ts", ".tsx", "/index.ts", ""];

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") {
      return { url: stub, shortCircuit: true };
    }

    // Les imports RELATIFS sans extension (`./types`, `./crm-course`) : TypeScript
    // les accepte, Node ESM non. On les complète comme l'alias, mais seulement
    // depuis un fichier de l'application, de ses tests ou de ses scripts (une
    // séance d'essai partagée par un test et un banc : `tests/donnees/`) —
    // jamais depuis node_modules.
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL?.startsWith("file:") &&
      ["src", "tests", "scripts"].some((dossier) =>
        fileURLToPath(context.parentURL).startsWith(path.join(racine, dossier) + path.sep),
      )
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const suffixe of SUFFIXES) {
        const chemin = base + suffixe;
        if (existsSync(chemin)) {
          return { url: pathToFileURL(chemin).href, shortCircuit: true };
        }
      }
    }

    if (specifier.startsWith("@/")) {
      const base = path.join(racine, "src", specifier.slice(2));
      for (const suffixe of SUFFIXES) {
        const chemin = base + suffixe;
        if (existsSync(chemin)) {
          return { url: pathToFileURL(chemin).href, shortCircuit: true };
        }
      }
      // Un alias non résolu doit ÉCHOUER BRUYAMMENT. Le laisser passer donnerait
      // une erreur d'import obscure, à cent lignes de sa cause.
      throw new Error(`Alias « ${specifier} » introuvable sous src/.`);
    }

    // Les sous-chemins de Next (`next/server`) : le paquet n'a pas de table
    // `exports`, et Node ESM exige alors l'extension que Next omet partout —
    // `import … from "next/server"` échoue en ERR_MODULE_NOT_FOUND. Seuls les
    // sous-chemins de `next` sont complétés, aucun autre paquet n'est touché.
    if (/^next\/[\w/-]+$/.test(specifier)) {
      const chemin = path.join(racine, "node_modules", `${specifier}.js`);
      if (existsSync(chemin)) {
        return { url: pathToFileURL(chemin).href, shortCircuit: true };
      }
    }

    return next(specifier, context);
  },
});
