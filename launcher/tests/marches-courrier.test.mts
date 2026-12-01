import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { lireAnnonce } from "@/lib/marches/annonce";
import { CONSIGNE, CourrierImpossible, aVerifier, demandeDuCourrier, faitsDuMarche, lireBrouillon, numeroDAvis, objetParDefaut, precisionPropre, redigerCourrier, sansSignature, signer } from "@/lib/marches/courrier";
import { CREDITS_COURRIER, GENRES, PRECISION_MAX, adresseDuComposeur, adresseMailto, genreDe } from "@/lib/marches/courrier-genres";
import { DOSSIER_VIDE, type Dossier } from "@/lib/marches/dossier";

/**
 * Les e-mails qu'un marché public fait écrire, rédigés par l'assistant en
 * BROUILLON (12/10/2026).
 *
 * Le fournisseur de modèles est un DOUBLE : `fetch` est remplacé, et ce qui
 * part chez lui est relu ici. Ce que le VRAI modèle écrit se constate au banc
 * (`./ops/banc-marches.sh --courrier`). Les acheteurs, les entreprises et les
 * personnes sont inventés.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = (fichier: string) => readFileSync(path.join(racine, fichier), "utf8");
const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });

const fetchDOrigine = globalThis.fetch;
const cleDOrigine = process.env.MISTRAL_API_KEY;
let envoyes: { messages: { role: string; content: string }[]; temperature?: number; response_format?: unknown }[] = [];
let repondre: () => Response = () => json({});
globalThis.fetch = (async (_adresse: string | URL | Request, init?: RequestInit) => {
  if (typeof init?.body === "string") envoyes.push(JSON.parse(init.body));
  return repondre();
}) as typeof fetch;
beforeEach(() => {
  envoyes = [];
  process.env.MISTRAL_API_KEY = "cle-de-test";
});
after(() => {
  globalThis.fetch = fetchDOrigine;
  if (cleDOrigine === undefined) delete process.env.MISTRAL_API_KEY;
  else process.env.MISTRAL_API_KEY = cleDOrigine;
});
const completion = (contenu: unknown) => json({ choices: [{ message: { content: typeof contenu === "string" ? contenu : JSON.stringify(contenu) } }], usage: { prompt_tokens: 420, completion_tokens: 180 } });

const annonce = lireAnnonce({ idweb: "26-90004", objet: "Réhabilitation de l'ancienne  mairie en maison des associations", nomacheteur: "Commune de Bourg-Témoin", datelimitereponse: "2026-11-19T10:00:00+00:00", famille: "JOUE" })!;
const dossier: Dossier = {
  ...DOSSIER_VIDE,
  formulaire: "EFORMS",
  reference: "2026-TRVX-014",
  acheteur: { nom: "Commune de Bourg-Témoin", siret: "21610000000017", adresse: "2 place de la Mairie, 61000 Bourg-Témoin", site: "" },
  contact: { nom: "Camille Exemple", fonction: "Service des marchés", courriel: "marches@bourg-temoin.example", telephone: "02 61 91 00 14" },
  echeance: { jour: "2026-11-19", heure: "12:00" },
  lieu: "61000 Bourg-Témoin",
  lots: [
    { titre: "Lot 1 : Charpente et couverture", description: "", montant: "185 000 € estimés", duree: "", lieu: "", criteres: [] },
    { titre: "Lot 2 : Menuiseries extérieures bois", description: "", montant: "96 000 € estimés", duree: "", lieu: "", criteres: [] },
  ],
};
const FAITS = faitsDuMarche(annonce, dossier);

describe("les genres de message", () => {
  test("six e-mails : ceux des étapes de la réponse — à l'acheteur, ou à une autre entreprise", () => {
    assert.deepEqual(GENRES.map((g) => [g.cle, g.destinataire, g.precision.requise]), [
      ["question", "acheteur", true],
      ["visite", "acheteur", false],
      ["devis", "autre", true],
      ["groupement", "autre", true],
      ["motifs", "acheteur", false],
      ["relance", "acheteur", true],
    ]);
    assert.equal(genreDe("visite")?.libelle, "Demander la visite du site");
    for (const faux of ["", "Question", "spam", null, undefined, 3]) assert.equal(genreDe(faux), null);
    assert.equal(CREDITS_COURRIER, 1);
  });

  test("le brouillon s'ouvre dans la messagerie : destinataire, objet et corps dans l'adresse, le corps borné", () => {
    const url = new URL(adresseDuComposeur({ objet: "Avis n° 26-90004 — question", corps: "Madame, Monsieur,\n\nUne question & une autre ?" }, "marches@bourg-temoin.example"), "https://node-os.example");
    assert.deepEqual([url.pathname, url.searchParams.get("composer"), url.searchParams.get("a"), url.searchParams.get("objet"), url.searchParams.get("corps")], ["/mail", "1", "marches@bourg-temoin.example", "Avis n° 26-90004 — question", "Madame, Monsieur,\n\nUne question & une autre ?"]);
    assert.equal(new URL(adresseDuComposeur({ objet: "x", corps: "a".repeat(9000) }, ""), "https://node-os.example").searchParams.get("corps")?.length, 4000);
  });

  test("sans la messagerie, le logiciel de courrier : des espaces en %20, jamais des « + » dans le message", () => {
    const lien = adresseMailto({ objet: "Avis n° 26-90004 — question", corps: "Madame, Monsieur,\nUne question ?" }, "marches@bourg-temoin.example");
    assert.equal(lien, "mailto:marches%40bourg-temoin.example?subject=Avis%20n%C2%B0%2026-90004%20%E2%80%94%20question&body=Madame%2C%20Monsieur%2C%0AUne%20question%20%3F");
    assert.ok(decodeURIComponent(adresseMailto({ objet: "x", corps: "a".repeat(9000) }, "").split("&body=")[1]).length === 1800);
  });
});

describe("ce qui part au modèle", () => {
  test("les faits du marché : l'objet, l'acheteur, le numéro, l'échéance écrite dans l'avis, les lots — et rien du contact", () => {
    assert.equal(
      FAITS,
      [
        "Objet : Réhabilitation de l'ancienne mairie en maison des associations",
        "Acheteur : Commune de Bourg-Témoin",
        "Avis BOAMP n° 26-90004",
        "Référence de l'acheteur : 2026-TRVX-014",
        "Date limite de remise des offres : 19 novembre 2026 à 12:00",
        "Lots : Lot 1 : Charpente et couverture ; Lot 2 : Menuiseries extérieures bois",
        "Lieu : 61000 Bourg-Témoin",
      ].join("\n"),
    );
    for (const interdit of ["Camille", "Exemple", "Service des marchés", "@", "02 61 91", "185 000", "21610000000017"]) assert.ok(!FAITS.includes(interdit), interdit);
  });

  test("un avis pauvre donne peu de faits, et aucune ligne vide ; vingt lots n'en citent que douze", () => {
    assert.equal(faitsDuMarche({ ...annonce, acheteur: "", jourLimite: null, heureLimite: null }, DOSSIER_VIDE), "Objet : Réhabilitation de l'ancienne mairie en maison des associations\nAcheteur : non nommé dans l'avis\nAvis BOAMP n° 26-90004");
    // Sans échéance écrite dans l'avis, celle de la liste — qui ne connaît pas l'heure d'un avis européen.
    assert.ok(faitsDuMarche(annonce, DOSSIER_VIDE).includes("Date limite de remise des offres : 19 novembre 2026\n") || faitsDuMarche(annonce, DOSSIER_VIDE).endsWith("Date limite de remise des offres : 19 novembre 2026"));
    const beaucoup = faitsDuMarche(annonce, { ...dossier, lots: Array.from({ length: 20 }, (_, i) => ({ ...dossier.lots[0], titre: `Lot ${i + 1}` })) });
    assert.ok(beaucoup.includes("Lot 12 ; et 8 autres") && !beaucoup.includes("Lot 13"));
  });

  test("le message : le genre, le marché, l'entreprise — et ce que la personne veut dire en DERNIER", () => {
    const demande = demandeDuCourrier({ genre: "question", faits: FAITS, entreprise: "  Menuiserie des  Deux Marées ", precision: "Le lot 2 comprend-il la dépose ?" });
    const ordre = ["--- Le genre de message ---", "--- Le marché ---", "--- L'entreprise qui écrit ---\nMenuiserie des Deux Marées", "--- Ce que l'entreprise veut dire ---\nLe lot 2 comprend-il la dépose ?"].map((m) => demande.indexOf(m));
    assert.ok(ordre.every((p, i) => p >= 0 && (i === 0 || p > ordre[i - 1])), demande);
    assert.ok(demande.endsWith("Le lot 2 comprend-il la dépose ?"));
    assert.ok(demande.includes("L'entreprise pose à l'acheteur la question décrite plus bas"));
    // Chaque genre a sa demande, et aucune n'est celle d'un autre.
    const demandes = GENRES.map((g) => demandeDuCourrier({ genre: g.cle, faits: "f", entreprise: "e", precision: "" }).split("\n")[1]);
    assert.equal(new Set(demandes).size, GENRES.length);
    assert.ok(demandeDuCourrier({ genre: "visite", faits: "f", entreprise: "", precision: "" }).endsWith("--- L'entreprise qui écrit ---\nUne entreprise candidate\n\n--- Ce que l'entreprise veut dire ---\nRien de plus que ce qui précède."));
  });

  test("la précision de la personne est bornée : six cents caractères, du texte", () => {
    assert.equal(precisionPropre("  Le lot 2   comprend-il\r\nla dépose ?  "), "Le lot 2 comprend-il\nla dépose ?");
    assert.equal(precisionPropre("x".repeat(5000)).length, PRECISION_MAX);
    for (const faux of [null, undefined, 3, {}, ["x"]]) assert.equal(precisionPropre(faux), "");
  });

  test("⚠️  la consigne interdit d'inventer — sans citer en exemple ce qu'il ne faut pas écrire", () => {
    assert.ok(CONSIGNE.includes("« objet » et « corps »") && CONSIGNE.includes("jamais un objet ni une liste"));
    assert.ok(CONSIGNE.includes("aucune date, aucune heure, aucun montant, aucun délai, aucun nom de personne, aucun numéro et aucune référence à un texte de loi"));
    assert.ok(CONSIGNE.includes("ne porte pas de signature"));
    // Relevé sur le vrai modèle (12/10/2026) : il prêtait une spécialité à l'entreprise, et choisissait un lot à sa place.
    assert.ok(CONSIGNE.includes("de l'entreprise qui écrit, tu ne sais que son nom") && CONSIGNE.includes("tu ne choisis pas à sa place"));
    assert.ok(CONSIGNE.includes("tu écris « avis n° »"));
    // Relevé sur le vrai modèle pour le résumé : un mot interdit cité en exemple est aussitôt repris.
    assert.ok(!/\[|R\. ?\d|L\. ?\d|par exemple|ex\. ?:/i.test(CONSIGNE));
  });
});

describe("ce que le modèle rend, relu", () => {
  const CORPS = "Madame, Monsieur,\n\nNous préparons notre offre. Le lot 2 comprend-il la dépose des menuiseries existantes ?\n\nCordialement,";

  test("un objet et un corps ; les clés voisines qu'il emploie parfois sont acceptées", () => {
    assert.deepEqual(lireBrouillon({ objet: "Avis n° 26-90004 — question sur le lot 2", corps: CORPS }), { objet: "Avis n° 26-90004 — question sur le lot 2", corps: CORPS });
    assert.deepEqual(lireBrouillon({ subject: "Question", body: CORPS }), { objet: "Question", corps: CORPS });
    assert.deepEqual(lireBrouillon({ sujet: "Question", message: CORPS })?.objet, "Question");
    // Un corps rendu en liste de paragraphes malgré la consigne : rassemblé, pas jeté.
    assert.equal(lireBrouillon({ objet: "x", corps: ["Madame, Monsieur,", "Nous préparons notre offre pour ce marché.", "Cordialement,"] })?.corps, "Madame, Monsieur,\n\nNous préparons notre offre pour ce marché.\n\nCordialement,");
  });

  test("ce qui n'est pas du texte simple est nettoyé : Markdown, « Objet : », guillemets, lignes vides en trop", () => {
    const lu = lireBrouillon({ objet: '  « Objet : **Avis n° 26-90004** — question »  ', corps: "Madame, Monsieur,\r\n\r\n\r\n\r\n**Nous préparons** notre offre   pour ce marché.\n# Titre\n* un point\n\nCordialement,  " })!;
    assert.equal(lu.objet, "Avis n° 26-90004 — question");
    assert.equal(lu.corps, "Madame, Monsieur,\n\nNous préparons notre offre pour ce marché.\nTitre\n- un point\n\nCordialement,");
  });

  test("ni objet interminable, ni roman ; une formule d'appel sans rien derrière n'est pas un message", () => {
    const long = lireBrouillon({ objet: "x".repeat(400), corps: `Madame, Monsieur,\n\n${"Nous préparons notre offre. ".repeat(200)}` })!;
    assert.ok(long.objet.length === 160 && long.objet.endsWith("…"));
    assert.ok(long.corps.length <= 2401 && long.corps.endsWith("…"));
    for (const faux of [null, "texte", [], {}, { objet: "x" }, { objet: "x", corps: "Madame, Monsieur," }, { objet: "x", corps: { a: 1 } }]) assert.equal(lireBrouillon(faux), null, JSON.stringify(faux));
    // Sans objet, le corps suffit : l'objet sera le nôtre.
    assert.equal(lireBrouillon({ corps: CORPS })?.objet, "");
  });

  test("l'objet que NOUS écrivons quand il n'en rend pas : le numéro de l'avis pour l'acheteur, le marché pour une autre entreprise", () => {
    assert.equal(objetParDefaut("question", annonce), "Avis n° 26-90004 — question sur la consultation");
    assert.equal(objetParDefaut("motifs", annonce), "Avis n° 26-90004 — demande des motifs du rejet de notre offre");
    assert.equal(objetParDefaut("devis", annonce), "Demande de prix — Réhabilitation de l'ancienne mairie en maison des associations");
    assert.ok(objetParDefaut("groupement", { id: "26-1", objet: "x".repeat(400) }).length === 160);
  });

  test("⚠️  la signature est la nôtre : le nom de la personne n'est jamais parti chez le modèle", () => {
    assert.equal(signer("Cordialement,", "  Camille   Exemple ", "Menuiserie des Deux Marées"), "Cordialement,\n\nCamille Exemple\nMenuiserie des Deux Marées");
    assert.equal(signer("Cordialement,", "", "Menuiserie des Deux Marées"), "Cordialement,\n\nMenuiserie des Deux Marées");
    assert.equal(signer("Cordialement,", " ", ""), "Cordialement,");
  });
});

describe("ce que le brouillon affirme, confronté à ce qu'on lui a donné", () => {
  // Ce qu'on a donné au modèle (les faits du marché, deux lots) et ce que la personne a tapé.
  const sources = { faits: FAITS, precision: "Notre question du 3 novembre : le lot 2 comprend-il la dépose ? Budget 184 500 euros, réponse avant 17h30.", lots: 2 };

  test("rien à redire : ce qui vient de l'avis ou de la personne ne se signale pas", () => {
    const corps = "Madame, Monsieur,\n\nSuite à notre question du 3 novembre sur l'avis n° 26-90004 (référence 2026-TRVX-014), pour un budget de 184500 euros, pouvez-vous nous répondre avant le 19 novembre 2026 à 12 h, ou à 17 h 30 ?\n\nCordialement,";
    assert.deepEqual(aVerifier(corps, sources), []);
    // « 1er » et « 1 » sont le même jour.
    assert.deepEqual(aVerifier("Rendez-vous le 1er décembre.", { faits: "", precision: "Disponible le 1 décembre" }), []);
  });

  test("⚠️  un nombre, une date, une heure que personne n'a écrits sont RELEVÉS — pas retirés", () => {
    assert.deepEqual(aVerifier("Notre offre de 96 400 euros sera remise le 12 novembre avant 16 h.", sources), [
      "Un nombre qui n'est ni dans l'avis ni dans votre texte : 96400.",
      "Une date qui n'est ni dans l'avis ni dans votre texte : 12 novembre.",
      "Une heure qui n'est ni dans l'avis ni dans votre texte : 16 h 00.",
    ]);
    assert.deepEqual(aVerifier("Réponse attendue le 05/11/2026.", sources), ["Une date qui n'est ni dans l'avis ni dans votre texte : 05/11/2026."]);
    // Un nombre contenu dans un autre n'est pas « dans l'avis » : 8450 n'est pas 184500.
    assert.deepEqual(aVerifier("Un devis de 8450 euros.", sources), ["Un nombre qui n'est ni dans l'avis ni dans votre texte : 8450."]);
    // Un petit nombre (un numéro de lot, un délai en jours) ne se signale pas.
    assert.deepEqual(aVerifier("Le lot 2, sous 15 jours, pour 3 fenêtres.", sources), []);
  });

  test("un article de loi cité, un passage laissé à compléter", () => {
    assert.deepEqual(aVerifier("Conformément à l'article R. 2181-3 du code, merci de nous répondre.", sources), ["Un article de loi est cité : vérifiez-le avant d'envoyer."]);
    assert.deepEqual(aVerifier("Bien à vous,\n[Votre nom]\n[Votre société]", sources), ["Des passages restent à compléter : [Votre nom], [Votre société]."]);
    // L'article que la personne a écrit elle-même ne se signale pas.
    assert.deepEqual(aVerifier("Conformément à l'article R. 2181-3.", { faits: "", precision: "selon l'article R. 2181-3" }), []);
  });

  test("⚠️  une spécialité prêtée à l'entreprise : relevé sur le vrai modèle, trois brouillons sur dix-huit", () => {
    assert.deepEqual(aVerifier("Notre entreprise, spécialisée dans les solutions d'isolation, met notre expertise à votre service.", sources), ["Le brouillon parle de votre entreprise (« spécialisée dans », « notre expertise ») : vous ne l'aviez pas écrit."]);
    assert.deepEqual(aVerifier("Nos références et notre savoir-faire parlent pour nous.", sources), ["Le brouillon parle de votre entreprise (« nos références », « notre savoir-faire ») : vous ne l'aviez pas écrit."]);
    // Ce que la personne a écrit d'elle-même ne se signale pas — au féminin comme au pluriel.
    assert.deepEqual(aVerifier("Notre entreprise est spécialisée en menuiserie bois.", { faits: FAITS, precision: "Nous sommes spécialisés en menuiserie bois" }), []);
    assert.deepEqual(aVerifier("Forts de notre expérience, nous proposons…", { faits: FAITS, precision: "Dire que nous avons vingt ans d'expérience" }), []);
    // « La référence de l'acheteur », « votre expertise » ne sont pas une qualité que l'entreprise se prête.
    assert.deepEqual(aVerifier("Sous la référence 2026-TRVX-014, nous sollicitons votre expertise.", sources), []);
  });

  test("⚠️  un lot choisi à la place de l'entreprise — sauf si le brouillon les cite tous", () => {
    const sansLot = { faits: FAITS, precision: "Nous prenons notre partie, vous le reste", lots: 2 };
    assert.deepEqual(aVerifier("Nous nous intéressons à ce marché, notamment pour le Lot 1.", sansLot), ["Le brouillon cite le lot 1 : vous n'aviez pas dit lequel vous intéresse."]);
    // Les deux lots d'un marché à deux lots : ce n'est pas un choix.
    assert.deepEqual(aVerifier("Un prix pour le Lot 1 (menuiseries) et le Lot 2 (mur rideau).", sansLot), []);
    // Le lot que la personne a nommé elle-même ; un marché sans lots.
    assert.deepEqual(aVerifier("Notre question porte sur le lot n° 2.", { ...sansLot, precision: "Une question sur le lot 2" }), []);
    assert.deepEqual(aVerifier("Nous visons le lot 3.", { faits: FAITS, precision: "" }), ["Le brouillon cite le lot 3 : vous n'aviez pas dit lequel vous intéresse."]);
  });

  test("⚠️  la signature que le modèle ajoute malgré la consigne est retirée : le nom de l'entreprise n'apparaît qu'une fois", () => {
    assert.equal(sansSignature("Madame, Monsieur,\n\nBonjour.\n\nCordialement,\nAtelier d'Essai", "Atelier d'Essai"), "Madame, Monsieur,\n\nBonjour.\n\nCordialement,");
    assert.equal(sansSignature("Bonjour.\n\nCordialement,\n\nATELIER D’ESSAI\n\n", "Atelier d'Essai"), "Bonjour.\n\nCordialement,");
    assert.equal(sansSignature("Bonjour.\nCordialement,\nL'équipe Atelier d'Essai", "Atelier d'Essai"), "Bonjour.\nCordialement,");
    // Ce qui n'est pas le nom de l'entreprise reste ; un nom vide ne retire rien d'autre que les lignes vides.
    assert.equal(sansSignature("Bonjour.\nCordialement,\nUn autre nom", "Atelier d'Essai"), "Bonjour.\nCordialement,\nUn autre nom");
    assert.equal(sansSignature("Bonjour.\nCordialement,\n", ""), "Bonjour.\nCordialement,");
    assert.equal(sansSignature("Atelier d'Essai", "Atelier d'Essai"), "Atelier d'Essai", "jamais un corps vide");
    assert.equal(signer("Bonjour.\n\nCordialement,\nAtelier d'Essai", "Camille Banc", "Atelier d'Essai"), "Bonjour.\n\nCordialement,\n\nCamille Banc\nAtelier d'Essai");
  });

  test("le numéro donné est celui de l'AVIS : « marché n° 26-90004 » est remis d'aplomb", () => {
    assert.equal(numeroDAvis("Demande de clarification sur le marché n° 26-90004 – Services", "26-90004"), "Demande de clarification sur l'avis n° 26-90004 – Services");
    assert.equal(numeroDAvis("Marché n°26-90004 : question", "26-90004"), "Avis n° 26-90004 : question");
    assert.equal(numeroDAvis("pour le marché BOAMP n° 26-90004.", "26-90004"), "pour l'avis n° 26-90004.");
    // L'article suit : « du avis » ou « au avis » ne s'écrivent pas.
    assert.equal(numeroDAvis("Le marché n° 26-90004, le lot 2 du marché n° 26-90004, au marché n° 26-90004, ce marché n° 26-90004", "26-90004"), "L'avis n° 26-90004, le lot 2 de l'avis n° 26-90004, à l'avis n° 26-90004, cet avis n° 26-90004");
    // Un autre numéro, ou « marché » sans numéro, ne bouge pas.
    assert.equal(numeroDAvis("le marché n° 2026-TRVX-014 et le marché de Bourg", "26-90004"), "le marché n° 2026-TRVX-014 et le marché de Bourg");
  });
});

describe("rédiger, contre un faux fournisseur de modèles", () => {
  const demander = (suite: Partial<Parameters<typeof redigerCourrier>[0]> = {}) =>
    redigerCourrier({ genre: "question", annonce, dossier, precision: "Le lot 2 comprend-il la dépose ? Répondre à achats@menuiserie.example ou au 02 61 91 00 77.", entreprise: "Menuiserie des Deux Marées", personne: "Dominique Lasserre", tenantId: "banc", userId: "banc", ...suite });

  test("⚠️  ce qui part : la consigne, les faits, la précision — sans la personne, sans le contact de l'acheteur, adresses masquées", async () => {
    repondre = () => completion({ objet: "Avis n° 26-90004 — question sur le lot 2", corps: "Madame, Monsieur,\n\nLe lot 2 comprend-il la dépose des menuiseries existantes ? Merci de répondre à __PII_EMAIL_1__.\n\nCordialement," });
    const brouillon = await demander();
    assert.equal(envoyes.length, 1, "un brouillon, un appel");
    const [consigne, message] = envoyes[0].messages;
    assert.deepEqual([consigne.role, consigne.content], ["system", CONSIGNE]);
    assert.ok(message.content.includes(FAITS) && message.content.includes("--- L'entreprise qui écrit ---\nMenuiserie des Deux Marées"));
    for (const interdit of ["Dominique", "Lasserre", "Camille", "marches@bourg-temoin.example", "02 61 91 00 14", "achats@menuiserie.example", "02 61 91 00 77"]) assert.ok(!message.content.includes(interdit), `« ${interdit} » ne doit pas partir`);
    assert.match(message.content, /Répondre à __PII_EMAIL_\d+__ ou au __PII_PHONE_\d+__\.$/);
    assert.deepEqual([envoyes[0].response_format, envoyes[0].temperature], [{ type: "json_object" }, 0.2]);

    // Ce qui revient : l'adresse démasquée, et NOTRE signature sous la formule du modèle.
    assert.equal(brouillon.objet, "Avis n° 26-90004 — question sur le lot 2");
    assert.equal(brouillon.corps, "Madame, Monsieur,\n\nLe lot 2 comprend-il la dépose des menuiseries existantes ? Merci de répondre à achats@menuiserie.example.\n\nCordialement,\n\nDominique Lasserre\nMenuiserie des Deux Marées");
    assert.deepEqual(brouillon.aVerifier, []);
  });

  test("ce qu'il invente est signalé ; sans objet, le nôtre", async () => {
    repondre = () => completion({ corps: "Madame, Monsieur,\n\nNous souhaitons une réponse avant le 12 novembre, conformément à l'article R. 2132-6.\n\nCordialement,\n[Votre nom]" });
    const brouillon = await demander({ precision: "Le lot 2 comprend-il la dépose ?" });
    assert.equal(brouillon.objet, "Avis n° 26-90004 — question sur la consultation");
    assert.deepEqual(brouillon.aVerifier, ["Une date qui n'est ni dans l'avis ni dans votre texte : 12 novembre.", "Un article de loi est cité : vérifiez-le avant d'envoyer.", "Des passages restent à compléter : [Votre nom]."]);
    // Il signe du nom de l'entreprise et appelle « marché » le numéro de l'avis : remis d'aplomb, sans le signaler.
    repondre = () => completion({ objet: "Question sur le marché n° 26-90004", corps: "Madame, Monsieur,\n\nLe lot 2 du marché n° 26-90004 comprend-il la dépose ?\n\nCordialement,\nMenuiserie des Deux Marées" });
    const signe = await demander({ precision: "Le lot 2 comprend-il la dépose ?" });
    assert.deepEqual([signe.objet, signe.corps, signe.aVerifier], ["Question sur l'avis n° 26-90004", "Madame, Monsieur,\n\nLe lot 2 de l'avis n° 26-90004 comprend-il la dépose ?\n\nCordialement,\n\nDominique Lasserre\nMenuiserie des Deux Marées", []]);
    // Notre signature n'est pas confrontée aux sources : un nom de rue ou un numéro dans le nom de l'entreprise ne se signale pas.
    repondre = () => completion({ objet: "x", corps: "Madame, Monsieur,\n\nLe lot 2 comprend-il la dépose des menuiseries existantes ?\n\nCordialement," });
    assert.deepEqual((await demander({ precision: "Le lot 2 comprend-il la dépose ?", entreprise: "Atelier 61000 SARL" })).aVerifier, []);
  });

  test("une réponse illisible, un fournisseur en panne : pas de brouillon, et cela se dit", async () => {
    for (const illisible of ["Voici votre e-mail :", { objet: "x" }, { objet: "x", corps: "Madame," }]) {
      repondre = () => completion(illisible);
      await assert.rejects(() => demander(), (e: unknown) => e instanceof CourrierImpossible && e.transitoire, JSON.stringify(illisible));
    }
    repondre = () => json({ message: "saturé" }, 503);
    await assert.rejects(() => demander(), (e: unknown) => e instanceof CourrierImpossible && e.transitoire);
  });
});

describe("la route et l'écran, lus dans le code", () => {
  const route = source("src/app/api/crm/marches/courrier/route.ts");

  test("⚠️  débité AVANT l'appel, remboursé à chaque sortie sans brouillon ; refusé avant le débit quand il n'y a rien à rédiger", () => {
    const [garde, bride, valide, requise, debit, avis, redige] = ["await gardeDesMarches(", 'enforceRateLimit("ai"', "identifiantValide(corps.annonce)", "precision_requise", "debitCredits(", "annonceEntiere(", "redigerCourrier("].map((m) => route.indexOf(m));
    assert.ok(garde > 0 && bride > garde && valide > bride && requise > valide && debit > requise && avis > debit && redige > avis);
    // Avis introuvable, et le « catch » qui couvre le BOAMP, le modèle et l'imprévu.
    assert.equal(route.match(/await rembourser\(\)/g)?.length, 2);
    assert.match(route, /amount: CREDITS_COURRIER/);
    // Sans la question à poser, rien à rédiger : trois caractères au moins, pour les genres qui l'exigent.
    assert.match(route, /if \(genre\.precision\.requise && precision\.length < 3\) return NextResponse\.json\(\{ error: "precision_requise"/);
  });

  test("⚠️  les faits viennent de l'avis relu par le serveur ; le nom de la personne ne sert qu'à signer", () => {
    assert.match(route, /redigerCourrier\(\{ genre: genre\.cle, annonce: entiere\.annonce, dossier: lireDossier\(entiere\.corps\), precision, entreprise: tenantName, personne: fullName, tenantId, userId \}\)/);
    const code = source("src/lib/marches/courrier.ts");
    // Dans le module, `personne` n'apparaît que dans la signature — jamais dans ce qui part.
    assert.equal(code.match(/params\.personne/g)?.length, 1);
    assert.match(code, /corps: signer\(corps, params\.personne, params\.entreprise\)/);
    assert.ok(!/contact/.test(code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "le contact de l'acheteur n'entre pas dans ce module");
  });

  test("⚠️  rien ne part tout seul : la route rend un brouillon, l'écran un LIEN vers la messagerie", () => {
    assert.ok(!/sendMail|envoyer|nodemailer|communication\.email|from "@\/lib\/db|from "@\/lib\/mail/.test(route));
    const ecran = source("src/components/crm/marches/courrier-du-marche.tsx");
    assert.match(ecran, /const adresse = messagerie \? adresseDuComposeur\(brouillon, versLAcheteur\) : adresseMailto\(brouillon, versLAcheteur\);/);
    assert.match(ecran, /<a\s+href=\{adresse\}/);
    // Un seul appel réseau dans l'écran : la demande de brouillon.
    assert.ok(!/fetch\(/.test(ecran) && ecran.match(/demanderCourrier\(/g)?.length === 1);
    // À une autre entreprise, pas d'adresse devinée : c'est la personne qui l'indique.
    assert.match(ecran, /const versLAcheteur = genre\.destinataire === "acheteur" \? destinataire : "";/);
  });

  test("un brouillon payé n'est pas perdu en refermant le volet ; le prix affiché est celui que la route facture", () => {
    const dossierVue = source("src/components/crm/marches/dossier-du-marche.tsx");
    // Dans `basculer` même — le tableau de bord a depuis un second chemin vers ce volet (`amener`), qui le marque aussi.
    assert.match(dossierVue, /if \(cle === "ecrire"\) setEcrireVu\(true\);\n\s+setOuvert\(\(o\) => \(o === cle \? null : cle\)\);/);
    assert.match(dossierVue, /garde=\{ecrireVu\}/);
    assert.match(dossierVue, /destinataire=\{adresseAcceptable\(contact\?\.courriel \?\? ""\)\}/);
    assert.match(source("src/components/crm/marches/courrier-du-marche.tsx"), /const COUT = `\$\{CREDITS_COURRIER\} crédit/);
  });
});
