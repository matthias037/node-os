import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { dossiersVisibles, documentVisible, nomDeDossier, refusDePlacement, cheminDe, PROFONDEUR_MAX, type Dossier } from "@/lib/documents-entreprise/dossiers";
import type { DepotDesDossiers } from "@/lib/documents-entreprise/depot-dossiers";
import type { DepotDesDocuments, DocumentEntreprise } from "@/lib/documents-entreprise/depot";
import {
  RefusDeDocument,
  creerDossier,
  etatDesDocuments,
  modifierDossier,
  original,
  supprimerDossier,
  type Lecteur,
  type MoyensDesDocuments,
} from "@/lib/documents-entreprise/service";

/**
 * Les dossiers des Documents d'entreprise (21/10/2026, migration 095) : qui
 * voit quoi, où un dossier peut aller, et ce que le service refuse.
 */

const TENANT = "11111111-1111-4111-8111-111111111111";
const DIRIGEANT: Lecteur = { tenantId: TENANT, userId: "22222222-2222-4222-8222-222222222222", plan: "pro_business", isManager: true };
const LEA: Lecteur = { ...DIRIGEANT, userId: "33333333-3333-4333-8333-333333333333", isManager: false };
const TOM: Lecteur = { ...DIRIGEANT, userId: "44444444-4444-4444-8444-444444444444", isManager: false };

const d = (id: string, parentId: string | null, restreint = false, acces: string[] = []): Dossier => ({ id, parentId, nom: id, restreint, acces });

// Commercial (ouvert) > Tarifs (réservé à Léa) > Remises (ouvert)
// Direction (réservé, personne) > Paie (réservé à Léa)
const ARBRE = [
  d("commercial", null),
  d("tarifs", "commercial", true, [LEA.userId]),
  d("remises", "tarifs"),
  d("direction", null, true, []),
  d("paie", "direction", true, [LEA.userId]),
];

describe("qui voit un dossier", () => {
  test("le Dirigeant voit tout : aucun filtre", () => {
    assert.equal(dossiersVisibles(ARBRE, DIRIGEANT), null);
  });

  test("un dossier réservé n'est vu que des personnes choisies, et son contenu suit", () => {
    const lea = dossiersVisibles(ARBRE, LEA)!;
    const tom = dossiersVisibles(ARBRE, TOM)!;
    assert.deepEqual([...lea].sort(), ["commercial", "remises", "tarifs"]);
    assert.deepEqual([...tom].sort(), ["commercial"]);
  });

  test("ouvrir un sous-dossier ne rouvre pas un parent fermé", () => {
    assert.equal(dossiersVisibles(ARBRE, LEA)!.has("paie"), false);
  });

  test("un document à la racine est vu de tous", () => {
    assert.equal(documentVisible(null, new Set()), true);
    assert.equal(documentVisible("tarifs", dossiersVisibles(ARBRE, TOM)), false);
  });
});

describe("où un dossier peut aller", () => {
  test("ni en lui-même, ni dans l'un de ses sous-dossiers", () => {
    assert.match(refusDePlacement(ARBRE, "remises", "commercial")!, /lui-même/);
    assert.equal(refusDePlacement(ARBRE, "direction", "commercial"), null);
  });

  test(`pas plus de ${PROFONDEUR_MAX} niveaux`, () => {
    const profond = [d("n1", null), d("n2", "n1"), d("n3", "n2"), d("n4", "n3"), d("n5", "n4")];
    assert.match(refusDePlacement(profond, "n5")!, /niveaux/);
    assert.equal(refusDePlacement(profond, "n4"), null);
  });

  test("un nom propre, sans barre oblique", () => {
    assert.equal(nomDeDossier("  Tarifs / 2026 "), "Tarifs 2026");
    assert.equal(nomDeDossier("   "), null);
  });

  test("le chemin, de la racine au dossier", () => {
    assert.deepEqual(cheminDe(ARBRE, "remises").map((x) => x.id), ["commercial", "tarifs", "remises"]);
  });
});

// ── Le service, en mémoire ───────────────────────────────────────────────────

function moyens(dossiers: Dossier[], documents: Array<Partial<DocumentEntreprise> & { id: string }>) {
  const docs: DocumentEntreprise[] = documents.map((x) => ({
    nom: x.id, nature: "texte", type: "text/plain", octets: 10, chemin: `${TENANT}/${x.id}`, etat: "lu", motif: null,
    pages: null, pagesLues: 0, caracteres: 10, tiers: false, deposePar: null,
    deposeLe: new Date("2026-10-21T08:00:00Z"), majLe: new Date("2026-10-21T08:00:00Z"), ...x,
  }) as DocumentEntreprise);
  const depot = {
    lister: async () => docs,
    un: async (_t: string, id: string) => docs.find((x) => x.id === id) ?? null,
    pagesDuMois: async () => 0,
  } as unknown as DepotDesDocuments;
  const crees: string[] = [];
  const dossiersDepot: DepotDesDossiers = {
    lister: async () => dossiers,
    creer: async (_t, x) => void crees.push(x.nom),
    renommer: async () => true,
    deplacer: async () => true,
    supprimerSiVide: async (_t, id) =>
      !dossiers.some((x) => x.id === id) ? "absent" : docs.some((x) => x.dossierId === id) || dossiers.some((x) => x.parentId === id) ? "pas_vide" : "supprime",
    reglerAcces: async () => true,
    rangerDocument: async () => true,
    membres: async () => [{ id: DIRIGEANT.userId, nom: "Dirigeant", dirigeant: true }, { id: LEA.userId, nom: "Léa", dirigeant: false }],
  };
  const m: MoyensDesDocuments = {
    depot,
    dossiers: dossiersDepot,
    volume: { ecrire: async () => {}, lire: async () => Buffer.from("x"), effacer: async () => {} },
    lecteurs: { pagesPdf: async () => ({ pages: [], pagesTraitees: 0 }), image: async () => ({ texte: "", pages: 0 }) },
    ouvertA: () => true,
    frein: async () => true,
    compter: () => {},
    ensuite: () => {},
    maintenant: () => new Date("2026-10-21T09:00:00Z"),
  };
  return { m, crees };
}

const refuse = async (f: () => Promise<unknown>, status: number) => {
  await assert.rejects(f, (e: unknown) => e instanceof RefusDeDocument && e.status === status);
};

describe("le service respecte les accès", () => {
  const DOCS = [{ id: "cgv", dossierId: null }, { id: "grille", dossierId: "tarifs" }, { id: "bulletins", dossierId: "paie" }];

  test("la liste ne porte ni le dossier fermé, ni ses documents, ni ses accès", async () => {
    const { m } = moyens(ARBRE, DOCS);
    const tom = await etatDesDocuments(TOM, m);
    assert.deepEqual(tom.documents.map((x) => x.id), ["cgv"]);
    assert.deepEqual(tom.dossiers.map((x) => x.id), ["commercial"]);
    assert.equal(tom.membres, undefined);
    assert.equal(tom.dossiers[0]!.acces, undefined);
  });

  test("le Dirigeant voit tout, avec les accès et les membres", async () => {
    const { m } = moyens(ARBRE, DOCS);
    const e = await etatDesDocuments(DIRIGEANT, m);
    assert.equal(e.documents.length, 3);
    assert.deepEqual(e.dossiers.find((x) => x.id === "tarifs")!.acces, [LEA.userId]);
    assert.equal(e.membres?.length, 2);
  });

  test("un original d'un dossier fermé « n'existe plus » pour qui ne le voit pas", async () => {
    const { m } = moyens(ARBRE, DOCS);
    await refuse(() => original(TOM, "grille", m), 404);
    assert.ok(await original(LEA, "grille", m));
  });

  test("créer, régler, supprimer : le Dirigeant seul", async () => {
    const { m } = moyens(ARBRE, DOCS);
    await refuse(() => creerDossier(LEA, { nom: "Perso" }, m), 403);
    await refuse(() => modifierDossier(LEA, "tarifs", { restreint: false }, m), 403);
    await refuse(() => supprimerDossier(LEA, "tarifs", m), 403);
  });

  test("deux dossiers du même nom au même endroit : refusé", async () => {
    const { m, crees } = moyens(ARBRE, DOCS);
    await refuse(() => creerDossier(DIRIGEANT, { nom: "COMMERCIAL" }, m), 409);
    await creerDossier(DIRIGEANT, { nom: "Commercial", parentId: "direction" }, m);
    assert.deepEqual(crees, ["Commercial"]);
  });

  test("un dossier ne se supprime que vide", async () => {
    const { m } = moyens(ARBRE, DOCS);
    await refuse(() => supprimerDossier(DIRIGEANT, "commercial", m), 409);
    await refuse(() => supprimerDossier(DIRIGEANT, "inconnu", m), 404);
  });
});

describe("la recherche des assistants passe par le même filtre", () => {
  const src = (f: string) => readFileSync(path.resolve(import.meta.dirname, "..", f), "utf8");

  test("chaque recherche dit pour qui elle cherche", () => {
    const recherche = src("src/lib/documents-entreprise/recherche.ts");
    const appels = recherche.match(/moyens\.recherche\.rechercher\([^)]*\)/g) ?? [];
    assert.ok(appels.length >= 4);
    for (const a of appels) assert.match(a, /isManager: l\.isManager/, a);
  });

  test("la requête écarte les dossiers que la personne ne voit pas", () => {
    assert.match(src("src/lib/documents-entreprise/depot.ts"), /d\.dossier_id = ANY\(\$5::uuid\[\]\)/);
  });

  test("la migration garde les documents d'un dossier supprimé (RESTRICT)", () => {
    const m = src("migrations/095_documents_dossiers.up.sql");
    assert.match(m, /documents_entreprise_dossier_fk[\s\S]*?ON DELETE RESTRICT/);
  });
});
