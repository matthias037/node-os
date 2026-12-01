import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  controlerNouveauMotDePasse,
  initiales,
  nettoyerNom,
  separerNom,
} from "@/lib/compte/profil";

/**
 * « Mon profil » (16/09/2026) : le menu envoyait vers le Desk de Frappe.
 *
 * Ce que ces tests fixent : le nom se nettoie et se borne, il se coupe en
 * prénom + nom comme Frappe l'attend, les initiales tiennent en deux lettres,
 * un mot de passe se vérifie avant de partir — et le mot de passe ne transite
 * jamais par une route du launcher.
 */

const RACINE = path.resolve(import.meta.dirname, "..");

describe("le nom", () => {
  test("espaces normalisés, longueur bornée", () => {
    assert.equal(nettoyerNom("  Jean   Dupont "), "Jean Dupont");
    assert.equal(nettoyerNom("A"), null);
    assert.equal(nettoyerNom("x".repeat(101)), null);
    assert.equal(nettoyerNom(42), null);
  });

  test("se coupe en prénom + nom, le nom pouvant être composé", () => {
    assert.deepEqual(separerNom("Jean Dupont"), { prenom: "Jean", nomDeFamille: "Dupont" });
    assert.deepEqual(separerNom("Marie de la Tour"), { prenom: "Marie", nomDeFamille: "de la Tour" });
    assert.deepEqual(separerNom("Anne"), { prenom: "Anne", nomDeFamille: "" });
  });

  test("les initiales : deux lettres au plus, l'adresse en repli", () => {
    assert.equal(initiales("Jean Dupont"), "JD");
    assert.equal(initiales("Marie de la Tour"), "MT");
    assert.equal(initiales("anne"), "A");
    assert.equal(initiales(null, "test1@gmail.com"), "T");
    assert.equal(initiales("", ""), "?");
  });
});

describe("le mot de passe", () => {
  test("vérifié avant d'être envoyé", () => {
    assert.match(controlerNouveauMotDePasse("court", "court", "x") ?? "", /8 caractères/);
    assert.match(controlerNouveauMotDePasse("longueur-ok", "autre", "x") ?? "", /confirmation/);
    assert.match(controlerNouveauMotDePasse("le-meme-mdp", "le-meme-mdp", "le-meme-mdp") ?? "", /identique/);
    assert.equal(controlerNouveauMotDePasse("une phrase à moi", "une phrase à moi", "ancien"), null);
  });

  test("⚠️  il ne transite jamais par une route du launcher", () => {
    const route = readFileSync(path.join(RACINE, "src/app/api/settings/profil/route.ts"), "utf8");
    assert.ok(!/password|mot_de_passe|motDePasse/i.test(route.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")));
    const api = readFileSync(path.join(RACINE, "src/lib/erp/api.ts"), "utf8");
    assert.match(api, /frappe\.core\.doctype\.user\.user\.update_password/);
  });

  test("le menu mène à notre page, plus au Desk de Frappe", () => {
    const menu = readFileSync(path.join(RACINE, "src/components/shell/user-menu.tsx"), "utf8");
    assert.ok(!menu.includes('href="/app/user-profile"'));
    assert.match(menu, /href="\/settings\/profil"/);
  });
});
