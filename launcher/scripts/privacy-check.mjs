#!/usr/bin/env node
/**
 * Vérifications du bouclier PII.
 *
 *   node --experimental-strip-types scripts/privacy-check.mjs
 *
 * Couvre les deux fuites relevées à l'audit :
 *   • M5 — le contexte ajouté par les outils partait en clair après masquage ;
 *   • M6 — les transcriptions Sessions n'étaient pas masquées du tout.
 *
 * Et la garantie qui les remplace : `findResidualPii` détecte tout ce que le
 * masquage aurait dû attraper, ce qui permet à `lib/llm/egress.ts` de REFUSER un
 * envoi non masqué plutôt que de le laisser passer.
 *
 * Vérifie aussi la PARITÉ avec l'implémentation Python de la plateforme
 * d'agents (`NODE-ai-agent-platform/core/pii_shield.py`) : mêmes entrées, mêmes
 * jetons. C'est le seul bouclier Python restant — celui de `sessions-api` a
 * disparu avec ce service, les Sessions IA étant désormais servies par le
 * launcher, qui utilise directement `lib/privacy/pii.ts`.
 */

import { PiiShield, findResidualPii, redact } from "../src/lib/privacy/pii.ts";

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  ✔ ${label}`);
  } else {
    failed++;
    console.log(`  ✘ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

// ── 1. Masquage de base ──────────────────────────────────────────────────────
console.log("\n1. Détection par catégorie");
{
  const shield = new PiiShield();
  const masked = shield.mask(
    "Contacte jean.dupont@acme.fr au 06 12 34 56 78, IBAN FR7630006000011234567890189, clé sk-abcdefghijklmnopqrstuvwxyz",
  );
  check("e-mail masqué", masked.includes("__PII_EMAIL_"));
  check("téléphone masqué", masked.includes("__PII_PHONE_"));
  check("IBAN masqué", masked.includes("__PII_IBAN_"));
  check("clé d'API masquée", masked.includes("__PII_APIKEY_"));
  check("aucune PII résiduelle", findResidualPii(masked).length === 0);
}

// ── 2. Faux positifs ─────────────────────────────────────────────────────────
console.log("\n2. Ce qui NE doit pas être masqué");
{
  const shield = new PiiShield();
  const text = "SIRET 12345678901234, SIREN 123456789, code postal 75001";
  const masked = shield.mask(text);
  check("SIRET / SIREN / code postal intacts", masked === text, masked);
}

// ── 3. Jeton stable pour une même valeur ─────────────────────────────────────
console.log("\n3. Cohérence des jetons");
{
  const shield = new PiiShield();
  const a = shield.mask("écrire à marie@x.fr");
  const b = shield.mask("relancer marie@x.fr demain");
  const tokenA = a.match(/__PII_EMAIL_\d+__/)?.[0];
  const tokenB = b.match(/__PII_EMAIL_\d+__/)?.[0];
  check("une même valeur reçoit le même jeton", tokenA === tokenB, `${tokenA} vs ${tokenB}`);
  check("une seule entrée dans la table", shield.size === 1, `${shield.size}`);
}

// ── 4. M5 — le contexte des outils rejoint le MÊME bouclier ──────────────────
console.log("\n4. M5 — contexte injecté par les outils (fuite historique)");
{
  const shield = new PiiShield();
  const prompt = shield.mask("Trouve les coordonnées de la société ACME");
  check("le prompt ne contient aucune PII", findResidualPii(prompt).length === 0);

  // Ce que `web-search.ts` fabrique après le masquage du prompt : des PII de
  // tiers moissonnées sur les pages visitées. Avant, cela partait en clair.
  const toolContext =
    "[Source 1]\nTitre: Fiche acme.fr\nExtrait: … [Données directes extraites du site web officiel (acme.fr) et des pages /contact : Email(s) certifiés: contact@acme.fr, dg@acme.fr | Tél: 01 23 45 67 89]";

  check(
    "le contexte outil BRUT contient bien des PII (sinon le test ne prouve rien)",
    findResidualPii(toolContext).length >= 3,
    `${findResidualPii(toolContext).length} trouvée(s)`,
  );

  const maskedContext = shield.mask(toolContext);
  check("après passage par le bouclier, plus aucune PII", findResidualPii(maskedContext).length === 0);

  // La charge utile complète envoyée au fournisseur.
  const payload = `${prompt}\n\n${maskedContext}`;
  check("la charge utile sortante est intégralement masquée", findResidualPii(payload).length === 0);

  // Et le démasquage restitue les valeurs des DEUX origines.
  const answer = shield.unmask(
    "Écrire à __PII_EMAIL_1__ ou __PII_EMAIL_2__, ou appeler le __PII_PHONE_3__.",
  );
  check("les PII du contexte outil sont restituées", answer.includes("contact@acme.fr"));
  check("le téléphone du contexte outil est restitué", answer.includes("01 23 45 67 89"));
}

// ── 5. M6 — transcription de session ─────────────────────────────────────────
console.log("\n5. M6 — transcription de session");
{
  const shield = new PiiShield();
  const transcript =
    "Marie : mon mail est marie.martin@candidat.fr, mon tél le 07 88 99 00 11. Salaire demandé 42000 euros.";
  const masked = shield.mask(transcript);
  check("transcription masquée", findResidualPii(masked).length === 0);
  check("le salaire (non PII directe) est conservé", masked.includes("42000"));
  check("aller-retour fidèle", shield.unmask(masked) === transcript);
}

// ── 6. Tolérance au reformatage par le modèle ────────────────────────────────
console.log("\n6. Démasquage tolérant au reformatage");
{
  const shield = new PiiShield();
  shield.mask("paul@y.fr");
  for (const variant of ["__PII_EMAIL_1__", "[PII_EMAIL_1]", "PII_EMAIL_1", "__ PII _ EMAIL _ 1 __"]) {
    check(`« ${variant} » est restitué`, shield.unmask(variant).includes("paul@y.fr"));
  }
}

// ── 7. Journalisation ────────────────────────────────────────────────────────
console.log("\n7. Purge des logs");
{
  const line = "[Provisioning] User marie.martin@acme.fr (manager) tél 06 12 34 56 78";
  const safe = redact(line);
  check("l'adresse complète n'apparaît plus", !safe.includes("marie.martin@acme.fr"), safe);
  check("le domaine reste lisible pour le diagnostic", safe.includes("@acme.fr"));
  check("le numéro complet n'apparaît plus", !safe.includes("06 12 34 56 78"), safe);
}

// ── 8. Parité avec l'implémentation Python ───────────────────────────────────
// Les jetons doivent être identiques des deux côtés : un rapport Sessions masqué
// côté Python doit pouvoir être démasqué par la même logique.
console.log("\n8. Parité TypeScript / Python");
{
  const shield = new PiiShield();
  const masked = shield.mask(
    "Contacte jean.dupont@acme.fr au 06 12 34 56 78, IBAN FR7630006000011234567890189, SIRET 12345678901234",
  );
  const expected =
    "Contacte __PII_EMAIL_1__ au __PII_PHONE_2__, IBAN __PII_IBAN_3__, SIRET 12345678901234";
  check("jetons identiques à la sortie Python", masked === expected, masked);
}

console.log(`\n${passed} vérifications réussies, ${failed} en échec.`);
process.exit(failed === 0 ? 0 : 1);
