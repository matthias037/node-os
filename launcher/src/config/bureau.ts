/**
 * L'application de bureau, telle que la page /telecharger la présente.
 *
 * ── Ce fichier suit ce qui est CONSTRUIT, et un test le vérifie ────────────
 *
 * La version et les noms de fichiers viennent de `desktop/package.json` et de
 * `desktop/electron-builder.yml` ; `tests/telecharger.test.mts` échoue dès que
 * l'un bouge sans l'autre. Tailles et empreintes sont reportées depuis la sortie
 * de `desktop/scripts/publier.sh` : une empreinte inventée, ou recopiée d'une
 * construction précédente, ferait rejeter un fichier sain à qui la vérifie.
 *
 * ── Ce que la page ne promet pas ────────────────────────────────────────────
 *
 * `signee` décide de l'encart « À la première ouverture ». Tant qu'aucun
 * certificat Apple ni Microsoft n'a signé les installateurs, le système prévient
 * à la première ouverture — la page le dit, et explique quoi faire, plutôt que
 * de laisser croire à un fichier défectueux.
 */

export interface Installateur {
  fichier: string;
  tailleOctets: number | null;
  sha256: string | null;
  systemeMinimum: string;
  architectures: string;
}

export interface ApplicationBureau {
  version: string;
  signee: boolean;
  mac: Installateur;
  windows: Installateur;
}

export const APPLICATION_BUREAU: ApplicationBureau = {
  version: "1.0.0",
  signee: false,
  mac: {
    fichier: "NODE-OS-1.0.0-mac.dmg",
    // Construction du 11/09/2026, sortie de `desktop/scripts/publier.sh`.
    tailleOctets: 227_414_916,
    sha256: "dde05ea629e65822b3e535d9c2b7b9fd19fb6dba29da544378d239d80c1f384c",
    // Lu dans l'application construite (`LSMinimumSystemVersion` = 13.0), pas
    // supposé : Electron 44 a abandonné macOS 12.
    systemeMinimum: "macOS 13 Ventura ou plus récent",
    architectures: "Apple Silicon et Intel",
  },
  windows: {
    fichier: "NODE-OS-1.0.0-windows.exe",
    tailleOctets: 111_308_658,
    sha256: "c225907eca5715faa5c9418ba4c3184e52b6aa0e613b5b5a3fdccbb9810c7ab4",
    systemeMinimum: "Windows 10 ou 11",
    architectures: "64 bits",
  },
};

/** Servi par Caddy depuis le serveur, pas par le launcher. Voir `Caddyfile.commun`. */
export function urlTelechargement(fichier: string): string {
  return `/telechargements/${fichier}`;
}

/** « 212 Mo ». `null` quand la taille n'est pas encore reportée. */
export function tailleLisible(octets: number | null): string | null {
  if (octets === null) return null;
  return `${Math.round(octets / 1_000_000).toLocaleString("fr-FR")} Mo`;
}

/**
 * L'écran est-il affiché DANS l'application de bureau ?
 *
 * Electron signe l'agent utilisateur `Electron/<version>`, et `desktop/src/main.mjs`
 * ne le remplace pas — un test y veille. Sert uniquement à ne pas proposer
 * d'installer l'application à qui s'en sert déjà. Ce n'est PAS une garde : un
 * agent utilisateur se falsifie en une ligne.
 */
export function estApplicationBureau(agentUtilisateur: string): boolean {
  return /\bElectron\//.test(agentUtilisateur);
}
