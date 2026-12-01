import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { apresNavigation, cibleDuRetour, pageParente, pagePrecedente } from "@/lib/navigation/historique";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

describe("le bouton Retour (19/10/2026)", () => {
  test("la pile suit la navigation ; revenir à l'avant-dernière page la dépile", () => {
    let p: string[] = [];
    for (const page of ["/erp", "/erp/devis", "/erp/devis/DEV-1"]) p = apresNavigation(p, page);
    assert.deepEqual(p, ["/erp", "/erp/devis", "/erp/devis/DEV-1"]);
    p = apresNavigation(p, "/erp/devis");
    assert.deepEqual(p, ["/erp", "/erp/devis"], "deux « Retour » de suite ne font pas l'aller-retour");
    assert.deepEqual(apresNavigation(p, "/erp/devis"), p, "même page : rien ne change");
    assert.deepEqual(apresNavigation(p, "/login?from=x"), p, "la connexion n'est jamais une page « d'avant »");
  });

  test("la pile garde trente pages au plus", () => {
    let p: string[] = [];
    for (let i = 0; i < 50; i++) p = apresNavigation(p, `/crm/pistes/P-${i}`);
    assert.equal(p.length, 30);
    assert.equal(p[29], "/crm/pistes/P-49");
  });

  test("la page d'avant n'existe que si la page actuelle est bien le haut de la pile", () => {
    assert.equal(pagePrecedente(["/crm", "/crm/pistes"], "/crm/pistes"), "/crm");
    assert.equal(pagePrecedente(["/crm"], "/crm"), null);
    assert.equal(pagePrecedente(["/crm", "/crm/pistes"], "/erp"), null, "pile d'un autre chemin : pas d'historique sûr");
  });

  test("sans historique : un cran au-dessus, puis l'accueil du logiciel, puis Tous mes logiciels", () => {
    assert.equal(pageParente("/erp/devis/DEV-1/modifier"), "/erp/devis/DEV-1");
    assert.equal(pageParente("/erp/devis/DEV-1"), "/erp/devis");
    assert.equal(pageParente("/erp/devis?vue=tous"), "/erp");
    assert.equal(pageParente("/erp"), "/apps");
    assert.equal(pageParente("/mail?message=abc"), "/apps");
    assert.equal(pageParente("/settings/messagerie/tri"), "/settings/messagerie");
    assert.equal(pageParente("/"), "/apps");
    assert.deepEqual(cibleDuRetour([], "/crm/pistes/P-1"), { href: "/crm/pistes", historique: false });
    assert.deepEqual(cibleDuRetour(["/mail", "/crm/pistes/P-1"], "/crm/pistes/P-1"), { href: "/mail", historique: true });
  });

  test("branché partout : en tête des logiciels, dans la messagerie, dans le cadre principal ; suivi depuis la racine", () => {
    assert.match(lire("src/components/ui/retour-hub.tsx"), /<BoutonRetour onNavigue=\{onNavigue\} \/>/);
    assert.match(lire("src/app/mail/page.tsx"), /<BoutonRetour compact \/>/);
    assert.match(lire("src/components/shell/shell.tsx"), /<BoutonRetour compact \/>/);
    assert.match(lire("src/app/layout.tsx"), /<SuiviNavigation \/>/);
  });
});
