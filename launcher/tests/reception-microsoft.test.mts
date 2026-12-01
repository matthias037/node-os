import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ACCES_REFUSE, JETON_REFUSE, fauxGraph, messageRecu } from "./donnees/faux-graph";

const {
  CHAMPS_DU_SURVOL,
  CHAMPS_MESSAGE,
  PIECES_MAX_PAR_MESSAGE,
  PIECE_MAX_OCTETS,
  PORTEE_LECTURE,
  PREFIXE_SANS_IDENTIFIANT,
  PREMIERS_MESSAGES,
  TAILLE_DE_PAGE,
  TEXTE_MAX,
  cheminDUnMessage,
  cheminDUnePiece,
  cheminDesMessages,
  cheminDesPieces,
  cheminDuPlusAncienACopier,
  cheminDuSurvol,
  contenuDePiece,
  instantDeDepart,
  ligneSure,
  lireMessages,
  lirePieces,
  nomDePieceRecue,
  octetsDe,
} = await import("@/lib/microsoft365/reception");
const { clientGraph } = await import("@/lib/microsoft365/graph");
const { ErreurDeFournisseur } = await import("@/lib/comptes-relies/erreurs");
const { CAPACITES, capaciteAccordee, porteesDApprobation, porteesPour } = await import("@/config/microsoft365");
const { USAGES } = await import("@/lib/comptes-relies/fournisseurs");
const { LIAISONS } = await import("@/lib/comptes-relies/liaisons");
const { envoiPermis, lectureDeLaBoitePermise, receptionEnEssai, receptionOuverteA } = await import("@/lib/mail/reception-ouverture");
const { ECHECS_AVANT_DE_LE_DIRE, PASTILLES_DE_RECEPTION, PHRASES_DE_RECEPTION, momentDeReception, preuveDeReception, totalDeReception } = await import("@/lib/mail/reception-vue");
const { ISSUES_DE_GESTE, MOTIFS_D_ARRET, PASSES_MANQUEES, POINTS_DE_RECEPTION, RETOURS_RECEPTION, TEXTES_RECEPTION } = await import("@/config/reception-microsoft");
const { PAS_ENCORE } = await import("@/config/connecteurs");

/**
 * Lire la boîte de réception d'une boîte Microsoft 365 : ce qu'on demande à
 * Microsoft, ce qu'on retient de ce qu'il répond, à qui c'est ouvert, et ce que
 * l'écran en dit.
 *
 * La copie elle-même — l'ordre, les pannes, les refus — est dans
 * `tests/releve.test.mts`.
 */

const racine = path.resolve(import.meta.dirname, "..");
const lire = (chemin: string) => readFileSync(path.join(racine, "..", chemin), "utf8");
const source = (chemin: string) => readFileSync(path.join(racine, "src", chemin), "utf8");
const sansCommentaires = (texte: string) => texte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const T0 = Date.parse("2026-10-06T07:00:00Z");
const T = (n: number) => T0 + n * 60_000;
const decode = (chemin: string) => new URL(`https://graph.microsoft.com/v1.0${chemin}`);

describe("⚠️  ce qu'on demande à Microsoft pour lire une boîte", () => {
  const RECEPTION = CAPACITES.find((c) => c.id === "reception")!;
  const GRAPH = "https://graph.microsoft.com/";
  const courtes = (portees: readonly string[]) => portees.map((p) => p.replace(GRAPH, "")).sort();

  test("le droit de LIRE, et rien qui permette de modifier, de déplacer ou de supprimer", () => {
    assert.equal(PORTEE_LECTURE, "Mail.Read");
    assert.deepEqual(RECEPTION.portees, ["Mail.Read"]);
    assert.equal(RECEPTION.reglage, "MICROSOFT365_RECEPTION_ESPACES");
    assert.equal(RECEPTION.ponctuelle, undefined, "elle doit pouvoir se renouveler : la relève tourne toutes les cinq minutes");
    // Aucune fonction du produit ne demande d'écrire dans une boîte.
    for (const c of CAPACITES) assert.equal(c.portees.some((p) => /Mail\.ReadWrite|MailboxSettings|full_access/i.test(p)), false, c.id);
  });

  test("recevoir emporte ENVOYER — une seule demande, les deux autorisations", () => {
    const demande = courtes(LIAISONS.microsoft.portees({ usage: "reception" }));
    assert.deepEqual(demande, ["Mail.Read", "Mail.Send", "User.Read", "email", "offline_access", "openid", "profile"].sort());
    assert.equal(new Set(demande).size, demande.length, "rien n'est demandé deux fois");
  });

  test("⚠️  relier sa boîte pour ENVOYER ne demande pas de la lire, ni son agenda", () => {
    assert.equal(courtes(LIAISONS.microsoft.portees({ usage: "courrier" })).includes("Mail.Read"), false);
    assert.equal(courtes(LIAISONS.microsoft.portees({ usage: "agenda" })).some((p) => p.startsWith("Mail.")), false);
    assert.equal(courtes(LIAISONS.microsoft.portees({ usage: "rendezvous" })).some((p) => p.startsWith("Mail.")), false);
    assert.equal(courtes(porteesPour("courrier")).includes("Mail.Read"), false);
  });

  test("ce qui était accordé est redemandé avec le reste : relier son agenda ne fait pas perdre la réception", () => {
    const deja = ["openid", "User.Read", "Mail.Send", "Mail.Read"];
    const agenda = courtes(LIAISONS.microsoft.portees({ usage: "agenda", dejaAccordees: deja }));
    assert.ok(agenda.includes("Mail.Read") && agenda.includes("Mail.Send") && agenda.includes("Calendars.ReadWrite"));
    // Et l'inverse : demander la réception ne fait pas perdre l'agenda.
    const reception = courtes(LIAISONS.microsoft.portees({ usage: "reception", dejaAccordees: ["Calendars.ReadWrite"] }));
    assert.ok(reception.includes("Calendars.ReadWrite") && reception.includes("Mail.Read") && reception.includes("Mail.Send"));
  });

  test("l'administrateur approuve la lecture là où elle est ouverte, et pas ailleurs", () => {
    assert.ok(courtes(porteesDApprobation(["courrier", "reception"])).includes("Mail.Read"));
    assert.equal(courtes(porteesDApprobation(["courrier", "agenda"])).includes("Mail.Read"), false);
  });

  test("« reception » est le sixième usage d'une liaison — et Google n'en fait rien de plus qu'un agenda", () => {
    assert.deepEqual([...USAGES], ["agenda", "courrier", "contacts", "fichiers", "rendezvous", "reception", "dossiers"]);
    const google = LIAISONS.google.portees({ usage: "reception" });
    // « email » (qui dit QUI se relie) n'est pas une autorisation de lire du courrier.
    assert.equal(google.some((p) => /gmail|mail\.google/i.test(p)), false);
    // Au retour, l'usage n'est admis que chez Microsoft : un état forgé pour Google ne mène nulle part.
    assert.match(source("lib/comptes-relies/retour.ts"), /if \(usage === "reception"\) return fournisseur === "microsoft" && receptionOuverteA\(tenantId\);/);
  });

  test("pouvoir lire n'est pas « avoir relié » : il faut l'autorisation nommée, et celle d'envoyer", () => {
    assert.equal(lectureDeLaBoitePermise(["openid", "Mail.Send", "User.Read"]), false);
    assert.equal(lectureDeLaBoitePermise(["https://graph.microsoft.com/Mail.Read"]), true);
    assert.equal(lectureDeLaBoitePermise(["mail.read"]), true, "Microsoft ne garantit pas la casse");
    assert.equal(lectureDeLaBoitePermise(["Mail.ReadBasic"]), false);
    assert.equal(envoiPermis(["Mail.Read"]), false);
    assert.equal(envoiPermis(["Mail.Send", "User.Read"]), true);
    assert.equal(capaciteAccordee(["Mail.Read"], RECEPTION), true);
  });
});

describe("les adresses demandées à Microsoft", () => {
  test("⚠️  la boîte de RÉCEPTION, et elle seule : ni les brouillons, ni les envois, ni les autres dossiers", () => {
    for (const chemin of [cheminDesMessages(T(1)), cheminDuSurvol(T(1)), cheminDuPlusAncienACopier()]) {
      assert.ok(chemin.startsWith("/me/mailFolders/inbox/messages?"), chemin);
    }
    assert.equal(/\/me\/messages\?|sentitems|drafts|\/users\//i.test(source("lib/microsoft365/reception.ts")), false);
  });

  test("les messages reçus depuis un instant : borne INCLUSE, à la seconde, du plus ancien au plus récent", () => {
    const u = decode(cheminDesMessages(Date.parse("2026-10-06T07:31:05.987Z")));
    assert.equal(u.searchParams.get("$filter"), "receivedDateTime ge 2026-10-06T07:31:05Z");
    assert.equal(u.searchParams.get("$orderby"), "receivedDateTime asc");
    assert.equal(u.searchParams.get("$top"), String(TAILLE_DE_PAGE));
    assert.equal(u.searchParams.get("$select"), CHAMPS_MESSAGE);
    assert.equal(TAILLE_DE_PAGE, 10, "chaque message arrive avec son texte : une page reste légère");
  });

  test("on ne demande que ce qu'on copie — et les en-têtes, sans lesquels aucune réponse ne retrouve son fil", () => {
    assert.deepEqual(
      CHAMPS_MESSAGE.split(",").sort(),
      ["body", "ccRecipients", "from", "hasAttachments", "id", "internetMessageHeaders", "internetMessageId", "isDraft", "receivedDateTime", "sender", "subject", "toRecipients"].sort(),
    );
    assert.equal(/bccRecipients|categories|flag|isRead|importance|bodyPreview/.test(CHAMPS_MESSAGE), false);
  });

  test("le survol : les mêmes messages, les plus récents d'abord, SANS leur texte ni leurs en-têtes", () => {
    const u = decode(cheminDuSurvol(T(1)));
    assert.equal(u.searchParams.get("$filter"), "receivedDateTime ge 2026-10-06T07:01:00Z");
    assert.equal(u.searchParams.get("$orderby"), "receivedDateTime desc");
    assert.equal(u.searchParams.get("$top"), "100");
    assert.deepEqual(CHAMPS_DU_SURVOL.split(",").sort(), ["from", "id", "internetMessageId", "isDraft", "receivedDateTime", "sender"]);
    assert.equal(/body|subject|internetMessageHeaders|Recipients/.test(CHAMPS_DU_SURVOL), false);
  });

  test("d'où part la première relève : la date du centième message le plus récent", () => {
    assert.equal(PREMIERS_MESSAGES, 100);
    const u = decode(cheminDuPlusAncienACopier());
    assert.deepEqual(
      [u.searchParams.get("$orderby"), u.searchParams.get("$top"), u.searchParams.get("$skip"), u.searchParams.get("$select"), u.searchParams.get("$filter")],
      ["receivedDateTime desc", "1", "99", "receivedDateTime", null],
    );
    assert.equal(decode(cheminDuPlusAncienACopier(1)).searchParams.get("$skip"), "0");
    assert.equal(decode(cheminDuPlusAncienACopier(0)).searchParams.get("$skip"), "0");
    assert.equal(instantDeDepart({ value: [{ receivedDateTime: "2026-10-06T07:05:00Z" }] }), T(5));
    // Moins de cent messages dans la boîte : tout est copié.
    for (const rien of [{ value: [] }, {}, null, { value: [{}] }, { value: [{ receivedDateTime: "hier" }] }, "texte"]) assert.equal(instantDeDepart(rien), 0);
  });

  test("⚠️  un identifiant de Microsoft n'entre jamais tel quel dans un chemin : il porte des « / », des « = », des « + »", () => {
    const id = "AAMkAD/x=y+z ?#";
    for (const chemin of [cheminDesPieces(id), cheminDUnePiece(id, id), cheminDUnMessage(id)]) {
      assert.equal(chemin.includes("AAMkAD/x"), false, chemin);
      assert.ok(chemin.includes("AAMkAD%2Fx%3Dy%2Bz%20%3F%23"), chemin);
    }
    assert.equal(cheminDUnePiece("m", "p"), "/me/messages/m/attachments/p");
    assert.equal(decode(cheminDUnMessage("m")).searchParams.get("$select"), CHAMPS_MESSAGE);
    // La liste des pièces ne demande PAS leur contenu : il se lit une pièce à la fois, quand on sait qu'on la copie.
    assert.equal(decode(cheminDesPieces("m")).searchParams.get("$select"), "id,name,contentType,size,isInline");
  });
});

describe("à travers le vrai client, devant une fausse boîte", () => {
  const client = (o: Parameters<typeof fauxGraph>[0] = {}) => {
    const faux = fauxGraph({ pageDe: 10, ...o });
    return { faux, graph: clientGraph("jeton-valide", faux.transport) };
  };

  test("la liste suit les pages jusqu'à la limite demandée, et rend les en-têtes", async () => {
    const { faux, graph } = client();
    for (let n = 1; n <= 25; n++) faux.recus.push(messageRecu(n, { internetMessageHeaders: [{ name: "In-Reply-To", value: `<origine-${n}@x.fr>` }] }));
    const tout = await graph.lister<{ id: string; internetMessageHeaders?: unknown[]; body?: unknown }>(cheminDesMessages(T(3)), { max: 30 });
    assert.equal(tout.length, 23, "à partir du troisième, borne incluse");
    assert.equal(tout[0].id, "AAMk-0003");
    assert.equal(tout.at(-1)?.id, "AAMk-0025");
    assert.ok(tout.every((m) => Array.isArray(m.internetMessageHeaders) && m.body), "le texte et les en-têtes sont là : ils ont été demandés");
    assert.equal((await graph.lister(cheminDesMessages(T(3)), { max: 12 })).length, 12);
    assert.ok(faux.journal.every((a) => a === "GET /me/mailFolders/inbox/messages"));
  });

  test("le centième message le plus récent — ou rien, si la boîte en compte moins", async () => {
    const { faux, graph } = client();
    for (let n = 1; n <= 130; n++) faux.recus.push(messageRecu(n));
    assert.equal(instantDeDepart(await graph.appeler("GET", cheminDuPlusAncienACopier())), T(31), "130 messages : le centième en partant de la fin est le 31e");
    const petite = client();
    for (let n = 1; n <= 40; n++) petite.faux.recus.push(messageRecu(n));
    assert.equal(instantDeDepart(await petite.graph.appeler("GET", cheminDuPlusAncienACopier())), 0);
  });

  test("⚠️  les refus arrivent avec leur nature : l'autorisation manque, pas de boîte, jeton refusé", async () => {
    const sansDroit = client({ peutLire: false });
    await assert.rejects(sansDroit.graph.lister(cheminDesMessages(0)), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "droit" && err.statut === 403);
    await assert.rejects(sansDroit.graph.appeler("GET", cheminDesPieces("m")), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "droit");
    const sansBoite = client({ boite: null });
    await assert.rejects(sansBoite.graph.lister(cheminDesMessages(0)), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "boite");
    const { faux, graph } = client();
    faux.forcer(JETON_REFUSE);
    await assert.rejects(graph.lister(cheminDesMessages(0)), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "jeton");
    faux.forcer(ACCES_REFUSE);
    await assert.rejects(graph.appeler("GET", cheminDuPlusAncienACopier()), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "droit");
  });

  test("les pièces : leur liste sans contenu, puis le contenu d'UNE pièce, en base64", async () => {
    const { faux, graph } = client();
    const contenu = Buffer.from("%PDF-1.4 essai").toString("base64");
    faux.recus.push(messageRecu(1, { hasAttachments: true, pieces: [{ id: "p1", name: "devis.pdf", contentType: "application/pdf", size: 14, isInline: false, contentBytes: contenu }] }));
    const liste = await graph.appeler("GET", cheminDesPieces("AAMk-0001"));
    assert.equal(JSON.stringify(liste).includes(contenu), false, "la liste ne porte pas le contenu");
    assert.deepEqual(lirePieces(liste), [{ id: "p1", nom: "devis.pdf", type: "application/pdf", taille: 14, integree: false, fichier: true }]);
    assert.equal(contenuDePiece(await graph.appeler("GET", cheminDUnePiece("AAMk-0001", "p1"))), contenu);
  });
});

describe("⚠️  ce qu'un message devient : tout y vient d'un INCONNU", () => {
  const un = (plus: Record<string, unknown>) => lireMessages([{ ...messageRecu(1), ...plus }]).messages[0];

  test("un message ordinaire", () => {
    const { messages, illisibles, ignores } = lireMessages([messageRecu(7, { hasAttachments: true })]);
    assert.deepEqual([illisibles, ignores], [0, 0]);
    assert.deepEqual(messages[0], {
      id: "AAMk-0007",
      identifiant: "message-7@menuiserie-martin.fr",
      recuLe: T(7),
      objet: "Message 7",
      expediteur: "claire@menuiserie-martin.fr",
      expediteurNom: "Claire Martin",
      destinataires: ["paul.durand@atelier-essai.fr"],
      copies: [],
      html: "<p>Bonjour, message 7.</p>",
      texte: null,
      tronque: false,
      enReponseA: [],
      avecPieces: true,
    });
  });

  test("un brouillon est écarté, une ligne sans identifiant ou sans date est comptée — jamais devinée", () => {
    const lu = lireMessages([
      messageRecu(1, { isDraft: true }),
      messageRecu(2, { id: "" }),
      { ...messageRecu(3), id: 12 },
      messageRecu(4, { receivedDateTime: "avant-hier" }),
      messageRecu(5, { receivedDateTime: null }),
      { ...messageRecu(6), id: "x".repeat(601) },
      null,
      "texte",
      messageRecu(7),
    ]);
    assert.deepEqual([lu.messages.map((m) => m.id), lu.ignores, lu.illisibles], [["AAMk-0007"], 1, 7]);
  });

  test("⚠️  une adresse n'est gardée que si elle en a la forme : Frappe refuse le message entier pour une seule qui n'en est pas une", () => {
    const interne = un({ from: { emailAddress: { name: "Service interne", address: "/O=EXCHANGELABS/OU=EXCHANGE ADMINISTRATIVE GROUP/CN=RECIPIENTS/CN=ABC" } } });
    assert.deepEqual([interne.expediteur, interne.expediteurNom], ["", "Service interne"], "le nom reste, même sans adresse");

    const parDelegation = un({ from: { emailAddress: { address: "pas une adresse" } }, sender: { emailAddress: { name: "Marie", address: "Marie@Cabinet.FR" } } });
    assert.deepEqual([parDelegation.expediteur, parDelegation.expediteurNom], ["marie@cabinet.fr", "Marie"], "à défaut de « from », « sender » — et en minuscules");

    const copies = un({
      ccRecipients: [
        { emailAddress: { address: "undisclosed-recipients:;" } },
        { emailAddress: { address: "Jean@Atelier-Essai.fr" } },
        { emailAddress: { address: "jean@atelier-essai.fr" } },
        { emailAddress: { address: "a@b.fr, c@d.fr" } },
        { emailAddress: { address: "a@b.fr\r\nBcc: espion@ailleurs.fr" } },
        { emailAddress: { address: "<x@y.fr>" } },
        { emailAddress: {} },
        "texte",
        null,
      ],
    });
    assert.deepEqual(copies.copies, ["jean@atelier-essai.fr"], "une seule fois, et rien qui puisse ouvrir un second destinataire");
    assert.deepEqual(un({ toRecipients: "pas une liste" }).destinataires, []);
    assert.deepEqual([un({ from: undefined, sender: undefined }).expediteur, un({ from: undefined, sender: undefined }).expediteurNom], ["", null]);
  });

  test("⚠️  un objet tient sur UNE ligne, sans caractère de commande ni marque de sens d'écriture", () => {
    assert.equal(un({ subject: "Devis\r\nBcc: espion@ailleurs.fr" }).objet, "Devis Bcc: espion@ailleurs.fr");
    assert.equal(un({ subject: "  Votre\t\tdevis \u0000\u0007 2026  " }).objet, "Votre devis 2026");
    assert.equal(un({ subject: "facture\u202Efdp.exe" }).objet, "facture fdp.exe", "le retournement de texte ne passe pas");
    assert.equal(un({ subject: "a\u2028b\u2029c\u200Ed\u2066e" }).objet, "a b c d e");
    assert.equal([...un({ subject: "é".repeat(900) }).objet].length, 400);
    for (const vide of ["", "   ", null, undefined, 42, { a: 1 }]) assert.equal(un({ subject: vide }).objet, "(sans objet)");
    assert.equal(ligneSure("  a  b ", 3), "a b");
    assert.equal(ligneSure(["a"], 10), "");
  });

  test("le texte : mis en forme ou brut, jamais les deux — et coupé, en le disant, s'il est démesuré", () => {
    const brut = un({ body: { contentType: "text", content: "Bonjour,\nvoici." } });
    assert.deepEqual([brut.html, brut.texte], [null, "Bonjour,\nvoici."]);
    const html = un({ body: { contentType: "HTML", content: "<p>Bonjour</p>" } });
    assert.deepEqual([html.html, html.texte], ["<p>Bonjour</p>", null]);
    for (const vide of [{ contentType: "html", content: "   " }, { contentType: "html" }, {}, null, "texte"]) {
      const m = un({ body: vide });
      assert.deepEqual([m.html, m.texte, m.tronque], [null, null, false]);
    }
    const long = un({ body: { contentType: "html", content: "a".repeat(TEXTE_MAX + 1) } });
    assert.deepEqual([long.html?.length, long.tronque], [TEXTE_MAX, true]);
    assert.equal(un({ body: { contentType: "html", content: "a".repeat(TEXTE_MAX) } }).tronque, false);
    assert.equal(TEXTE_MAX, 500_000);
  });

  test("l'identifiant : celui du message, sans chevrons — ou, s'il n'en a pas, un qui ne peut pas être pris pour un vrai", () => {
    assert.equal(un({ internetMessageId: "  <abc@exemple.fr>  " }).identifiant, "abc@exemple.fr");
    assert.equal(un({ internetMessageId: "abc@exemple.fr" }).identifiant, "abc@exemple.fr");
    for (const sans of [undefined, "", "<>", "<a b@c>", "<a<b@c>", `<${"x".repeat(901)}@y.fr>`, 12]) {
      assert.equal(un({ internetMessageId: sans }).identifiant, `${PREFIXE_SANS_IDENTIFIANT}AAMk-0001`, String(sans));
    }
    assert.equal(PREFIXE_SANS_IDENTIFIANT, "releve-graph:");
  });

  test("à quoi il répond : « In-Reply-To » d'abord, puis « References » du plus récent au plus ancien", () => {
    const m = un({
      internetMessageHeaders: [
        { name: "Received", value: "from <x@y> by z" },
        { name: "REFERENCES", value: "<a@x.fr> <b@x.fr>\r\n <c@x.fr>" },
        { name: "in-reply-to", value: "<c@x.fr> <jamais-le-second@x.fr>" },
      ],
    });
    assert.deepEqual(m.enReponseA, ["c@x.fr", "b@x.fr", "a@x.fr"], "sans doublon : c@x.fr est cité deux fois");
    assert.deepEqual(un({ internetMessageHeaders: undefined }).enReponseA, []);
    assert.deepEqual(un({ internetMessageHeaders: [{ name: "References", value: 12 }, null, "x"] }).enReponseA, []);
    const beaucoup = un({ internetMessageHeaders: [{ name: "References", value: Array.from({ length: 30 }, (_, i) => `<r${i}@x.fr>`).join(" ") }] });
    assert.equal(beaucoup.enReponseA.length, 8, "huit au plus : une recherche bornée chez Frappe");
    assert.equal(beaucoup.enReponseA[0], "r29@x.fr");
  });

  test("« a des pièces » seulement si Microsoft le dit en toutes lettres", () => {
    for (const non of [false, undefined, "true", 1]) assert.equal(un({ hasAttachments: non }).avecPieces, false);
  });
});

describe("les pièces jointes", () => {
  test("ce qui est un fichier, une image du texte, et ce qu'on ne sait pas copier", () => {
    const lues = lirePieces({
      value: [
        { "@odata.type": "#microsoft.graph.fileAttachment", id: "a", name: "devis.pdf", contentType: "application/pdf", size: 2048, isInline: false },
        { "@odata.type": "#microsoft.graph.fileAttachment", id: "b", name: "image001.png", size: "300", isInline: true },
        { "@odata.type": "#microsoft.graph.itemAttachment", id: "c", name: "RE: échange", size: 10 },
        { "@odata.type": "#microsoft.graph.referenceAttachment", id: "d", name: "Dossier", size: 0 },
        { id: "e", name: "sans-type.bin", size: -5 },
        { id: "", name: "sans identifiant" },
        { id: "x".repeat(801), name: "identifiant démesuré" },
        null,
      ],
    });
    assert.deepEqual(
      lues.map((p) => [p.id, p.integree, p.fichier, p.taille]),
      [["a", false, true, 2048], ["b", true, true, 300], ["c", false, false, 10], ["d", false, false, 0], ["e", false, true, 0]],
    );
    // ⚠️  Une pièce dont Microsoft ne dit pas le type est TENTÉE : sans cela, toutes seraient dites « à ouvrir dans Outlook ».
    assert.equal(lues[4].fichier, true);
    for (const rien of [{}, null, { value: "x" }, "texte"]) assert.deepEqual(lirePieces(rien), []);
  });

  test("⚠️  un nom de fichier venu d'un tiers : sans chemin, sans caractère de commande, sans point en tête", () => {
    assert.equal(nomDePieceRecue("../../etc/passwd"), "_.._etc_passwd");
    assert.equal(nomDePieceRecue("C:\\Windows\\system.ini"), "C_Windows_system.ini");
    assert.equal(nomDePieceRecue(".htaccess"), "htaccess");
    assert.equal(nomDePieceRecue('bon "de" commande <1>|?*.pdf'), "bon de commande 1.pdf");
    assert.equal(nomDePieceRecue("facture\r\n.pdf"), "facture .pdf");
    assert.equal(nomDePieceRecue("devis\u202Efdp.exe"), "devis fdp.exe");
    assert.equal([...nomDePieceRecue("a".repeat(400))].length, 160);
    for (const vide of ["", "...", null, undefined, 12]) assert.equal(nomDePieceRecue(vide), "piece-jointe");
  });

  test("le contenu reste en base64 de bout en bout — et ce qui n'en est pas n'est pas remis à Frappe", () => {
    assert.equal(contenuDePiece({ contentBytes: "JVBERi0xLjQ=" }), "JVBERi0xLjQ=");
    for (const rien of [{ contentBytes: "" }, { contentBytes: "pas du base64 !" }, { contentBytes: 12 }, {}, null, { contentBytes: "abc\n" }]) assert.equal(contenuDePiece(rien), null);
    assert.deepEqual([octetsDe("QQ=="), octetsDe("QUI="), octetsDe("QUJD"), octetsDe("")], [1, 2, 3, 0]);
    assert.deepEqual([PIECE_MAX_OCTETS, PIECES_MAX_PAR_MESSAGE], [10_000_000, 20]);
  });
});

describe("⚠️  fermée par défaut, à part de l'envoi", () => {
  const ESPACE = "0b6c8f6e-1111-4222-8333-444455556666";
  const AUTRE = "9a9a9a9a-1111-4222-8333-444455556666";
  let avant: Record<string, string | undefined>;

  beforeEach(() => {
    avant = { r: process.env.MICROSOFT365_RECEPTION_ESPACES, c: process.env.MICROSOFT365_COURRIER_ESPACES };
    delete process.env.MICROSOFT365_RECEPTION_ESPACES;
    delete process.env.MICROSOFT365_COURRIER_ESPACES;
  });
  afterEach(() => {
    for (const [cle, nom] of [["r", "MICROSOFT365_RECEPTION_ESPACES"], ["c", "MICROSOFT365_COURRIER_ESPACES"]] as const) {
      if (avant[cle] === undefined) delete process.env[nom];
      else process.env[nom] = avant[cle];
    }
  });

  test("sans réglage, personne — et « ferme » le dit en toutes lettres", () => {
    assert.equal(receptionOuverteA(ESPACE), false);
    process.env.MICROSOFT365_COURRIER_ESPACES = "*";
    assert.equal(receptionOuverteA(ESPACE), false, "l'envoi ouvert à tous n'ouvre la réception à personne");
    process.env.MICROSOFT365_RECEPTION_ESPACES = "ferme";
    assert.equal(receptionOuverteA(ESPACE), false);
  });

  test("⚠️  la réception suppose l'envoi : un espace qui n'a pas l'un n'a pas l'autre", () => {
    process.env.MICROSOFT365_RECEPTION_ESPACES = ESPACE;
    assert.equal(receptionOuverteA(ESPACE), false, "la boîte n'existe que par l'envoi");
    process.env.MICROSOFT365_COURRIER_ESPACES = AUTRE;
    assert.equal(receptionOuverteA(ESPACE), false);
    process.env.MICROSOFT365_COURRIER_ESPACES = `${AUTRE}, ${ESPACE.toUpperCase()}`;
    assert.equal(receptionOuverteA(ESPACE), true);
    assert.equal(receptionOuverteA(AUTRE), false, "l'envoi ouvert à cet espace ne lui ouvre pas la réception");
  });

  test("à l'essai : nommé dans le réglage, et non couvert par l'étoile", () => {
    process.env.MICROSOFT365_COURRIER_ESPACES = "*";
    process.env.MICROSOFT365_RECEPTION_ESPACES = ESPACE;
    assert.deepEqual([receptionOuverteA(ESPACE), receptionEnEssai(ESPACE), receptionEnEssai(AUTRE)], [true, true, false]);
    process.env.MICROSOFT365_RECEPTION_ESPACES = "*";
    assert.deepEqual([receptionOuverteA(AUTRE), receptionEnEssai(AUTRE)], [true, false]);
    // Nommé pour la réception mais sans l'envoi : ni ouverte, ni « à l'essai ».
    process.env.MICROSOFT365_RECEPTION_ESPACES = ESPACE;
    process.env.MICROSOFT365_COURRIER_ESPACES = AUTRE;
    assert.deepEqual([receptionOuverteA(ESPACE), receptionEnEssai(ESPACE)], [false, false]);
  });

  test("le réglage existe, vide, dans tous les modèles — et se pose par l'outil", () => {
    assert.match(lire(".env.example"), /^MICROSOFT365_RECEPTION_ESPACES=$/m);
    for (const compose of ["docker-compose.yml", "docker-compose.prod.yml"]) {
      assert.match(lire(compose), /MICROSOFT365_RECEPTION_ESPACES: \$\{MICROSOFT365_RECEPTION_ESPACES:-\}/, compose);
    }
    const cles = lire("ops/set-vps-keys.sh");
    assert.match(cles, /\|MICROSOFT365_RECEPTION_ESPACES"/);
    // Une faute de frappe dans le réglage est refusée à la saisie, comme pour les autres.
    assert.match(cles, /MICROSOFT365_RENDEZVOUS_ESPACES\|MICROSOFT365_RECEPTION_ESPACES[|)]/);
  });

  test("le code ne lit ce réglage qu'à travers la table des fonctions : une seule porte", () => {
    const fichiers = ["lib/mail/reception-ouverture.ts", "lib/mail/releve-service.ts", "lib/mail/reception-etat.ts", "app/api/settings/messagerie/microsoft/reception/route.ts", "lib/comptes-relies/retour.ts"];
    for (const f of fichiers) assert.equal(/process\.env\.MICROSOFT365_RECEPTION_ESPACES/.test(sansCommentaires(source(f))), false, f);
    assert.match(source("lib/mail/reception-ouverture.ts"), /usageOuvert\("reception", tenantId\) && usageOuvert\("courrier", tenantId\)/);
  });
});

describe("⚠️  ce que les routes gardent", () => {
  const route = source("app/api/settings/messagerie/microsoft/reception/route.ts");
  const service = source("lib/mail/releve-service.ts");
  const depot = source("lib/mail/releve-depot.ts");

  test("chacun n'agit que sur la SIENNE : la personne vient de la session, et rien d'autre que l'action n'est lu", () => {
    assert.match(route, /const garde = await requireSession\(\);\s+if \(!garde\.ok\) return garde\.response;\s+const \{ tenantId, userId \} = garde\.session;/);
    const lu = sansCommentaires(route);
    assert.deepEqual([...lu.matchAll(/corps\.(\w+)/g)].map((m) => m[1]), ["action", "action"], "du corps de la requête, on ne lit que l'action");
    assert.equal(/searchParams|\bparams\b|isManager/.test(lu), false, "ni « pour qui », ni privilège du Dirigeant");
    assert.match(lu, /const ACTIONS = new Set\(\["activer", "maintenant", "arreter"\]\);/);
    // Bornée par personne : chaque clic lit une boîte chez Microsoft.
    assert.match(route, /const trop = await enforceRateLimit\("connecteurs", userId\);\s+if \(trop\) return trop;/);
    // Et l'écran des réglages ne reçoit que l'état de la relève de CETTE personne.
    assert.match(source("app/api/settings/messagerie/route.ts"), /reception: await etatDeMaReception\(tenantId, userId\)\.catch\(\(\) => SANS_RECEPTION\),/);
  });

  test("⚠️  au retour de Microsoft : l'autorisation de LIRE est vérifiée sur ce qu'il a rendu, avant toute mise en service", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    const branche = retour.slice(retour.indexOf('if (usage === "courrier" || usage === "reception") {'));
    const verifiee = branche.indexOf('if (!lectureDeLaBoitePermise(jetons.portees)) return vers("lecture_refusee");');
    const mise = branche.indexOf("await mettreEnService(tenantId, userId, undefined, { jeton: jetons.acces, portees: jetons.portees })");
    assert.ok(verifiee > 0 && mise > verifiee);
    // La boîte d'envoi est en place AVANT : un refus de lecture ne la défait pas.
    assert.ok(branche.indexOf("relierBoiteMicrosoft(") < verifiee);
    // La première relève est bornée, et ne s'occupe pas du rattrapage : tout est encore devant le curseur.
    assert.match(branche, /passeDeReleve\(tenantId, mise\.boiteId, \{ \.\.\.moyensReels\(\), budget: BUDGET_A_L_ECRAN, tours: 1, rattrapage: "jamais" \}\)/);
  });

  test("⚠️  on peut toujours ARRÊTER, même si la fonction a été refermée ; mettre en service ou relever, non", () => {
    const arreter = route.indexOf('if (action === "arreter") {');
    const garde = route.indexOf("if (!receptionOuverteA(tenantId)) {");
    assert.ok(arreter > 0 && garde > arreter, "l'arrêt est traité AVANT la garde d'ouverture");
    assert.ok(garde < route.indexOf("await mettreEnService(tenantId, userId)"));
    assert.ok(garde < route.indexOf('await releverPourVoir(tenantId, releve.boiteId, "toujours")'));
  });

  test("⚠️  la relève n'est mise en service que sur la boîte du compte relié — celle dont Microsoft donne l'adresse", () => {
    const mise = service.slice(service.indexOf("export async function mettreEnService"));
    const adresse = mise.indexOf("const adresse = await adresseDeLaBoite(graph);");
    const boite = mise.indexOf("const boiteId = await boiteARelever(tenantId, userId, adresse);");
    const active = mise.indexOf("await activerReleve(tenantId, userId, boiteId, new Date(depuis))");
    assert.ok(adresse > 0 && boite > adresse && active > boite);
    // Et dans la base : le titulaire, sa boîte Microsoft, à cette adresse.
    assert.match(depot, /WHERE transport = 'microsoft' AND proprietaire = \$1 AND LOWER\(adresse\) = \$2/);
    assert.match(depot, /WHERE id = \$1 AND transport = 'microsoft' AND proprietaire = \$2/);
  });

  test("⚠️  le drapeau « boîte relevée » et l'état de la relève s'écrivent dans la MÊME transaction", () => {
    for (const fonction of ["activerReleve", "arreterReleve", "arreterDOffice"]) {
      const debut = depot.indexOf(`export async function ${fonction}`);
      const corps = depot.slice(debut, depot.indexOf("\n}\n", debut));
      assert.equal(corps.match(/withTenant\(/g)?.length, 1, `${fonction} : une seule transaction`);
      assert.match(corps, /UPDATE mail_boites\s+SET entrant = (true|false)/, fonction);
      assert.match(corps, /mail_releves_microsoft/, fonction);
    }
    // Relier un AUTRE compte, ou délier le sien : la relève s'arrête au même instant.
    const comptes = source("lib/comptes-relies/depot.ts");
    assert.match(comptes, /if \(fournisseur === "microsoft"\) await arreterLesReleves\(tx, userId, MOTIFS_D_ARRET\.compte\);/);
    assert.match(comptes, /if \(supprime\.rows\[0\] && fournisseur === "microsoft"\) await arreterLesReleves\(tx, userId, MOTIFS_D_ARRET\.delie\);/);
  });

  test("le formulaire d'une boîte ne touche pas à sa réception, et la route interne ne rend que des comptes", () => {
    assert.match(source("app/api/settings/messagerie/[id]/route.ts"), /entrant: existante\.entrant,/);
    const interne = source("app/api/internal/releves-microsoft/route.ts");
    assert.match(interne, /const refus = enforceInternalToken\(request\);\s+if \(refus\) return refus;/);
    assert.deepEqual(
      [...sansCommentaires(interne).matchAll(/NextResponse\.json\(\{([^}]*)\}/g)].map((m) => m[1].trim()),
      ['error: "admin_db_not_configured"', "declenche: false, occupe: true, derniere", "declenche: true, derniere"],
    );
    assert.match(lire("ops/scheduler.sh"), /"\$LAUNCHER_URL\/api\/internal\/releves-microsoft"/);
    assert.match(lire("ops/scheduler.sh"), /RELEVES_MICROSOFT_INTERVAL="\$\{RELEVES_MICROSOFT_INTERVAL_SECONDS:-300\}"/);
  });

  test("l'état rendu à l'écran : la relève de la personne, jamais celle d'un autre — et sans curseur", () => {
    assert.match(depot, /WHERE b\.transport = 'microsoft' AND b\.proprietaire = \$1\s+ORDER BY r\.demande_le DESC\s+LIMIT 1/);
    const etat = source("lib/mail/reception-etat.ts");
    assert.match(etat, /const releve = await maReleve\(tenantId, userId\);/);
    assert.equal(/curseur/.test(depot.slice(depot.indexOf("const COLONNES"), depot.indexOf("const enEtat"))), false, "le curseur ne sort pas vers le navigateur");
    // Au Dirigeant, la liste ne dit d'une boîte qui n'est pas la sienne que « arrêtée » — pas quand, ni combien.
    assert.match(source("app/api/settings/messagerie/route.ts"), /receptionArretee: arretees\.get\(b\.id\) \?\? null,/);
    assert.match(source("components/settings/messagerie.tsx"), /b\.proprietaire === moi \? ` : \$\{b\.receptionArretee\}` : " : son titulaire doit la remettre en service\."/);
  });
});

describe("ce que l'écran dit", () => {
  const releve = {
    boiteId: "b",
    demandeLe: "2026-10-08T07:12:00.000Z",
    depuis: "2026-09-29T08:00:00.000Z",
    copies: 128,
    arretMotif: null as string | null,
    dernierePasseLe: "2026-10-08T12:05:00.000Z" as string | null,
    dernierSuccesLe: "2026-10-08T12:05:00.000Z" as string | null,
    dernierDetail: "3 messages copiés." as string | null,
    echecsDeSuite: 0,
  };
  const etat = (plus: Partial<typeof releve> | null, ouverte = true) => ({ ouverte, enEssai: false, autorisee: true, approuveLe: null, releve: plus === null ? null : { ...releve, ...plus } });

  test("un moment par situation — et rien du tout là où ce n'est pas ouvert", () => {
    assert.equal(momentDeReception(etat(null, false)), "fermee");
    assert.equal(momentDeReception(etat(null)), "a_demander");
    assert.equal(momentDeReception(etat({ dernierePasseLe: null, dernierSuccesLe: null, dernierDetail: null })), "premiere");
    assert.equal(momentDeReception(etat({})), "en_service");
    assert.equal(momentDeReception(etat({ arretMotif: MOTIFS_D_ARRET.accord })), "arretee");
    assert.equal(momentDeReception(etat({ arretMotif: MOTIFS_D_ARRET.accord }, false)), "arretee", "arrêtée d'abord : c'est ce que la personne doit lire");
    assert.equal(momentDeReception(etat({}, false)), "suspendue");
  });

  test("⚠️  « En service » ne s'affiche que sur une preuve : une relève qui a abouti, et pas trois manquées de suite", () => {
    assert.equal(momentDeReception(etat({ echecsDeSuite: ECHECS_AVANT_DE_LE_DIRE - 1 })), "en_service");
    assert.equal(momentDeReception(etat({ echecsDeSuite: ECHECS_AVANT_DE_LE_DIRE })), "en_difficulte");
    assert.equal(momentDeReception(etat({ dernierSuccesLe: null, echecsDeSuite: 1 })), "en_difficulte", "jamais abouti : pas de vert");
    assert.equal(ECHECS_AVANT_DE_LE_DIRE, 3);
    const verts = Object.entries(PASTILLES_DE_RECEPTION).filter(([, p]) => p.ton === "ok").map(([m]) => m);
    assert.deepEqual(verts, ["en_service"]);
    for (const p of Object.values(PASTILLES_DE_RECEPTION)) assert.ok(p.libelle.length <= 16, `« ${p.libelle} » : un ou deux mots`);
  });

  test("la preuve : ce que la dernière relève a fait, et quand — rien tant qu'aucune n'a tourné", () => {
    assert.equal(preuveDeReception(etat({})), "Dernière relève le 08/10/2026 à 14:05 — 3 messages copiés.");
    assert.equal(preuveDeReception(etat({ dernierDetail: null })), "Dernière relève le 08/10/2026 à 14:05.");
    assert.equal(preuveDeReception(etat({ dernierePasseLe: null })), null);
    assert.equal(preuveDeReception(etat(null)), null);
    assert.equal(totalDeReception(etat({})), "128 messages copiés depuis le 08/10/2026 à 09:12.");
    assert.equal(totalDeReception(etat({ copies: 1 })), "1 message copié depuis le 08/10/2026 à 09:12.");
    assert.equal(totalDeReception(etat({ copies: 0 })), null);
    assert.deepEqual(Object.keys(PHRASES_DE_RECEPTION).sort(), ["a_demander", "en_difficulte", "en_service", "premiere", "suspendue"]);
  });

  test("⚠️  ce qui est dit AVANT de demander : quatre points, et aucune promesse que le système ne tient pas", () => {
    assert.deepEqual(POINTS_DE_RECEPTION.map((p) => p.cle), ["copie", "boite", "fiche", "pieces"]);
    const tout = JSON.stringify([POINTS_DE_RECEPTION, TEXTES_RECEPTION, CAPACITES.find((c) => c.id === "reception"), RETOURS_RECEPTION, ISSUES_DE_GESTE, MOTIFS_D_ARRET, PASSES_MANQUEES]);
    // Les messages sont sur le site de l'entreprise, dont le Dirigeant est administrateur : « affichés à vous seul », jamais plus.
    assert.equal(/vous seul les (lisez|voyez)|personne d'autre ne (peut|pourra)|confidentiel|secret|chiffré/i.test(tout), false);
    assert.match(tout, /Affichés à vous seul/);
    assert.match(tout, /enregistrés sur l'espace de votre entreprise/);
    assert.match(tout, /sur l'espace de votre entreprise, où ils ne sont affichés qu'à vous/);
    // Ce qui ne change PAS dans Outlook, ce qui n'est pas copié, et la réponse qui va sur la fiche du document.
    assert.match(tout, /Outlook reste intact/);
    assert.match(tout, /ni ce que vous envoyez depuis Outlook/);
    assert.match(tout, /visible aussi sur la fiche du document/);
    // Arrêter : ce qui reste, et où.
    assert.match(TEXTES_RECEPTION.arret, /Les messages déjà copiés restent ici/);
    assert.match(TEXTES_RECEPTION.arret, /myapps\.microsoft\.com/);
    // Ni synchronisation, ni essai annoncé, ni alerte promise.
    assert.equal(/synchronis|en cours d'essai|nous sommes prévenus|nous regardons/i.test(tout), false);
  });

  test("chaque arrêt d'office a son motif, et il tient dans la colonne qui le garde", () => {
    assert.deepEqual(Object.keys(MOTIFS_D_ARRET).sort(), ["accord", "compte", "delie", "liaison", "sansBoite", "titulaire"]);
    for (const [cle, motif] of [...Object.entries(MOTIFS_D_ARRET), ...Object.entries(PASSES_MANQUEES)]) {
      assert.ok(motif.length > 40 && motif.length <= 300, `${cle} : ${motif.length} caractères`);
    }
    // Une relève manquée ne promet qu'une chose : un nouvel essai.
    for (const phrase of Object.values(PASSES_MANQUEES)) assert.match(phrase, /un nouvel essai aura lieu dans quelques minutes/i);
    assert.equal(RETOURS_RECEPTION.recoit.ton, "ok");
    for (const [issue, r] of Object.entries(RETOURS_RECEPTION)) if (issue !== "recoit") assert.equal(r.ton, "erreur", issue);
  });

  test("la carte : la preuve, UN geste principal, et les mots écrits une seule fois", () => {
    const carte = source("components/settings/reception-microsoft.tsx");
    assert.match(carte, /const moment = momentDeReception\(reception\);\s+if \(moment === "fermee"\) return null;/);
    assert.equal(carte.match(/variant="primary"/g)?.length, 1);
    assert.match(carte, /onClick=\{\(\) => \(reception\.autorisee \? void geste\("activer"\) : partir\(\)\)\}/);
    assert.match(carte, /window\.location\.assign\(RELIER_POUR_RECEVOIR\)/);
    assert.match(carte, /const RELIER_POUR_RECEVOIR = "\/api\/settings\/messagerie\/microsoft\/relier\?pour=reception";/);
    // On peut arrêter dès qu'une relève existe — en service, arrêtée d'office, ou suspendue.
    assert.match(carte, /\{releve \? \(\s+<Button variant="ghost" icon=\{Power\} onClick=\{\(\) => void geste\("arreter"\)\}/);
    // Le bloc de la boîte ne dit plus « les réponses arrivent dans Outlook » quand elles arrivent ici.
    const bloc = source("components/settings/boite-microsoft.tsx");
    assert.match(bloc, /\{recoit \|\| reception\.ouverte \? null : " Les réponses de vos clients arrivent dans Outlook, pas ici\."\}/);
    // Relier de nouveau une boîte dont la réception s'est arrêtée la remet en service du même geste — là où c'est ouvert.
    assert.match(bloc, /const pourRecevoir = reception\.ouverte && reception\.releve \? "&pour=reception" : "";/);
    // Chacun des deux boutons — Microsoft 365, outlook.com — le porte.
    assert.equal(bloc.match(/compte=(?:professionnel|personnel)\$\{pourRecevoir\}/g)?.length, 2);
    assert.match(bloc, /<a key=\{b\.cle\} href=\{b\.href\} className=\{CLASSE_LIEN_BOUTON\}>/);
  });

  test("la ligne « Pas encore » dit pourquoi ce n'est pas ouvert — et ne dit plus que nous ne le demandons pas", () => {
    const ligne = PAS_ENCORE.find((p) => p.saufSiOuvert === "reception-microsoft")!;
    assert.equal(ligne.nom, "Lire votre messagerie Outlook dans NØDE OS");
    assert.match(ligne.pourquoi, /pas encore éprouvé sur une vraie boîte/);
    assert.match(ligne.pourquoi, /sans rien changer dans Outlook/);
    assert.equal(/ne demandons pas/.test(ligne.pourquoi), false);
  });
});

describe("la migration 067", () => {
  const monte = lire("launcher/migrations/067_reception_microsoft.up.sql");
  const descend = lire("launcher/migrations/067_reception_microsoft.down.sql");

  test("une boîte Microsoft 365 peut être relevée — elle reste personnelle, à son titulaire", () => {
    assert.match(monte, /CHECK \(\s+transport <> 'microsoft'\s+OR \(portee = 'personnelle' AND proprietaire IS NOT NULL\)\s+\);/);
    // Le retour arrière éteint d'abord ce que l'ancienne contrainte refuserait.
    const eteint = descend.indexOf("UPDATE mail_boites SET entrant = false WHERE transport = 'microsoft' AND entrant;");
    assert.ok(eteint > 0 && eteint < descend.indexOf("ADD CONSTRAINT mail_boites_microsoft_coherent"));
    assert.match(descend, /OR \(portee = 'personnelle' AND proprietaire IS NOT NULL AND NOT entrant\)/);
    assert.match(descend, /DROP TABLE IF EXISTS mail_releves_microsoft;/);
  });

  test("⚠️  la table est cloisonnée par entreprise, et part avec la boîte", () => {
    assert.match(monte, /boite_id\s+uuid PRIMARY KEY REFERENCES mail_boites\(id\) ON DELETE CASCADE,/);
    assert.match(monte, /tenant_id\s+uuid NOT NULL REFERENCES tenants\(id\) ON DELETE CASCADE,/);
    assert.match(monte, /ALTER TABLE mail_releves_microsoft ENABLE ROW LEVEL SECURITY;\s+ALTER TABLE mail_releves_microsoft FORCE ROW LEVEL SECURITY;/);
    assert.match(monte, /CREATE POLICY tenant_isolation ON mail_releves_microsoft\s+USING \(tenant_id = app_current_tenant\(\)\)\s+WITH CHECK \(tenant_id = app_current_tenant\(\)\);/);
    assert.match(monte, /GRANT SELECT, INSERT, UPDATE, DELETE ON mail_releves_microsoft TO nodeos_app;/);
    // Aucune colonne ne peut porter un message : ni objet, ni expéditeur, ni texte.
    assert.equal(/\b(objet|sujet|subject|expediteur|sender|corps|texte|body|html)\b/i.test(sansCommentaires(monte).replace(/--.*$/gm, "")), false);
  });

  test("⚠️  le rôle d'exploitation n'y lit que de quoi savoir QUELLES boîtes relever", () => {
    const retire = monte.indexOf("REVOKE ALL ON mail_releves_microsoft FROM nodeos_admin;");
    const rend = monte.indexOf("GRANT SELECT (boite_id, tenant_id, arret_motif, derniere_passe_le, echecs_de_suite) ON mail_releves_microsoft TO nodeos_admin;");
    assert.ok(retire > 0 && rend > retire, "retirée d'abord, puis cinq colonnes rendues");
    assert.equal(/GRANT[^;]*(curseur|dernier_detail|depuis|copies)[^;]*TO nodeos_admin/.test(monte), false);
    // Et la passe de fond ne lui demande rien de plus.
    const aFaire = source("lib/mail/releve-depot.ts");
    const requete = aFaire.slice(aFaire.indexOf("export async function relevesAFaire"));
    assert.match(requete, /SELECT tenant_id, boite_id\s+FROM mail_releves_microsoft\s+WHERE arret_motif IS NULL\s+ORDER BY derniere_passe_le ASC NULLS FIRST/);
  });

  test("le sixième usage est accepté par la base, et retiré au retour arrière — les usages du code et ceux de la base sont les mêmes", () => {
    const admis = /CHECK \(usage IN \(([^)]+)\)\);/.exec(monte)?.[1].split(",").map((u) => u.trim().replace(/'/g, ""));
    // Les usages du code d'ALORS : le septième est venu avec la migration 070, qui a
    // sa propre épingle (`tests/dossiers.test.mts`).
    assert.deepEqual(admis, USAGES.filter((u) => u !== "dossiers"));
    const retire = descend.indexOf("DELETE FROM comptes_relies_etats WHERE usage = 'reception';");
    assert.ok(retire > 0 && retire < descend.lastIndexOf("ADD CONSTRAINT comptes_relies_etats_usage_check"));
    assert.match(descend, /CHECK \(usage IN \('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous'\)\);/);
    // « reception » tient dans la colonne (varchar(16)).
    for (const u of USAGES) assert.ok(u.length <= 16, u);
  });
});
