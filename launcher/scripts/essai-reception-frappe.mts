/**
 * Essai de la relève d'une boîte Microsoft 365 contre un VRAI Frappe — celui du
 * poste de développement, et lui seul.
 *
 * ── Pourquoi il existe ──────────────────────────────────────────────────────
 *
 * `npm test` et `./ops/essai-connecteurs.sh` n'ont jamais parlé à Frappe. Or
 * tout ce que la relève écrit, elle l'écrit chez lui : un droit qui manque au
 * compte de service, une date qu'il refuse, une adresse qu'il rejette ne se
 * voient que là (c'est ainsi que le refus d'envoyer un DEVIS a été trouvé, le
 * 07/10/2026). Ici, le vrai code (`lib/mail/releve`, `lib/mail/releve-frappe`)
 * écrit dans un vrai site, par la vraie API, avec le compte de service.
 *
 * Reste un double : Microsoft. Ce qu'il répond se constate sur une vraie boîte
 * (`ops/RECEPTION-MICROSOFT-365.md`).
 *
 * ── Lancement ───────────────────────────────────────────────────────────────
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-reception-frappe.sh
 *
 * ⚠️  Il REFUSE toute adresse qui n'est pas celle du poste : il crée des
 *     messages, des fichiers et un compte de messagerie. Tout ce qu'il crée
 *     porte sa marque, et il le retire en finissant — que l'essai réussisse ou
 *     non. Le rôle « NodeOS Mail Service », lui, reste : c'est celui que le
 *     produit pose de lui-même sur tout site qui a une messagerie.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import { createDocOnTarget, deleteDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { OBJET_DE_RENVOI, PREFIXE_EN_COURS, executerRattrapage, executerReleve, type MoyensDeReleve } from "@/lib/mail/releve";
import { frappeDeLaReleve } from "@/lib/mail/releve-frappe";
import type { PieceRecue } from "@/lib/microsoft365/reception";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

const baseUrl = variable("ESSAI_FRAPPE_URL");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(baseUrl)) {
  throw new Error("Cet essai n'écrit que dans le Frappe du poste de développement (http://127.0.0.1:… ou http://localhost:…).");
}
const target: FrappeTarget = { baseUrl, site: variable("ESSAI_FRAPPE_SITE"), apiKey: variable("ESSAI_FRAPPE_CLE"), apiSecret: variable("ESSAI_FRAPPE_SECRET"), dedicated: true };
/** Un devis du site, choisi par le lanceur — qui relève son état avant, et le remet après. */
const DEVIS = process.env.ESSAI_DEVIS || null;

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const MARQUE = `essai-reception-${randomBytes(4).toString("hex")}`;
const ADRESSE = `${MARQUE}@exemple-m365.fr`;
const CLIENT = `client-${MARQUE}@exemple-client.fr`;
const COLLEGUE = `collegue-${MARQUE}@exemple-m365.fr`;

// ── Un PDF valide, et un qui ne l'est pas ───────────────────────────────────
function pdfValide(): string {
  const objets = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>"];
  let corps = "%PDF-1.4\n";
  const debuts: number[] = [];
  objets.forEach((o, i) => {
    debuts.push(corps.length);
    corps += `${i + 1} 0 obj${o}endobj\n`;
  });
  const xref = corps.length;
  corps += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${debuts.map((d) => `${String(d).padStart(10, "0")} 00000 n \n`).join("")}`;
  corps += `trailer<</Size ${objets.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(corps, "latin1").toString("base64");
}
const PDF_MAL_FORME = Buffer.from("%PDF-1.7 ceci n'est pas un PDF", "latin1").toString("base64");

// ── Une boîte de réception en mémoire ───────────────────────────────────────
const T0 = Date.parse("2026-10-06T07:30:00Z"); // 09:30 à Paris
const ligne = (n: number, o: Record<string, unknown> = {}) => ({
  id: `graph-${MARQUE}-${n}`,
  internetMessageId: `<${MARQUE}-${n}@exemple-client.fr>`,
  subject: `Message ${n} — ${MARQUE}`,
  from: { emailAddress: { name: "Client Dupont", address: CLIENT } },
  toRecipients: [{ emailAddress: { name: "Moi", address: ADRESSE } }],
  ccRecipients: [],
  receivedDateTime: new Date(T0 + n * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  hasAttachments: false,
  isDraft: false,
  body: { contentType: "html", content: `<p>Bonjour, message ${n}.</p>` },
  internetMessageHeaders: [],
  ...o,
});

let boite: unknown[] = [];
const pieces = new Map<string, PieceRecue[]>();
const contenus = new Map<string, string | null>();
let panneDePiece: string | null = null;

let compte = "";
const moyens = (): MoyensDeReleve => ({
  lister: async (depuis, max) => boite.filter((l) => Date.parse(String((l as { receivedDateTime: string }).receivedDateTime)) >= depuis).slice(0, max),
  // Le survol rend les mêmes lignes, les plus récentes d'abord ; un message seul, sa ligne.
  survoler: async (depuis, max) =>
    boite
      .filter((l) => Date.parse(String((l as { receivedDateTime: string }).receivedDateTime)) >= depuis)
      .reverse()
      .slice(0, max),
  message: async (id) => boite.find((l) => (l as { id: string }).id === id) ?? null,
  pieces: async (message) => pieces.get(message) ?? [],
  contenu: async (message, piece) => {
    if (panneDePiece === piece) throw new ErreurDeFournisseur("panne", 503, "");
    return contenus.get(`${message}/${piece}`) ?? null;
  },
  frappe: frappeDeLaReleve(target, compte),
  adresse: ADRESSE,
});

interface Message {
  name: string;
  subject: string;
  sender: string | null;
  sender_full_name: string | null;
  recipients: string | null;
  cc: string | null;
  content: string | null;
  text_content: string | null;
  communication_date: string;
  sent_or_received: string;
  message_id: string | null;
  in_reply_to: string | null;
  reference_doctype: string | null;
  reference_name: string | null;
  has_attachment: 0 | 1;
  status: string | null;
  email_status: string | null;
}
const messages = () =>
  listDocsOnTarget<Message>(target, "Communication", {
    fields: [
      "name", "subject", "sender", "sender_full_name", "recipients", "cc", "content", "text_content", "communication_date",
      "sent_or_received", "message_id", "in_reply_to", "reference_doctype", "reference_name", "has_attachment", "status", "email_status",
    ],
    filters: [["email_account", "=", compte]],
    orderBy: "communication_date asc",
    limit: 100,
  });
const fichiersDe = (message: string) =>
  listDocsOnTarget<{ name: string; file_name: string; is_private: 0 | 1; file_size: number }>(target, "File", {
    fields: ["name", "file_name", "is_private", "file_size"],
    filters: [["attached_to_doctype", "=", "Communication"], ["attached_to_name", "=", message]],
    limit: 50,
  });
const contactsDeLEssai = () =>
  listDocsOnTarget<{ name: string }>(target, "Contact", { fields: ["name"], filters: [["email_id", "like", `%${MARQUE}%`]], limit: 50 });

async function main(): Promise<void> {
  console.log(`   site : ${target.site} — marque : ${MARQUE}`);
  const avant = await contactsDeLEssai();
  assert.deepEqual(avant, [], "aucune trace d'un essai précédent sous cette marque");

  try {
    await verifier("le point d'ancrage se crée, éteint dans les deux sens — comme le fait la mise en place d'une boîte", async () => {
      compte = await createDocOnTarget(target, "Email Account", {
        doctype: "Email Account", email_id: ADRESSE, email_account_name: ADRESSE,
        enable_incoming: 0, enable_outgoing: 0, create_lead_from_incoming_email: 0, send_unsubscribe_message: 0, track_email_status: 0,
      });
      assert.ok(compte);
    });

    console.log("   — un message reçu");

    await verifier("un message simple entre chez Frappe : reçu, à l'heure de Paris, rattaché à la boîte", async () => {
      boite = [ligne(1)];
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.dejaLa, b.pieces, b.piecesNonCopiees, b.aLireDansOutlook], [1, 0, 0, 0, 0]);
      assert.equal(b.curseur, T0 + 60_000);
      const [m] = await messages();
      assert.equal(m.sent_or_received, "Received");
      assert.equal(m.subject, `Message 1 — ${MARQUE}`);
      assert.equal(m.sender, CLIENT);
      assert.equal(m.sender_full_name, "Client Dupont");
      assert.equal(m.recipients, ADRESSE);
      assert.equal(m.message_id, `${MARQUE}-1@exemple-client.fr`);
      // 07:31 en temps universel = 09:31 à Paris, en octobre.
      assert.equal(String(m.communication_date).slice(0, 19), "2026-10-06 09:31:00");
      assert.equal(m.email_status, "Open");
      assert.match(m.content ?? "", /Bonjour, message 1/);
    });

    await verifier("⚠️  rejouer la passe ne recopie rien : le message est reconnu chez Frappe", async () => {
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.dejaLa], [0, 1]);
      assert.equal((await messages()).length, 1);
    });

    await verifier("le code d'un message arrive DÉSARMÉ : Frappe le nettoie, en plus du bac à sable de l'écran", async () => {
      boite = [ligne(2, { body: { contentType: "html", content: `<p>Texte</p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">lien</a>` } })];
      await executerReleve(moyens(), { curseur: 0 }, 20);
      const m = (await messages()).find((x) => x.subject.startsWith("Message 2"))!;
      assert.equal(/<script/i.test(m.content ?? ""), false);
      assert.equal(/onerror/i.test(m.content ?? ""), false);
      assert.equal(/javascript:/i.test(m.content ?? ""), false);
    });

    await verifier("un message en texte brut garde son texte", async () => {
      boite = [ligne(3, { body: { contentType: "text", content: "Bonjour,\nvoici le texte.\n" } })];
      await executerReleve(moyens(), { curseur: 0 }, 20);
      const m = (await messages()).find((x) => x.subject.startsWith("Message 3"))!;
      assert.match(m.text_content ?? "", /voici le texte/);
    });

    await verifier("⚠️  des adresses que Frappe refuserait n'empêchent pas le message d'entrer", async () => {
      boite = [
        ligne(4, {
          from: { emailAddress: { name: "Service interne", address: "/O=EXCHANGELABS/OU=EXCHANGE/CN=RECIPIENTS/CN=ABC" } },
          toRecipients: [{ emailAddress: { address: "undisclosed-recipients:;" } }, { emailAddress: { address: ADRESSE } }],
          ccRecipients: [{ emailAddress: { address: "pas une adresse" } }, { emailAddress: { address: COLLEGUE } }],
        }),
      ];
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.aLireDansOutlook], [1, 0]);
      const m = (await messages()).find((x) => x.subject.startsWith("Message 4"))!;
      assert.equal(m.sender ?? "", "");
      assert.equal(m.sender_full_name, "Service interne");
      assert.equal(m.recipients, ADRESSE);
      assert.equal(m.cc, COLLEGUE);
    });

    await verifier("un objet de quatre cents caractères et un message sans identifiant entrent aussi", async () => {
      boite = [ligne(5, { subject: `${"long ".repeat(120)}${MARQUE}`, internetMessageId: undefined })];
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.equal(b.copies, 1);
      const m = (await messages()).find((x) => x.message_id === `releve-graph:graph-${MARQUE}-5`)!;
      assert.ok(m, "l'identifiant de Microsoft tient lieu de Message-ID");
      assert.ok(m.subject.length >= 390);
    });

    console.log("   — les pièces jointes");

    await verifier("une pièce se joint au message, privée ; l'image du texte n'est pas copiée ; la trop lourde est DITE", async () => {
      const id = `graph-${MARQUE}-6`;
      boite = [ligne(6, { hasAttachments: true })];
      pieces.set(id, [
        { id: "p1", nom: "bon de commande (1).pdf", type: "application/pdf", taille: 500, integree: false, fichier: true },
        { id: "p2", nom: "image001.png", type: "image/png", taille: 300, integree: true, fichier: true },
        { id: "p3", nom: "plans.zip", type: "application/zip", taille: 40_000_000, integree: false, fichier: true },
      ]);
      contenus.set(`${id}/p1`, pdfValide());
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.pieces, b.piecesNonCopiees], [1, 1, 1]);
      const m = (await messages()).find((x) => x.subject.startsWith("Message 6"))!;
      assert.equal(m.message_id, `${MARQUE}-6@exemple-client.fr`, "l'identifiant définitif est posé une fois les pièces jointes");
      assert.equal(m.has_attachment, 1);
      assert.match(m.content ?? "", /NØDE OS : 1 pièce jointe de ce message n'a pas pu être copiée/);
      const fichiers = await fichiersDe(m.name);
      assert.deepEqual(fichiers.map((f) => [f.file_name, f.is_private]), [["bon de commande (1).pdf", 1]]);
      assert.ok(fichiers[0].file_size > 100);
    });

    await verifier("⚠️  un PDF mal formé fait lever une erreur à Frappe : la pièce est dite « non copiée », et la boîte n'est pas bloquée", async () => {
      const id = `graph-${MARQUE}-7`;
      boite = [ligne(7, { hasAttachments: true }), ligne(8)];
      pieces.set(id, [
        { id: "p1", nom: "facture abîmée.pdf", type: "application/pdf", taille: 40, integree: false, fichier: true },
        { id: "p2", nom: "notes.txt", type: "text/plain", taille: 12, integree: false, fichier: true },
      ]);
      contenus.set(`${id}/p1`, PDF_MAL_FORME);
      contenus.set(`${id}/p2`, Buffer.from("bonjour").toString("base64"));
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.pieces, b.piecesNonCopiees, b.aLireDansOutlook], [2, 1, 1, 0], "le message ET le suivant sont copiés");
      const m = (await messages()).find((x) => x.subject.startsWith("Message 7"))!;
      assert.deepEqual((await fichiersDe(m.name)).map((f) => f.file_name), ["notes.txt"]);
      assert.match(m.content ?? "", /1 pièce jointe de ce message n'a pas pu être copiée/);
      assert.equal(m.message_id, `${MARQUE}-7@exemple-client.fr`);
    });

    await verifier("⚠️  une pièce de près de dix mégaoctets et un message de cinq cent mille caractères passent, dans les délais", async () => {
      const id = `graph-${MARQUE}-30`;
      boite = [ligne(30, { hasAttachments: true, body: { contentType: "html", content: `<p>${"mot ".repeat(124_990)}</p>` } })];
      pieces.set(id, [{ id: "p1", nom: "plans.bin", type: "application/octet-stream", taille: 9_900_000, integree: false, fichier: true }]);
      contenus.set(`${id}/p1`, Buffer.alloc(9_900_000, 65).toString("base64"));
      const debut = Date.now();
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      const duree = Date.now() - debut;
      assert.deepEqual([b.copies, b.pieces, b.piecesNonCopiees, b.aLireDansOutlook], [1, 1, 0, 0]);
      const m = (await messages()).find((x) => x.subject.startsWith("Message 30"))!;
      assert.ok((m.content ?? "").length > 400_000, "le texte est entier");
      const [f] = await fichiersDe(m.name);
      assert.deepEqual([f.file_name, f.file_size], ["plans.bin", 9_900_000]);
      console.log(`     (${(duree / 1000).toFixed(1)} s pour ce message et sa pièce)`);
      // Chaque écriture dispose de quarante-cinq secondes : il faut de la marge.
      assert.ok(duree < 30_000, `${duree} ms`);
    });

    await verifier("⚠️  une panne au milieu des pièces : le message provisoire est retiré, puis refait EN ENTIER à la passe suivante", async () => {
      const id = `graph-${MARQUE}-9`;
      boite = [ligne(9, { hasAttachments: true })];
      pieces.set(id, [
        { id: "p1", nom: "a.txt", type: "text/plain", taille: 5, integree: false, fichier: true },
        { id: "p2", nom: "b.txt", type: "text/plain", taille: 5, integree: false, fichier: true },
      ]);
      contenus.set(`${id}/p1`, Buffer.from("aaaaa").toString("base64"));
      contenus.set(`${id}/p2`, Buffer.from("bbbbb").toString("base64"));
      panneDePiece = "p2";
      await assert.rejects(executerReleve(moyens(), { curseur: 0 }, 20), (err: unknown) => err instanceof Error && err.name === "ReleveInterrompue");
      assert.equal((await messages()).some((x) => x.subject.startsWith("Message 9")), false, "rien ne reste d'une copie à moitié faite");
      panneDePiece = null;
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.pieces], [1, 2]);
      const m = (await messages()).find((x) => x.subject.startsWith("Message 9"))!;
      assert.deepEqual((await fichiersDe(m.name)).map((f) => f.file_name).sort(), ["a.txt", "b.txt"]);
    });

    await verifier("une copie restée en chemin (le serveur s'est arrêté) est reconnue à son identifiant provisoire, retirée, et refaite", async () => {
      // Ce que laisse une passe tuée entre l'enregistrement et les pièces.
      const reste = await frappeDeLaReleve(target, compte).creer({
        identifiant: `${PREFIXE_EN_COURS}${MARQUE}-10@exemple-client.fr`,
        recuLe: T0 + 10 * 60_000, objet: `Message 10 — ${MARQUE}`, expediteur: CLIENT, expediteurNom: null,
        destinataires: [ADRESSE], copies: [], html: "<p>à moitié</p>", texte: null, parent: null,
      });
      boite = [ligne(10)];
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.equal(b.copies, 1);
      const dix = (await messages()).filter((x) => x.subject.startsWith("Message 10"));
      assert.equal(dix.length, 1);
      assert.notEqual(dix[0].name, reste);
      assert.equal(dix[0].message_id, `${MARQUE}-10@exemple-client.fr`);
    });

    console.log("   — le fil");

    await verifier("⚠️  la réponse à un message parti de NØDE OS se range sur le même document, et dans son fil", async () => {
      const reference = DEVIS ? { reference_doctype: "Quotation", reference_name: DEVIS } : {};
      const envoye = await createDocOnTarget(target, "Communication", {
        communication_type: "Communication", communication_medium: "Email", sent_or_received: "Sent",
        subject: `Votre devis — ${MARQUE}`, content: "<p>Ci-joint</p>", sender: ADRESSE, recipients: CLIENT,
        email_account: compte, message_id: `${MARQUE}-envoye@exemple-m365.fr`, delivery_status: "Sent", ...reference,
      });
      boite = [
        ligne(11, {
          subject: `Re: Votre devis — ${MARQUE}`,
          internetMessageHeaders: [
            { name: "References", value: `<inconnu@ailleurs.example> <${MARQUE}-envoye@exemple-m365.fr>` },
            { name: "In-Reply-To", value: `<${MARQUE}-envoye@exemple-m365.fr>` },
          ],
        }),
      ];
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.equal(b.copies, 1);
      const m = (await messages()).find((x) => x.subject.startsWith("Re: Votre devis"))!;
      assert.equal(m.in_reply_to, envoye);
      if (DEVIS) {
        assert.deepEqual([m.reference_doctype, m.reference_name], ["Quotation", DEVIS]);
        assert.equal(m.status, "Linked");
        console.log(`     (rattachée au devis ${DEVIS})`);
      } else {
        console.log("     (aucun devis sur ce site : le rattachement à un document n'a pas été éprouvé)");
      }
    });

    await verifier("un message qu'on s'est envoyé à soi-même n'est pas du courrier reçu ; un brouillon non plus", async () => {
      boite = [ligne(12, { from: { emailAddress: { address: ADRESSE } } }), ligne(13, { isDraft: true })];
      const b = await executerReleve(moyens(), { curseur: 0 }, 20);
      assert.deepEqual([b.copies, b.ignores], [0, 2]);
      assert.equal((await messages()).some((x) => /Message 1[23] /.test(x.subject)), false);
    });

    await verifier("⚠️  le rattrapage : Frappe dit en UN appel ce qu'il a déjà pour cette boîte, et un message repêché entre comme les autres", async () => {
      const frappe = frappeDeLaReleve(target, compte);
      const connus = await frappe.connus([
        `${MARQUE}-1@exemple-client.fr`,
        `${MARQUE}-9@exemple-client.fr`,
        `releve-graph:graph-${MARQUE}-5`,
        `${MARQUE}-jamais-vu@exemple-client.fr`,
        // Envoyé depuis NØDE OS par cette boîte : il est « connu » lui aussi — on ne le recopierait pas.
        `${MARQUE}-envoye@exemple-m365.fr`,
      ]);
      assert.deepEqual([...connus].sort(), [`${MARQUE}-1@exemple-client.fr`, `${MARQUE}-9@exemple-client.fr`, `${MARQUE}-envoye@exemple-m365.fr`, `releve-graph:graph-${MARQUE}-5`].sort());
      assert.equal((await frappe.connus([])).size, 0);
      // Cinquante identifiants de deux cents caractères : dans une adresse, le serveur de Frappe les refuserait (400).
      const longs = Array.from({ length: 50 }, (_, i) => `${"x".repeat(170)}-${i}-${MARQUE}@exemple-client.fr`);
      assert.equal((await frappe.connus(longs)).size, 0);
      assert.deepEqual(await frappe.etat(longs[0]), { copie: false, enCours: [] });
      assert.equal(await frappe.parent(longs.slice(0, 8)), null);

      // Reçu il y a longtemps, remis dans la boîte de réception à l'instant : derrière le curseur, absent de Frappe.
      boite = [ligne(1), ligne(21, { subject: `Repêché — ${MARQUE}` })];
      const avant = (await messages()).length;
      const b = await executerRattrapage(moyens(), { depuis: 0, curseur: T0 + 3_600_000 }, 20);
      assert.deepEqual([b.copies, b.dejaLa, b.curseur], [1, 1, T0 + 3_600_000]);
      const tous = await messages();
      assert.equal(tous.length, avant + 1);
      const repeche = tous.find((x) => x.subject.startsWith("Repêché"))!;
      // À sa date d'ORIGINE, pas à celle de sa copie : 07:51 en temps universel = 09:51 à Paris.
      assert.equal(String(repeche.communication_date).slice(0, 19), "2026-10-06 09:51:00");
      // Et le rejouer ne le recopie pas.
      assert.equal((await executerRattrapage(moyens(), { depuis: 0, curseur: T0 + 3_600_000 }, 20)).copies, 0);
    });

    await verifier("Frappe a créé la fiche de contact du correspondant, comme pour une boîte relevée en IMAP", async () => {
      const contacts = await contactsDeLEssai();
      assert.ok(contacts.length >= 1, "au moins le client");
    });

    await verifier("la fiche de renvoi entre chez Frappe telle qu'elle est écrite", async () => {
      const { ficheDeRenvoi } = await import("@/lib/mail/releve");
      const nom = await frappeDeLaReleve(target, compte).creer(ficheDeRenvoi({ identifiant: `${MARQUE}-renvoi@x`, recuLe: T0 + 30 * 60_000 }));
      const m = (await messages()).find((x) => x.name === nom)!;
      assert.equal(m.subject, OBJET_DE_RENVOI);
      assert.match(m.content ?? "", /n'a pas pu être copié ici/);
    });
  } finally {
    // ── Le ménage : tout ce qui porte la marque de cet essai ──────────────────
    let restes = 0;
    if (compte) {
      for (const m of await messages().catch(() => [])) await deleteDocOnTarget(target, "Communication", m.name).catch(() => restes++);
      for (const c of await contactsDeLEssai().catch(() => [])) await deleteDocOnTarget(target, "Contact", c.name).catch(() => restes++);
      await deleteDocOnTarget(target, "Email Account", compte).catch(() => restes++);
      const encore = [
        ...(await messages().catch(() => [])),
        ...(await contactsDeLEssai().catch(() => [])),
        ...(await listDocsOnTarget<{ name: string }>(target, "Email Account", { fields: ["name"], filters: [["email_id", "=", ADRESSE]], limit: 5 }).catch(() => [])),
        ...(await listDocsOnTarget<{ name: string }>(target, "File", { fields: ["name"], filters: [["file_name", "in", ["bon de commande (1).pdf", "notes.txt", "a.txt", "b.txt"]], ["attached_to_doctype", "=", "Communication"], ["owner", "=", "nodeos-service@nodeos.local"]], limit: 50 }).catch(() => [])),
      ];
      console.log(encore.length === 0 && restes === 0 ? "   ✔ ménage fait : il ne reste rien de l'essai sur le site" : `   ✘ MÉNAGE INCOMPLET : ${encore.length} document(s) restant(s), ${restes} suppression(s) refusée(s)`);
      if (encore.length > 0 || restes > 0) process.exitCode = 1;
    }
  }
}

main().then(
  () => {
    console.log(`\n${reussies} vérifications réussies contre Frappe.`);
    process.exit(process.exitCode ?? 0);
  },
  (err) => {
    console.error(`\n✘ ÉCHEC après ${reussies} vérification(s) réussie(s) :`);
    console.error(err);
    process.exit(1);
  },
);
