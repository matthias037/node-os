import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";
import path from "node:path";

import { PAS_ENCORE } from "@/config/connecteurs";
import { lienWhatsApp, lienWhatsAppDuContact } from "@/lib/whatsapp";

describe("le lien WhatsApp", () => {
  test("un numéro international garde son indicatif, sans le plus ni les espaces", () => {
    const lien = lienWhatsApp("+33 6 12 34 56 78");
    assert.ok(lien);
    assert.ok(lien.startsWith("https://wa.me/33612345678?"), lien);
  });

  test("un numéro national français reçoit l'indicatif à la place du zéro", () => {
    assert.match(lienWhatsApp("06.12.34.56.78") ?? "", /^https:\/\/wa\.me\/33612345678\?/);
    assert.match(lienWhatsApp("0033612345678") ?? "", /^https:\/\/wa\.me\/33612345678\?/);
  });

  test("le message pré-rempli est encodé, et peut être omis", () => {
    const avec = lienWhatsApp("+33612345678");
    assert.ok(avec && /[?&]text=Bonjour/.test(avec));
    assert.equal(lienWhatsApp("+33612345678", ""), "https://wa.me/33612345678");
  });

  test("sans numéro, ou avec un numéro trop court, aucun lien — jamais un lien mort", () => {
    assert.equal(lienWhatsApp(""), null);
    assert.equal(lienWhatsApp(null), null);
    assert.equal(lienWhatsApp("12 34"), null);
  });
});

describe("le bouton WhatsApp d'une fiche", () => {
  test("un portable français, sous toutes ses écritures — et sans message pré-rempli", () => {
    for (const numero of ["06 12 34 56 78", "07.12.34.56.78", "+33 6 12 34 56 78", "0033712345678", "+33(0)612345678".replace("(0)", "")]) {
      const lien = lienWhatsAppDuContact([numero]);
      assert.match(lien ?? "", /^https:\/\/wa\.me\/33[67]\d{8}$/, numero);
    }
  });

  test("⚠️  un fixe ne donne PAS de bouton : il mènerait à « ce numéro n'est pas sur WhatsApp »", () => {
    for (const fixe of ["01 23 45 67 89", "04 72 00 00 00", "+33 9 72 00 00 00", "0800 123 456", "0033123456789"]) {
      assert.equal(lienWhatsAppDuContact([fixe]), null, fixe);
    }
  });

  test("le portable est pris même s'il vient après un fixe ou un champ vide", () => {
    assert.equal(lienWhatsAppDuContact(["", "01 23 45 67 89", "06 12 34 56 78"]), "https://wa.me/33612345678");
    assert.equal(lienWhatsAppDuContact([null, undefined, "   "]), null);
  });

  test("un numéro étranger est gardé : on ne sait pas juger de sa forme", () => {
    assert.equal(lienWhatsAppDuContact(["+32 470 12 34 56"]), "https://wa.me/32470123456");
    assert.equal(lienWhatsAppDuContact(["+41 79 123 45 67"]), "https://wa.me/41791234567");
  });

  test("un numéro français mal saisi (trop court, trop long) ne donne rien", () => {
    assert.equal(lienWhatsAppDuContact(["06 12 34 56"]), null);
    assert.equal(lienWhatsAppDuContact(["06 12 34 56 78 9"]), null);
  });

  test("⚠️  ce que l'écran des connecteurs promet existe : le bouton est sur les fiches qu'il nomme", () => {
    // ⚠️  Deux lignes parlent de WhatsApp depuis le 08/10/2026 : prévenir l'équipe (un envoi automatique) et écrire
    //     aux clients (qui n'existe pas). C'est la seconde qui promet le bouton des fiches.
    const promesse = PAS_ENCORE.find((p) => p.nom === "WhatsApp, pour écrire à vos clients")?.enAttendant ?? "";
    assert.match(promesse, /piste, d'interlocuteur ou de client/);
    const racine = path.resolve(import.meta.dirname, "..");
    const crm = readFileSync(path.join(racine, "src/components/crm/fiche.tsx"), "utf8");
    const erp = readFileSync(path.join(racine, "src/components/erp/fiche-erp.tsx"), "utf8");
    for (const [nom, source] of [["CRM", crm], ["gestion", erp]] as const) {
      assert.match(source, /lienWhatsAppDuContact\(/, `${nom} : le bouton a disparu`);
      assert.match(source, />\s*WhatsApp\s*</, nom);
    }
    // Les trois fiches nommées passent bien par le geste « contact ».
    const bloc = (source: string, slug: string) => source.slice(source.indexOf(`case "${slug}":`)).split(/\n    case "/)[0];
    for (const slug of ["pistes", "interlocuteurs"]) assert.match(bloc(crm, slug), /contact\(ctx,/, slug);
    assert.match(bloc(erp, "clients"), /contact\(ctx,/, "clients");
  });
});
