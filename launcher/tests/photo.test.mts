import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  TAILLE_PHOTO_MAX,
  adressePhoto,
  analyserDataUrl,
  typeReel,
  versionPhoto,
} from "@/lib/compte/photo";

/**
 * La photo de profil (16/09/2026).
 *
 * Ce que ces tests fixent : le serveur ne croit pas le type déclaré, il lit
 * la signature du fichier ; il borne la taille ; l'adresse de l'image porte
 * sa version, et une personne sans photo n'a pas d'adresse.
 */

const dataUrl = (type: string, octets: number[]) =>
  `data:${type};base64,${Buffer.from(octets).toString("base64")}`;
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48];
const WEBP = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), 0x56, 0x50];

describe("⚠️  le type est lu dans les octets, pas dans l'en-tête", () => {
  test("les trois signatures connues", () => {
    assert.equal(typeReel(Uint8Array.from(JPEG)), "image/jpeg");
    assert.equal(typeReel(Uint8Array.from(PNG)), "image/png");
    assert.equal(typeReel(Uint8Array.from(WEBP)), "image/webp");
    assert.equal(typeReel(Uint8Array.from([0x3c, 0x73, 0x76, 0x67, 0, 0, 0, 0, 0, 0, 0, 0])), null, "un SVG n'est pas une photo");
  });

  test("un type déclaré qui contredit la signature est refusé", () => {
    assert.equal(analyserDataUrl(dataUrl("image/png", JPEG)), null);
    assert.equal(analyserDataUrl(dataUrl("image/jpeg", [0x3c, 0x73, 0x76, 0x67, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
    const ok = analyserDataUrl(dataUrl("image/jpeg", JPEG));
    assert.equal(ok?.type, "image/jpeg");
    assert.equal(ok?.octets.length, JPEG.length);
  });

  test("tout ce qui n'est pas une data URL d'image est refusé", () => {
    assert.equal(analyserDataUrl("data:text/html;base64,PGh0bWw+"), null);
    assert.equal(analyserDataUrl("https://exemple.fr/photo.jpg"), null);
    assert.equal(analyserDataUrl(42), null);
    assert.equal(analyserDataUrl("data:image/jpeg;base64,"), null);
  });

  test("la taille est bornée", () => {
    const trop = [...JPEG, ...new Array(TAILLE_PHOTO_MAX).fill(0)];
    assert.equal(analyserDataUrl(dataUrl("image/jpeg", trop)), null);
  });
});

describe("l'adresse de l'image porte sa version", () => {
  test("sans photo, pas d'adresse ; version inconnue, adresse sans version", () => {
    assert.equal(versionPhoto(null), null);
    assert.equal(adressePhoto(null), null);
    assert.equal(adressePhoto(""), "/api/settings/profil/photo");
    assert.equal(adressePhoto("", "abc"), "/api/settings/profil/photo?u=abc");
  });

  test("la version est l'instant du dernier changement", () => {
    const v = versionPhoto(new Date("2026-09-16T10:00:00Z"));
    assert.equal(v, String(Date.parse("2026-09-16T10:00:00Z")));
    assert.equal(adressePhoto(v!), `/api/settings/profil/photo?v=${v}`);
    assert.equal(adressePhoto(v!, "abc"), `/api/settings/profil/photo?v=${v}&u=abc`);
  });
});
