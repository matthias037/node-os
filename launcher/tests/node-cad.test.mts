import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { NextRequest } from "next/server";

import {
  ETAPES,
  FAIT,
  NE_FAIT_PAS_ENCORE,
  NODE_CAD,
  PAGES_METIERS_AVEC_NODE_CAD,
  QUESTIONS,
  TUILE_NODE_CAD,
  urlInstallateur,
} from "@/config/node-cad";
import { PAGES_METIERS } from "@/config/pages-metiers";
import { CHEMINS_PUBLICS, LIBELLES_CHEMINS } from "@/lib/audience/chemins";
import { COOKIES_NECESSAIRES } from "@/lib/rgpd/consentement";
import { proxy } from "@/proxy";

/**
 * NØDE CAD sur node-os.fr (24/10/2026) : la page /cad, le compte léger, et le
 * chemin jusqu'aux fichiers.
 *
 * Les défauts qu'aucun typage ne verrait : un installateur servi sans compte
 * (la porte de Caddy oubliée), un compte qui se fabrique sans la clé, une page
 * absente du plan du site, ou une promesse que le logiciel ne tient pas.
 */

const DEPOT = path.resolve(import.meta.dirname, "..", "..");
const lire = (relatif: string) => readFileSync(path.join(DEPOT, relatif), "utf8");
const CLE = "0123456789abcdef0123456789abcdef";

describe("le compte NØDE CAD", () => {
  test("le témoin rend l'adresse qu'il atteste, et rien sans la clé", async () => {
    const avant = process.env.LAUNCHER_ENCRYPTION_KEY;
    try {
      delete process.env.LAUNCHER_ENCRYPTION_KEY;
      const { temoinDuCompte, adresseDuTemoin, comptesOuverts } = await import("@/lib/node-cad/compte");
      assert.equal(comptesOuverts(), false);
      assert.equal(temoinDuCompte("a@b.fr", new Date()), null, "sans clé, aucun témoin");

      process.env.LAUNCHER_ENCRYPTION_KEY = CLE;
      const maintenant = new Date("2026-10-24T10:00:00Z");
      const temoin = temoinDuCompte("Marie@Atelier.FR", maintenant);
      assert.ok(temoin);
      assert.equal(adresseDuTemoin(temoin, maintenant), "marie@atelier.fr");
    } finally {
      if (avant === undefined) delete process.env.LAUNCHER_ENCRYPTION_KEY;
      else process.env.LAUNCHER_ENCRYPTION_KEY = avant;
    }
  });

  test("un témoin modifié, périmé ou signé d'une autre clé ne vaut rien", async () => {
    const avant = process.env.LAUNCHER_ENCRYPTION_KEY;
    try {
      process.env.LAUNCHER_ENCRYPTION_KEY = CLE;
      const { temoinDuCompte, adresseDuTemoin, DUREE_COMPTE_S } = await import("@/lib/node-cad/compte");
      const maintenant = new Date("2026-10-24T10:00:00Z");
      const temoin = temoinDuCompte("marie@atelier.fr", maintenant) ?? "";
      const [echeance, , sceau] = temoin.split(".");
      const autre = Buffer.from("pirate@exemple.fr").toString("base64url");
      assert.equal(adresseDuTemoin(`${echeance}.${autre}.${sceau}`, maintenant), null, "adresse changée");
      assert.equal(adresseDuTemoin(`${temoin}x`, maintenant), null, "sceau abîmé");
      assert.equal(adresseDuTemoin(temoin, new Date(maintenant.getTime() + (DUREE_COMPTE_S + 1) * 1000)), null, "périmé");
      assert.equal(adresseDuTemoin("", maintenant), null);
      assert.equal(adresseDuTemoin(undefined, maintenant), null);
      process.env.LAUNCHER_ENCRYPTION_KEY = "fedcba9876543210fedcba9876543210";
      assert.equal(adresseDuTemoin(temoin, maintenant), null, "autre clé");
    } finally {
      if (avant === undefined) delete process.env.LAUNCHER_ENCRYPTION_KEY;
      else process.env.LAUNCHER_ENCRYPTION_KEY = avant;
    }
  });

  test("le témoin ne part que vers /cad, et il est déclaré sur la page des cookies", async () => {
    const { reglagesDuCompte, COOKIE_NODE_CAD } = await import("@/lib/node-cad/compte");
    const r = reglagesDuCompte();
    assert.equal(r.path, "/cad");
    assert.equal(r.httpOnly, true);
    assert.ok(COOKIES_NECESSAIRES.some((c) => c.nom === COOKIE_NODE_CAD));
  });
});

describe("Caddy sert la version web à tous, et les installateurs aux seuls comptes", () => {
  const caddy = lire("Caddyfile.commun");

  test("les installateurs passent par /api/cad/autorisation avant le disque", () => {
    const bloc = caddy.slice(caddy.indexOf("handle /cad/telechargements/*"), caddy.indexOf("handle /assets/*"));
    assert.match(bloc, /forward_auth launcher:3000 \{\s*uri \/api\/cad\/autorisation\s*\}/);
    assert.ok(bloc.indexOf("forward_auth") < bloc.indexOf("file_server"));
    assert.match(bloc, /Cache-Control "private, no-store"/, "aucun cache partagé ne doit garder un installateur");
    assert.match(bloc, /hide \.\*/);
    assert.doesNotMatch(bloc, /browse/);
  });

  test("la version web est servie depuis le disque, avant le launcher, sans téléchargement forcé", () => {
    const debut = caddy.indexOf("handle /cad/app/*");
    assert.ok(debut > 0 && debut < caddy.lastIndexOf("reverse_proxy launcher:3000"));
    const bloc = caddy.slice(debut, caddy.indexOf("handle /cad/telechargements/*"));
    assert.doesNotMatch(bloc, /Content-Disposition/);
    assert.match(bloc, /hide \.\*/);
    assert.match(caddy, /redir \/cad\/app \/cad\/app\/ 308/);
  });

  test("le dossier est monté en lecture seule dans les deux compositions", () => {
    for (const f of ["docker-compose.yml", "docker-compose.prod.yml"]) {
      assert.match(lire(f), /- \.\/cad:\/srv\/cad:ro/, f);
    }
  });

  test("les liens de la page mènent aux chemins que Caddy sert", () => {
    assert.equal(NODE_CAD.application, "/cad/app/");
    // Un installateur proposé porte le nom de la version publiée (aucun tant que NØDE CAD ne
    // s'utilise que dans le navigateur).
    if (NODE_CAD.mac) {
      assert.equal(urlInstallateur(NODE_CAD.mac.fichier), `/cad/telechargements/${NODE_CAD.mac.fichier}`);
      assert.match(NODE_CAD.mac.fichier, new RegExp(`^NODE-CAD-${NODE_CAD.version.replace(/\./g, "\\.")}-mac-universal\\.dmg$`));
    }
  });
});

describe("la page /cad est publique et référencée", () => {
  test("ouverte avec ou sans session", async () => {
    for (const sid of [null, "session-de-test"]) {
      const requete = new NextRequest("https://node-os.fr/cad");
      if (sid) requete.cookies.set("sid", sid);
      const reponse = await proxy(requete);
      assert.equal(reponse.headers.get("x-middleware-next"), "1", `sid=${sid}`);
    }
  });

  test("au plan du site, dans llms.txt, comptée et nommée", () => {
    assert.match(lire("launcher/src/app/sitemap.ts"), /\$\{base\}\/cad`/);
    assert.match(lire("launcher/src/app/llms.txt/route.ts"), /l\("\/cad"\)/);
    assert.ok(CHEMINS_PUBLICS.has("/cad"));
    assert.equal(LIBELLES_CHEMINS["/cad"], "NØDE CAD");
  });

  test("ni superlatif, ni promesse qui ne se vérifie pas", () => {
    const textes = [
      ...ETAPES.flatMap((e) => [e.titre, e.texte]),
      ...FAIT,
      ...NE_FAIT_PAS_ENCORE,
      ...QUESTIONS.flatMap((q) => [q.question, q.reponse]),
      lire("launcher/src/app/cad/page.tsx"),
    ].join("\n");
    assert.doesNotMatch(textes, /\b(meilleur|leader|n° ?1|numéro un|incontournable|certifié|agréé)\b/i);
    for (const q of QUESTIONS) assert.ok(q.reponse.length > 80, q.question);
  });
});

describe("NØDE CAD est relié au reste du site, sans l'alourdir", () => {
  test("une tuile sur /outils, et le lien au pied de toutes les pages publiques", () => {
    assert.equal(TUILE_NODE_CAD.href, "/cad");
    assert.match(lire("launcher/src/app/outils/page.tsx"), /href=\{TUILE_NODE_CAD\.href\}/);
    assert.match(lire("launcher/src/components/vitrine/gabarit.tsx"), /<Link href="\/cad"/);
  });

  test("les pages métier qui la montrent existent, et ce sont des métiers qui dessinent des pièces", () => {
    const slugs = new Set(PAGES_METIERS.map((p) => p.slug));
    for (const s of PAGES_METIERS_AVEC_NODE_CAD) assert.ok(slugs.has(s), s);
    assert.ok(PAGES_METIERS_AVEC_NODE_CAD.includes("logiciel-gestion-usinage"));
    assert.ok(!PAGES_METIERS_AVEC_NODE_CAD.some((s) => /batiment|negoce|immobilier|assurance/.test(s)));
    assert.match(lire("launcher/src/app/metiers/[slug]/page.tsx"), /PAGES_METIERS_AVEC_NODE_CAD\.includes\(page\.slug\)/);
  });

  test("le nom s'écrit aussi sans Ø, comme on le tape", () => {
    assert.match(lire("launcher/src/app/cad/page.tsx"), /NØDE CAD \(Node CAD\)/);
    assert.match(lire("launcher/src/app/cad/page.tsx"), /alternateName: "Node CAD"/);
  });

  test("à part dans la liste des logiciels et dans le menu, sans entrer dans le compte des logiciels", async () => {
    const { LOGICIELS } = await import("@/config/vitrine");
    assert.ok(!LOGICIELS.some((l) => /cad/i.test(l.id) || /CAD/.test(l.nom)), "NØDE CAD n'est pas une composante de la base");
    const page = lire("launcher/src/app/logiciels/page.tsx");
    assert.match(page, /Et à part, gratuit/);
    assert.match(page, /<BoutonPrincipal href="\/cad">/);
    const entete = lire("launcher/src/components/vitrine/entete.tsx");
    assert.equal((entete.match(/href="\/cad"/g) ?? []).length, 2, "menu de bureau et tiroir mobile");
  });
});
