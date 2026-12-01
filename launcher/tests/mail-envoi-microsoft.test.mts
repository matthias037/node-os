import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import type { BoiteExpeditrice } from "@/lib/mail/depot";
import type { EnvoiPrepare, MoyensMicrosoft } from "@/lib/mail/envoi-microsoft";
import { fauxFrappe } from "./donnees/faux-frappe-courrier";
import { ACCES_REFUSE, fauxGraph } from "./donnees/faux-graph";

const { expedierParMicrosoft, typeDePiece } = await import("@/lib/mail/envoi-microsoft");
const { CompteMailError } = await import("@/lib/mail/comptes");
const { LiaisonInutilisable } = await import("@/lib/comptes-relies/depot");
const { clientGraph } = await import("@/lib/microsoft365/graph");
const { PIECES_MAX_OCTETS } = await import("@/lib/microsoft365/courrier");

/**
 * Un envoi depuis une boîte Microsoft 365, de la demande au message enregistré.
 *
 * Deux doubles : Microsoft (`faux-graph`) et Frappe (`faux-frappe-courrier`).
 * Ce fichier tient l'ORDRE — rien n'est écrit avant d'être sûr de pouvoir
 * envoyer, rien n'est envoyé avant d'être écrit — et ce que chaque refus laisse
 * derrière lui.
 */

const TENANT = "0b003245-3a55-4d0c-9a51-2a8f5f1c7d10";
const PAUL = "7c1e2d3f-aaaa-4bbb-8ccc-000000000001";
const BOITE_ADRESSE = "paul.durand@atelier-essai.fr";
const PORTEES = ["openid", "profile", "email", "offline_access", "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/Mail.Send"];

const boite = (plus: Partial<BoiteExpeditrice> = {}): BoiteExpeditrice => ({
  id: "b0173-0001",
  adresse: BOITE_ADRESSE,
  libelle: "Paul Durand",
  compteFrappe: "paul.durand@atelier-essai.fr",
  transport: "microsoft",
  proprietaire: PAUL,
  entrant: false,
  suiviOuverture: false,
  signatureBoite: null,
  signatureExpediteur: null,
  ...plus,
});

const envoi = (plus: Partial<EnvoiPrepare> = {}): EnvoiPrepare => ({
  destinataires: ["client@menuiserie-martin.fr"],
  copies: [],
  objet: "Votre devis DEV-2026-00042",
  html: "<p>Bonjour,</p><p>Voici le devis demandé.</p>",
  document: null,
  repondA: null,
  piecesJointes: [],
  copieAExpediteur: false,
  ...plus,
});

function monde(o: { portees?: readonly string[]; graph?: Parameters<typeof fauxGraph>[0] } = {}) {
  const frappe = fauxFrappe();
  const graph = fauxGraph({ boite: BOITE_ADRESSE, ...o.graph });
  const demandes: string[] = [];
  const moyens: MoyensMicrosoft = {
    jeton: async (userId) => {
      demandes.push(userId);
      return { jeton: "jeton-valide", portees: o.portees ?? PORTEES };
    },
    graph: (jeton) => clientGraph(jeton, graph.transport),
    frappe,
    lienDuSite: (chemin) => `https://atelier.node-os.fr${chemin}`,
  };
  /** Tout ce qui s'est passé, des deux côtés, dans l'ordre — sans les lectures. */
  return { frappe, graph, moyens, demandes };
}

const refuse = (motif: RegExp) => (err: unknown) => err instanceof CompteMailError && motif.test(err.message);

describe("un envoi qui aboutit", () => {
  test("⚠️  l'ordre : le message est enregistré « en cours », PUIS remis à Microsoft, PUIS marqué envoyé", async () => {
    const { frappe, graph, moyens, demandes } = monde();
    // Le journal de Microsoft, reporté dans celui de Frappe pour lire l'ordre d'un seul coup d'œil.
    const transport = graph.transport;
    moyens.graph = (jeton) =>
      clientGraph(jeton, async (o) => {
        frappe.journal.push(`microsoft ${o.methode} ${new URL(o.adresse).pathname.replace("/v1.0", "")}`);
        return transport(o);
      });

    const r = await expedierParMicrosoft(TENANT, boite(), envoi(), moyens);

    assert.deepEqual(r, { communication: "COMM-0001", etat: "envoye", detail: null, piecesJointes: 0 });
    assert.deepEqual(frappe.journal, ["creer Communication", "microsoft POST /me/sendMail", "maj Communication COMM-0001"]);
    assert.deepEqual(demandes, [PAUL], "c'est le jeton du TITULAIRE de la boîte qui est demandé");
    assert.equal(graph.envoyes.length, 1);
  });

  test("ce qui est enregistré chez Frappe est ce qui est parti — même identifiant, même objet, même corps", async () => {
    const { frappe, graph, moyens } = monde();
    await expedierParMicrosoft(
      TENANT,
      boite(),
      envoi({ copies: ["associe@atelier-essai.fr"], document: { doctype: "Quotation", nom: "DEV-2026-00042", joindrePdf: false } }),
      moyens,
    );
    const [c] = frappe.de("Communication");
    const parti = graph.envoyes[0];

    assert.equal(c.communication_type, "Communication");
    assert.equal(c.communication_medium, "Email");
    assert.equal(c.sent_or_received, "Sent");
    assert.equal(c.sender, BOITE_ADRESSE);
    assert.equal(c.recipients, "client@menuiserie-martin.fr");
    assert.equal(c.cc, "associe@atelier-essai.fr");
    assert.equal(c.email_account, "paul.durand@atelier-essai.fr", "sans ce rattachement, le message n'apparaît dans aucune de nos listes");
    assert.deepEqual([c.reference_doctype, c.reference_name], ["Quotation", "DEV-2026-00042"], "il figure sur la fiche du devis");
    assert.equal(c.delivery_status, "Sent");
    assert.equal(c.seen, 1);
    assert.equal(c.has_attachment, 0);

    assert.equal(parti.enTetes["message-id"], `<${String(c.message_id)}>`, "Frappe garde l'identifiant sans chevrons");
    assert.match(String(c.message_id), /@atelier-essai\.fr$/);
    assert.equal(parti.objet, c.subject);
    assert.equal(parti.html, c.content);
    assert.deepEqual([parti.de, parti.a, parti.cc], [[BOITE_ADRESSE], ["client@menuiserie-martin.fr"], ["associe@atelier-essai.fr"]]);
    assert.match(parti.texte ?? "", /Voici le devis demandé\./, "une version sans mise en forme part avec");
  });

  test("le PDF du devis et les fichiers joints partent entiers ; les fichiers sont rattachés au message", async () => {
    const { frappe, graph, moyens } = monde();
    const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(2048)]);
    const plan = randomBytes(512);
    frappe.pdfs.set("Quotation/DEV-2026-00042", pdf);
    frappe.documents.set("File/f1a2b3", { file_url: "/private/files/Plan atelier.png", file_name: "Plan atelier.png", file_size: 512, is_private: 1 });
    frappe.fichiers.set("/private/files/Plan atelier.png", plan);

    const r = await expedierParMicrosoft(
      TENANT,
      boite(),
      envoi({ document: { doctype: "Quotation", nom: "DEV-2026-00042", joindrePdf: true }, piecesJointes: ["f1a2b3"] }),
      moyens,
    );

    assert.equal(r.piecesJointes, 1, "le nombre rendu compte les fichiers joints par la personne, comme pour les autres boîtes");
    const [devis, image] = graph.envoyes[0].pieces;
    assert.deepEqual([devis.nom, devis.type], ["DEV-2026-00042.pdf", "application/pdf"]);
    assert.ok(devis.contenu.equals(pdf));
    assert.deepEqual([image.nom, image.type], ["Plan atelier.png", "image/png"]);
    assert.ok(image.contenu.equals(plan));
    assert.equal(frappe.de("Communication")[0].has_attachment, 1);

    // L'historique : le fichier joint est rattaché au message, sous la forme que Frappe attend.
    const rattaches = frappe.de("File").filter((f) => f.attached_to_doctype === "Communication");
    assert.deepEqual(
      rattaches.map((f) => [f.file_url, f.file_name, f.is_private, f.attached_to_name, f.folder]),
      [["/private/files/Plan atelier.png", "Plan atelier.png", 1, "COMM-0001", "Home/Attachments"]],
    );
    // Le fichier a été demandé avec SON identifiant : plusieurs partagent une même adresse chez Frappe.
    assert.ok(frappe.journal.includes("fichier /private/files/Plan atelier.png f1a2b3"));
  });

  test("une réponse porte l'identifiant du message auquel elle répond — sinon elle sort du fil chez le client", async () => {
    const { frappe, graph, moyens } = monde();
    frappe.documents.set("Communication/COMM-PARENT", { message_id: "CAF=abc123@mail.gmail.com" });
    frappe.documents.set("Communication/COMM-SANS", { message_id: null });

    await expedierParMicrosoft(TENANT, boite(), envoi({ repondA: "COMM-PARENT" }), moyens);
    assert.equal(graph.envoyes[0].enTetes["in-reply-to"], "<CAF=abc123@mail.gmail.com>");
    assert.equal(frappe.de("Communication").find((c) => c.in_reply_to)?.in_reply_to, "COMM-PARENT", "et le fil se lit aussi chez nous");

    // Un parent sans identifiant (créé hors messagerie) : le message part quand même, sans chaînage.
    await expedierParMicrosoft(TENANT, boite(), envoi({ repondA: "COMM-SANS" }), moyens);
    assert.equal(graph.envoyes[1].enTetes["in-reply-to"], undefined);
    await expedierParMicrosoft(TENANT, boite(), envoi({ repondA: "COMM-DISPARU" }), moyens);
    assert.equal(graph.envoyes.length, 3);
  });

  test("le suivi d'ouverture : dans ce qui PART, quand le Dirigeant l'a allumé — jamais dans ce qui est enregistré", async () => {
    const sans = monde();
    await expedierParMicrosoft(TENANT, boite(), envoi(), sans.moyens);
    assert.equal(/<img/.test(sans.graph.envoyes[0].html ?? ""), false);

    const avec = monde();
    await expedierParMicrosoft(TENANT, boite({ suiviOuverture: true }), envoi(), avec.moyens);
    assert.match(
      avec.graph.envoyes[0].html ?? "",
      /<img src="https:\/\/atelier\.node-os\.fr\/api\/method\/frappe\.core\.doctype\.communication\.email\.mark_email_as_seen\?name=COMM-0001"/,
    );
    assert.equal(/<img/.test(String(avec.frappe.de("Communication")[0].content)), false);
  });

  test("« m'envoyer une copie » ajoute la boîte en copie — une fois", async () => {
    const { frappe, graph, moyens } = monde();
    await expedierParMicrosoft(TENANT, boite(), envoi({ copieAExpediteur: true }), moyens);
    assert.deepEqual(graph.envoyes[0].cc, [BOITE_ADRESSE]);
    await expedierParMicrosoft(TENANT, boite(), envoi({ copieAExpediteur: true, copies: [BOITE_ADRESSE] }), moyens);
    assert.deepEqual(graph.envoyes[1].cc, [BOITE_ADRESSE]);
    await expedierParMicrosoft(TENANT, boite(), envoi({ copieAExpediteur: true, destinataires: [BOITE_ADRESSE] }), moyens);
    assert.deepEqual(graph.envoyes[2].cc, []);
    // Et ce qui est ENREGISTRÉ dit ce qui est parti : pas une copie qui n'a pas eu lieu.
    assert.equal(frappe.de("Communication").at(-1)?.cc, undefined);
  });

  test("le type d'une pièce se lit dans son nom ; l'inconnu part sous un type neutre", () => {
    assert.equal(typeDePiece("Devis.PDF"), "application/pdf");
    assert.equal(typeDePiece("photo.chantier.JPEG"), "image/jpeg");
    assert.equal(typeDePiece("tableau.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    assert.equal(typeDePiece("script.exe"), "application/octet-stream");
    assert.equal(typeDePiece("sans-extension"), "application/octet-stream");
  });
});

describe("⚠️  ce qui refuse AVANT d'écrire quoi que ce soit", () => {
  const rienNEstEcrit = (m: ReturnType<typeof monde>) => {
    assert.equal(m.frappe.journal.some((a) => a.startsWith("creer") || a.startsWith("maj") || a.startsWith("supprimer")), false, m.frappe.journal.join(" · "));
    assert.deepEqual(m.graph.journal, [], "et Microsoft n'a rien reçu");
  };

  test("une boîte sans titulaire, un envoi sans destinataire", async () => {
    const m = monde();
    await assert.rejects(expedierParMicrosoft(TENANT, boite({ proprietaire: null }), envoi(), m.moyens), refuse(/pas de titulaire/));
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi({ destinataires: [] }), m.moyens), refuse(/Aucun destinataire/));
    rienNEstEcrit(m);
    assert.deepEqual(m.demandes, [], "le jeton n'est même pas demandé");
  });

  test("le compte n'est plus relié, ou la liaison ne vaut plus : la phrase dit qui doit faire quoi", async () => {
    const m = monde();
    m.moyens.jeton = async () => {
      throw new LiaisonInutilisable("absente", "Aucun compte Microsoft n'est relié.");
    };
    await assert.rejects(
      expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens),
      refuse(/La boîte paul\.durand@atelier-essai\.fr n'est plus reliée à un compte Microsoft 365\. Son titulaire doit la relier de nouveau/),
    );
    m.moyens.jeton = async () => {
      throw new LiaisonInutilisable("rompue", "Microsoft ne reconnaît plus cette liaison : reliez de nouveau votre compte.");
    };
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens), refuse(/Microsoft ne reconnaît plus cette liaison/));
    rienNEstEcrit(m);
  });

  test("⚠️  un compte relié pour son AGENDA seulement n'envoie pas d'e-mail", async () => {
    const m = monde({ portees: ["openid", "offline_access", "https://graph.microsoft.com/Calendars.ReadWrite"] });
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens), refuse(/L'autorisation d'envoyer des e-mails n'a pas été donnée/));
    rienNEstEcrit(m);
  });

  test("une pièce jointe introuvable : rien ne part amputé", async () => {
    const m = monde();
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi({ piecesJointes: ["disparu"] }), m.moyens), refuse(/pièce jointe est introuvable/));
    rienNEstEcrit(m);
  });

  test("le PDF du devis ne se rend pas : le message ne part pas sans lui", async () => {
    const m = monde();
    await assert.rejects(
      expedierParMicrosoft(TENANT, boite(), envoi({ document: { doctype: "Quotation", nom: "DEV-1", joindrePdf: true } }), m.moyens),
      /PDF non rendu/,
    );
    rienNEstEcrit(m);
  });

  test("trop lourd d'après la taille annoncée : refusé sans rien télécharger", async () => {
    const m = monde();
    m.frappe.documents.set("File/gros", { file_url: "/private/files/video.mp4", file_name: "video.mp4", file_size: PIECES_MAX_OCTETS + 1, is_private: 1 });
    await assert.rejects(
      expedierParMicrosoft(TENANT, boite(), envoi({ piecesJointes: ["gros"] }), m.moyens),
      refuse(/Les pièces jointes pèsent 1,8 Mo : par Microsoft 365, elles ne peuvent pas dépasser 1,8 Mo au total/),
    );
    assert.equal(m.frappe.journal.some((a) => a.startsWith("fichier")), false);
    rienNEstEcrit(m);
  });

  test("⚠️  trop lourd d'après la taille RÉELLE : celle que Frappe annonce n'engage que lui", async () => {
    const m = monde();
    m.frappe.documents.set("File/menteur", { file_url: "/private/files/plan.bin", file_name: "plan.bin", file_size: 10, is_private: 1 });
    m.frappe.fichiers.set("/private/files/plan.bin", randomBytes(PIECES_MAX_OCTETS + 200_000));
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi({ piecesJointes: ["menteur"] }), m.moyens), refuse(/pèsent 2,0 Mo/));
    rienNEstEcrit(m);
  });

  test("Frappe n'enregistre pas le message : il ne part pas", async () => {
    const m = monde();
    m.frappe.casser("creer Communication");
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens), /Frappe ne répond pas/);
    assert.deepEqual(m.graph.journal, []);
  });
});

describe("⚠️  ce que chaque issue laisse derrière elle", () => {
  test("Microsoft refuse : l'enregistrement est RETIRÉ, la personne lit pourquoi", async () => {
    const m = monde({ graph: { peutEnvoyer: false } });
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens), refuse(/Microsoft refuse l'envoi : l'autorisation d'envoyer des e-mails/));
    assert.deepEqual(m.frappe.journal, ["creer Communication", "supprimer Communication COMM-0001"]);
    assert.deepEqual(m.frappe.de("Communication"), [], "la fiche du devis ne montre pas un envoi qui n'a pas eu lieu");
  });

  test("…et s'il ne se laisse pas retirer, il est au moins marqué en erreur", async () => {
    const m = monde();
    m.graph.forcer(ACCES_REFUSE);
    m.frappe.casser("supprimer Communication");
    await assert.rejects(expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens), refuse(/Microsoft refuse l'envoi/));
    assert.equal(m.frappe.de("Communication")[0].delivery_status, "Error");
  });

  test("⚠️  Microsoft ne répond pas : l'enregistrement RESTE, « en cours », et la personne est prévenue", async () => {
    const m = monde();
    m.graph.forcer({ statut: 0, corps: null, attendreS: null });
    const r = await expedierParMicrosoft(TENANT, boite(), envoi(), m.moyens);
    assert.equal(r.etat, "inconnu");
    assert.equal(r.communication, "COMM-0001");
    assert.match(r.detail ?? "", /peut-être parti/);
    assert.equal(m.frappe.de("Communication")[0].delivery_status, "Sending", "ni « envoyé », ni effacé : on ne sait pas");
    assert.equal(m.frappe.journal.some((a) => a.startsWith("supprimer")), false, "retirer la seule trace d'un message peut-être parti serait pire");
  });

  test("le message est parti, mais Frappe ne se laisse plus écrire : l'envoi est dit réussi quand même", async () => {
    const m = monde();
    m.frappe.documents.set("File/f1", { file_url: "/private/files/a.txt", file_name: "a.txt", file_size: 3, is_private: 1 });
    m.frappe.fichiers.set("/private/files/a.txt", Buffer.from("abc"));
    m.frappe.casser("maj Communication");
    m.frappe.casser("creer File");
    const r = await expedierParMicrosoft(TENANT, boite(), envoi({ piecesJointes: ["f1"] }), m.moyens);
    assert.equal(r.etat, "envoye", "dire « échec » ferait renvoyer un message déjà reçu");
    assert.equal(m.graph.envoyes.length, 1);
    assert.equal(m.graph.envoyes[0].pieces.length, 1, "la pièce est partie, même si son rattachement à l'historique a échoué");
  });

  test("un message refusé chez nous (adresse impossible) ne laisse rien non plus", async () => {
    const m = monde();
    await assert.rejects(
      expedierParMicrosoft(TENANT, boite(), envoi({ destinataires: ['"x"@exemple.fr'] }), m.moyens),
      refuse(/n'est pas valide/),
    );
    assert.deepEqual(m.frappe.de("Communication"), []);
    assert.deepEqual(m.graph.journal, []);
  });
});

describe("l'aiguillage : tout envoi passe par une seule fonction", () => {
  const source = readFileSync("src/lib/mail/envoi.ts", "utf8");

  test("⚠️  une boîte Microsoft 365 n'atteint jamais le chemin de Frappe", () => {
    const aiguillage = source.indexOf('if (boite.transport === "microsoft") {');
    const parFrappe = source.indexOf('"frappe.core.doctype.communication.email.make"');
    assert.ok(aiguillage > 0 && parFrappe > aiguillage, "l'aiguillage précède l'appel à Frappe");
    // Entre les deux, la branche rend ou lève toujours : rien ne « tombe » dans la suite.
    const branche = source.slice(aiguillage, source.indexOf("const args: Record<string, unknown> = {"));
    assert.match(branche, /return await expedierParMicrosoft\(/);
    assert.match(branche, /throw err;\s+\}\s+\}\s*$/);
  });

  test("un envoi programmé est refusé pour une boîte Microsoft 365, au lieu de partir tout de suite", () => {
    const branche = source.slice(source.indexOf('if (boite.transport === "microsoft") {'), source.indexOf("return await expedierParMicrosoft("));
    assert.match(branche, /if \(d\.envoyerLe\) \{\s+throw new CompteMailError\(/);
  });

  test("aucun autre fichier n'appelle l'envoi de Frappe : il n'y a qu'un aiguillage à tenir", () => {
    const trouves = execFileSync("grep", ["-rlE", "communication\\.email\\.make\"", "src"], { encoding: "utf8" }).trim().split("\n");
    assert.deepEqual(trouves, ["src/lib/mail/envoi.ts"]);
  });
});
