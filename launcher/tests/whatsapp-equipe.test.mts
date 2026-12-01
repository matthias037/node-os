import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";

import { PAS_ENCORE, type EvenementId } from "@/config/connecteurs";
import { CONNECTEURS } from "@/config/confiance";
import { SERVICES_CONNECTES, SOUS_TRAITANTS } from "@/config/legal";
import { verifierAdresse } from "@/lib/connecteurs/adresse";
import { annonceWhatsApp, decrire, essaiWhatsApp, ficheDExemple, type ContexteMessage, type Fait } from "@/lib/connecteurs/messages";
import { prochainEssai } from "@/lib/connecteurs/verdict";
import { envoiSuspendu, etatDesCanaux } from "@/lib/connecteurs/vue-densemble";
import {
  declarerModele,
  envoyerModele,
  envoyerTexte,
  GraphInjoignable,
  lireNumero,
  listerModeles,
  VERSION,
  type Transport,
} from "@/lib/connecteurs/whatsapp/api";
import {
  ALPHABET,
  DUREE_INVITATION_S,
  afficherCode,
  codesDans,
  estUnArret,
  normaliserCode,
  texteDInvitation,
  tirerCode,
} from "@/lib/connecteurs/whatsapp/codes";
import { adresseDe, apercuDe, clesDe, destinataireDe, lireDestinataire, type Destinataire } from "@/lib/connecteurs/whatsapp/identite";
import { EMPLACEMENTS, MODELE, REPONSES, composantsDuModele, definitionDuModele } from "@/lib/connecteurs/whatsapp/modele";
import { defiDeBranchement, lireNotification, signatureValable } from "@/lib/connecteurs/whatsapp/notification";
import { MOTIF_ARRET, traiterEtat, traiterMessage, type Frein, type MoyensDeReception } from "@/lib/connecteurs/whatsapp/reception";
import {
  MODELE_PAR_DEFAUT,
  PLAFOND_PAR_DEFAUT,
  etatDesReglages,
  nomDuModele,
  plafondMensuel,
  reglagesWhatsApp,
  whatsappEnEssai,
  whatsappOuvertA,
} from "@/lib/connecteurs/whatsapp/reglages";
import { empreinteDuCode, empreintesDuDestinataire } from "@/lib/connecteurs/whatsapp/sceau";
import { declarer, diagnostic, numeroExpediteur, oublierLeNumero, repondre } from "@/lib/connecteurs/whatsapp/service";
import { jugerEnvoi, jugerErreur, jugerInjoignable, jugerLimite, type VerdictWhatsApp } from "@/lib/connecteurs/whatsapp/verdict";

import { META, REGLAGES_META, fauxMeta, messageTexte, notificationDeMeta, signer } from "./donnees/faux-meta";

const RACINE_DU_LANCEUR = path.resolve(import.meta.dirname, "..");
const DEPOT = path.resolve(RACINE_DU_LANCEUR, "..");
const source = (relatif: string) => readFileSync(path.join(RACINE_DU_LANCEUR, "src", relatif), "utf8");
const lire = (relatif: string) => readFileSync(path.join(DEPOT, relatif), "utf8");
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

const ESPACE = "11111111-1111-4111-8111-111111111111";
const AUTRE = "22222222-2222-4222-8222-222222222222";
const REGLAGES = reglagesWhatsApp(REGLAGES_META)!;
const CONTEXTE: ContexteMessage = { espace: "Dupont SARL", lienDe: (chemin) => `https://dupont.node-os.fr${chemin}` };
const fait = (evenement: EvenementId, sur: Record<string, unknown> = {}): Fait => decrire(evenement, { ...ficheDExemple(evenement), ...sur }, CONTEXTE);

/** Un faux Meta dont le modèle de notification est déclaré et approuvé. */
async function metaPret() {
  const meta = fauxMeta();
  const r = await declarerModele(REGLAGES, MODELE_PAR_DEFAUT, meta.transport);
  assert.equal(r.statut, 200, r.corps);
  meta.relire(MODELE_PAR_DEFAUT, "APPROVED");
  meta.appels.length = 0;
  return meta;
}

// ═════════════════════════════════════════════════════════════════════════════
describe("les réglages : cinq, ou rien — et fermé par défaut", () => {
  test("les cinq réglages présents ouvrent la fonction ; un seul qui manque la ferme", () => {
    assert.deepEqual(reglagesWhatsApp(REGLAGES_META), {
      numeroId: META.numeroId,
      compteId: META.compteId,
      jeton: META.jeton,
      secret: META.secret,
      verification: META.verification,
    });
    for (const nom of Object.keys(REGLAGES_META)) {
      const sans = { ...REGLAGES_META, [nom]: "" };
      assert.equal(reglagesWhatsApp(sans), null, `${nom} absent`);
      assert.deepEqual(etatDesReglages(sans).manquants, [nom]);
      assert.equal(whatsappOuvertA(ESPACE, { ...sans, WHATSAPP_ESPACES: "*" }), false, `${nom} absent : fermé même sous l'étoile`);
    }
    assert.equal(reglagesWhatsApp({}), null);
    assert.equal(etatDesReglages({}).manquants.length, 5);
  });

  test("⚠️  les deux identifiants sont des chiffres : ils sont écrits dans l'adresse appelée chez Meta", () => {
    for (const mauvais of ["+33756000000", "1234/messages", "106540352242922?x=1", "abc", "12 34 56 78 90", "../102290129340398"]) {
      for (const nom of ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_BUSINESS_ACCOUNT_ID"] as const) {
        const e = etatDesReglages({ ...REGLAGES_META, [nom]: mauvais });
        assert.equal(e.reglages, null, `${nom} = ${mauvais}`);
        assert.deepEqual(e.malformes, [nom]);
      }
    }
    // Un jeton avec une espace, un secret avec un signe, un mot trop court : refusés aussi.
    assert.deepEqual(etatDesReglages({ ...REGLAGES_META, WHATSAPP_ACCESS_TOKEN: "EAAJ jeton coupé par un retour à la ligne" }).malformes, ["WHATSAPP_ACCESS_TOKEN"]);
    assert.deepEqual(etatDesReglages({ ...REGLAGES_META, WHATSAPP_APP_SECRET: "secret/avec/barres" }).malformes, ["WHATSAPP_APP_SECRET"]);
    assert.deepEqual(etatDesReglages({ ...REGLAGES_META, WHATSAPP_VERIFY_TOKEN: "court" }).malformes, ["WHATSAPP_VERIFY_TOKEN"]);
  });

  test("le diagnostic nomme les réglages, et ne rend jamais une valeur", () => {
    const e = etatDesReglages({ ...REGLAGES_META, WHATSAPP_ACCESS_TOKEN: "trop court", WHATSAPP_APP_SECRET: "" });
    const dit = JSON.stringify({ manquants: e.manquants, malformes: e.malformes });
    assert.equal(dit, '{"manquants":["WHATSAPP_APP_SECRET"],"malformes":["WHATSAPP_ACCESS_TOKEN"]}');
    assert.equal(dit.includes("trop court"), false);
  });

  test("⚠️  fermé par défaut : vide = personne, des identifiants = elles, l'étoile = tous", () => {
    assert.equal(whatsappOuvertA(ESPACE, REGLAGES_META), false, "rien de réglé : fermé");
    assert.equal(whatsappOuvertA(ESPACE, { ...REGLAGES_META, WHATSAPP_ESPACES: "" }), false);
    assert.equal(whatsappOuvertA(ESPACE, { ...REGLAGES_META, WHATSAPP_ESPACES: ESPACE }), true);
    assert.equal(whatsappOuvertA(AUTRE, { ...REGLAGES_META, WHATSAPP_ESPACES: ESPACE }), false);
    assert.equal(whatsappOuvertA(AUTRE, { ...REGLAGES_META, WHATSAPP_ESPACES: `${ESPACE}, ${AUTRE}` }), true);
    assert.equal(whatsappOuvertA(AUTRE, { ...REGLAGES_META, WHATSAPP_ESPACES: "*" }), true);
    // « À l'essai » : nommé, et non simplement couvert par l'étoile.
    assert.equal(whatsappEnEssai(ESPACE, { WHATSAPP_ESPACES: ESPACE }), true);
    assert.equal(whatsappEnEssai(ESPACE, { WHATSAPP_ESPACES: "*" }), false);
    // Aucun autre réglage d'ouverture ne l'ouvre.
    assert.equal(whatsappOuvertA(ESPACE, { ...REGLAGES_META, DROPBOX_ESPACES: "*", MICROSOFT365_ESPACES: "*", GOOGLE_AGENDA_ESPACES: "*" }), false);
  });

  test("⚠️  le plafond : 300 par défaut, et un réglage illisible ne veut jamais dire « sans limite »", () => {
    assert.equal(PLAFOND_PAR_DEFAUT, 300);
    assert.equal(plafondMensuel({}), 300);
    assert.equal(plafondMensuel({ WHATSAPP_PLAFOND_MENSUEL: "50" }), 50);
    assert.equal(plafondMensuel({ WHATSAPP_PLAFOND_MENSUEL: " 1200 " }), 1200);
    // Zéro est une valeur : plus rien ne part.
    assert.equal(plafondMensuel({ WHATSAPP_PLAFOND_MENSUEL: "0" }), 0);
    for (const illisible of ["illimité", "-1", "1e9", "300 messages", "9999999", "1.5", "Infinity", "*"]) {
      assert.equal(plafondMensuel({ WHATSAPP_PLAFOND_MENSUEL: illisible }), 300, illisible);
    }
  });

  test("le nom du modèle : celui du code, sauf réglage bien formé", () => {
    assert.equal(nomDuModele({}), "nodeos_evenement");
    assert.equal(nomDuModele({ WHATSAPP_MODELE: "nodeos_evenement_2" }), "nodeos_evenement_2");
    for (const mauvais of ["Nodeos Evenement", "modele/../autre", "", "é"]) assert.equal(nomDuModele({ WHATSAPP_MODELE: mauvais }), MODELE_PAR_DEFAUT);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("le destinataire : ce que WhatsApp nous donne, et rien de saisi", () => {
  test("un numéro en chiffres, avec ou sans « + » ; l'identifiant WhatsApp à défaut, ou en plus", () => {
    assert.deepEqual(lireDestinataire({ tel: "33612345678" }), { tel: "33612345678" });
    assert.deepEqual(lireDestinataire({ tel: "+33612345678" }), { tel: "33612345678" });
    assert.deepEqual(lireDestinataire({ id: "FR.1234567890" }), { id: "FR.1234567890" });
    assert.deepEqual(lireDestinataire({ tel: "33612345678", id: "FR.1234567890" }), { tel: "33612345678", id: "FR.1234567890" });
    // Un numéro illisible n'empêche pas de garder l'identifiant.
    assert.deepEqual(lireDestinataire({ tel: "06 12 34 56 78", id: "FR.1234567890" }), { id: "FR.1234567890" });
  });

  test("rien d'utilisable : ni chiffres, ni identifiant — jamais un objet vide", () => {
    for (const brut of [{}, { tel: "" }, { tel: 33612345678 }, { tel: "0612" }, { tel: "1234567890123456" }, { tel: "33 6 12 34 56 78" }, { id: "a" }, { id: "x y" }, { id: null }, { tel: "33612345678; DROP" }]) {
      assert.equal(lireDestinataire(brut as never), null, JSON.stringify(brut));
    }
  });

  test("ce qui est rangé se relit — et une valeur qui n'est pas la nôtre ne donne personne", () => {
    for (const d of [{ tel: "33612345678" }, { id: "FR.1234567890" }, { tel: "33612345678", id: "FR.1234567890" }] as Destinataire[]) {
      assert.deepEqual(destinataireDe(adresseDe(d)), d);
    }
    for (const autre of ["", "{}", "[]", "null", '"33612345678"', "https://hooks.slack.com/services/T/B/x", '{"tel":"abc"}', "{"]) {
      assert.equal(destinataireDe(autre), null, autre);
    }
    // Le canal coupé d'office porte une adresse VIDE : il n'a plus personne à qui écrire.
    assert.equal(adresseDe({}), "{}");
    assert.equal(destinataireDe(adresseDe({})), null);
  });

  test("l'aperçu montre quatre chiffres, pas un numéro qu'on peut appeler", () => {
    assert.equal(apercuDe({ tel: "33612345678" }), "numéro en …5678");
    assert.equal(apercuDe({ id: "FR.1234567890" }), "numéro masqué");
    assert.equal(/3361234/.test(apercuDe({ tel: "33612345678", id: "FR.1" + "0".repeat(8) })), false);
  });

  test("les empreintes : une par identifiant, scellées par une clé hors de la base", () => {
    const d: Destinataire = { tel: "33612345678", id: "FR.1234567890" };
    assert.deepEqual(clesDe(d), ["tel:33612345678", "id:FR.1234567890"]);
    const [tel, id] = empreintesDuDestinataire(d);
    assert.match(tel, /^[0-9a-f]{64}$/);
    assert.notEqual(tel, id);
    assert.deepEqual(empreintesDuDestinataire({ tel: "33612345678" }), [tel], "la même personne, la même empreinte");
    assert.notEqual(empreintesDuDestinataire({ tel: "33612345679" })[0], tel);
    // ⚠️  Ce n'est PAS un simple SHA-256 du numéro : celui-là se retrouve en essayant tous les numéros.
    for (const nu of ["33612345678", "tel:33612345678", "+33612345678", "whatsapp-destinataire:tel:33612345678"]) {
      assert.notEqual(tel, createHash("sha256").update(nu).digest("hex"), nu);
    }
    // Un identifiant fait de chiffres n'est pas pris pour un numéro.
    assert.notEqual(empreintesDuDestinataire({ id: "33612345678" })[0], tel);
    // L'empreinte d'un code ne peut pas être prise pour celle d'un numéro — même si le « code » est écrit comme la clé d'un numéro.
    assert.notEqual(empreinteDuCode("33612345678"), tel);
    assert.notEqual(empreinteDuCode("tel:33612345678"), tel);
  });

  test("⚠️  sans la clé, une empreinte ne se recalcule pas — et sans clé du tout, rien n'est scellé", () => {
    const avant = empreintesDuDestinataire({ tel: "33612345678" })[0];
    const codeAvant = empreinteDuCode("K7M29QXR");
    process.env.LAUNCHER_ENCRYPTION_KEY = "ffffffffffffffffffffffffffffffff";
    try {
      assert.notEqual(empreintesDuDestinataire({ tel: "33612345678" })[0], avant);
      assert.notEqual(empreinteDuCode("K7M29QXR"), codeAvant);
      process.env.LAUNCHER_ENCRYPTION_KEY = "trop-courte";
      assert.throws(() => empreinteDuCode("K7M29QXR"), /32 octets/);
      assert.throws(() => empreintesDuDestinataire({ tel: "33612345678" }), /32 octets/);
    } finally {
      process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("le code d'une invitation", () => {
  test("huit signes sans ambiguïté, tirés au hasard — mille milliards de possibles", () => {
    assert.equal(ALPHABET.length, 32);
    assert.equal(/[IO01]/.test(ALPHABET), false, "ni I ni O, ni 0 ni 1");
    assert.equal(new Set(ALPHABET).size, 32);
    const tirages: number[] = [];
    const code = tirerCode((borne) => {
      tirages.push(borne);
      return tirages.length % borne;
    });
    assert.equal(code.length, 8);
    assert.deepEqual(tirages, Array(8).fill(32), "chaque signe est tiré parmi les trente-deux");
    assert.equal(code, [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ALPHABET[i]).join(""));
    // Le vrai hasard : cent codes, cent codes différents, tous bien formés.
    const cent = new Set(Array.from({ length: 100 }, () => tirerCode()));
    assert.equal(cent.size, 100);
    for (const c of cent) assert.match(c, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.equal(afficherCode("K7M29QXR"), "K7M2-9QXR");
    assert.equal(DUREE_INVITATION_S, 900);
  });

  test("ce qui est saisi se normalise : minuscules, espaces, tirets de téléphone", () => {
    for (const saisi of ["K7M2-9QXR", "k7m2-9qxr", "K7M29QXR", " k7m2 9qxr ", "K7M2\u20139QXR", "K7M2—9QXR", "K7M2\u20119QXR"]) {
      assert.equal(normaliserCode(saisi), "K7M29QXR", JSON.stringify(saisi));
    }
    for (const autre of ["", "K7M2-9QX", "K7M2-9QXRA", "K7M2-9QX1", "K7M2-9QX0", "KIM2-9QXR", "KOM2-9QXR", "K7M2_9QXR", "K7M2.9QXR"]) {
      assert.equal(normaliserCode(autre), null, autre);
    }
  });

  test("le code se lit dans une phrase — avec son tiret — ou seul", () => {
    assert.deepEqual(codesDans(texteDInvitation("Dupont SARL", "K7M29QXR")), ["K7M29QXR"]);
    assert.deepEqual(codesDans("Bonjour ! voici mon code : k7m2-9qxr, merci"), ["K7M29QXR"]);
    assert.deepEqual(codesDans("K7M29QXR"), ["K7M29QXR"], "recopié à la main, sans tiret");
    assert.deepEqual(codesDans("  k7m2 9qxr  "), ["K7M29QXR"]);
    // ⚠️  Sans tiret, un mot de huit lettres n'est PAS un code au milieu d'une phrase.
    assert.deepEqual(codesDans("Bonjour, vos MESSAGES sont arrivés"), []);
    assert.deepEqual(codesDans("abonnement"), []);
    assert.deepEqual(codesDans("Bonjour"), []);
    // Collé à d'autres signes, ce n'est plus un code.
    assert.deepEqual(codesDans("XK7M2-9QXR"), []);
    assert.deepEqual(codesDans("K7M2-9QXRZ"), []);
    assert.deepEqual(codesDans(""), []);
  });

  test("⚠️  trois candidats au plus, et le code vient AVANT le nom de l'entreprise", () => {
    assert.deepEqual(codesDans("AAAA-BBBB CCCC-DDDD EEEE-FFFF GGGG-HHHH"), ["AAAABBBB", "CCCCDDDD", "EEEEFFFF"]);
    // Un nom d'entreprise fait de faux codes ne repousse pas le vrai hors des candidats.
    const texte = texteDInvitation("AAAA-BBBB CCCC-DDDD EEEE-FFFF GGGG-HHHH", "K7M29QXR");
    assert.equal(codesDans(texte)[0], "K7M29QXR");
    assert.ok(texte.indexOf("K7M2-9QXR") < texte.indexOf("AAAA-BBBB"));
    // Le message nomme NØDE OS et l'entreprise : c'est une demande, pas un simple code.
    assert.equal(texteDInvitation("Dupont SARL", "K7M29QXR"), "Code K7M2-9QXR — je souhaite recevoir sur WhatsApp les notifications NØDE OS de Dupont SARL.");
    // Un nom à rallonge ou à retours à la ligne ne casse pas le message.
    assert.equal(texteDInvitation("Dupont\n\nSARL   " + "x".repeat(200), "K7M29QXR").length < 170, true);
    assert.equal(/\n/.test(texteDInvitation("Dupont\nSARL", "K7M29QXR")), false);
    assert.match(texteDInvitation("   ", "K7M29QXR"), /de mon entreprise\.$/);
  });

  test("« STOP » : un message court qui commence par un mot d'arrêt — pas une phrase", () => {
    for (const oui of ["STOP", "stop", "Stop.", " STOP ! ", "Stop merci", "ARRÊT", "arret", "Arrêter svp", "désabonner", "UNSUBSCRIBE", "stop stop stop"]) {
      assert.equal(estUnArret(oui), true, oui);
    }
    for (const non of ["", "ok", "Bonjour", "STOPPER", "non stop", "Stop ou encore, je ne sais pas trop quoi en penser", "Code K7M2-9QXR", "merci stop", "👍"]) {
      assert.equal(estUnArret(non), false, non);
    }
    // Le message d'inscription n'est jamais pris pour un arrêt.
    assert.equal(estUnArret(texteDInvitation("STOP SARL", "K7M29QXR")), false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("le modèle de message, et les règles de Meta qu'il respecte", () => {
  test("le corps : trois emplacements nommés, ni au début ni à la fin, sous 1 024 caractères", () => {
    const cites = [...MODELE.corps.matchAll(/\{\{([a-z_]+)\}\}/g)].map((m) => m[1]);
    assert.deepEqual(cites, ["espace", "resume", "lien"]);
    assert.deepEqual([...EMPLACEMENTS], cites);
    assert.equal(/^\s*\{\{/.test(MODELE.corps), false, "ne commence pas par un emplacement");
    assert.equal(/\}\}\s*$/.test(MODELE.corps), false, "ne finit pas par un emplacement");
    assert.equal(/\n{3,}/.test(MODELE.corps), false);
    // Rempli au plus large (60 + 500 + 300 : les bornes de `annonceWhatsApp`), le message tient encore.
    const plein = MODELE.corps.replace("{{espace}}", "x".repeat(60)).replace("{{resume}}", "x".repeat(500)).replace("{{lien}}", "x".repeat(300));
    assert.ok(plein.length <= 1024, `${plein.length} caractères`);
    assert.ok(MODELE.pied.length <= 60, `${MODELE.pied.length}`);
    assert.match(MODELE.pied, /STOP/);
    assert.equal(MODELE.categorie, "utility");
    assert.equal(MODELE.langue, "fr");
    // Une notification ne vend rien.
    assert.equal(/offre|promo|réduction|gratuit|profitez|découvrez/i.test(MODELE.corps + MODELE.pied), false);
  });

  test("la déclaration est celle que Meta attend — et le faux Meta l'accepte", async () => {
    const d = definitionDuModele("nodeos_evenement");
    assert.equal(d.name, "nodeos_evenement");
    assert.equal(d.category, "utility");
    assert.equal(d.parameter_format, "named");
    assert.deepEqual(d.components.map((c) => c.type), ["body", "footer"]);
    const corps = d.components[0] as { example: { body_text_named_params: Array<{ param_name: string; example: string }> } };
    assert.deepEqual(corps.example.body_text_named_params.map((e) => e.param_name), ["espace", "resume", "lien"]);
    for (const e of corps.example.body_text_named_params) assert.ok(e.example.length > 0, e.param_name);

    const meta = fauxMeta();
    const r = await declarerModele(REGLAGES, "nodeos_evenement", meta.transport);
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(JSON.parse(r.corps), { id: "901", status: "PENDING", category: "UTILITY" });
    assert.equal(meta.appels[0].url, `https://graph.facebook.com/${VERSION}/${META.compteId}/message_templates`);
    assert.deepEqual(meta.modeles.get("nodeos_evenement")?.emplacements, ["espace", "resume", "lien"]);
  });

  test("un message part avec ses trois valeurs, nommées", () => {
    const [corps] = composantsDuModele({ espace: "Dupont SARL", resume: "🎉 Affaire gagnée", lien: "https://x.node-os.fr/crm" });
    assert.equal(corps.type, "body");
    assert.deepEqual(corps.parameters, [
      { type: "text", parameter_name: "espace", text: "Dupont SARL" },
      { type: "text", parameter_name: "resume", text: "🎉 Affaire gagnée" },
      { type: "text", parameter_name: "lien", text: "https://x.node-os.fr/crm" },
    ]);
  });

  test("les réponses : l'accueil dit ce qui arrivera et comment arrêter ; un nom d'entreprise n'y pose ni lien ni mise en forme", () => {
    const accueil = REPONSES.accueil("Dupont SARL", ["piste_creee", "affaire_gagnee"]);
    assert.match(accueil, /^✅ C'est noté\. Vous recevrez ici les notifications NØDE OS de Dupont SARL : nouvelle piste, affaire gagnée\./);
    assert.match(accueil, /répondez STOP\.$/);
    const piege = REPONSES.accueil("*Banque* https://exemple.fr/payer\nvotre compte", ["piste_creee"]);
    assert.equal(/https?:\/\/|\*|\n[^\n]*votre compte|exemple\.fr/.test(piege.split("\n\n")[0]), false, piege);
    assert.match(REPONSES.arret, /vous ne recevrez plus de notifications NØDE OS/);
    assert.match(REPONSES.codeInconnu, /quinze minutes/);
    assert.match(REPONSES.autre, /personne n'y lit les messages/);
    assert.match(REPONSES.plein("Dupont SARL"), /^Dupont SARL a déjà autant de canaux/);
    // ⚠️  À qui dit STOP sans rien recevoir, on ne répond pas « répondez STOP ».
    assert.equal(/répondez STOP/i.test(REPONSES.rienAArreter), false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("ce qu'une notification annonce", () => {
  test("une fiche : dite en entier, avec SON lien", () => {
    const a = annonceWhatsApp("affaire_gagnee", [fait("affaire_gagnee", { name: "CRM-DEAL-2026-00012", organization: "Martin Bâtiment" })], CONTEXTE);
    assert.equal(a.espace, "Dupont SARL");
    assert.equal(a.resume, "🎉 Affaire gagnée — Martin Bâtiment · 12 400,00 €");
    assert.equal(a.lien, "https://dupont.node-os.fr/crm/affaires/CRM-DEAL-2026-00012");
    const f = annonceWhatsApp("facture_emise", [fait("facture_emise", { name: "ACC-SINV-2026-00012" })], CONTEXTE);
    assert.equal(f.resume, "🧾 Facture émise — Exemple SARL · 3 420,00 € TTC · échéance le 14/02/2026 · n° ACC-SINV-2026-00012");
  });

  test("plusieurs fiches : UN message, compté, les trois premières nommées, le lien de la liste", () => {
    const pistes = ["Ana", "Bob", "Cyd", "Dan", "Eve"].map((n, i) => fait("piste_creee", { name: `CRM-LEAD-${i}`, lead_name: n, organization: "" }));
    const deux = annonceWhatsApp("piste_creee", pistes.slice(0, 2), CONTEXTE);
    assert.equal(deux.resume, "🆕 2 nouvelles pistes — Ana, Bob");
    assert.equal(deux.lien, "https://dupont.node-os.fr/crm/pistes");
    const cinq = annonceWhatsApp("piste_creee", pistes, CONTEXTE);
    assert.equal(cinq.resume, "🆕 5 nouvelles pistes — Ana, Bob, Cyd et 2 autres");
    assert.equal(annonceWhatsApp("piste_creee", pistes.slice(0, 4), CONTEXTE).resume, "🆕 4 nouvelles pistes — Ana, Bob, Cyd et 1 autre");
  });

  test("⚠️  le seul lien du message est le nôtre : un nom de piste ne pose ni adresse, ni mise en forme, ni retour à la ligne", () => {
    const piege = fait("piste_creee", {
      lead_name: "*Votre compte* est _suspendu_ :\nvoir https://exemple.fr/payer ou www.exemple.fr\tou wa.me/33600000000 `code` ~x~",
      organization: "",
      source: "",
    });
    const { resume } = annonceWhatsApp("piste_creee", [piege], CONTEXTE);
    assert.equal(/[*_~`\n\r\t]/.test(resume), false, resume);
    assert.equal(/https?:\/\//i.test(resume), false, resume);
    // Plus aucun point ne sépare deux lettres : rien ne se lit comme un nom de domaine.
    assert.equal(/[\p{L}\p{N}]\.[\p{L}\p{N}]/u.test(resume), false, resume);
    assert.equal(/ {2,}/.test(resume), false, "aucune suite d'espaces");
    assert.match(resume, /exemple\u2024fr\/payer/, "le texte reste lisible");
    // Et le nom de l'entreprise passe par le même filtre.
    const espace = annonceWhatsApp("piste_creee", [piege], { ...CONTEXTE, espace: "Dupont\n*SARL* dupont.fr" }).espace;
    assert.equal(espace, "Dupont SARL dupont\u2024fr");
    // En groupe aussi.
    const groupe = annonceWhatsApp("piste_creee", [piege, piege], CONTEXTE).resume;
    assert.equal(/https?:\/\/|[*_~`\n]|[\p{L}\p{N}]\.[\p{L}\p{N}]/u.test(groupe), false, groupe);
  });

  test("tout est borné : le corps ne peut pas dépasser ce que Meta accepte", () => {
    const long = fait("piste_creee", { lead_name: "N".repeat(2000), organization: "O".repeat(2000), name: "L".repeat(400) });
    const a = annonceWhatsApp("piste_creee", [long], { ...CONTEXTE, espace: "E".repeat(500) });
    assert.equal(a.espace.length, 60);
    assert.equal(a.resume.length, 500);
    assert.ok(a.resume.endsWith("…"));
    // Un lien trop long pour le modèle : la liste, plutôt qu'un lien coupé (donc mort).
    assert.equal(a.lien, "https://dupont.node-os.fr/crm/pistes");
    assert.equal(annonceWhatsApp("piste_creee", [long], { ...CONTEXTE, espace: " \n " }).espace, "votre entreprise");
  });

  test("un nom fait seulement de signes ne laisse pas un tiret orphelin", () => {
    const vide = fait("piste_creee", { lead_name: "***", organization: "", source: "" });
    assert.equal(annonceWhatsApp("piste_creee", [vide], CONTEXTE).resume, "🆕 Nouvelle piste");
    assert.equal(annonceWhatsApp("piste_creee", [vide, vide], CONTEXTE).resume, "🆕 2 nouvelles pistes");
  });

  test("l'essai dit ce qui arrivera, et renvoie à l'écran des connecteurs", () => {
    const e = essaiWhatsApp(["piste_creee", "paiement_recu"], CONTEXTE);
    assert.equal(e.resume, "✅ ceci est un essai. Vous recevrez ici : nouvelle piste, paiement reçu.");
    assert.equal(e.lien, "https://dupont.node-os.fr/ia/connecteurs");
    assert.match(essaiWhatsApp([], CONTEXTE).resume, /Aucun événement n'est encore choisi/);
  });

  test("⚠️  chaque annonce passe le contrôle de Meta sur les valeurs — même la plus hostile", async () => {
    const meta = await metaPret();
    const hostile = fait("piste_creee", { lead_name: "A\n\n\tB        C\r\nhttp://x.fr", organization: "    ", source: "\t" });
    const annonces = [
      annonceWhatsApp("piste_creee", [hostile], CONTEXTE),
      annonceWhatsApp("piste_creee", [hostile, hostile, hostile, hostile], { ...CONTEXTE, espace: "A\tB\n\n\nC      D" }),
      essaiWhatsApp([], CONTEXTE),
      ...(["piste_creee", "affaire_creee", "affaire_gagnee", "commande_validee", "facture_emise", "paiement_recu"] as const).map((e) => annonceWhatsApp(e, [fait(e)], CONTEXTE)),
    ];
    for (const annonce of annonces) {
      const r = await envoyerModele(REGLAGES, { a: { tel: "33612345678" }, modele: MODELE_PAR_DEFAUT, annonce }, meta.transport);
      assert.equal(r.statut, 200, `${JSON.stringify(annonce)} → ${r.corps}`);
    }
    assert.equal(meta.notifications().length, annonces.length);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("les appels à Meta", () => {
  test("une seule adresse, écrite dans le code ; le jeton dans un en-tête, jamais dans l'adresse", async () => {
    const meta = await metaPret();
    const annonce = { espace: "Dupont SARL", resume: "🎉 Affaire gagnée", lien: "https://dupont.node-os.fr/crm/affaires/X" };
    await envoyerModele(REGLAGES, { a: { tel: "33612345678" }, modele: MODELE_PAR_DEFAUT, annonce }, meta.transport);
    await envoyerTexte(REGLAGES, { a: { tel: "33612345678" }, texte: "Bonjour" }, meta.transport);
    await lireNumero(REGLAGES, [], meta.transport);
    await listerModeles(REGLAGES, meta.transport);
    assert.deepEqual(
      meta.appels.map((a) => `${a.methode} ${a.url}`),
      [
        `POST https://graph.facebook.com/${VERSION}/${META.numeroId}/messages`,
        `POST https://graph.facebook.com/${VERSION}/${META.numeroId}/messages`,
        `GET https://graph.facebook.com/${VERSION}/${META.numeroId}`,
        `GET https://graph.facebook.com/${VERSION}/${META.compteId}/message_templates?fields=name,status,category,language&limit=100`,
      ],
    );
    for (const a of meta.appels) {
      assert.equal(a.enTetes.Authorization, `Bearer ${META.jeton}`);
      assert.equal(a.url.includes(META.jeton), false, "le jeton n'est jamais dans l'adresse");
      assert.equal(a.redirection, "manual", "une redirection n'est pas suivie");
    }
    assert.match(VERSION, /^v\d+\.\d+$/);
  });

  test("⚠️  le numéro part avec son « + » ; sans numéro, c'est l'identifiant WhatsApp — jamais les deux", async () => {
    const meta = await metaPret();
    const annonce = { espace: "E", resume: "R", lien: "https://x.node-os.fr" };
    await envoyerModele(REGLAGES, { a: { tel: "33612345678", id: "FR.1234567890" }, modele: MODELE_PAR_DEFAUT, annonce }, meta.transport);
    await envoyerModele(REGLAGES, { a: { id: "FR.1234567890" }, modele: MODELE_PAR_DEFAUT, annonce }, meta.transport);
    const [avecTel, sansTel] = meta.appels.map((a) => a.corps as Record<string, unknown>);
    assert.equal(avecTel.to, "+33612345678");
    assert.equal("recipient" in avecTel, false);
    assert.equal(sansTel.recipient, "FR.1234567890");
    assert.equal("to" in sansTel, false);
    assert.equal(avecTel.messaging_product, "whatsapp");
    assert.deepEqual((avecTel.template as { language: unknown }).language, { code: "fr" });
    assert.deepEqual(meta.partis.map((p) => [p.tel, p.identifiant]), [["33612345678", null], [null, "FR.1234567890"]]);
  });

  test("une réponse libre : du texte, sans aperçu de page", async () => {
    const meta = fauxMeta();
    const r = await envoyerTexte(REGLAGES, { a: { tel: "33612345678" }, texte: "x".repeat(5000) }, meta.transport);
    assert.equal(r.statut, 200);
    assert.equal(meta.partis[0].apercu, false);
    assert.equal(meta.partis[0].texte?.length, 4000, "borné avant de partir");
  });

  test("Meta injoignable, ou trop lent : une erreur qui dit laquelle — pas un statut inventé", async () => {
    const meta = await metaPret();
    const annonce = { espace: "E", resume: "R", lien: "https://x.node-os.fr" };
    meta.refusera("panne", "delai");
    await assert.rejects(envoyerModele(REGLAGES, { a: { tel: "33612345678" }, modele: MODELE_PAR_DEFAUT, annonce }, meta.transport), (e: unknown) => e instanceof GraphInjoignable && e.motif === "injoignable");
    await assert.rejects(envoyerModele(REGLAGES, { a: { tel: "33612345678" }, modele: MODELE_PAR_DEFAUT, annonce }, meta.transport), (e: unknown) => e instanceof GraphInjoignable && e.motif === "delai");
    // Ni le jeton ni l'adresse ne sont dans le message de l'erreur.
    const erreur = new GraphInjoignable("delai");
    assert.equal(erreur.message.includes(META.jeton), false);
  });

  test("le numéro expéditeur est LU chez Meta, puis gardé une heure", async () => {
    const meta = fauxMeta();
    const avant = { ...process.env };
    Object.assign(process.env, REGLAGES_META);
    oublierLeNumero();
    try {
      assert.equal(await numeroExpediteur({ transport: meta.transport, maintenant: 1_000 }), "33756000000");
      assert.equal(await numeroExpediteur({ transport: meta.transport, maintenant: 1_000 + 3_599_000 }), "33756000000");
      assert.equal(meta.appels.length, 1, "relu une seule fois dans l'heure");
      assert.equal(meta.appels[0].url, `https://graph.facebook.com/${VERSION}/${META.numeroId}`, "sans champ demandé : ceux d'origine");
      await numeroExpediteur({ transport: meta.transport, maintenant: 1_000 + 3_600_001 });
      assert.equal(meta.appels.length, 2);
      // Meta ne répond pas : pas de numéro — et donc pas d'invitation vers nulle part.
      oublierLeNumero();
      const muet: Transport = async () => ({ status: 500, headers: { get: () => null }, text: async () => "" });
      assert.equal(await numeroExpediteur({ transport: muet }), null);
      const illisible: Transport = async () => ({ status: 200, headers: { get: () => null }, text: async () => '{"display_phone_number":"n/a"}' });
      assert.equal(await numeroExpediteur({ transport: illisible }), null);
      const tombe: Transport = async () => {
        throw new TypeError("fetch failed");
      };
      assert.equal(await numeroExpediteur({ transport: tombe }), null);
      // Et un échec n'est pas gardé en mémoire : le prochain appel redemande.
      assert.equal(await numeroExpediteur({ transport: meta.transport }), "33756000000");
    } finally {
      for (const nom of Object.keys(REGLAGES_META)) delete process.env[nom];
      Object.assign(process.env, avant);
      oublierLeNumero();
    }
    // Sans réglages : rien n'est demandé à personne.
    assert.equal(await numeroExpediteur({ transport: meta.transport }), null);
  });

  test("répondre à quelqu'un : un texte libre — et sans réglages, rien n'est tenté", async () => {
    const meta = fauxMeta();
    const avant = { ...process.env };
    try {
      for (const nom of Object.keys(REGLAGES_META)) delete process.env[nom];
      const ferme = await repondre({ tel: "33612345678" }, "Bonjour", meta.transport);
      assert.deepEqual([ferme.succes, ferme.origine], [false, "limite"]);
      assert.equal(meta.appels.length, 0);

      Object.assign(process.env, REGLAGES_META);
      const parti = await repondre({ tel: "33612345678" }, "Bonjour", meta.transport);
      assert.deepEqual([parti.succes, parti.wamid], [true, "wamid.HBgL000001"]);
      assert.deepEqual(meta.reponses().map((p) => [p.tel, p.texte]), [["33612345678", "Bonjour"]]);
      // Meta injoignable : un verdict, jamais une exception qui ferait échouer la réception.
      meta.refusera("panne");
      const tombe = await repondre({ tel: "33612345678" }, "Bonjour", meta.transport);
      assert.deepEqual([tombe.succes, tombe.origine], [false, "service"]);
      assert.match(tombe.cause ?? "", /Meta injoignable/);
    } finally {
      for (const nom of Object.keys(REGLAGES_META)) delete process.env[nom];
      Object.assign(process.env, avant);
    }
  });

  test("l'exploitant : un diagnostic sans secret, et une déclaration sans paramètre", async () => {
    const meta = fauxMeta();
    const avant = { ...process.env };
    try {
      for (const nom of Object.keys(REGLAGES_META)) delete process.env[nom];
      let d = await diagnostic({ transport: meta.transport });
      assert.equal(d.manquants.length, 5);
      assert.equal(d.numero, null);
      assert.equal(meta.appels.length, 0, "rien de réglé : rien n'est demandé à Meta");
      assert.deepEqual(await declarer({ transport: meta.transport }), { ok: false, nom: "nodeos_evenement", detail: "WhatsApp n'est pas réglé sur ce serveur." });

      Object.assign(process.env, REGLAGES_META);
      // ⚠️  Le compte porte déjà un AUTRE modèle, approuvé (celui que Meta crée d'office) : ce n'est pas lui qu'on regarde.
      meta.modeles.set("hello_world", { nom: "hello_world", langue: "en_US", categorie: "utility", etat: "APPROVED", emplacements: [] });
      d = await diagnostic({ transport: meta.transport });
      assert.deepEqual(d.numero, { affiche: "+33 7 56 00 00 00", nom: "NODE OS", qualite: "GREEN", verification: "VERIFIED" });
      assert.deepEqual(d.modele, { nom: "nodeos_evenement", erreur: "ce modèle n'est pas déclaré chez Meta" });
      assert.equal(d.plafond, 300);

      assert.deepEqual(await declarer({ transport: meta.transport }), { ok: true, nom: "nodeos_evenement", detail: "état PENDING, catégorie UTILITY" });
      assert.deepEqual((await diagnostic({ transport: meta.transport })).modele, { nom: "nodeos_evenement", etat: "PENDING", categorie: "UTILITY" });
      // Déclaré deux fois : Meta refuse, et ses mots sont rendus.
      const encore = await declarer({ transport: meta.transport });
      assert.equal(encore.ok, false);
      assert.match(encore.detail, /^réponse 400 code 100 : Template name already exists/);

      // ⚠️  Rien de ce que rend le diagnostic ne contient un secret.
      const rendu = JSON.stringify(await diagnostic({ transport: meta.transport }));
      for (const secret of [META.jeton, META.secret, META.verification]) assert.equal(rendu.includes(secret), false);

      // Un jeton refusé : le diagnostic dit le code de Meta, pas « tout va bien ».
      process.env.WHATSAPP_ACCESS_TOKEN = "EAAJB0000000000000000000000000000000000autre";
      d = await diagnostic({ transport: meta.transport });
      assert.match((d.numero as { erreur: string }).erreur, /^réponse 401 code 190/);
      assert.match((d.modele as { erreur: string }).erreur, /^réponse 401 code 190/);
    } finally {
      for (const nom of Object.keys(REGLAGES_META)) delete process.env[nom];
      Object.assign(process.env, avant);
    }
    // La route interne ne prend aucun paramètre : ce qu'elle déclare est écrit dans le code.
    const route = source("app/api/internal/whatsapp/route.ts");
    assert.equal(/request\.json|searchParams|request\.text/.test(route), false);
    assert.equal((route.match(/enforceInternalToken\(request\)/g) ?? []).length, 2);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("ce que veut dire une réponse de Meta — et de qui vient un refus", () => {
  const corps = (code: number) => JSON.stringify({ error: { message: "x", type: "OAuthException", code } });

  test("accepté : un identifiant de message — et la phrase ne promet pas la remise", () => {
    const v = jugerEnvoi({ statut: 200, corps: '{"messaging_product":"whatsapp","messages":[{"id":"wamid.ABC","message_status":"accepted"}]}' });
    assert.deepEqual(v, { succes: true, detail: "WhatsApp a accepté le message.", definitif: false, attendreS: null, origine: "destinataire", code: null, wamid: "wamid.ABC" });
    assert.equal(/remis|arrivé|reçu/.test(v.detail), false);
    // Un autre état que « accepted » est dit tel quel.
    assert.equal(jugerEnvoi({ statut: 200, corps: '{"messages":[{"id":"wamid.ABC","message_status":"held_for_quality_assessment"}]}' }).detail, "WhatsApp a pris le message (état : held_for_quality_assessment).");
  });

  test("⚠️  un « succès » sans identifiant de message n'en est pas un : on ne saurait jamais s'il est arrivé", () => {
    for (const c of ['{"messages":[]}', "{}", "ok", '{"messages":[{"id":""}]}', '{"messages":[{"id":42}]}', "null", "[]"]) {
      const v = jugerEnvoi({ statut: 200, corps: c });
      assert.equal(v.succes, false, c);
      assert.equal(v.origine, "service", c);
      assert.equal(v.wamid, undefined);
    }
  });

  test("ce téléphone-là : compté contre le canal, jamais « définitif » sur une seule lecture", () => {
    for (const code of [131026, 130403, 131050, 130497, 131056]) {
      const v = jugerEnvoi({ statut: 400, corps: corps(code) });
      assert.equal(v.succes, false);
      assert.equal(v.origine, "destinataire", String(code));
      assert.equal(v.definitif, false, `${code} : un canal WhatsApp coupé ne se rallume pas d'un bouton`);
      assert.equal(v.code, code);
      assert.equal(/suspendu de notre côté/.test(v.detail), false);
    }
    assert.match(jugerErreur(131026).detail, /n'est plus sur WhatsApp/);
    assert.equal(jugerErreur(131056).attendreS, 300);
  });

  test("⚠️  notre compte chez Meta : jamais compté contre un téléphone", () => {
    for (const code of [10, 190, 368, 131005, 131031, 131042, 131045, 133010, 131030, 131047, 131048, 131049, 130472, 132000, 132001, 132005, 132012, 132015, 132016, 4, 80007, 130429, 200, 250, 299]) {
      const v = jugerEnvoi({ statut: code === 190 ? 401 : 400, corps: corps(code) });
      assert.equal(v.origine, "service", String(code));
      assert.equal(v.succes, false);
      assert.equal(v.definitif, false);
      assert.ok(v.cause && v.cause.length > 5, `${code} : une cause pour nous`);
      // Le Dirigeant lit un fait — pas notre cause, et pas une promesse.
      assert.equal(v.detail, `L'envoi par WhatsApp est suspendu de notre côté (code ${code}) : ce n'est ni votre réglage, ni ce téléphone. Vos autres salons ne sont pas touchés.`);
      assert.equal(/prévenus|en cours|bientôt|rapidement/.test(v.detail), false);
    }
    assert.match(jugerErreur(190).cause ?? "", /jeton/);
    // Toute la plage des permissions, pas seulement un code de la table.
    for (const code of [200, 250, 299]) assert.match(jugerErreur(code).cause ?? "", /^permission refusée par Meta$/, String(code));
    assert.doesNotMatch(jugerErreur(199).cause ?? "", /^permission refusée par Meta$/);
    assert.doesNotMatch(jugerErreur(300).cause ?? "", /^permission refusée par Meta$/);
    assert.match(jugerErreur(132001).cause ?? "", /pas encore approuvé/);
    assert.match(jugerErreur(131042).cause ?? "", /paiement/);
  });

  test("un code que nous ne connaissons pas : tenu pour le nôtre, et son numéro est écrit", () => {
    const v = jugerEnvoi({ statut: 400, corps: corps(987654) });
    assert.equal(v.origine, "service");
    assert.equal(v.code, 987654);
    assert.match(v.cause ?? "", /987654, absent de notre table/);
  });

  test("sans code lisible : jugé sur le statut — et toujours du côté du service", () => {
    assert.match(jugerEnvoi({ statut: 500, corps: "<html>" }).cause ?? "", /Meta indisponible \(réponse 500\)/);
    assert.match(jugerEnvoi({ statut: 403, corps: "" }).cause ?? "", /réponse 403 sans code d'erreur lisible/);
    const trop = jugerEnvoi({ statut: 429, corps: "", attendreS: 30 });
    assert.equal(trop.origine, "service");
    assert.equal(trop.attendreS, 30);
    assert.equal(jugerEnvoi({ statut: 429, corps: "", attendreS: 100000 }).attendreS, 900, "l'attente demandée est bornée");
    assert.equal(jugerEnvoi({ statut: 429, corps: "" }).attendreS, 120);
    for (const v of [jugerEnvoi({ statut: 500, corps: "" }), jugerEnvoi({ statut: 302, corps: "" }), jugerInjoignable("delai")]) assert.equal(v.origine, "service");
    assert.match(jugerInjoignable("delai").cause ?? "", /Meta injoignable \(delai\)/);
    assert.equal(jugerInjoignable("injoignable").attendreS, 120);
  });

  test("trop d'envois à la fois : on attend, sans rien compter", () => {
    assert.equal(jugerErreur(130429).attendreS, 60);
    assert.equal(jugerErreur(4).attendreS, 120);
    assert.equal(jugerErreur(131048).attendreS, 600);
  });

  test("la limite : ni un refus du téléphone, ni une panne de chez nous", () => {
    assert.deepEqual(jugerLimite("Le plafond est atteint."), { succes: false, detail: "Le plafond est atteint.", definitif: false, attendreS: null, origine: "limite", code: null });
  });

  test("un téléphone suit le rythme d'un salon : trois reprises, puis on renonce", () => {
    assert.deepEqual([1, 2, 3, 4].map((n) => prochainEssai("whatsapp", n, null)), [120, 600, 1200, null]);
    assert.equal(prochainEssai("whatsapp", 1, 600), 600);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("ce que WhatsApp nous envoie : la signature d'abord", () => {
  const notification = notificationDeMeta({ messages: [messageTexte("33612345678", "Code K7M2-9QXR")] });

  test("la signature de Meta vaut ; rien d'autre ne vaut", () => {
    const { octets, signature } = signer(notification);
    assert.equal(signatureValable(octets, signature, META.secret), true);
    assert.equal(signatureValable(octets, signature.toUpperCase().replace("SHA256=", "sha256="), META.secret), true, "la casse des chiffres ne compte pas");
    // Un autre secret, un en-tête absent, sans préfixe, tronqué, d'un autre algorithme.
    assert.equal(signatureValable(octets, signer(notification, "un-autre-secret-0000000000000000").signature, META.secret), false);
    assert.equal(signatureValable(octets, null, META.secret), false);
    assert.equal(signatureValable(octets, "", META.secret), false);
    assert.equal(signatureValable(octets, signature.slice("sha256=".length), META.secret), false);
    assert.equal(signatureValable(octets, signature.slice(0, -2), META.secret), false);
    assert.equal(signatureValable(octets, signature.replace("sha256=", "sha1="), META.secret), false);
    assert.equal(signatureValable(octets, `sha256=${"0".repeat(64)}`, META.secret), false);
    // ⚠️  Sans secret réglé, AUCUNE signature ne vaut — pas même celle d'un secret vide.
    assert.equal(signatureValable(octets, signer(notification, "").signature, ""), false);
  });

  test("⚠️  un seul octet changé, et la signature ne vaut plus : elle porte sur les octets reçus", () => {
    const { octets, signature } = signer(notification);
    const change = new Uint8Array(octets);
    change[change.length - 3] ^= 1;
    assert.equal(signatureValable(change, signature, META.secret), false);
    // Le même contenu écrit autrement (une espace de plus) n'est pas le même corps.
    const autrement = new Uint8Array(Buffer.from(JSON.stringify(notification, null, 1), "utf8"));
    assert.equal(signatureValable(autrement, signature, META.secret), false);
    // La route signe bien les octets, pas un texte relu.
    const route = source("app/api/whatsapp/webhook/route.ts");
    assert.match(route, /const octets = new Uint8Array\(await request\.arrayBuffer\(\)\);/);
    assert.equal(/request\.text\(\)|request\.json\(\)/.test(sansCommentaires(route)), false);
  });

  test("le branchement : le mot convenu, et on ne rend que des lettres et des chiffres", () => {
    const p = (o: Record<string, string>) => new URLSearchParams(o);
    assert.equal(defiDeBranchement(p({ "hub.mode": "subscribe", "hub.verify_token": META.verification, "hub.challenge": "1158201444" }), META.verification), "1158201444");
    assert.equal(defiDeBranchement(p({ "hub.mode": "subscribe", "hub.verify_token": "un-autre-mot-de-seize", "hub.challenge": "1" }), META.verification), null);
    assert.equal(defiDeBranchement(p({ "hub.mode": "unsubscribe", "hub.verify_token": META.verification, "hub.challenge": "1" }), META.verification), null);
    assert.equal(defiDeBranchement(p({ "hub.verify_token": META.verification, "hub.challenge": "1" }), META.verification), null);
    assert.equal(defiDeBranchement(p({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "1" }), ""), null, "sans mot convenu, rien ne passe");
    // ⚠️  Ce qu'on rend vient de l'adresse appelée : jamais une balise.
    for (const defi of ["<script>alert(1)</script>", "a b", "", "x".repeat(201), "é"]) {
      assert.equal(defiDeBranchement(p({ "hub.mode": "subscribe", "hub.verify_token": META.verification, "hub.challenge": defi }), META.verification), null, defi);
    }
    const route = source("app/api/whatsapp/webhook/route.ts");
    assert.match(route, /"Content-Type": "text\/plain; charset=utf-8"/);
  });
});

describe("ce que dit une notification", () => {
  test("un message : qui l'envoie, et ce qu'il a écrit", () => {
    const lu = lireNotification(notificationDeMeta({ messages: [messageTexte("33612345678", "Code K7M2-9QXR", "wamid.1")] }), META.numeroId);
    assert.deepEqual(lu, { messages: [{ id: "wamid.1", de: { tel: "33612345678" }, texte: "Code K7M2-9QXR" }], etats: [] });
  });

  test("qui masque son numéro nous écrit sous son identifiant WhatsApp", () => {
    const masque = { from_user_id: "FR.1234567890", id: "wamid.2", type: "text", text: { body: "STOP" } };
    assert.deepEqual(lireNotification(notificationDeMeta({ messages: [masque] }), META.numeroId).messages[0].de, { id: "FR.1234567890" });
    const lesDeux = { from: "33612345678", from_user_id: "FR.1234567890", id: "wamid.3", type: "text", text: { body: "STOP" } };
    assert.deepEqual(lireNotification(notificationDeMeta({ messages: [lesDeux] }), META.numeroId).messages[0].de, { tel: "33612345678", id: "FR.1234567890" });
    // À défaut sur le message : le contact joint — s'il n'y a qu'UN message.
    const nu = { id: "wamid.4", type: "text", text: { body: "STOP" } };
    assert.deepEqual(lireNotification(notificationDeMeta({ messages: [nu], contacts: [{ wa_id: "33612345678", user_id: "FR.9" + "0".repeat(8) }] }), META.numeroId).messages[0].de, { tel: "33612345678", id: "FR.900000000" });
    assert.equal(lireNotification(notificationDeMeta({ messages: [nu, { ...nu, id: "wamid.5" }], contacts: [{ wa_id: "33612345678" }] }), META.numeroId).messages.length, 0, "deux messages, un contact : on ne devine pas");
    assert.equal(lireNotification(notificationDeMeta({ messages: [nu] }), META.numeroId).messages.length, 0, "aucun expéditeur lisible : ignoré");
  });

  test("⚠️  ce qui ne parle pas de NOTRE numéro est ignoré — comme tout ce qui n'est pas un message", () => {
    const m = [messageTexte("33612345678", "STOP")];
    assert.equal(lireNotification(notificationDeMeta({ messages: m, numeroId: "999999999999" }), META.numeroId).messages.length, 0);
    assert.equal(lireNotification(notificationDeMeta({ messages: m, champ: "message_template_status_update" }), META.numeroId).messages.length, 0);
    assert.equal(lireNotification(notificationDeMeta({ messages: m, objet: "page" }), META.numeroId).messages.length, 0);
    for (const n of [null, undefined, "x", 4, [], {}, { object: "whatsapp_business_account" }, { object: "whatsapp_business_account", entry: "x" }, { object: "whatsapp_business_account", entry: [null, { changes: [null, { field: "messages" }] }] }]) {
      assert.deepEqual(lireNotification(n, META.numeroId), { messages: [], etats: [] }, JSON.stringify(n));
    }
  });

  test("autre chose que du texte : un message sans texte — ni image lue, ni vocal écouté", () => {
    const formes = [
      { from: "33612345678", id: "a", type: "image", image: { id: "x", caption: "STOP" } },
      { from: "33612345678", id: "b", type: "audio", audio: { id: "y" } },
      { from: "33612345678", id: "c", type: "reaction", reaction: { emoji: "👍" } },
      { from: "33612345678", id: "d", type: "text", text: {} },
      { from: "33612345678", id: "e", type: "button", button: { text: "STOP", payload: "x" } },
    ];
    const lu = lireNotification(notificationDeMeta({ messages: formes }), META.numeroId).messages;
    assert.deepEqual(lu.map((m) => m.texte), [null, null, null, null, "STOP"]);
    // Un texte interminable est borné.
    const long = lireNotification(notificationDeMeta({ messages: [messageTexte("33612345678", "x".repeat(9000))] }), META.numeroId).messages[0];
    assert.equal(long.texte?.length, 2000);
  });

  test("les états de remise : envoyé, remis, refusé — et « lu » n'existe pas chez nous", () => {
    const statuses = [
      { id: "wamid.A", status: "sent", pricing: { billable: true, category: "utility", pricing_model: "PMP" } },
      { id: "wamid.A", status: "delivered", pricing: { billable: true, category: "utility" } },
      { id: "wamid.A", status: "read" },
      { id: "wamid.B", status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] },
      { id: "wamid.C", status: "deleted" },
      { id: "", status: "sent" },
      { status: "sent" },
    ];
    const { etats } = lireNotification(notificationDeMeta({ statuses }), META.numeroId);
    assert.deepEqual(etats, [
      { wamid: "wamid.A", etat: "envoye", codeErreur: null, categorie: "utility", facturable: true },
      { wamid: "wamid.A", etat: "remis", codeErreur: null, categorie: "utility", facturable: true },
      // ⚠️  Un message lu est un message remis, rien de plus : l'heure de lecture d'un salarié ne nous regarde pas.
      { wamid: "wamid.A", etat: "remis", codeErreur: null, categorie: null, facturable: null },
      { wamid: "wamid.B", etat: "echec", codeErreur: 131026, categorie: null, facturable: null },
    ]);
    assert.equal(JSON.stringify(etats).includes("lu"), false);
    // Et la base ne l'admet pas non plus.
    assert.match(lire("launcher/migrations/069_whatsapp.up.sql"), /CHECK \(etat IN \('accepte', 'envoye', 'remis', 'echec'\)\)/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Une réception de poche : ce que fait la vraie base, en mémoire.
// ═════════════════════════════════════════════════════════════════════════════

interface CanalDePoche {
  id: string;
  tenantId: string;
  destinataire: Destinataire | null;
  empreintes: string[];
  actif: boolean;
  coupeMotif: string | null;
  echecsDeSuite: number;
  dernierSuccesLe: Date | null;
  creeLe: Date;
  detail: string;
}

function reception(o: { ouverts?: string[]; places?: number } = {}) {
  const ouverts = new Set(o.ouverts ?? [ESPACE, AUTRE]);
  const noms = new Map([[ESPACE, "Dupont SARL"], [AUTRE, "Atelier du Nord"]]);
  const invitations = new Map<string, { id: string; tenantId: string; evenements: EvenementId[]; acceptee: boolean; echue: boolean; detail: string | null }>();
  const canaux: CanalDePoche[] = [];
  const reponses: Array<{ a: Destinataire; texte: string }> = [];
  const journal: Array<{ id: string; tenantId: string; canalId: string | null; wamid: string; etat: string; erreur: string | null }> = [];
  const freins = new Map<string, number>();
  const limites: Record<Frein, number> = { code: 10, reponse: 5, reponses: 300 };
  const signalements: Array<{ canalId: string; detail: string }> = [];
  const appels: string[] = [];
  let refusDeReponse: VerdictWhatsApp | null = null;
  let places = o.places ?? 10;
  let numero = 0;

  const moyens: MoyensDeReception = {
    ouvertA: (t) => ouverts.has(t),
    nomDe: async (t) => noms.get(t) ?? null,
    empreintesDuDestinataire,
    empreinteDuCode,
    invitationParCode: async (empreintes) => {
      appels.push("invitationParCode");
      for (const e of empreintes) {
        const i = invitations.get(e);
        if (i && !i.acceptee && !i.echue) return { id: i.id, tenantId: i.tenantId };
      }
      return null;
    },
    examiner: async (tenantId, id, empreintes) => {
      const i = [...invitations.values()].find((x) => x.id === id && x.tenantId === tenantId);
      if (!i || i.acceptee || i.echue) return { ok: false, motif: "expiree" };
      const deja = canaux.some((c) => c.tenantId === tenantId && c.empreintes.some((e) => empreintes.includes(e)));
      if (!deja && canaux.filter((c) => c.tenantId === tenantId).length >= places) return { ok: false, motif: "plein" };
      return { ok: true, evenements: i.evenements };
    },
    accepter: async (tenantId, id, d, empreintes, detail) => {
      const i = [...invitations.values()].find((x) => x.id === id && x.tenantId === tenantId);
      if (!i || i.acceptee || i.echue) return { ok: false, motif: "expiree" };
      let canal = canaux.find((c) => c.tenantId === tenantId && c.empreintes.some((e) => empreintes.includes(e)));
      if (canal) Object.assign(canal, { actif: true, coupeMotif: null, echecsDeSuite: 0, destinataire: { ...canal.destinataire, ...d }, detail });
      else {
        if (canaux.filter((c) => c.tenantId === tenantId).length >= places) return { ok: false, motif: "plein" };
        canal = { id: `canal-${canaux.length + 1}`, tenantId, destinataire: d, empreintes: [...empreintes], actif: true, coupeMotif: null, echecsDeSuite: 0, dernierSuccesLe: new Date("2026-10-08T09:00:00Z"), creeLe: new Date("2026-10-08T09:00:00Z"), detail };
        canaux.push(canal);
      }
      i.acceptee = true;
      return { ok: true, canal: { id: canal.id } };
    },
    noterRefus: async (tenantId, id, detail) => {
      const i = [...invitations.values()].find((x) => x.id === id && x.tenantId === tenantId);
      if (i) i.detail = detail;
    },
    canauxDe: async (empreintes) => canaux.filter((c) => c.empreintes.some((e) => empreintes.includes(e))).map((c) => ({ tenantId: c.tenantId, canalId: c.id })),
    couper: async (tenantId, canalId, motif) => {
      const c = canaux.find((x) => x.id === canalId && x.tenantId === tenantId);
      if (!c) return false;
      // Comme la vraie base : le numéro et ses empreintes ne survivent pas.
      Object.assign(c, { actif: false, coupeMotif: motif, destinataire: null, empreintes: [] });
      return true;
    },
    repondre: async (a, texte) => {
      if (refusDeReponse) return refusDeReponse;
      reponses.push({ a, texte });
      return { succes: true, detail: "WhatsApp a accepté le message.", definitif: false, attendreS: null, origine: "destinataire", code: null, wamid: `wamid.reponse.${reponses.length}` };
    },
    journaliser: async (tenantId, m) => void journal.push({ id: String(++numero), tenantId, canalId: m.canalId, wamid: m.wamid, etat: "accepte", erreur: null }),
    frein: async (nom, cle) => {
      const k = `${nom}:${cle}`;
      freins.set(k, (freins.get(k) ?? 0) + 1);
      return (freins.get(k) ?? 0) <= limites[nom];
    },
    messageParWamid: async (wamid) => {
      const m = journal.find((x) => x.wamid === wamid);
      return m ? { id: m.id, tenantId: m.tenantId } : null;
    },
    noterEtat: async (tenantId, id, e) => {
      const m = journal.find((x) => x.id === id && x.tenantId === tenantId);
      if (!m) return null;
      const rang = { accepte: 0, envoye: 1, remis: 2, echec: 9 } as Record<string, number>;
      const avance = e.etat === "echec" ? ["accepte", "envoye"].includes(m.etat) : m.etat !== "echec" && rang[m.etat] < rang[e.etat];
      if (!avance) return null;
      Object.assign(m, { etat: e.etat, erreur: e.erreur });
      const dernier = !journal.some((x) => x.canalId === m.canalId && Number(x.id) > Number(m.id));
      return { canalId: m.canalId, dernier };
    },
    noterRemise: async (tenantId, canalId, detail) => {
      const c = canaux.find((x) => x.id === canalId && x.tenantId === tenantId);
      if (c) Object.assign(c, { detail, echecsDeSuite: 0, dernierSuccesLe: new Date("2026-10-08T10:00:00Z") });
    },
    noterEchec: async (tenantId, canalId, detail) => {
      const c = canaux.find((x) => x.id === canalId && x.tenantId === tenantId);
      if (!c) return null;
      Object.assign(c, { detail, echecsDeSuite: c.echecsDeSuite + 1 });
      return { echecsDeSuite: c.echecsDeSuite, dernierSuccesLe: c.dernierSuccesLe, creeLe: c.creeLe };
    },
    signaler: async (_tenantId, canalId, detail) => void signalements.push({ canalId, detail }),
  };

  return {
    moyens,
    canaux,
    reponses,
    journal,
    signalements,
    invitations,
    appels,
    /** Le Dirigeant crée une invitation : on en rend le code, comme l'écran. */
    inviter: (tenantId: string, evenements: EvenementId[] = ["piste_creee", "affaire_gagnee"]) => {
      const code = tirerCode();
      invitations.set(empreinteDuCode(code), { id: `inv-${invitations.size + 1}`, tenantId, evenements, acceptee: false, echue: false, detail: null });
      return { code, invitation: invitations.get(empreinteDuCode(code))! };
    },
    fermer: (tenantId: string) => void ouverts.delete(tenantId),
    refuserLesReponses: (v: VerdictWhatsApp | null) => void (refusDeReponse = v),
    limiter: (nom: Frein, n: number) => void (limites[nom] = n),
    remplir: (n: number) => void (places = n),
    /** Ce que la personne envoie depuis son téléphone. */
    recu: (de: string | Destinataire, texte: string | null) => ({ id: `wamid.recu.${Math.random()}`, de: typeof de === "string" ? { tel: de } : de, texte }),
  };
}

describe("s'inscrire : la personne envoie le code depuis SON téléphone", () => {
  test("le parcours entier : la réponse part, le canal naît, l'invitation a servi", async () => {
    const r = reception();
    const { code, invitation } = r.inviter(ESPACE);
    const issue = await traiterMessage(r.recu("33612345678", texteDInvitation("Dupont SARL", code)), r.moyens);
    assert.equal(issue, "inscrit");
    assert.equal(r.canaux.length, 1);
    assert.deepEqual(r.canaux[0].destinataire, { tel: "33612345678" }, "le numéro est celui que WhatsApp a donné");
    assert.equal(r.canaux[0].tenantId, ESPACE);
    assert.equal(invitation.acceptee, true);
    assert.equal(r.reponses.length, 1);
    assert.match(r.reponses[0].texte, /^✅ C'est noté\. Vous recevrez ici les notifications NØDE OS de Dupont SARL : nouvelle piste, affaire gagnée\./);
    assert.deepEqual(r.reponses[0].a, { tel: "33612345678" });
    // L'accueil est inscrit au journal : c'est son état de remise qui prouvera le canal.
    assert.deepEqual(r.journal.map((j) => [j.tenantId, j.canalId, j.wamid]), [[ESPACE, "canal-1", "wamid.reponse.1"]]);
    assert.match(r.canaux[0].detail, /s'est inscrite depuis son téléphone/);
  });

  test("⚠️  la réponse d'abord : si WhatsApp la refuse, RIEN n'est créé — et l'écran dit pourquoi", async () => {
    const r = reception();
    const { code, invitation } = r.inviter(ESPACE);
    r.refuserLesReponses(jugerErreur(190));
    assert.equal(await traiterMessage(r.recu("33612345678", `Code ${afficherCode(code)}`), r.moyens), "reponse_refusee");
    assert.equal(r.canaux.length, 0, "aucun canal sans message parti");
    assert.equal(invitation.acceptee, false, "l'invitation vaut encore");
    assert.match(invitation.detail ?? "", /notre réponse n'est pas partie : rien n'est branché/);
    assert.equal(r.journal.length, 0);
    // Le refus levé, le même message aboutit : l'invitation n'a pas été brûlée.
    r.refuserLesReponses(null);
    assert.equal(await traiterMessage(r.recu("33612345678", `Code ${afficherCode(code)}`), r.moyens), "inscrit");
    assert.equal(r.canaux.length, 1);
  });

  test("un code ne sert qu'une fois — même rejoué par Meta", async () => {
    const r = reception();
    const { code } = r.inviter(ESPACE);
    const message = r.recu("33612345678", afficherCode(code));
    assert.equal(await traiterMessage(message, r.moyens), "inscrit");
    assert.equal(await traiterMessage(message, r.moyens), "code_refuse", "la même notification, livrée deux fois");
    assert.equal(await traiterMessage(r.recu("33799999999", afficherCode(code)), r.moyens), "code_refuse", "un autre téléphone, le même code");
    assert.equal(r.canaux.length, 1);
    assert.match(r.reponses.at(-1)!.texte, /Ce code n'est pas, ou plus, valable/);
  });

  test("un code inconnu, échu, ou d'un espace où la fonction est fermée : rien n'est créé", async () => {
    const r = reception();
    assert.equal(await traiterMessage(r.recu("33612345678", "AAAA-BBBB"), r.moyens), "code_refuse");
    const echue = r.inviter(ESPACE);
    echue.invitation.echue = true;
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(echue.code)), r.moyens), "code_refuse");
    const fermee = r.inviter(AUTRE);
    r.fermer(AUTRE);
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(fermee.code)), r.moyens), "code_refuse");
    assert.equal(fermee.invitation.acceptee, false);
    assert.equal(r.canaux.length, 0);
    // La réponse ne dit pas lequel des trois cas : elle ne renseigne pas qui cherche un code.
    assert.equal(new Set(r.reponses.map((x) => x.texte)).size, 1);
  });

  test("⚠️  dix codes par heure et par téléphone : au-delà, rien n'est cherché ni répondu", async () => {
    const r = reception();
    r.limiter("reponse", 1000);
    for (let i = 0; i < 10; i++) assert.equal(await traiterMessage(r.recu("33612345678", "AAAA-BBBB"), r.moyens), "code_refuse");
    const { code } = r.inviter(ESPACE);
    const avant = r.appels.length;
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(code)), r.moyens), "ignore", "même un VRAI code n'est plus lu");
    assert.equal(r.appels.length, avant, "la base n'est pas interrogée");
    assert.equal(r.reponses.length, 10, "ni « code inconnu » : ce serait un oracle");
    // Un autre téléphone n'est pas freiné par celui-ci.
    assert.equal(await traiterMessage(r.recu("33799999999", afficherCode(code)), r.moyens), "inscrit");
  });

  test("l'espace a déjà tous ses canaux : rien n'est créé, et le Dirigeant le lit sur son invitation", async () => {
    const r = reception({ places: 0 });
    const { code, invitation } = r.inviter(ESPACE);
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(code)), r.moyens), "plein");
    assert.equal(r.canaux.length, 0);
    assert.equal(invitation.acceptee, false);
    assert.match(invitation.detail ?? "", /déjà tous ses canaux/);
    assert.match(r.reponses[0].texte, /^Dupont SARL a déjà autant de canaux/);
  });

  test("qui s'inscrit une seconde fois dans la même entreprise garde UN canal — même au complet", async () => {
    const r = reception();
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE).code)), r.moyens), "inscrit");
    r.remplir(1);
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE, ["paiement_recu"]).code)), r.moyens), "inscrit");
    assert.equal(r.canaux.length, 1, "deux canaux vers un même téléphone, ce seraient deux messages par événement");
    // Dans une AUTRE entreprise, c'est un autre canal.
    assert.equal(await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(AUTRE).code)), r.moyens), "inscrit");
    assert.deepEqual(r.canaux.map((c) => c.tenantId), [ESPACE, AUTRE]);
  });

  test("qui masque son numéro s'inscrit sous son identifiant WhatsApp", async () => {
    const r = reception();
    const { code } = r.inviter(ESPACE);
    assert.equal(await traiterMessage(r.recu({ id: "FR.1234567890" }, afficherCode(code)), r.moyens), "inscrit");
    assert.deepEqual(r.canaux[0].destinataire, { id: "FR.1234567890" });
    assert.deepEqual(r.reponses[0].a, { id: "FR.1234567890" });
  });
});

describe("« STOP » : la personne sort, de partout, et son numéro avec elle", () => {
  test("tous ses canaux sont coupés, dans toutes les entreprises — et confirmés une fois", async () => {
    const r = reception();
    for (const t of [ESPACE, AUTRE]) await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(t).code)), r.moyens);
    await traiterMessage(r.recu("33799999999", afficherCode(r.inviter(ESPACE).code)), r.moyens);
    assert.equal(r.canaux.filter((c) => c.actif).length, 3);

    assert.equal(await traiterMessage(r.recu("33612345678", "Stop"), r.moyens), "arret");
    assert.deepEqual(r.canaux.map((c) => c.actif), [false, false, true], "l'autre personne n'est pas touchée");
    for (const c of r.canaux.slice(0, 2)) {
      assert.equal(c.coupeMotif, MOTIF_ARRET);
      assert.equal(c.destinataire, null, "le numéro ne survit pas au STOP");
      assert.deepEqual(c.empreintes, []);
    }
    assert.equal(r.reponses.at(-1)!.texte, REPONSES.arret);
    assert.match(MOTIF_ARRET, /nouvelle invitation/);
    // Un second STOP : il n'y a plus rien à couper, et on ne lui dit pas « répondez STOP ».
    assert.equal(await traiterMessage(r.recu("33612345678", "STOP"), r.moyens), "rien_a_arreter");
    assert.equal(r.reponses.at(-1)!.texte, REPONSES.rienAArreter);
  });

  test("⚠️  le STOP est APPLIQUÉ même quand le frein retient sa confirmation", async () => {
    const r = reception();
    await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE).code)), r.moyens);
    r.limiter("reponse", 0);
    const avant = r.reponses.length;
    assert.equal(await traiterMessage(r.recu("33612345678", "STOP"), r.moyens), "arret");
    assert.equal(r.canaux[0].actif, false);
    assert.equal(r.reponses.length, avant, "aucune confirmation n'est partie");
  });

  test("le STOP d'un inconnu ne coupe personne", async () => {
    const r = reception();
    await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE).code)), r.moyens);
    assert.equal(await traiterMessage(r.recu("33700000001", "STOP"), r.moyens), "rien_a_arreter");
    assert.equal(r.canaux[0].actif, true);
  });

  test("après un STOP, seule une nouvelle invitation ramène la personne — et c'est un canal neuf", async () => {
    const r = reception();
    await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE).code)), r.moyens);
    await traiterMessage(r.recu("33612345678", "STOP"), r.moyens);
    await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE).code)), r.moyens);
    assert.deepEqual(r.canaux.map((c) => [c.actif, c.destinataire?.tel ?? null]), [[false, null], [true, "33612345678"]]);
  });
});

describe("tout le reste : personne ne lit ce numéro, et on le dit — sans se laisser épuiser", () => {
  test("un message quelconque, une image, un vocal : une réponse, la même", async () => {
    const r = reception();
    for (const texte of ["Bonjour, c'est pour un devis", null, "👍"]) assert.equal(await traiterMessage(r.recu("33612345678", texte), r.moyens), "autre");
    assert.deepEqual([...new Set(r.reponses.map((x) => x.texte))], [REPONSES.autre]);
  });

  test("cinq réponses par jour à un même téléphone, trois cents en tout", async () => {
    const r = reception();
    for (let i = 0; i < 9; i++) await traiterMessage(r.recu("33612345678", "bonjour"), r.moyens);
    assert.equal(r.reponses.length, 5);
    r.limiter("reponses", 7);
    for (let i = 0; i < 9; i++) await traiterMessage(r.recu(`3370000000${i}`, "bonjour"), r.moyens);
    assert.equal(r.reponses.length, 7, "le plafond commun retient le reste");
  });

  test("une réponse qui ne part pas n'est pas une panne de réception", async () => {
    const r = reception();
    r.refuserLesReponses(jugerErreur(131042));
    assert.equal(await traiterMessage(r.recu("33612345678", "bonjour"), r.moyens), "autre");
  });
});

describe("les états de remise", () => {
  const MAINTENANT = new Date("2026-10-12T12:00:00Z");
  const etat = (wamid: string, e: "envoye" | "remis" | "echec", codeErreur: number | null = null) => ({ wamid, etat: e, codeErreur, categorie: "utility", facturable: true });

  async function inscrit() {
    const r = reception();
    await traiterMessage(r.recu("33612345678", afficherCode(r.inviter(ESPACE).code)), r.moyens);
    return r;
  }

  test("« remis » : c'est LA preuve que le canal fonctionne, et l'écran le dit", async () => {
    const r = await inscrit();
    assert.equal(await traiterEtat(etat("wamid.reponse.1", "envoye"), r.moyens, MAINTENANT), "note");
    assert.match(r.canaux[0].detail, /s'est inscrite/, "« envoyé » ne change pas ce que l'écran dit");
    assert.equal(await traiterEtat(etat("wamid.reponse.1", "remis"), r.moyens, MAINTENANT), "note");
    assert.equal(r.canaux[0].detail, "Remis sur le téléphone.");
    // Un doublon, ou un état en retard : rien ne bouge.
    assert.equal(await traiterEtat(etat("wamid.reponse.1", "remis"), r.moyens, MAINTENANT), "sans_effet");
    assert.equal(await traiterEtat(etat("wamid.reponse.1", "envoye"), r.moyens, MAINTENANT), "sans_effet");
    assert.equal(await traiterEtat(etat("wamid.reponse.1", "echec", 131026), r.moyens, MAINTENANT), "sans_effet", "un message remis ne devient pas refusé");
  });

  test("un message inconnu de notre journal : ignoré", async () => {
    const r = await inscrit();
    assert.equal(await traiterEtat(etat("wamid.inconnu", "remis"), r.moyens, MAINTENANT), "inconnu");
  });

  test("⚠️  la remise tardive d'un vieux message ne recouvre pas le refus du plus récent", async () => {
    const r = await inscrit();
    await r.moyens.journaliser(ESPACE, { canalId: "canal-1", wamid: "wamid.recent", nature: "reponse" });
    await traiterEtat(etat("wamid.recent", "echec", 131026), r.moyens, MAINTENANT);
    assert.match(r.canaux[0].detail, /n'est plus sur WhatsApp/);
    await traiterEtat(etat("wamid.reponse.1", "remis"), r.moyens, MAINTENANT);
    assert.match(r.canaux[0].detail, /n'est plus sur WhatsApp/, "c'est toujours le dernier message qui parle");
  });

  test("un refus de CE téléphone est compté ; au douzième, et trois jours sans remise, le canal est coupé — et oublié", async () => {
    const r = await inscrit();
    for (let i = 0; i < 12; i++) {
      await r.moyens.journaliser(ESPACE, { canalId: "canal-1", wamid: `wamid.n${i}`, nature: "reponse" });
      await traiterEtat(etat(`wamid.n${i}`, "echec", 131026), r.moyens, MAINTENANT);
    }
    assert.equal(r.canaux[0].echecsDeSuite, 12);
    assert.equal(r.canaux[0].actif, false);
    assert.match(r.canaux[0].coupeMotif ?? "", /Plus aucun message remis depuis trois jours.*nouvelle invitation/);
    assert.equal(r.canaux[0].destinataire, null);
  });

  test("douze refus en une heure ne coupent pas : il faut AUSSI trois jours sans un message remis", async () => {
    const r = await inscrit();
    for (let i = 0; i < 12; i++) {
      await r.moyens.journaliser(ESPACE, { canalId: "canal-1", wamid: `wamid.n${i}`, nature: "reponse" });
      await traiterEtat(etat(`wamid.n${i}`, "echec", 131026), r.moyens, new Date("2026-10-08T10:00:00Z"));
    }
    assert.equal(r.canaux[0].actif, true);
  });

  test("⚠️  un refus de NOTRE compte, rapporté après coup : dit sur l'écran, jamais compté", async () => {
    const r = await inscrit();
    for (let i = 0; i < 20; i++) {
      await r.moyens.journaliser(ESPACE, { canalId: "canal-1", wamid: `wamid.n${i}`, nature: "reponse" });
      await traiterEtat(etat(`wamid.n${i}`, "echec", 131042), r.moyens, MAINTENANT);
    }
    assert.equal(r.canaux[0].echecsDeSuite, 0);
    assert.equal(r.canaux[0].actif, true, "une panne de paiement chez Meta ne désinscrit personne");
    assert.equal(r.signalements.length, 20);
    assert.match(r.signalements[0].detail, /suspendu de notre côté \(code 131042\)/);
    // Le journal garde NOTRE cause, pas la phrase du client.
    assert.match(r.journal.at(-1)!.erreur ?? "", /paiement/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("⚠️  aucun chemin ne fait partir un message vers un numéro que personne n'a confirmé", () => {
  test("la route des canaux refuse le genre WhatsApp AVANT de regarder quoi que ce soit — et le contrôle d'adresse aussi", () => {
    const route = sansCommentaires(source("app/api/connecteurs/canaux/route.ts"));
    const refus = route.indexOf('if (definition.genre === "whatsapp") {');
    assert.ok(refus > 0);
    assert.match(route.slice(refus, refus + 400), /return refus\(400, "par_invitation",/);
    for (const apres of ["verifierAdresse(", "essayer(", "creerCanal(", "evenementsValides(", "nombreDeCanaux("]) assert.ok(refus < route.indexOf(apres), apres);
    // Un seul refus de ce genre dans la route : pas un second, plus bas, qui laisserait croire que le premier suffit.
    assert.equal((route.match(/definition\.genre === "whatsapp"/g) ?? []).length, 1);
    // Et, si la route était contournée : aucune « adresse » de canal WhatsApp n'est recevable.
    for (const brute of ["33612345678", '{"tel":"33612345678"}', "https://wa.me/33612345678", "https://graph.facebook.com/v23.0/1/messages"]) {
      const v = verifierAdresse("whatsapp", brute);
      assert.equal(v.ok, false, brute);
    }
  });

  test("l'invitation ne reçoit aucun numéro : un prénom, des événements, et rien d'autre", () => {
    const route = source("app/api/connecteurs/whatsapp/invitations/route.ts");
    assert.match(route, /as \{ libelle\?: unknown; evenements\?: unknown \};/);
    assert.equal(/corps\.(tel|telephone|numero|phone|to|destinataire|adresse)/i.test(route), false);
    // Réservée au Dirigeant, et à un espace où la fonction est ouverte — dans cet ordre, avant tout le reste.
    const nu = sansCommentaires(route);
    const ordre = ["await requireManager()", "whatsappOuvertA(session.tenantId)", 'consumeRateLimit("connecteurs"', "request.json()", "numeroExpediteur()", "tirerCode()", "creerInvitation("];
    const places = ordre.map((o) => nu.indexOf(o));
    assert.deepEqual([...places].sort((a, b) => a - b), places, ordre.join(" → "));
    assert.equal(places.includes(-1), false);
    // ⚠️  Le code n'est écrit nulle part : la base n'en reçoit que l'empreinte, et il part une fois, dans la réponse.
    assert.match(nu, /empreinte: empreinteDuCode\(code\),/);
    assert.match(nu, /code: afficherCode\(code\),/);
    assert.equal(/console\.(log|error|info)\([^)]*code/.test(nu), false, "le code n'est jamais journalisé");
    const depot = source("lib/connecteurs/whatsapp/depot.ts");
    assert.match(depot, /INSERT INTO whatsapp_invitations \(tenant_id, code_empreinte, libelle, evenements, cree_par, expire_le\)/);
  });

  test("l'écran n'a aucun champ de numéro, et ne propose WhatsApp que là où il est ouvert", () => {
    const ecran = source("components/ia/connecteurs-canaux.tsx");
    const bloc = ecran.slice(ecran.indexOf("function InvitationWhatsApp("), ecran.indexOf("export function BlocCanaux("));
    assert.equal((bloc.match(/<input/g) ?? []).length, 1, "un seul champ : le prénom");
    assert.equal(/type="tel"|inputMode="tel"|autoComplete="tel"/.test(ecran), false);
    assert.match(bloc, /body: JSON\.stringify\(\{ libelle, evenements: \[\.\.\.choisis\] \}\),/);
    assert.match(ecran, /const genres = GENRES_CANAL\.filter\(\(g\) => g\.famille === famille && \(!genre \|\| g\.genre === genre\) && \(!g\.parInvitation \|\| Boolean\(whatsapp\)\)\);/);
    // Et sa tuile n'existe que là où il est ouvert.
    assert.match(source("lib/connecteurs/logiciels.ts"), /\.\.\.\(o\.whatsappOuvert \? \(\["whatsapp"\] as const\) : \[\]\)/);
    // La page ne lit le compte des messages que pour le Dirigeant.
    const page = source("app/(shell)/ia/connecteurs/page.tsx");
    assert.match(page, /session\.isManager \? etatWhatsApp\(session\.tenantId\) : Promise\.resolve\(null\),/);
    // La relance de l'invitation n'a pas de frein : un écran ouvert un quart d'heure ne doit jamais recevoir de 429.
    const suivi = sansCommentaires(source("app/api/connecteurs/whatsapp/invitations/[id]/route.ts"));
    assert.equal(/consumeRateLimit|enforceRateLimit|tooManyRequests/.test(suivi), false);
    assert.equal((suivi.match(/await requireManager\(\)/g) ?? []).length, 2);
  });

  test("la réception : la signature avant tout — et JAMAIS de 429, à personne", () => {
    const route = sansCommentaires(source("app/api/whatsapp/webhook/route.ts"));
    const post = route.slice(route.indexOf("export async function POST"));
    const ordre = ["reglagesWhatsApp()", "rateLimitExceeded(", "request.arrayBuffer()", "signatureValable(", "isAdminDbConfigured()", "JSON.parse(", "lireNotification(", "traiterMessage(", "traiterEtat("];
    const places = ordre.map((o) => post.indexOf(o));
    assert.equal(places.includes(-1), false, ordre.join(" → "));
    assert.deepEqual([...places].sort((a, b) => a - b), places, "rien n'est lu d'un corps dont la signature ne vaut pas");
    // ⚠️  Le pare-feu bannit pour des heures une adresse qui reçoit des 429 — et si notre secret était mal saisi, cette
    //     adresse serait celle de Meta. La route ne sait donc PAS répondre 429.
    assert.equal(/tooManyRequests|enforceRateLimit|status: 429|Retry-After/.test(route), false);
    // Le frein ne COMPTE que dans la branche « signature fausse »…
    assert.equal((route.match(/consumeRateLimit\(/g) ?? []).length, 1);
    const branche = post.slice(post.indexOf("if (!signatureValable("), post.indexOf("if (!isAdminDbConfigured())"));
    assert.match(branche, /await consumeRateLimit\("whatsappSignature", adresse\);\s*return NextResponse\.json\(\{ error: "signature_refusee" \}, \{ status: 401 \}\);/);
    // … et, la limite dépassée, l'adresse est refusée d'un 403 AVANT que son corps soit lu, sans rien consommer de plus.
    const garde = post.slice(post.indexOf("const adresse = callerIp(request);"), post.indexOf("request.arrayBuffer()"));
    assert.match(garde, /if \(await rateLimitExceeded\("whatsappSignature", adresse\)\) \{\s*return NextResponse\.json\(\{ error: "signature_refusee" \}, \{ status: 403 \}\);/);
    assert.equal(/consumeRateLimit/.test(garde), false);
    // Lire la limite ne la consomme pas, et une base indisponible laisse passer.
    const limiteur = source("lib/rate-limit.ts");
    const lecture = limiteur.slice(limiteur.indexOf("export async function rateLimitExceeded("), limiteur.indexOf("/** Réponse 429 normalisée"));
    assert.equal(/INSERT|UPDATE|hits \+ 1/.test(lecture), false);
    assert.match(lecture, /return \(rows\[0\]\?\.hits \?\? 0\) >= rule\.limit;/);
    assert.match(lecture, /\} catch \(err\) \{[\s\S]*?return false;\s*\}\s*\}\s*$/);
    // Sans réglages, elle n'existe pas — pour le branchement comme pour la réception.
    assert.equal((route.match(/if \(!reglages\) return introuvable\(\);/g) ?? []).length, 2);
    // Aucune session : c'est Meta qui appelle.
    assert.equal(/requireManager|getSessionOrNull|cookies\(/.test(route), false);
    // ⚠️  Rien de ce qui est reçu n'est journalisé, hormis un COMPTE : trois lignes de journal dans toute la route, et
    //     aucune ne nomme un texte, un expéditeur, un corps.
    const journal = route.split("\n").filter((ligne) => ligne.includes("console."));
    assert.equal(journal.length, 3, journal.join(" | "));
    for (const ligne of journal) assert.equal(/texte|\.de\b|\btel\b|octets|\bcorps\b|\.messages\.map|\.etats/.test(ligne), false, ligne);
    assert.ok(journal.some((ligne) => ligne.includes("notification.messages.length")));
  });

  test("un téléphone coupé d'office ne se rallume pas d'un bouton, et ne reçoit pas d'essai", () => {
    const modifier = sansCommentaires(source("app/api/connecteurs/canaux/[id]/route.ts"));
    const branche = modifier.slice(modifier.indexOf('if (corps.actif && actuel.genre === "whatsapp") {'), modifier.indexOf('} else if (corps.actif && actuel.genre !== "whatsapp") {'));
    assert.match(branche, /if \(actuel\.coupeMotif\) \{\s*return refus\(\s*409,\s*"nouvelle_invitation",/);
    assert.match(branche, /if \(!whatsappOuvertA\(session\.tenantId\)\) return refus\(409, "non_propose",/);
    assert.equal(/essayer\(|poster/.test(branche), false, "rallumer un téléphone ne lui envoie rien");

    const essai = sansCommentaires(source("app/api/connecteurs/canaux/[id]/essai/route.ts"));
    const tel = essai.slice(essai.indexOf('if (canal.genre === "whatsapp") {'));
    const garde = tel.indexOf("if (!canal.actif) {");
    assert.ok(garde >= 0 && garde < tel.indexOf("essayerWhatsApp("), "le refus précède l'envoi");
    assert.match(tel, /error: "canal_coupe"/);
    // Un refus de notre compte est signalé, pas compté.
    assert.match(tel, /if \(essai\.succes \|\| essai\.origine === "destinataire"\) await noterResultat\(session\.tenantId, id, essai\.succes, essai\.detail\);\s*else await signalerCanal\(session\.tenantId, id, essai\.detail\);/);

    // L'écran retire les deux boutons, pour ne pas mener à un refus.
    const ecran = source("components/ia/connecteurs-canaux.tsx");
    assert.match(ecran, /\{telephone && !canal\.actif \? null : \(/);
    assert.match(ecran, /\{telephone && !canal\.actif && canal\.coupeMotif \? null : \(/);
  });

  test("avant Meta, trois portes : l'ouverture, le plafond, un destinataire lisible", () => {
    const service = sansCommentaires(source("lib/connecteurs/whatsapp/service.ts"));
    const envoyeur = service.slice(service.indexOf("export function envoyeurWhatsApp("), service.indexOf("export async function repondre("));
    const ordre = ["!whatsappOuvertA(tenantId)", "(await envoyesCeMois(tenantId)) >= plafond", "destinataireDe(canal.adresse)", "envoyerModele(", "journaliser("];
    const places = ordre.map((o) => envoyeur.indexOf(o));
    assert.equal(places.includes(-1), false, ordre.join(" → "));
    assert.deepEqual([...places].sort((a, b) => a - b), places);
    // Un message parti mais non inscrit ne lève pas : il serait renvoyé, donc facturé deux fois.
    assert.match(envoyeur, /try \{\s*await journaliser\(tenantId, \{ canalId: canal\.id, wamid: verdict\.wamid, nature \}\);\s*\} catch/);
  });

  test("dans la passe : le téléphone avant l'adresse, et seuls les refus du téléphone vont aux comptes d'un salon", () => {
    const passe = sansCommentaires(source("lib/connecteurs/passe.ts"));
    // Dans la passe elle-même (`essayer`, plus haut dans le fichier, a son propre aiguillage).
    const boucle = passe.slice(passe.indexOf("export async function executerPasse("));
    const telephone = boucle.indexOf('if (canal.genre === "whatsapp") {');
    assert.ok(telephone > 0 && telephone < boucle.indexOf('if (canal.genre === "webhook") {'));
    // ⚠️  Et la branche du téléphone se TERMINE : rien ne retombe sur l'écriture à une adresse.
    assert.match(boucle.slice(telephone, boucle.indexOf('if (canal.genre === "webhook") {')), /await conclureWhatsApp\(canal, presents, verdict\);\s*continue;\s*\}\s*$/);
    assert.match(passe, /if \(verdict\.succes \|\| verdict\.origine === "destinataire"\) return conclure\(canal, envois, verdict\);/);
    // Une limite abandonne sans compter d'erreur ; une panne en compte UNE par passe.
    const comptes = passe.slice(passe.indexOf("const conclureWhatsApp"), passe.indexOf("for (const envois of groupes.values())"));
    assert.ok(comptes.indexOf('if (verdict.origine === "limite") {') < comptes.indexOf("bilan.erreurs++"));
    assert.match(comptes, /if \(!panneWhatsApp\) \{\s*panneWhatsApp = verdict;\s*bilan\.erreurs\+\+;/);
    // Les types : ni `juger` ni `ecrire` n'acceptent un canal WhatsApp.
    assert.match(source("lib/connecteurs/verdict.ts"), /genre: GenreParAdresse,\s*reponse: \{ statut: number; corps: string; attendreS: number \| null \},/);
    assert.match(passe, /async function ecrire\(poster: Poster, genre: GenreParAdresse,/);
  });

  test("« STOP » efface le numéro : il ne reste du canal que son nom et son motif", () => {
    const depot = sansCommentaires(source("lib/connecteurs/whatsapp/depot.ts"));
    const couper = depot.slice(depot.indexOf("export async function couperCanalWhatsApp("), depot.indexOf("export type Nature"));
    assert.match(couper, /SET actif = false, coupe_motif = \$2, adresse_chiffree = \$3, adresse_apercu = \$4, maj_le = now\(\)\s*WHERE id = \$1 AND genre = 'whatsapp'/);
    assert.match(couper, /encryptSecret\(adresseDe\(\{\}\)\), APERCU_EFFACE\]/);
    assert.match(couper, /DELETE FROM whatsapp_destinataires WHERE canal_id = \$1/);
    assert.match(couper, /await abandonnerLAttente\(tx, canalId, motif\);/);
  });

  test("les lectures en travers des entreprises ne rendent qu'un identifiant d'entreprise et un identifiant de ligne", () => {
    const depot = sansCommentaires(source("lib/connecteurs/whatsapp/depot.ts"));
    const lectures = [...depot.matchAll(/withAdminRead\(\(tx\) =>\s*tx\.query<[^>]+>\(\s*`([^`]+)`/g)].map((m) => m[1].replace(/\s+/g, " ").trim());
    assert.deepEqual(lectures, [
      "SELECT id, tenant_id FROM whatsapp_invitations WHERE code_empreinte = ANY($1::text[]) AND acceptee_le IS NULL AND expire_le > now() LIMIT 1",
      "SELECT DISTINCT tenant_id, canal_id FROM whatsapp_destinataires WHERE empreinte = ANY($1::text[])",
      "SELECT id::text, tenant_id FROM whatsapp_messages WHERE wamid = $1",
    ]);
    // Aucune écriture ne passe par ce rôle.
    assert.equal(/withAdminWrite/.test(depot), false);
    // Et la base ne lui en laisse pas davantage.
    const sql = lire("launcher/migrations/069_whatsapp.up.sql");
    assert.match(sql, /GRANT SELECT \(id, tenant_id, code_empreinte, expire_le, acceptee_le\) ON whatsapp_invitations TO nodeos_admin;/);
    assert.match(sql, /GRANT SELECT \(canal_id, tenant_id, empreinte\) ON whatsapp_destinataires TO nodeos_admin;/);
    assert.match(sql, /GRANT SELECT \(id, tenant_id, wamid\) ON whatsapp_messages TO nodeos_admin;/);
    for (const table of ["whatsapp_invitations", "whatsapp_destinataires", "whatsapp_messages"]) {
      assert.match(sql, new RegExp(`REVOKE ALL ON ${table}\\s+FROM nodeos_admin;`), table);
      assert.match(sql, new RegExp(`ALTER TABLE ${table}\\s+FORCE ROW LEVEL SECURITY;`), table);
      assert.match(sql, new RegExp(`CREATE POLICY tenant_isolation ON ${table}\\s+USING \\(tenant_id = app_current_tenant\\(\\)\\)\\s+WITH CHECK \\(tenant_id = app_current_tenant\\(\\)\\);`), table);
    }
  });
});

describe("ce que l'écran dit d'un téléphone", () => {
  const canal = (o: Record<string, unknown> = {}) => ({
    id: "c",
    genre: "whatsapp" as const,
    libelle: "Marc",
    apercu: "numéro en …5678",
    evenements: ["piste_creee" as const],
    actif: true,
    coupeMotif: null,
    creeLe: "2026-10-08T08:00:00.000Z",
    dernierEnvoiLe: "2026-10-08T12:00:00.000Z",
    dernierSuccesLe: "2026-10-08T12:00:00.000Z",
    dernierDetail: "WhatsApp a accepté le message.",
    echecsDeSuite: 0,
    ...o,
  });

  test("⚠️  un envoi que NOTRE compte n'a pas pu faire partir n'est pas « en service » : la tuile demande d'y regarder", () => {
    assert.equal(envoiSuspendu(canal()), false, "accepté : rien à signaler");
    assert.equal(envoiSuspendu(canal({ dernierSuccesLe: "2026-10-08T12:00:30.000Z" })), false, "remis ensuite : la preuve est là");
    // Signalé sans être compté : la date du dernier envoi a avancé, pas celle du dernier succès.
    const suspendu = canal({ dernierEnvoiLe: "2026-10-08T13:00:00.000Z", dernierDetail: "L'envoi par WhatsApp est suspendu de notre côté (code 190)" });
    assert.equal(envoiSuspendu(suspendu), true);
    assert.deepEqual(etatDesCanaux([suspendu], "discussion", true), { ton: "attention", libelle: "1 à vérifier" });
    assert.deepEqual(etatDesCanaux([canal()], "discussion", true), { ton: "ok", libelle: "1 branché" });
    // Un refus du téléphone, lui, se lit déjà sur le compteur ; un canal coupé, sur son motif.
    assert.equal(envoiSuspendu(canal({ echecsDeSuite: 2, dernierEnvoiLe: "2026-10-08T13:00:00.000Z" })), false);
    assert.equal(envoiSuspendu(canal({ actif: false, dernierEnvoiLe: "2026-10-08T13:00:00.000Z" })), false);
    // ⚠️  Pour les téléphones seulement : un salon rallumé garde la date d'un ancien refus sans que cela veuille rien dire.
    assert.equal(envoiSuspendu(canal({ genre: "teams", dernierEnvoiLe: "2026-10-08T13:00:00.000Z" })), false);
    assert.match(source("components/ia/connecteurs-canaux.tsx"), /if \(envoiSuspendu\(canal\)\) return \{ ton: "attention", libelle: "Envoi suspendu" \};/);
  });

  test("un téléphone coupé par STOP compte parmi ce qui est « à vérifier », comme un salon coupé d'office", () => {
    const stop = canal({ actif: false, coupeMotif: MOTIF_ARRET, apercu: "numéro effacé" });
    assert.deepEqual(etatDesCanaux([canal(), stop], "discussion", true), { ton: "attention", libelle: "1 à vérifier" });
    assert.deepEqual(etatDesCanaux([canal()], "automatisation", true), { ton: "neutre", libelle: "À brancher" }, "un téléphone est un salon, pas une automatisation");
  });
});

describe("ce que la base tient d'elle-même", () => {
  const sql = lire("launcher/migrations/069_whatsapp.up.sql");

  test("un code ne peut pas valoir plus d'une heure, quoi qu'écrive le code", () => {
    assert.match(sql, /CHECK \(expire_le > cree_le AND expire_le <= cree_le \+ interval '1 hour'\)/);
    assert.match(sql, /code_empreinte varchar\(64\) NOT NULL UNIQUE,/);
    // Aucune colonne ne porte le code lui-même.
    assert.equal(/^\s*code\s+(varchar|text)/m.test(sql), false);
  });

  test("un destinataire ne peut pas désigner le canal d'une AUTRE entreprise, et n'a qu'un canal par entreprise", () => {
    assert.match(sql, /ADD CONSTRAINT connecteurs_canaux_id_tenant_key UNIQUE \(id, tenant_id\);/);
    assert.match(sql, /FOREIGN KEY \(canal_id, tenant_id\) REFERENCES connecteurs_canaux\(id, tenant_id\) ON DELETE CASCADE/);
    assert.match(sql, /CONSTRAINT whatsapp_destinataires_un_par_entreprise UNIQUE \(tenant_id, empreinte\),/);
  });

  test("⚠️  le journal survit au canal : supprimer puis recréer ne remet pas le compteur du mois à zéro", () => {
    assert.match(sql, /FOREIGN KEY \(canal_id, tenant_id\) REFERENCES connecteurs_canaux\(id, tenant_id\) ON DELETE SET NULL \(canal_id\)/);
    assert.match(sql, /tenant_id\s+uuid NOT NULL REFERENCES tenants\(id\) ON DELETE CASCADE,\s*canal_id\s+uuid,/);
    // Ni texte ni numéro dans le journal.
    const journal = sql.slice(sql.indexOf("CREATE TABLE whatsapp_messages"), sql.indexOf("CREATE INDEX whatsapp_messages_plafond_idx"));
    const colonnes = [...journal.matchAll(/^  ([a-z_]+)\s+(?:bigint|uuid|varchar|timestamptz|boolean)/gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ["id", "tenant_id", "canal_id", "wamid", "nature", "envoye_le", "etat", "etat_le", "erreur", "categorie", "facturable"]);
  });

  test("un canal WhatsApp n'a pas de clé de signature, et le retour arrière échoue tant qu'il en reste un", () => {
    assert.match(sql, /CHECK \(genre <> 'whatsapp' OR cle_chiffree IS NULL\);/);
    assert.match(sql, /ALTER TABLE connecteurs_canaux DROP CONSTRAINT connecteurs_canaux_genre_check;/, "sans IF EXISTS : une contrainte renommée doit faire échouer");
    const retour = lire("launcher/migrations/069_whatsapp.down.sql");
    assert.match(retour, /CHECK \(genre IN \('slack', 'discord', 'google_chat', 'teams', 'webhook'\)\);/);
    assert.match(retour, /nodeos_bootstrap/);
  });
});

describe("ce qui est écrit ailleurs dit la même chose", () => {
  test("« pas encore » : prévenir l'équipe disparaît là où c'est ouvert ; écrire aux clients reste, pour une autre raison", () => {
    const equipe = PAS_ENCORE.find((p) => p.nom === "WhatsApp, pour prévenir votre équipe");
    const clients = PAS_ENCORE.find((p) => p.nom === "WhatsApp, pour écrire à vos clients");
    assert.equal(equipe?.saufSiOuvert, "whatsapp");
    assert.match(equipe?.pourquoi ?? "", /pas encore éprouvé sur de vrais téléphones/);
    assert.equal(clients?.saufSiOuvert, undefined);
    assert.match(clients?.pourquoi ?? "", /Ce n'est pas fait\./);
    // Plus aucune ligne ne dit « exige un compte Meta Business vérifié » comme seule raison.
    assert.equal(PAS_ENCORE.some((p) => p.nom === "WhatsApp, en envoi automatique"), false);
    // Jamais « à l'essai », « en cours », ni « nous sommes prévenus » : rien de cela n'est vrai.
    for (const p of [equipe, clients]) assert.equal(/en cours d'essai|nous sommes prévenus/.test(JSON.stringify(p)), false);
  });

  test("la page de confiance : deux lignes, toutes deux « bientôt »", () => {
    const lignes = CONNECTEURS.filter((c) => /WhatsApp/.test(c.nom));
    assert.deepEqual(lignes.map((c) => [c.nom, c.etat]), [["WhatsApp, pour prévenir votre équipe", "bientot"], ["WhatsApp, pour écrire à vos clients", "bientot"]]);
    assert.match(lignes[0].texte, /s'inscrit lui-même, depuis son téléphone, et en sort en répondant STOP — son numéro est alors effacé/);
  });

  test("⚠️  Meta est NOTRE sous-traitant — inscrit avant le premier message — et pas un service que le client branche", () => {
    const meta = SOUS_TRAITANTS.find((s) => /WhatsApp/.test(s.nom));
    assert.ok(meta, "absent de la liste des sous-traitants");
    assert.equal(meta.nom, "WhatsApp Ireland Limited (groupe Meta)");
    assert.equal(meta.horsUe, true);
    assert.match(meta.donnees, /Le numéro de téléphone de la personne inscrite/);
    assert.match(meta.donnees, /Ni adresse e-mail ni téléphone d'un client/);
    assert.match(meta.garantie ?? "", /se retire en répondant STOP : son numéro est alors effacé/);
    assert.equal(SERVICES_CONNECTES.some((s) => /WhatsApp/.test(s.nom)), false);
    const politique = source("app/(legal)/politique-confidentialite/page.tsx");
    assert.match(politique, /Si vous vous inscrivez aux notifications WhatsApp de votre entreprise/);
    assert.match(politique, /jusqu'à ce que vous répondiez STOP — il est alors effacé aussitôt/);
    assert.match(politique, /La trace des messages : 90 jours/);
    // La durée annoncée est celle de la purge.
    assert.match(lire("ops/purger-donnees-perimees.sh"), /WHATSAPP_JOURS="\$\{WHATSAPP_JOURS:-90\}"/);
    assert.match(lire("ops/purger-donnees-perimees.sh"), /whatsapp_messages:envoye_le < now\(\) - interval '\$WHATSAPP_JOURS days'/);
  });

  test("la vitrine et son brief ne vendent pas ce qui n'existe pas", () => {
    const vitrine = source("config/vitrine.ts");
    assert.match(vitrine, /les notifications de votre équipe sur WhatsApp \(écrites, pas encore éprouvées sur de vrais téléphones\), l'envoi automatique de messages WhatsApp à vos clients,/);
    const debut = vitrine.indexOf("Ce qui n'existe pas encore :");
    assert.ok(debut > 0 && vitrine.indexOf("les notifications de votre équipe sur WhatsApp") > debut, "sous « ce qui n'existe pas encore »");
    const brief = lire("docs/brief-vitrine.md");
    assert.match(brief, /\*\*WhatsApp pour prévenir l'équipe\*\* \(écrit le 8 octobre 2026\) : \*\*« en\s+préparation », fermé à tous par défaut\*\* \(`WHATSAPP_ESPACES`\)/);
    assert.match(brief, /On ne vend jamais « écrivez à vos\s+clients sur WhatsApp »/);
  });

  test("les huit réglages sont dans le modèle, dans les DEUX fichiers compose, et l'outil pose ceux qui se saisissent", () => {
    const noms = ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_ESPACES", "WHATSAPP_PLAFOND_MENSUEL", "WHATSAPP_MODELE"];
    const modele = lire(".env.example");
    for (const nom of noms) {
      // Vides dans le modèle : rien n'est ouvert, ni réglé, par défaut.
      assert.match(modele, new RegExp(`^${nom}=$`, "m"), `${nom} dans .env.example`);
      // ⚠️  Une variable absente du fichier compose n'arrive jamais dans le conteneur.
      for (const compose of ["docker-compose.prod.yml", "docker-compose.yml"]) {
        assert.ok(lire(compose).includes(`      ${nom}: \${${nom}:-}`), `${nom} dans ${compose}`);
      }
    }
    // Tous ceux que le code lit sont dans la liste — et aucun autre.
    const lus = new Set([...source("lib/connecteurs/whatsapp/reglages.ts").matchAll(/WHATSAPP_[A-Z_]+/g)].map((m) => m[0]));
    assert.deepEqual([...lus].sort(), [...noms].sort());
    const outil = lire("ops/set-vps-keys.sh");
    for (const nom of noms.filter((n) => n !== "WHATSAPP_MODELE")) assert.ok(outil.includes(`|${nom}"`), `${nom} dans set-vps-keys.sh`);
    // Sa forme est vérifiée avant d'être écrite : un numéro de téléphone collé à la place de l'identifiant est refusé.
    assert.match(outil, /WHATSAPP_PHONE_NUMBER_ID\|WHATSAPP_BUSINESS_ACCOUNT_ID\)\s+if ! printf '%s' "\$valeur" \| grep -Eq '\^\[0-9\]\{5,25\}\$'; then/);
  });

  test("la procédure existe, et ses commandes aussi", () => {
    const procedure = lire("ops/WHATSAPP.md");
    for (const commande of ["./ops/whatsapp.sh", "./ops/whatsapp.sh modele", "ESSAIS=whatsapp ./ops/essai-connecteurs.sh", "./ops/set-vps-keys.sh WHATSAPP_PHONE_NUMBER_ID WHATSAPP_BUSINESS_ACCOUNT_ID WHATSAPP_ACCESS_TOKEN WHATSAPP_APP_SECRET WHATSAPP_VERIFY_TOKEN"]) {
      assert.ok(procedure.includes(commande), commande);
    }
    assert.match(procedure, /https:\/\/node-os\.fr\/api\/whatsapp\/webhook/);
    assert.match(procedure, /\*\*Jamais vue sur un vrai téléphone\*\*/);
    // L'outil de l'exploitant n'envoie aucun paramètre, et n'affiche aucun secret.
    const outil = lire("ops/whatsapp.sh");
    assert.match(outil, /\$LAUNCHER_URL\/api\/internal\/whatsapp/);
    assert.equal(/WHATSAPP_ACCESS_TOKEN|WHATSAPP_APP_SECRET/.test(outil), false);
    assert.match(outil, /printf "  Déclarer le modèle chez Meta \? \(oui\/non\) → "/, "un geste chez un tiers attend un oui");
    assert.match(lire("README.md"), /\[`ops\/WHATSAPP\.md`\]\(ops\/WHATSAPP\.md\)/);
  });

  test("la cartographie de la base nomme les trois tables, et ce qui est un secret", () => {
    const carto = lire("ops/cartographier-base.py");
    for (const table of ["whatsapp_invitations", "whatsapp_destinataires", "whatsapp_messages"]) assert.ok(carto.includes(`("${table}", "`), table);
    assert.match(carto, /connecteurs_canaux\.adresse_chiffree \(canal WhatsApp\)", "Le NUMÉRO DE TÉLÉPHONE d'une personne/);
  });
});
