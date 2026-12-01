import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { NextRequest } from "next/server";

import {
  APPLICATION_BUREAU,
  estApplicationBureau,
  tailleLisible,
  urlTelechargement,
} from "@/config/bureau";
import { proxy } from "@/proxy";

/**
 * La page /telecharger, et le chemin jusqu'au fichier.
 *
 * Trois défauts qu'aucun typage ne verrait, et qui ne se voient qu'une fois un
 * client en train de cliquer : un lien vers un fichier au mauvais nom (404),
 * un dossier non monté dans Caddy (404 aussi, en production seulement), et une
 * page réservée aux personnes connectées — alors qu'on télécharge
 * l'application AVANT d'avoir une session à y ouvrir.
 */

const DEPOT = path.resolve(import.meta.dirname, "..", "..");
const lire = (relatif: string) => readFileSync(path.join(DEPOT, relatif), "utf8");

describe("la page suit ce qui est réellement construit", () => {
  test("la version annoncée est celle de l'application", () => {
    const paquet = JSON.parse(lire("desktop/package.json")) as { version: string };
    assert.equal(APPLICATION_BUREAU.version, paquet.version);
  });

  test("les noms de fichiers sont ceux que produit electron-builder", () => {
    const config = lire("desktop/electron-builder.yml");
    assert.match(config, /artifactName: "NODE-OS-\$\{version\}-mac\.\$\{ext\}"/);
    assert.match(config, /artifactName: "NODE-OS-\$\{version\}-windows\.\$\{ext\}"/);
    assert.equal(APPLICATION_BUREAU.mac.fichier, `NODE-OS-${APPLICATION_BUREAU.version}-mac.dmg`);
    assert.equal(APPLICATION_BUREAU.windows.fichier, `NODE-OS-${APPLICATION_BUREAU.version}-windows.exe`);
  });

  test("une empreinte donnée est un SHA-256, une taille un entier positif", () => {
    for (const installateur of [APPLICATION_BUREAU.mac, APPLICATION_BUREAU.windows]) {
      if (installateur.sha256 !== null) assert.match(installateur.sha256, /^[0-9a-f]{64}$/);
      if (installateur.tailleOctets !== null) {
        assert.ok(Number.isInteger(installateur.tailleOctets) && installateur.tailleOctets > 0);
      }
    }
  });

  test("les liens visent le dossier servi par Caddy", () => {
    assert.equal(urlTelechargement("NODE-OS-1.0.0-mac.dmg"), "/telechargements/NODE-OS-1.0.0-mac.dmg");
    assert.equal(tailleLisible(212_345_678), "212 Mo");
    assert.equal(tailleLisible(null), null);
  });
});

describe("le chemin jusqu'au fichier", () => {
  test("Caddy sert /telechargements/ AVANT de tout renvoyer au launcher", () => {
    const caddy = lire("Caddyfile.commun");
    const bloc = caddy.indexOf("handle /telechargements/* {");
    const fourreTout = caddy.indexOf("\thandle {");
    assert.ok(bloc > 0, "aucun bloc /telechargements/");
    assert.ok(bloc < fourreTout, "le bloc arrive après le renvoi général au launcher");
  });

  test("la liste des fichiers n'est pas publiée", () => {
    const caddy = lire("Caddyfile.commun");
    const debut = caddy.indexOf("handle /telechargements/* {");
    const corps = caddy.slice(debut, caddy.indexOf("\n\t}", debut));
    assert.ok(!/\bbrowse\b/.test(corps));
  });

  test("un envoi en cours, sous nom caché, n'est jamais servi", () => {
    // Un envoi coupé avait laissé 4 Mo d'une image de 227 Mo sous son nom
    // définitif : le script envoie désormais sous un nom caché, vérifie
    // l'empreinte sur le serveur, puis renomme. Caddy ne doit rien servir avant.
    const caddy = lire("Caddyfile.commun");
    const debut = caddy.indexOf("handle /telechargements/* {");
    assert.match(caddy.slice(debut, caddy.indexOf("\n\t}", debut)), /hide \.\*/);
    const script = lire("desktop/scripts/publier.sh");
    assert.match(script, /\$DISTANT\/\.\$nom\.envoi/);
    assert.match(script, /sha256sum \$DISTANT\/\.\$nom\.envoi/);
  });

  test("le dossier est monté dans Caddy, en production ET en développement", () => {
    for (const fichier of ["docker-compose.prod.yml", "docker-compose.yml"]) {
      assert.match(lire(fichier), /- \.\/telechargements:\/srv\/telechargements:ro/, fichier);
    }
  });

  test("la page est ouverte sans session ET avec", () => {
    // Elle figurait dans `PUBLIC_PATHS`, qui renvoie vers /apps quiconque est
    // connecté : mesuré en production, 307 vers /apps dès qu'une session
    // existait. Les clients — ceux qui ont une raison d'installer
    // l'application — ne pouvaient pas l'atteindre. On exécute le vrai proxy.
    const demande = (chemin: string, cookie?: string) =>
      proxy(new NextRequest(`https://node-os.fr${chemin}`, { headers: cookie ? { cookie } : {} }));

    for (const cookie of [undefined, "sid=session-ouverte"]) {
      assert.equal(
        demande("/telecharger", cookie).headers.get("x-middleware-next"),
        "1",
        cookie ? "avec session" : "sans session",
      );
    }
    // La règle générale ne bouge pas : la page de connexion renvoie toujours une
    // personne connectée vers son hub.
    const connexion = demande("/login", "sid=session-ouverte");
    assert.equal(connexion.status, 307);
    assert.equal(new URL(connexion.headers.get("location") ?? "").pathname, "/apps");
  });

  test("la publication ne remplace jamais un fichier déjà en ligne", () => {
    assert.match(lire("desktop/scripts/publier.sh"), /test -e \$DISTANT\/\$nom/);
  });
});

describe("l'application de bureau ne sort pas du produit", () => {
  const principal = lire("desktop/src/main.mjs");

  test("son agent utilisateur reste celui d'Electron : le site s'en sert pour la reconnaître", () => {
    // `estApplicationBureau` cherche `Electron/` pour ne pas proposer
    // d'installer l'application à qui s'en sert déjà. Le remplacer dans
    // `main.mjs` ferait réapparaître ces invitations DANS l'application.
    assert.ok(!/userAgent|UserAgent/.test(principal));
    assert.equal(
      estApplicationBureau(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) NØDE OS/1.0.0 Chrome/152.0.0.0 Electron/44.3.0 Safari/537.36",
      ),
      true,
    );
    assert.equal(
      estApplicationBureau(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
      ),
      false,
    );
    assert.equal(
      estApplicationBureau(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      ),
      false,
    );
  });

  test("vers le système, seulement https et mailto", () => {
    assert.match(principal, /u\.protocol === "https:" \|\| u\.protocol === "mailto:"/);
  });

  test("la garde couvre aussi les redirections du serveur", () => {
    // Le bouton Google part de node-os.fr puis redirige : sans cette garde, la
    // fenêtre suivrait la redirection.
    assert.match(principal, /contenu\.on\("will-redirect", decider\)/);
  });

  test("le micro seulement, jamais la caméra", () => {
    assert.match(principal, /types\.every\(\(type\) => type === "audio"\)/);
  });

  test("le ticket d'arrivée dans un espace n'est jamais retenu sur le disque", () => {
    assert.match(principal, /retenir\(\{ page: `\$\{u\.origin\}\$\{u\.pathname\}` \}\)/);
  });

  test("le micro est déclaré à macOS, sans quoi il est refusé en silence", () => {
    assert.match(lire("desktop/electron-builder.yml"), /NSMicrophoneUsageDescription/);
    assert.match(lire("desktop/build/entitlements.mac.plist"), /com\.apple\.security\.device\.audio-input/);
  });

  test("aucun raccourci vers un module encore « Bientôt »", () => {
    // Le menu l'annoncerait à chaque utilisateur avant la décision du
    // propriétaire.
    assert.ok(!/aller\("\/discussions"\)/.test(principal));
  });
});
