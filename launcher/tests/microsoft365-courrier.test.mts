import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

import {
  ACCES_REFUSE,
  EXPEDITEUR_REFUSE,
  JETON_REFUSE,
  QUOTA_D_ENVOI,
  SANS_BOITE,
  TROP_LOURD,
  fauxGraph,
} from "./donnees/faux-graph";
import { lireMime } from "./donnees/lire-mime";

const {
  CORPS_MAX,
  PIECES_MAX_OCTETS,
  PORTEE_ENVOI,
  MessageRefuse,
  adresseSure,
  composer,
  corpsDeRequete,
  envoyer,
  identifiantDeMessage,
  issueDuRefus,
  nomDePiece,
} = await import("@/lib/microsoft365/courrier");
const { clientGraph } = await import("@/lib/microsoft365/graph");
const { ErreurDeFournisseur } = await import("@/lib/comptes-relies/erreurs");

/**
 * L'envoi d'un e-mail depuis une boîte Microsoft 365.
 *
 * Ce fichier tient ce que le module promet : un message qu'un serveur de
 * messagerie lit comme nous l'avons écrit, un seul envoi pour tous, un refus
 * dit avec sa cause — et rien qui parte d'une autre adresse que la boîte.
 */

const BOITE = "paul.durand@atelier-essai.fr";
const message = (plus: Record<string, unknown> = {}) => ({
  de: BOITE,
  a: ["client@menuiserie-martin.fr"],
  objet: "Votre devis DEV-2026-00042",
  html: "<p>Bonjour,</p><p>Voici le devis demandé — à très bientôt.</p>",
  texte: "Bonjour,\nVoici le devis demandé — à très bientôt.",
  identifiant: "6f2c1b9e-0d6a-4f0e-9a51-2a8f5f1c7d10@atelier-essai.fr",
  ...plus,
});

describe("ce qu'on demande à Microsoft pour envoyer", () => {
  test("⚠️  le droit d'ENVOYER, et rien qui permette de lire la boîte", () => {
    assert.equal(PORTEE_ENVOI, "Mail.Send");
  });
});

describe("le message, tel qu'un serveur de messagerie le lit", () => {
  test("un expéditeur, les destinataires une fois chacun, l'objet et les deux corps", async () => {
    const lu = lireMime(
      await composer(
        message({
          a: ["Client@Menuiserie-Martin.fr", "client@menuiserie-martin.fr", "compta@menuiserie-martin.fr"],
          cc: ["associe@atelier-essai.fr", "compta@menuiserie-martin.fr"],
        }),
      ),
    );
    assert.deepEqual(lu.de, [BOITE]);
    assert.deepEqual(lu.a, ["client@menuiserie-martin.fr", "compta@menuiserie-martin.fr"]);
    assert.deepEqual(lu.cc, ["associe@atelier-essai.fr"], "une adresse déjà en destinataire n'est pas répétée en copie");
    assert.deepEqual([lu.occurrences.from, lu.occurrences.to, lu.occurrences.cc, lu.occurrences.subject], [1, 1, 1, 1]);
    assert.equal(lu.objet, "Votre devis DEV-2026-00042");
    assert.equal(lu.html, "<p>Bonjour,</p><p>Voici le devis demandé — à très bientôt.</p>");
    assert.equal(lu.texte?.trim(), "Bonjour,\nVoici le devis demandé — à très bientôt.");
    assert.equal(lu.enTetes["mime-version"], "1.0");
  });

  test("les accents de l'objet passent — encodés, puis relus tels quels", async () => {
    const lu = lireMime(await composer(message({ objet: "Relance : facture n° 2026-118 échue le 3 août — à régler" })));
    assert.equal(lu.objet, "Relance : facture n° 2026-118 échue le 3 août — à régler");
  });

  test("⚠️  un objet ne peut pas glisser un en-tête : ni copie cachée, ni second destinataire", async () => {
    const mime = await composer(message({ objet: "Devis\r\nBcc: pirate@exemple.fr\r\nTo: autre@exemple.fr" }));
    const lu = lireMime(mime);
    assert.deepEqual(lu.cci, []);
    assert.deepEqual(lu.a, ["client@menuiserie-martin.fr"]);
    assert.equal(lu.occurrences.bcc, undefined);
    assert.equal(lu.occurrences.to, 1);
    assert.match(lu.objet, /^Devis Bcc: pirate@exemple\.fr To: autre@exemple\.fr$/, "le texte reste dans l'objet, sur une ligne");
  });

  test("⚠️  une adresse qui en cache une autre est refusée — avant Microsoft, et en le disant", async () => {
    for (const mauvaise of [
      "client@exemple.fr, pirate@exemple.fr",
      "client@exemple.fr\r\nBcc: pirate@exemple.fr",
      "client <pirate@exemple.fr>",
      '"client"@exemple.fr',
      "client@exemple",
      "client exemple@exemple.fr",
      "@exemple.fr",
      `${"a".repeat(250)}@exemple.fr`,
    ]) {
      assert.equal(adresseSure(mauvaise), false, mauvaise);
      await assert.rejects(composer(message({ a: [mauvaise] })), (err: unknown) => err instanceof MessageRefuse && err.code === "adresse", mauvaise);
      await assert.rejects(composer(message({ cc: [mauvaise] })), (err: unknown) => err instanceof MessageRefuse && err.code === "adresse", mauvaise);
    }
    assert.equal(adresseSure("jean-pierre.o'neil+devis@sous.domaine-client.fr"), true);
    await assert.rejects(composer(message({ de: "paul durand@atelier-essai.fr" })), (err: unknown) => err instanceof MessageRefuse && err.code === "adresse");
    await assert.rejects(composer(message({ a: [] })), (err: unknown) => err instanceof MessageRefuse && err.code === "vide");
  });

  test("l'identifiant du message, et le chaînage d'une réponse — c'est pour eux que le message est composé par nous", async () => {
    const neuf = lireMime(await composer(message()));
    assert.equal(neuf.enTetes["message-id"], "<6f2c1b9e-0d6a-4f0e-9a51-2a8f5f1c7d10@atelier-essai.fr>");
    assert.equal(neuf.enTetes["in-reply-to"], undefined);

    const reponse = lireMime(await composer(message({ enReponseA: "CAF=abc123@mail.gmail.com" })));
    assert.equal(reponse.enTetes["in-reply-to"], "<CAF=abc123@mail.gmail.com>");
    assert.equal(reponse.enTetes.references, "<CAF=abc123@mail.gmail.com>");
    // Des chevrons déjà présents ne sont pas doublés.
    const deja = lireMime(await composer(message({ enReponseA: "<CAF=abc123@mail.gmail.com>" })));
    assert.equal(deja.enTetes["in-reply-to"], "<CAF=abc123@mail.gmail.com>");
  });

  test("un identifiant neuf porte le domaine de la boîte, et jamais de chevrons", () => {
    const id = identifiantDeMessage("Paul.Durand@Atelier-Essai.fr");
    assert.match(id, /^[0-9a-f-]{36}@atelier-essai\.fr$/);
    assert.notEqual(identifiantDeMessage(BOITE), identifiantDeMessage(BOITE));
    assert.match(identifiantDeMessage("sans-domaine"), /@node-os\.invalid$/);
  });

  test("les pièces jointes arrivent octet pour octet, sous un nom sans chemin", async () => {
    const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(4096)]);
    const lu = lireMime(
      await composer(
        message({
          pieces: [
            { nom: "DEV-2026-00042.pdf", type: "application/pdf", contenu: pdf },
            { nom: "../../etc/Plan d'atelier — été.png", type: "image/png", contenu: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
            { nom: "notes", type: "n'importe quoi", contenu: Buffer.from("à voir") },
          ],
        }),
      ),
    );
    assert.equal(lu.pieces.length, 3);
    assert.deepEqual([lu.pieces[0].nom, lu.pieces[0].type], ["DEV-2026-00042.pdf", "application/pdf"]);
    assert.ok(lu.pieces[0].contenu.equals(pdf), "le PDF n'a pas changé d'un octet");
    assert.equal(lu.pieces[1].nom, "_.._etc_Plan d'atelier — été.png");
    assert.equal(lu.pieces[2].type, "application/octet-stream", "un type illisible devient un type neutre");
    assert.equal(lu.html, "<p>Bonjour,</p><p>Voici le devis demandé — à très bientôt.</p>", "le corps est toujours là");
  });

  test("un nom de pièce ne porte ni chemin, ni saut de ligne, ni guillemet", () => {
    assert.equal(nomDePiece("C:\\Users\\paul\\devis.pdf"), "C:_Users_paul_devis.pdf");
    assert.equal(nomDePiece('devis"\r\nContent-Type: text/html'), "devis Content-Type: text_html");
    assert.equal(nomDePiece("...cache"), "cache");
    assert.equal(nomDePiece("  "), "piece-jointe");
    assert.equal(nomDePiece("a".repeat(300)).length, 120);
  });

  test("⚠️  le compositeur n'a le droit de lire ni le disque du serveur, ni une adresse", async () => {
    // Il sait le faire quand on lui tend un chemin ; rien ne lui en tend, et
    // les deux interdictions tiennent même si cela changeait.
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/lib/microsoft365/courrier.ts", "utf8");
    assert.match(source, /disableFileAccess: true,/);
    assert.match(source, /disableUrlAccess: true,/);
    assert.equal(/\bpath:|\bhref:/.test(source), false, "aucune pièce n'est donnée par un chemin ou par une adresse");
  });

  test("le lecteur de Python lit le même message — quand il est installé", async (t) => {
    // Notre lecteur d'essai est écrit à la main : celui-ci ne l'est pas.
    const mime = await composer(
      message({
        objet: "Relance : facture n° 2026-118 — à régler",
        cc: ["associe@atelier-essai.fr"],
        enReponseA: "parent@exemple.fr",
        pieces: [{ nom: "Facture été.pdf", type: "application/pdf", contenu: Buffer.from("%PDF-1.7 contenu") }],
      }),
    );
    const python = spawnSync(
      "python3",
      [
        "-c",
        [
          "import sys, json, email, email.policy",
          "m = email.message_from_bytes(sys.stdin.buffer.read(), policy=email.policy.default)",
          "p = [x for x in m.walk() if x.get_content_disposition() == 'attachment']",
          "print(json.dumps({'de': str(m['From']), 'a': str(m['To']), 'cc': str(m['Cc']), 'objet': str(m['Subject']),",
          " 'id': str(m['Message-ID']), 'reponse': str(m['In-Reply-To']), 'defauts': [str(d) for d in m.defects],",
          " 'html': m.get_body(('html',)).get_content(), 'pieces': [[x.get_filename(), x.get_content_type(), x.get_content().decode()] for x in p]}))",
        ].join("\n"),
      ],
      { input: mime, encoding: "utf8" },
    );
    if (python.error || python.status !== 0) return t.skip("python3 absent : recoupement non fait");
    const lu = JSON.parse(python.stdout) as Record<string, unknown>;
    assert.deepEqual(lu.defauts, [], "un lecteur strict ne trouve aucun défaut de forme");
    assert.equal(lu.de, BOITE);
    assert.equal(lu.a, "client@menuiserie-martin.fr");
    assert.equal(lu.cc, "associe@atelier-essai.fr");
    assert.equal(lu.objet, "Relance : facture n° 2026-118 — à régler");
    assert.equal(lu.id, "<6f2c1b9e-0d6a-4f0e-9a51-2a8f5f1c7d10@atelier-essai.fr>");
    assert.equal(lu.reponse, "<parent@exemple.fr>");
    assert.match(String(lu.html), /Voici le devis demandé — à très bientôt\./);
    assert.deepEqual(lu.pieces, [["Facture été.pdf", "application/pdf", "%PDF-1.7 contenu"]]);
  });
});

describe("⚠️  la taille : refusée chez nous avec son chiffre, plutôt que chez Microsoft sans", () => {
  test("ce que le plafond annonce aux pièces jointes tient vraiment dans une requête", async () => {
    const tient = await composer(message({ pieces: [{ nom: "plan.bin", type: "application/octet-stream", contenu: randomBytes(PIECES_MAX_OCTETS) }] }));
    assert.ok(corpsDeRequete(tient).length <= CORPS_MAX);
    assert.ok(CORPS_MAX < 4 * 1024 * 1024, "sous la limite d'une requête chez Microsoft");
  });

  test("au-delà, le message est refusé AVANT tout appel, et la phrase donne les deux tailles", async () => {
    const lourd = await composer(message({ pieces: [{ nom: "video.bin", type: "application/octet-stream", contenu: randomBytes(2_400_000) }] }));
    assert.throws(
      () => corpsDeRequete(lourd),
      (err: unknown) => err instanceof MessageRefuse && err.code === "taille" && /3,\d Mo une fois composé/.test(err.message) && /1,8 Mo au total/.test(err.message),
    );
    const f = fauxGraph();
    await assert.rejects(envoyer(clientGraph("jeton-valide", f.transport), lourd), (err: unknown) => err instanceof MessageRefuse);
    assert.deepEqual(f.journal, [], "rien n'a été téléversé pour être refusé ensuite");
  });
});

describe("la remise à Microsoft", () => {
  test("un seul appel, au format que Microsoft attend, et le message arrive entier", async () => {
    const f = fauxGraph();
    let recu: { type?: string; corps?: string } = {};
    const graph = clientGraph("jeton-valide", async (o) => {
      recu = { type: o.enTetes["Content-Type"], corps: typeof o.corps === "string" ? o.corps : undefined };
      return f.transport(o);
    });
    const mime = await composer(message({ a: ["a@client.fr", "b@client.fr"], cc: ["c@client.fr"] }));
    await envoyer(graph, mime);

    assert.deepEqual(f.journal, ["POST /me/sendMail"], "UN envoi pour trois destinataires : Microsoft distribue d'après les en-têtes");
    assert.equal(recu.type, "text/plain");
    assert.match(recu.corps ?? "", /^[A-Za-z0-9+/]+={0,2}$/, "du base64, sans guillemets ni JSON autour");
    assert.equal(f.envoyes.length, 1);
    assert.deepEqual([f.envoyes[0].a, f.envoyes[0].cc], [["a@client.fr", "b@client.fr"], ["c@client.fr"]]);
  });

  test("⚠️  un autre expéditeur que la boîte du compte : Microsoft refuse, et la phrase dit quoi relier", async () => {
    const f = fauxGraph({ boite: "direction@atelier-essai.fr" });
    const err = await envoyer(clientGraph("jeton-valide", f.transport), await composer(message())).catch((e: unknown) => e);
    assert.ok(err instanceof ErreurDeFournisseur);
    assert.equal(err.code, "ErrorSendAsDenied");
    const issue = issueDuRefus(err, BOITE);
    assert.deepEqual([issue.issue, issue.cause], ["refuse", "boite"]);
    assert.match(issue.message, /paul\.durand@atelier-essai\.fr/);
    assert.equal(f.envoyes.length, 0);
  });
});

describe("⚠️  ce qu'un refus de Microsoft veut dire — et si le message a pu partir quand même", () => {
  const refus = async (prepare: (f: ReturnType<typeof fauxGraph>) => void, jeton = "jeton-valide", o: Parameters<typeof fauxGraph>[0] = {}) => {
    const f = fauxGraph(o);
    prepare(f);
    const err = await envoyer(clientGraph(jeton, f.transport), await composer(message())).catch((e: unknown) => e);
    assert.ok(err instanceof ErreurDeFournisseur, "un refus est levé, jamais avalé");
    return issueDuRefus(err, BOITE);
  };

  test("l'autorisation d'envoyer n'a pas été donnée : c'est la liaison qu'il faut refaire", async () => {
    const issue = await refus(() => {}, "jeton-valide", { peutEnvoyer: false });
    assert.deepEqual([issue.issue, issue.cause], ["refuse", "liaison"]);
    assert.match(issue.message, /Reliez de nouveau votre boîte/);
    assert.match(issue.message, /administrateur de votre Microsoft 365/);
  });

  test("⚠️  un quota d'envoi arrive lui aussi en 403 : ce n'est PAS une autorisation manquante", async () => {
    const issue = await refus((f) => f.forcer(QUOTA_D_ENVOI));
    assert.deepEqual([issue.issue, issue.cause], ["refuse", "attente"]);
    assert.equal(/Reliez/.test(issue.message), false, "relier de nouveau ne lèverait rien");
  });

  test("le jeton n'est pas reconnu, le compte n'a pas de boîte", async () => {
    assert.deepEqual(
      await refus(() => {}, "un-autre-jeton").then((i) => [i.issue, i.cause]),
      ["refuse", "liaison"],
    );
    const sansBoite = await refus((f) => f.forcer(SANS_BOITE));
    assert.deepEqual([sansBoite.issue, sansBoite.cause], ["refuse", "boite"]);
    assert.match(sansBoite.message, /Exchange Online/);
  });

  test("« ralentissez » donne l'attente demandée, en minutes", async () => {
    const issue = await refus((f) => f.forcer({ statut: 429, corps: { error: { code: "ApplicationThrottled" } }, attendreS: 95 }));
    assert.deepEqual([issue.issue, issue.cause], ["refuse", "attente"]);
    assert.match(issue.message, /dans 2 minutes/);
    const sans = await refus((f) => f.forcer({ statut: 429, corps: { error: { code: "TooManyRequests" } }, attendreS: null }));
    assert.match(sans.message, /dans quelques minutes/);
  });

  test("⚠️  pas de réponse, ou une erreur de SON côté : le message est PEUT-ÊTRE parti, et c'est dit", async () => {
    for (const reponse of [
      { statut: 0, corps: null, attendreS: null },
      { statut: 503, corps: { error: { code: "ServiceUnavailable" } }, attendreS: null },
      { statut: 504, corps: null, attendreS: null },
    ]) {
      const issue = await refus((f) => f.forcer(reponse));
      assert.deepEqual([issue.issue, issue.cause], ["inconnue", "microsoft"], String(reponse.statut));
      assert.match(issue.message, /peut-être parti/);
      assert.match(issue.message, /Éléments envoyés/);
    }
  });

  test("trop lourd pour Microsoft, destinataire refusé : la personne peut corriger son message", async () => {
    const lourd = await refus((f) => f.forcer(TROP_LOURD));
    assert.deepEqual([lourd.issue, lourd.cause], ["refuse", "message"]);
    const destinataire = await refus((f) => f.forcer({ statut: 400, corps: { error: { code: "ErrorInvalidRecipients" } }, attendreS: null }));
    assert.deepEqual([destinataire.issue, destinataire.cause], ["refuse", "message"]);
    assert.match(destinataire.message, /adresses de destinataire/);
  });

  test("⚠️  jamais le texte de Microsoft, qui cite des identifiants — le code seul", async () => {
    const issue = await refus((f) =>
      f.forcer({
        statut: 400,
        corps: { error: { code: "ErrorInvalidProperty", message: "Tenant 8b6ee7d6-2c1e-4c0a requête 0152da1e jeton eyJ0eXAi" } },
        attendreS: null,
      }),
    );
    assert.deepEqual([issue.issue, issue.cause], ["refuse", "nous"]);
    assert.match(issue.message, /\(ErrorInvalidProperty\)/);
    for (const fuite of ["8b6ee7d6", "0152da1e", "eyJ0eXAi", "jeton-valide"]) {
      assert.equal(issue.message.includes(fuite), false, fuite);
    }
    // Et les réponses relevées sur le vrai service gardent leur lecture.
    assert.equal(issueDuRefus(new ErreurDeFournisseur("jeton", 401, "InvalidAuthenticationToken"), BOITE).cause, "liaison");
    void JETON_REFUSE;
    void ACCES_REFUSE;
    void EXPEDITEUR_REFUSE;
  });

  test("un message refusé chez nous, ou une erreur qui n'est pas de Microsoft, ont aussi leur phrase", () => {
    const chezNous = issueDuRefus(new MessageRefuse("taille", "Trop volumineux."), BOITE);
    assert.deepEqual([chezNous.issue, chezNous.cause, chezNous.message], ["refuse", "message", "Trop volumineux."]);
    const autre = issueDuRefus(new TypeError("x is not a function"), BOITE);
    assert.deepEqual([autre.issue, autre.cause], ["refuse", "nous"]);
    assert.equal(autre.message.includes("not a function"), false);
  });
});
