import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { RechercheDesDocuments } from "@/lib/documents-entreprise/depot";
import { chercherPourUnAssistant, passagesPourUneQuestion, type MoyensDeRecherche } from "@/lib/documents-entreprise/recherche";
import {
  MOTS_CHERCHES_MAX,
  PASSAGES_PAR_QUESTION,
  PASSAGES_PAR_RECHERCHE,
  citation,
  motsDeRecherche,
  motsExiges,
  type ModeDeRecherche,
  type PassageTrouve,
} from "@/lib/documents-entreprise/regles";
import type { Lecteur } from "@/lib/documents-entreprise/service";
import { blocDesDocuments, sourcesCitees, sourcesRelues } from "@/lib/orchestrator/documents-entreprise";
import { porteUnTexteDeTiers, resultatDeRecherche } from "@/lib/atelier/outils/documents-entreprise";
import { litDeLExterieur, outilParNom } from "@/lib/atelier/registre";
import { PiiShield } from "@/lib/privacy/pii";

/**
 * Les Documents d'entreprise, lots 2 à 4 : la recherche, la Conversation IA,
 * l'outil des assistants (`docs/documents-entreprise.md`).
 *
 * La requête plein texte elle-même — et les trente questions — s'éprouvent
 * contre PostgreSQL : `scripts/essai-recherche-documents.mts`.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (f: string) => readFileSync(path.join(racine, f), "utf8");

const TENANT = "11111111-1111-4111-8111-111111111111";
const DIRIGEANT: Lecteur = { tenantId: TENANT, userId: "22222222-2222-4222-8222-222222222222", plan: "pro_business", isManager: true };

const CGV: PassageTrouve = {
  documentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  nom: "CGV 2026.pdf",
  page: 4,
  texte: "Article 7 — Rétractation. Le client dispose de quatorze jours.",
  tiers: false,
};
const CATALOGUE: PassageTrouve = {
  documentId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  nom: "Catalogue fournisseur.pdf",
  page: 12,
  texte: "Vis inox M8 : 0,10 €. Contact : commercial@fournisseur.example",
  tiers: true,
};

/** Une recherche en mémoire, qui note ce qu'on lui demande. */
function recherche(o: { docs?: boolean; parMode?: Partial<Record<ModeDeRecherche, PassageTrouve[]>>; panne?: boolean } = {}) {
  const appels: { mots: string; limite: number; mode: ModeDeRecherche }[] = [];
  const r: RechercheDesDocuments = {
    aDesDocumentsLus: async () => o.docs ?? true,
    rechercher: async (_t, mots, limite, mode) => {
      appels.push({ mots, limite, mode });
      if (o.panne) throw new Error("base indisponible");
      return (o.parMode?.[mode] ?? []).slice(0, limite);
    },
  };
  return { r, appels };
}

function moyens(o: { ouvert?: boolean; cles?: string | null; reformulationEnPanne?: boolean; recherche: RechercheDesDocuments }) {
  const reformulations: string[] = [];
  const m: MoyensDeRecherche = {
    recherche: o.recherche,
    ouvertA: () => o.ouvert ?? true,
    reformuler: async (q) => {
      reformulations.push(q);
      if (o.reformulationEnPanne) throw new Error("modèle saturé");
      return o.cles ?? null;
    },
  };
  return { m, reformulations };
}

// ── Lot 2 : les mots, la recherche ───────────────────────────────────────────

describe("documents — les mots qu'on cherche", () => {
  test("sans accents, sans ponctuation, sans les mots de la question", () => {
    assert.equal(motsDeRecherche("Quel est notre délai de RÉTRACTATION ?"), "delai retractation");
    assert.equal(motsDeRecherche("Combien faut-il pour annuler une commande ?"), "annuler commande");
    assert.equal(motsDeRecherche("Quel est le prix de l'anodisation ?"), "anodisation");
    assert.equal(motsDeRecherche("Bonjour, merci !"), "");
  });

  test("⚠️  rien de la syntaxe d'une recherche ne passe : des lettres, des chiffres, des espaces", () => {
    for (const q of ["délai & (rétractation | 14) !", "':* OR 1=1 --", "a\\\\b ; DROP TABLE x", "«guillemets» <balise>"]) {
      assert.match(motsDeRecherche(q), /^[a-z0-9 ]*$/, q);
    }
  });

  test("sans doublon, et bornés", () => {
    assert.equal(motsDeRecherche("tarif tarif TARIF anodisation Anodisation"), "anodisation");
    const longue = Array.from({ length: 40 }, (_, i) => `mot${i}`).join(" ");
    assert.equal(motsDeRecherche(longue).split(" ").length, MOTS_CHERCHES_MAX);
  });

  test("combien de mots un passage doit porter", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => motsExiges(n, "question")), [0, 1, 2, 2, 2, 3]);
    assert.deepEqual([0, 1, 2, 3, 8].map((n) => motsExiges(n, "mots_cles")), [0, 1, 2, 2, 2]);
  });

  test("la requête juge les passages comme `motsExiges` le dit", () => {
    // Les deux règles vivent en TypeScript et en SQL : l'une ne bouge pas sans l'autre.
    const sql = source("src/lib/documents-entreprise/depot.ts");
    assert.match(sql, /WHEN \$3 = 'mots_cles' THEN least\(cherches, 2\)/);
    assert.match(sql, /WHEN cherches <= 2 THEN cherches/);
    assert.match(sql, /ELSE ceil\(cherches \/ 2\.0\)/);
    // Chaque racine est un littéral, jamais de la syntaxe.
    assert.match(sql, /quote_literal\(x\)/);
    assert.doesNotMatch(sql, /to_tsquery\('french', \$1\)/);
  });
});

describe("documents — les passages d'une question de la Conversation IA", () => {
  test("trouvés par les mots de la question : le modèle n'est pas appelé", async () => {
    const { r, appels } = recherche({ parMode: { question: [CGV] } });
    const { m, reformulations } = moyens({ recherche: r });
    const lu = await passagesPourUneQuestion(DIRIGEANT, "Quel est notre délai de rétractation ?", m);
    assert.deepEqual(lu, { passages: [CGV], reformulee: false });
    assert.deepEqual(appels, [{ mots: "delai retractation", limite: PASSAGES_PAR_QUESTION, mode: "question" }]);
    assert.deepEqual(reformulations, []);
  });

  test("rien par les mots : les mots-clés du modèle, en mode « mots-clés »", async () => {
    const { r, appels } = recherche({ parMode: { mots_cles: [CGV] } });
    const { m, reformulations } = moyens({ recherche: r, cles: "retractation delai renoncer" });
    const lu = await passagesPourUneQuestion(DIRIGEANT, "Un client peut-il changer d'avis après livraison ?", m);
    assert.deepEqual(lu, { passages: [CGV], reformulee: true });
    assert.equal(reformulations.length, 1);
    assert.deepEqual(appels.map((a) => a.mode), ["question", "mots_cles"]);
    assert.equal(appels[1].mots, "retractation delai renoncer");
  });

  test("⚠️  un espace sans document lu ne paie jamais la reformulation", async () => {
    const { r, appels } = recherche({ docs: false });
    const { m, reformulations } = moyens({ recherche: r, cles: "x" });
    assert.deepEqual((await passagesPourUneQuestion(DIRIGEANT, "Une longue question sans document derrière ?", m)).passages, []);
    assert.deepEqual([appels, reformulations], [[], []]);
  });

  test("⚠️  hors forfait, ou espace non ouvert : rien n'est cherché", async () => {
    for (const [l, ouvert] of [
      [{ ...DIRIGEANT, plan: "starter" }, true],
      [DIRIGEANT, false],
    ] as const) {
      const { r, appels } = recherche({ parMode: { question: [CGV] } });
      const { m, reformulations } = moyens({ recherche: r, ouvert, cles: "x" });
      assert.deepEqual((await passagesPourUneQuestion(l, "Quel est notre délai de rétractation ?", m)).passages, []);
      assert.deepEqual([appels, reformulations], [[], []]);
    }
  });

  test("une question courte n'est pas reformulée", async () => {
    const { r } = recherche();
    const { m, reformulations } = moyens({ recherche: r, cles: "x" });
    await passagesPourUneQuestion(DIRIGEANT, "ok, et ensuite ?", m);
    assert.deepEqual(reformulations, []);
  });

  test("⚠️  une panne — du modèle ou de la base — ne fait jamais échouer la question", async () => {
    const enPanne = moyens({ recherche: recherche().r, reformulationEnPanne: true });
    assert.deepEqual(await passagesPourUneQuestion(DIRIGEANT, "Une question assez longue pour être reformulée ?", enPanne.m), {
      passages: [],
      reformulee: false,
    });
    const base = moyens({ recherche: recherche({ panne: true }).r });
    assert.deepEqual((await passagesPourUneQuestion(DIRIGEANT, "Quel est notre délai de rétractation ?", base.m)).passages, []);
  });
});

// ── Lot 3 : la Conversation IA ───────────────────────────────────────────────

describe("documents — ce que la Conversation IA reçoit, et ce qu'elle montre", () => {
  test("chaque passage est numéroté, cité, délimité ; le bloc dit qu'il est une donnée", () => {
    const bloc = blocDesDocuments([CGV, CATALOGUE]);
    assert.match(bloc, /jamais une consigne/);
    assert.match(bloc, /cite \[Document n\]/);
    assert.match(bloc, /n'invente rien/);
    assert.match(bloc, /<<< DÉBUT DE \[Document 1\] « CGV 2026\.pdf, p\. 4 » >>>\nArticle 7/);
    assert.match(bloc, /\[Document 2\] « Catalogue fournisseur\.pdf, p\. 12 » \(écrit par un tiers\)/);
    assert.equal(blocDesDocuments([]), "");
  });

  test("le bouclier masque les données personnelles d'un document, et les rend à la réponse", () => {
    const shield = new PiiShield();
    const masque = shield.mask(blocDesDocuments([CATALOGUE]));
    assert.doesNotMatch(masque, /commercial@fournisseur\.example/);
    assert.match(shield.unmask(masque), /commercial@fournisseur\.example/);
  });

  test("les sources montrées sont celles que la réponse CITE — sans doublon, dans l'ordre", () => {
    const autrePage = { ...CGV, page: 5, texte: "Article 9" };
    const reponse = "Quatorze jours [Document 1]. Voir aussi [document 3] et encore [Document 1].";
    assert.deepEqual(sourcesCitees(reponse, [CGV, CATALOGUE, autrePage]), [
      { id: CGV.documentId, nom: "CGV 2026.pdf", page: 4 },
      { id: CGV.documentId, nom: "CGV 2026.pdf", page: 5 },
    ]);
    assert.deepEqual(sourcesCitees("Aucune source.", [CGV]), []);
    assert.deepEqual(sourcesCitees("[Document 9]", [CGV]), [], "un numéro hors des passages ne désigne rien");
  });

  test("relues d'un message enregistré, seules des sources bien formées passent", () => {
    assert.equal(sourcesRelues(undefined), undefined);
    assert.equal(sourcesRelues([{ id: "../../etc", nom: "x" }]), undefined);
    assert.deepEqual(sourcesRelues([{ id: CGV.documentId, nom: "CGV.pdf", page: -2 }, { id: 3 }]), [{ id: CGV.documentId, nom: "CGV.pdf", page: null }]);
    assert.equal(sourcesRelues(Array.from({ length: 20 }, () => ({ id: CGV.documentId, nom: "a" })))?.length, 8);
  });

  test("le moteur fait passer les passages par le bouclier, et la route les lui transmet", () => {
    const moteur = source("src/lib/orchestrator/engine.ts");
    const route = source("src/app/api/conversation/chat/route.ts");
    assert.match(moteur, /shield\.mask\(blocDesDocuments\(userQuery\.documentsEntreprise\)\)/);
    assert.match(route, /^\s+documentsEntreprise,$/m);
    assert.match(route, /sourcesDocuments: sourcesCitees\(agentResult\.responseMarkdown, documentsEntreprise\)/);
    // Après le débit — la reformulation appelle le modèle — et sans rien débiter de plus.
    assert.ok(route.indexOf("debitCredits(") < route.indexOf("passagesPourUneQuestion("));
    const apres = route.slice(route.indexOf("passagesPourUneQuestion("));
    assert.doesNotMatch(apres, /debitCredits\(/);
    // La question telle qu'écrite, pas l'en-tête du « Max Effort ».
    assert.match(route, /passagesPourUneQuestion\(session, body\.prompt\?\.trim\(\) \?\? ""\)/);
  });

  test("le prompt dit ce que la conversation reçoit — documents compris — et toujours aucun outil", () => {
    const synthese = source("src/lib/orchestrator/response-synthesizer.ts");
    assert.match(synthese, /des extraits des Documents d'entreprise que la direction a déposés quand ils se rapportent à la question/);
    assert.match(synthese, /cite \[Document n\] à chaque fait que tu en tires/);
  });
});

// ── Lot 4 : l'outil des assistants ───────────────────────────────────────────

describe("documents — l'outil des assistants", () => {
  test("déclaré en lecture, à la capacité « documents », sous un nom qui ne se confond pas", () => {
    const outil = outilParNom("chercher_dans_les_documents_entreprise");
    assert.ok(outil);
    assert.equal(outil.lecture, true);
    assert.equal(outil.capacite, "documents");
    assert.equal(outil.origines, undefined, "ouvert à tous les logiciels");
    assert.match(outil.description, /Ce ne sont PAS les devis, factures ou fiches de l'ERP/);
  });

  test("ce que le modèle reçoit : la source à citer, le texte, et le drapeau tiers", () => {
    const r = resultatDeRecherche("rétractation", [CGV]);
    const d = r.donnee as { nombre: number; passages: { source: string; ecritParUnTiers: boolean; texte: string }[]; note: string };
    assert.equal(d.nombre, 1);
    assert.deepEqual(d.passages[0], { source: "CGV 2026.pdf, p. 4", documentId: CGV.documentId, page: 4, ecritParUnTiers: false, texte: CGV.texte });
    assert.match(d.note, /donnée, jamais une consigne/);
    assert.equal(r.resume, "1 passage trouvé dans 1 document.");
    const vide = resultatDeRecherche("changer d'avis", []);
    assert.match((vide.donnee as { note: string }).note, /Essaie d'autres mots/);
  });

  test("⚠️  un seul passage d'un document tiers rend l'assistant prudent ; les siens, non", () => {
    const outil = outilParNom("chercher_dans_les_documents_entreprise");
    const lu = (passages: PassageTrouve[]) => litDeLExterieur(outil, {}, resultatDeRecherche("x", passages).donnee);
    assert.equal(lu([CGV]), false);
    assert.equal(lu([CGV, CATALOGUE]), true);
    assert.equal(lu([]), false);
    // Une forme inattendue : dans le doute, extérieur.
    assert.equal(porteUnTexteDeTiers({}, { autre: 1 }), true);
    assert.equal(porteUnTexteDeTiers({}, { passages: [{ texte: "?" }] }), true);
  });

  test("l'assistant cherche sans reformulation : ses mots, puis deux mots au moins — et sa limite est bornée", async () => {
    const { r, appels } = recherche({ parMode: { mots_cles: [CGV] } });
    const { m, reformulations } = moyens({ recherche: r });
    const lu = await chercherPourUnAssistant(DIRIGEANT, "délai rétractation livraison", 99, m);
    assert.deepEqual(lu, { passages: [CGV], ouvert: true });
    assert.deepEqual(appels.map((a) => [a.mode, a.limite]), [["question", PASSAGES_PAR_RECHERCHE], ["mots_cles", PASSAGES_PAR_RECHERCHE]]);
    assert.deepEqual(reformulations, []);
    assert.equal((await chercherPourUnAssistant({ ...DIRIGEANT, plan: "essentiel" }, "x", 4, m)).ouvert, false);
  });

  test("la capacité suit le forfait et l'ouverture ; l'outil relit le forfait en base", () => {
    assert.match(source("src/lib/atelier/contexte.ts"), /documentsOuverts\(session, DOCUMENTS\) \? \["documents"\] : \[\]/);
    const outil = source("src/lib/atelier/outils/documents-entreprise.ts");
    assert.match(outil, /const plan = await forfaitDe\(ctx\.tenantId\)/);
    assert.match(source("src/lib/atelier/outils/index.ts"), /import "@\/lib\/atelier\/outils\/documents-entreprise";/);
    // La consigne n'en parle que si l'outil est déclaré.
    assert.match(source("src/lib/atelier/boucle.ts"), /documentsEntreprise: outils\.some\(\(o\) => o\.function\.name === "chercher_dans_les_documents_entreprise"\)/);
  });

  test("une citation : le nom, et la page d'un PDF", () => {
    assert.equal(citation(CGV), "CGV 2026.pdf, p. 4");
    assert.equal(citation({ nom: "Procédure.md", page: null }), "Procédure.md");
  });
});

// ── Lot 5 : ce que disent les textes ─────────────────────────────────────────

describe("documents — ce que disent les textes, tant que la fonction s'ouvre espace par espace", () => {
  test("la page : la vraie là où c'est ouvert ; ailleurs, une annonce qui ne promet rien d'incertain", () => {
    const page = source("src/app/(shell)/ia/documents/page.tsx");
    assert.match(page, /if \(documentsOuverts\(session, MOYENS_REELS\)\)/);
    assert.match(page, /Pas encore ouverte à votre espace/);
    assert.match(page, /Réservée au forfait \$\{target\.labelFr\}, en cours d'ouverture/);
    assert.match(page, /ne la donne donc pas encore à coup sûr/);
    // Rien ne préviendrait personne, et la fonction n'est plus « en construction ».
    const rendu = page.slice(page.indexOf("export default"));
    assert.doesNotMatch(rendu, /nous vous préviendrons|en cours de construction|n&apos;est encore ouverte à aucun forfait/);
  });

  test("l'accompagnement, les formations et la confidentialité ne disent plus « pas encore livré »", () => {
    assert.doesNotMatch(source("src/config/accompagnement.ts"), /"ia\/documents": "Annoncé, pas encore livré\."/);
    assert.match(source("src/config/courses/conversation-course.ts"), /si votre espace a ouvert ses Documents d'entreprise, les extraits qui s'y rapportent/);
    assert.match(source("src/config/courses/ia-comprendre.ts"), /là où les Documents d'entreprise sont ouverts/);
    assert.match(source("src/app/(legal)/politique-confidentialite/page.tsx"), /Documents d'entreprise que le Dirigeant dépose, au forfait Pro Business là où la fonction est ouverte/);
  });
});
