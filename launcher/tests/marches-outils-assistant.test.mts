import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { Annonce } from "@/lib/marches/annonce";
import type { Dossier } from "@/lib/marches/dossier";
import { echeanceEnMots, genresDuTexte, marcheEnDetail, marcheEnLigne, metiersDuTexte, zoneDuTexte } from "@/lib/marches/recherche-assistant";

/**
 * « Améliore le système de marchés publics du CRM avec stefw/boamp-server » —
 * le propriétaire, 16/10/2026. Ce serveur laisse un assistant CHERCHER et LIRE
 * des avis du BOAMP ; aucun assistant de NØDE OS ne le savait.
 *
 *   1. ⚠️  AUCUN MOT TAPÉ N'ENTRE DANS LA REQUÊTE : la personne dit
 *      « menuiserie », « Normandie » ; ce sont des CODES relus qui partent
 *      (`lib/marches/requete.ts`). Le serveur d'origine collait les mots dans
 *      la requête sans les échapper.
 *   2. ⚠️  LE CONTACT D'UN AVIS NE PART PAS AU MODÈLE : un nom, un téléphone,
 *      une adresse de personne.
 */

describe("ce que dit la personne, traduit en codes", () => {
  test("les métiers : par leurs mots porteurs, les travaux avant les fournitures", () => {
    assert.deepEqual(metiersDuTexte("menuiserie"), [222]);
    // « peinture » cherché dans les libellés ramènerait « Cabine de peinture » : les mots porteurs, non.
    assert.deepEqual(metiersDuTexte("peinture et revêtements de sols"), [264, 308]);
    assert.deepEqual(metiersDuTexte("électricité"), [105]);
    assert.deepEqual(metiersDuTexte("plomberie, chauffage"), [61, 270]);
    assert.deepEqual(metiersDuTexte("charpente"), [57]);
  });

  test("un mot qui n'est pas un métier ne rend rien — et rien ne part", () => {
    assert.deepEqual(metiersDuTexte("xyzzy"), []);
    assert.deepEqual(metiersDuTexte(""), []);
    assert.deepEqual(metiersDuTexte(`x" or "1"="1`), []);
  });

  test("la zone : un code, un code postal, un nom, une région — le reste est dit inconnu", () => {
    assert.deepEqual(zoneDuTexte(["Calvados"]), { codes: ["14"], inconnus: [] });
    assert.deepEqual(zoneDuTexte(["14", "01", "2a", "14400"]), { codes: ["14", "1", "20A"], inconnus: [] });
    assert.deepEqual(zoneDuTexte(["Normandie"]).codes, ["14", "27", "50", "61", "76"]);
    assert.deepEqual(zoneDuTexte(["côtes d'armor"]).codes, ["22"]);
    assert.deepEqual(zoneDuTexte(["Atlantide", "99"]), { codes: [], inconnus: ["Atlantide", "99"] });
    // Rien de tapé ne devient un code.
    assert.deepEqual(zoneDuTexte([`14" or "1"="1`]).codes, []);
  });

  test("les genres : la liste fermée, rien d'autre", () => {
    assert.deepEqual(genresDuTexte(["travaux", "SERVICES", "SERVICES", "autre", 3]), ["TRAVAUX", "SERVICES"]);
  });
});

const MAINTENANT = new Date("2026-10-16T08:00:00Z");

const ANNONCE: Annonce = {
  id: "26-97911",
  objet: "Réfection des menuiseries extérieures de l'école",
  acheteur: "Commune de Bayeux",
  parution: "2026-10-10",
  limite: "2026-10-28T11:00:00+00:00",
  jourLimite: "2026-10-28",
  heureLimite: "12:00",
  departements: ["14"],
  descripteurs: [{ code: 222, libelle: "Menuiserie" }],
  types: ["TRAVAUX"],
  famille: "Marchés <90 k€ (MAPA)",
  procedure: "Procédure adaptée",
  rectificatif: true,
  criteres: [],
  url: "https://www.boamp.fr/pages/avis/?q=idweb:26-97911",
  precedents: [],
};

describe("ce que l'assistant reçoit", () => {
  test("la date limite, en mots et en jours", () => {
    assert.match(echeanceEnMots("2026-10-28", MAINTENANT), /28 octobre 2026 — dans 12 jours$/);
    assert.match(echeanceEnMots("2026-10-16", MAINTENANT), /aujourd'hui$/);
    assert.match(echeanceEnMots("2026-10-10", MAINTENANT), /date limite passée$/);
    assert.equal(echeanceEnMots(null, MAINTENANT), "pas de date limite écrite");
  });

  test("un marché dans une liste : de quoi choisir, et la page à ouvrir", () => {
    const l = marcheEnLigne(ANNONCE, { maintenant: MAINTENANT, suivi: "suivie", fiche: { titre: "", enClair: "La commune fait changer les fenêtres de l'école.", pourQui: "", faits: {} as never } });
    assert.equal(l.numero, "26-97911");
    assert.equal(l.lieu, "Calvados");
    assert.equal(l.genre, "Travaux");
    assert.equal(l.en_clair, "La commune fait changer les fenêtres de l'école.");
    assert.ok(String(l.rectifie).startsWith("oui"));
    assert.ok(String(l.deja_suivi).startsWith("oui"));
    assert.equal(l.page_dans_node_os, "/crm/marches/26-97911");
  });

  test("⚠️  un marché en détail : lots, critères, pièces — et JAMAIS le contact de l'avis", () => {
    const dossier: Dossier = {
      formulaire: "inconnu" as Dossier["formulaire"],
      reference: "2026-ECOLE-01",
      intitule: "Réfection des menuiseries extérieures de l'école Jules-Ferry",
      description: "Remplacement de 24 fenêtres.",
      acheteur: { nom: "Commune de Bayeux", siret: "21140047500014", adresse: "Rue Larcher, 14400 Bayeux", site: "" },
      contact: { nom: "Jeanne Exemple", fonction: "Secrétaire", courriel: "jeanne@exemple.fr", telephone: "02 31 00 00 00" },
      echeance: { jour: "2026-10-28", heure: "12:00" },
      montant: "80 000 € HT",
      duree: "3 mois",
      lieu: "Bayeux",
      lots: [{ titre: "Lot 1 — Fenêtres", description: "", montant: "", duree: "", lieu: "" } as Dossier["lots"][number]],
      criteres: [{ nom: "Prix", poids: "60 %", detail: "" } as Dossier["criteres"][number]],
      pieces: [{ libelle: "DC1", quand: "candidature" }],
      conditions: ["Dépôt en ligne obligatoire"],
      visite: "Visite obligatoire le 20 octobre",
      dates: [],
      liens: { documents: "https://exemple.fr/dce", depot: "https://exemple.fr/depot", profil: "" },
      aSavoir: [],
    };
    const d = marcheEnDetail(ANNONCE, dossier, { maintenant: MAINTENANT });
    assert.equal(d.objet, "Réfection des menuiseries extérieures de l'école Jules-Ferry");
    assert.equal(d.montant, "80 000 € HT");
    assert.equal(d.visite, "Visite obligatoire le 20 octobre");
    assert.equal((d.lots as unknown[]).length, 1);
    assert.deepEqual(d.liens, { avis_officiel: ANNONCE.url, dossier_de_consultation: "https://exemple.fr/dce", depot_des_offres: "https://exemple.fr/depot" });
    const tout = JSON.stringify(d);
    for (const secret of ["Jeanne", "jeanne@exemple.fr", "02 31 00 00 00", "Secrétaire"]) assert.equal(tout.includes(secret), false, secret);
  });
});

describe("les outils", () => {
  const source = readFileSync(new URL("../src/lib/atelier/outils/marches.ts", import.meta.url), "utf8");
  const index = readFileSync(new URL("../src/lib/atelier/outils/index.ts", import.meta.url), "utf8");

  test("ils s'enregistrent, et seulement pour l'atelier et le CRM, avec le CRM au forfait", () => {
    assert.match(index, /import "@\/lib\/atelier\/outils\/marches";/);
    assert.equal((source.match(/origines: \["atelier", "crm"\]/g) ?? []).length, 2);
    assert.equal((source.match(/exige: "crm"/g) ?? []).length, 2);
  });

  test("⚠️  ce qu'ils lisent vient d'un tiers, et ils n'écrivent rien", () => {
    assert.equal((source.match(/exterieur: true/g) ?? []).length, 2);
    assert.equal((source.match(/lecture: true/g) ?? []).length, 2);
    assert.match(source, /if \(!marchesOuvertsA\(ctx\.tenantId\)\)/);
  });
});
