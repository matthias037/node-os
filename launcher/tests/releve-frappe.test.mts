import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

const { frappeDeLaReleve } = await import("@/lib/mail/releve-frappe");
const { PREFIXE_EN_COURS, RefusDefinitif, ficheDeRenvoi } = await import("@/lib/mail/releve");
const { FrappeWriteError } = await import("@/lib/frappe-sync/frappe-writer");

/**
 * Ce que la relève écrit chez Frappe — et surtout ce qu'elle fait d'un REFUS.
 *
 * ⚠️  Toute la relève en dépend : un refus définitif laisse passer la suite,
 *     une panne arrête la passe. Frappe ne les distingue pas toujours (un PDF
 *     mal formé lui fait lever la même erreur 500 qu'une vraie panne — mesuré
 *     le 08/10/2026) : c'est ICI que la différence se fait.
 *
 * Frappe est tenu par un double qui répond en HTTP. Ce que le VRAI fait d'un
 * message — ses droits, sa date, ses adresses — est éprouvé contre un vrai :
 * `./ops/essai-reception-frappe.sh`.
 */

const racine = path.resolve(import.meta.dirname, "..");
const source = readFileSync(path.join(racine, "src/lib/mail/releve-frappe.ts"), "utf8");

const SITE = "atelier-essai.node-os.fr";
const cible: FrappeTarget = { baseUrl: "http://frappe.essai:8000", site: SITE, apiKey: "cle", apiSecret: "secret", dedicated: true };
const COMPTE = "paul.durand@atelier-essai.fr";

interface Appel {
  methode: string;
  chemin: string;
  requete: URLSearchParams;
  corps: Record<string, unknown> | null;
  enTetes: Record<string, string>;
}

function fauxFrappeHttp() {
  const appels: Appel[] = [];
  /** Ce que rend le prochain appel qui satisfait la condition. S'empile. */
  const forces: Array<{ si: (a: Appel) => boolean; rendre: () => Response | never }> = [];
  /** Les messages que la liste rend, quand on la lui demande. */
  let messages: Array<Record<string, unknown>> = [];
  let vivant = true;
  const json = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json" } });

  const repondre = async (adresse: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(adresse);
    const a: Appel = {
      methode: init?.method ?? "GET",
      chemin: decodeURIComponent(url.pathname),
      requete: url.searchParams,
      corps: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null,
      enTetes: (init?.headers ?? {}) as Record<string, string>,
    };
    appels.push(a);
    const i = forces.findIndex((f) => f.si(a));
    if (i >= 0) return forces.splice(i, 1)[0].rendre();

    // La question qui ne coûte rien : Frappe répond-il encore ?
    if (a.methode === "GET" && a.chemin === "/api/resource/Email Account") {
      if (!vivant) throw new TypeError("fetch failed");
      return json(200, { data: [{ name: COMPTE }] });
    }
    if (!vivant) throw new TypeError("fetch failed");
    // Les recherches arrivent par le CORPS d'une requête, jamais par son adresse.
    if (a.methode === "POST" && a.chemin === "/api/method/frappe.client.get_list") return json(200, { message: messages });
    if (a.methode === "POST" && a.chemin === "/api/method/frappe.client.insert") {
      const doc = a.corps?.doc as Record<string, unknown>;
      return json(200, { message: { name: doc.doctype === "File" ? "FICHIER-0001" : "COMM-0001" } });
    }
    if (a.methode === "DELETE") return json(202, { message: "ok" });
    return json(404, { exception: `appel non prévu par cet essai : ${a.methode} ${a.chemin}` });
  };

  return {
    appels,
    repondre,
    forcer: (si: (a: Appel) => boolean, statut: number, corps: unknown = { exception: "frappe.exceptions.ValidationError" }) =>
      void forces.push({ si, rendre: () => json(statut, corps) }),
    /** Le prochain appel qui satisfait la condition ne revient pas : notre attente est coupée. */
    couper: (si: (a: Appel) => boolean) =>
      void forces.push({
        si,
        rendre: () => {
          const err = new Error("This operation was aborted");
          err.name = "AbortError";
          throw err;
        },
      }),
    poser: (lignes: Array<Record<string, unknown>>) => void (messages = lignes),
    eteindre: () => void (vivant = false),
    insertions: () => appels.filter((x) => x.chemin === "/api/method/frappe.client.insert").map((x) => x.corps?.doc as Record<string, unknown>),
  };
}

const message = (plus: Record<string, unknown> = {}) => ({
  identifiant: "message-1@menuiserie-martin.fr",
  recuLe: Date.parse("2026-10-06T07:31:00Z"),
  objet: "Votre devis",
  expediteur: "claire@menuiserie-martin.fr",
  expediteurNom: "Claire Martin" as string | null,
  destinataires: ["paul.durand@atelier-essai.fr"],
  copies: [] as string[],
  html: "<p>Bonjour</p>" as string | null,
  texte: null as string | null,
  parent: null as { nom: string; doctype: string | null; document: string | null } | null,
  ...plus,
});

const estUnMessage = (a: Appel) => a.chemin === "/api/method/frappe.client.insert" && (a.corps?.doc as Record<string, unknown>)?.doctype === "Communication";
const estUnFichier = (a: Appel) => a.chemin === "/api/method/frappe.client.insert" && (a.corps?.doc as Record<string, unknown>)?.doctype === "File";

describe("ce que la relève écrit chez Frappe", () => {
  const fetchDOrigine = globalThis.fetch;
  let frappe: ReturnType<typeof fauxFrappeHttp>;
  let releve: ReturnType<typeof frappeDeLaReleve>;

  beforeEach(() => {
    frappe = fauxFrappeHttp();
    globalThis.fetch = ((adresse: string | URL | Request, init?: RequestInit) => frappe.repondre(String(adresse), init)) as typeof fetch;
    releve = frappeDeLaReleve(cible, COMPTE);
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  test("un message reçu : rattaché à la boîte, daté à l'heure du SITE, sous son identifiant", async () => {
    assert.equal(await releve.creer(message()), "COMM-0001");
    const [doc] = frappe.insertions();
    assert.deepEqual(doc, {
      doctype: "Communication",
      communication_type: "Communication",
      communication_medium: "Email",
      sent_or_received: "Received",
      subject: "Votre devis",
      content: "<p>Bonjour</p>",
      sender: "claire@menuiserie-martin.fr",
      sender_full_name: "Claire Martin",
      recipients: "paul.durand@atelier-essai.fr",
      email_account: COMPTE,
      message_id: "message-1@menuiserie-martin.fr",
      // ⚠️  07:31 en temps universel = 09:31 à Paris, en octobre. Une date avec fuseau est refusée par la base de Frappe.
      communication_date: "2026-10-06 09:31:00",
      has_attachment: 0,
    });
    // Le site visé est celui de l'entreprise, par le compte de service.
    const [appel] = frappe.appels;
    assert.equal(appel.enTetes["X-Frappe-Site-Name"], SITE);
    assert.equal(appel.enTetes.Authorization, "token cle:secret");
  });

  test("en hiver, l'heure de Paris n'a qu'une heure d'avance", async () => {
    await releve.creer(message({ recuLe: Date.parse("2026-01-15T23:30:00Z") }));
    assert.equal(frappe.insertions()[0].communication_date, "2026-01-16 00:30:00");
  });

  test("un texte brut, des copies, pas de nom : seuls les champs qui ont une valeur partent", async () => {
    await releve.creer(message({ html: null, texte: "Bonjour,\nvoici.", copies: ["a@x.fr", "b@x.fr"], expediteurNom: null, expediteur: "", destinataires: [] }));
    const [doc] = frappe.insertions();
    assert.deepEqual([doc.content, doc.text_content, doc.cc, doc.sender, doc.recipients], ["", "Bonjour,\nvoici.", "a@x.fr, b@x.fr", "", ""]);
    assert.equal("sender_full_name" in doc, false);
  });

  test("⚠️  une réponse va dans le fil — et SUR le document du message d'origine, quand il en avait un", async () => {
    await releve.creer(message({ parent: { nom: "COMM-0042", doctype: "Quotation", document: "SAL-QTN-2026-00042" } }));
    await releve.creer(message({ parent: { nom: "COMM-0043", doctype: null, document: null } }));
    await releve.creer(message({ parent: { nom: "COMM-0044", doctype: "Quotation", document: null } }));
    const [devis, sansDocument, bancal] = frappe.insertions();
    assert.deepEqual([devis.in_reply_to, devis.reference_doctype, devis.reference_name], ["COMM-0042", "Quotation", "SAL-QTN-2026-00042"]);
    assert.equal(sansDocument.in_reply_to, "COMM-0043");
    assert.equal("reference_doctype" in sansDocument || "reference_name" in sansDocument, false);
    assert.equal("reference_doctype" in bancal || "reference_name" in bancal, false, "un type sans nom ne se rattache à rien");
  });

  test("la fiche de renvoi entre telle qu'elle est écrite : sans expéditeur, sans destinataire", async () => {
    await releve.creer(ficheDeRenvoi({ identifiant: "x@y", recuLe: Date.parse("2026-10-06T07:31:00Z") }));
    const [doc] = frappe.insertions();
    assert.deepEqual([doc.subject, doc.sender, doc.recipients, doc.message_id], ["Message à lire dans Outlook", "", "", "x@y"]);
  });

  describe("⚠️  un refus n'est pas une panne", () => {
    test("Frappe refuse le contenu (4xx) : c'est définitif — le représenter ne changerait rien", async () => {
      for (const statut of [400, 409, 413, 417, 422]) {
        frappe.forcer(estUnMessage, statut);
        await assert.rejects(releve.creer(message()), RefusDefinitif, String(statut));
      }
    });

    test("⚠️  401 et 403 ne sont JAMAIS « ce message » : ce sont NOS droits, et tous les suivants seraient refusés de même", async () => {
      for (const statut of [401, 403]) {
        frappe.forcer(estUnMessage, statut);
        await assert.rejects(releve.creer(message()), (err: unknown) => err instanceof FrappeWriteError && err.status === statut && !(err instanceof RefusDefinitif));
        frappe.forcer(estUnFichier, statut);
        await assert.rejects(releve.joindre("COMM-0001", { nom: "a.pdf", contenu: "QQ==" }), (err: unknown) => err instanceof FrappeWriteError && err.status === statut);
      }
    });

    test("404 (le site n'est pas là) et 429 (il demande d'attendre) : des pannes, à reprendre", async () => {
      for (const statut of [404, 429]) {
        frappe.forcer(estUnMessage, statut);
        await assert.rejects(releve.creer(message()), (err: unknown) => err instanceof FrappeWriteError && err.status === statut);
      }
    });

    test("⚠️  une erreur 500 ne dit rien : si Frappe répond encore à une question simple, c'est le CONTENU ; sinon, c'est la panne", async () => {
      frappe.forcer(estUnMessage, 500, { exception: "pypdf.errors.PdfStreamError" });
      await assert.rejects(releve.creer(message()), RefusDefinitif);
      assert.deepEqual(frappe.appels.slice(-1).map((a) => `${a.methode} ${a.chemin}`), ["GET /api/resource/Email Account"], "la question posée ne lit rien d'un client");

      frappe.forcer(estUnMessage, 502);
      frappe.eteindre();
      await assert.rejects(releve.creer(message()), (err: unknown) => err instanceof FrappeWriteError && err.status === 502);
    });

    test("⚠️  notre attente coupée n'est PAS un refus pour un message : Frappe a pu l'enregistrer après, et la passe suivante le reconnaîtra", async () => {
      frappe.couper(estUnMessage);
      await assert.rejects(releve.creer(message()), (err: unknown) => err instanceof FrappeWriteError && err.status === 0 && !(err instanceof RefusDefinitif));
      assert.equal(frappe.appels.some((a) => a.chemin === "/api/resource/Email Account"), false, "aucune question : la réponse est connue");
    });
  });

  describe("les pièces jointes", () => {
    test("un fichier privé, attaché au message, remis en base64 — Frappe le décode en l'écrivant", async () => {
      assert.equal(await releve.joindre("COMM-0007", { nom: "bon de commande.pdf", contenu: "JVBERi0xLjQ=" }), "jointe");
      assert.deepEqual(frappe.insertions()[0], {
        doctype: "File",
        file_name: "bon de commande.pdf",
        is_private: 1,
        attached_to_doctype: "Communication",
        attached_to_name: "COMM-0007",
        folder: "Home/Attachments",
        content: "JVBERi0xLjQ=",
        decode: 1,
      });
    });

    test("⚠️  le PDF mal formé — 500 à chaque essai, Frappe bien vivant : la pièce est « refusée », pas la boîte bloquée", async () => {
      frappe.forcer(estUnFichier, 500, { exception: "pypdf.errors.PdfStreamError: Stream has ended unexpectedly" });
      assert.equal(await releve.joindre("COMM-0007", { nom: "abîmé.pdf", contenu: "JVBERg==" }), "refusee");
      for (const statut of [413, 417]) {
        frappe.forcer(estUnFichier, statut);
        assert.equal(await releve.joindre("COMM-0007", { nom: "x.pdf", contenu: "QQ==" }), "refusee", String(statut));
      }
    });

    test("un fichier qui n'en finit pas de s'écrire ne passera pas davantage la prochaine fois : refusé, si Frappe répond encore", async () => {
      frappe.couper(estUnFichier);
      assert.equal(await releve.joindre("COMM-0007", { nom: "lourd.zip", contenu: "QQ==" }), "refusee");
    });

    test("⚠️  Frappe est tombé pendant qu'on joignait : c'est une PANNE — le message sera refait en entier", async () => {
      frappe.forcer(estUnFichier, 503);
      frappe.eteindre();
      await assert.rejects(releve.joindre("COMM-0007", { nom: "a.pdf", contenu: "QQ==" }), (err: unknown) => err instanceof FrappeWriteError && err.status === 503);
      const coupe = fauxFrappeHttp();
      globalThis.fetch = ((adresse: string | URL | Request, init?: RequestInit) => coupe.repondre(String(adresse), init)) as typeof fetch;
      coupe.couper(estUnFichier);
      coupe.eteindre();
      await assert.rejects(frappeDeLaReleve(cible, COMPTE).joindre("COMM-0007", { nom: "a.pdf", contenu: "QQ==" }), (err: unknown) => err instanceof FrappeWriteError && err.status === 0);
    });
  });

  describe("reconnaître ce qui est déjà là", () => {
    const filtres = () => frappe.appels.at(-1)!.corps?.filters as unknown[];

    test("⚠️  dans CETTE boîte : le même message reçu par deux personnes est copié dans chacune de leurs boîtes", async () => {
      frappe.poser([
        { name: "COMM-1", message_id: "m@x.fr" },
        { name: "COMM-2", message_id: `${PREFIXE_EN_COURS}m@x.fr` },
        { name: "COMM-3", message_id: `${PREFIXE_EN_COURS}m@x.fr` },
      ]);
      assert.deepEqual(await releve.etat("m@x.fr"), { copie: true, enCours: ["COMM-2", "COMM-3"] });
      assert.deepEqual(filtres(), [
        ["email_account", "=", COMPTE],
        ["message_id", "in", ["m@x.fr", `${PREFIXE_EN_COURS}m@x.fr`]],
      ]);
      frappe.poser([]);
      assert.deepEqual(await releve.etat("m@x.fr"), { copie: false, enCours: [] });
      // ⚠️  Une copie restée en chemin n'est PAS une copie : le message doit être refait en entier.
      frappe.poser([{ name: "COMM-2", message_id: `${PREFIXE_EN_COURS}m@x.fr` }]);
      assert.deepEqual(await releve.etat("m@x.fr"), { copie: false, enCours: ["COMM-2"] });
    });

    test("⚠️  aucune recherche ne met un identifiant de message dans une ADRESSE : il vient d'un inconnu, et peut être long", async () => {
      // Cinquante identifiants de deux cents caractères : dix mille octets, là où le serveur de Frappe refuse une ligne de plus de 4 094.
      const longs = Array.from({ length: 50 }, (_, i) => `${"x".repeat(190)}-${i}@exemple.fr`);
      frappe.poser([{ name: "COMM-1", message_id: longs[3], reference_doctype: null, reference_name: null }]);
      assert.deepEqual([...(await releve.connus(longs))], [longs[3]]);
      await releve.etat(longs[0]);
      await releve.parent(longs.slice(0, 8));
      const recherches = frappe.appels.filter((a) => a.chemin === "/api/method/frappe.client.get_list");
      assert.equal(recherches.length, 3);
      // Frappe ne rend que vingt lignes si on ne lui dit rien : cinquante identifiants en demandent davantage.
      assert.deepEqual(recherches.map((a) => a.corps?.limit_page_length), [110, 20, 20]);
      for (const a of recherches) {
        assert.equal(a.methode, "POST");
        assert.equal([...a.requete].length, 0, "rien dans l'adresse");
        assert.equal(a.corps?.doctype, "Communication");
      }
      assert.equal(frappe.appels.some((a) => a.chemin === "/api/resource/Communication"), false);
    });

    test("le rattrapage en demande des dizaines d'un coup — dans cette boîte, et les seuls identifiants définitifs", async () => {
      frappe.poser([{ message_id: "a@x.fr" }, { message_id: "c@x.fr" }, { message_id: null }]);
      assert.deepEqual([...(await releve.connus(["a@x.fr", "b@x.fr", "c@x.fr"]))].sort(), ["a@x.fr", "c@x.fr"]);
      assert.deepEqual(filtres(), [
        ["email_account", "=", COMPTE],
        ["message_id", "in", ["a@x.fr", "b@x.fr", "c@x.fr"]],
      ]);
      // Rien à demander : aucun appel.
      const avant = frappe.appels.length;
      assert.equal((await releve.connus([])).size, 0);
      assert.equal(frappe.appels.length, avant);
    });

    test("le message auquel on répond se cherche sur TOUT le site, dans l'ordre donné", async () => {
      frappe.poser([
        { name: "COMM-9", message_id: "ancien@x.fr", reference_doctype: "Quotation", reference_name: "Q-1" },
        { name: "COMM-8", message_id: "recent@x.fr", reference_doctype: null, reference_name: null },
      ]);
      assert.deepEqual(await releve.parent(["inconnu@x.fr", "recent@x.fr", "ancien@x.fr"]), { nom: "COMM-8", doctype: null, document: null });
      assert.deepEqual(filtres(), [
        ["communication_medium", "=", "Email"],
        ["message_id", "in", ["inconnu@x.fr", "recent@x.fr", "ancien@x.fr"]],
      ], "pas de filtre de boîte : la réponse arrive dans une boîte, le message a pu partir d'une autre");
      assert.deepEqual(await releve.parent(["ancien@x.fr"]), { nom: "COMM-9", doctype: "Quotation", document: "Q-1" });
      frappe.poser([]);
      assert.equal(await releve.parent(["inconnu@x.fr"]), null);
      const avant = frappe.appels.length;
      assert.equal(await releve.parent([]), null);
      assert.equal(frappe.appels.length, avant);
    });

    test("retirer une copie restée en chemin — et « elle n'est plus là » n'est pas une erreur", async () => {
      await releve.retirer("COMM-0002");
      assert.deepEqual(frappe.appels.map((a) => `${a.methode} ${a.chemin}`), ["DELETE /api/resource/Communication/COMM-0002"]);
      frappe.forcer((a) => a.methode === "DELETE", 404);
      await releve.retirer("COMM-0003");
    });
  });

  test("⚠️  donner au message son identifiant définitif demande le droit d'ÉCRIRE, que le compte de service n'a pas d'origine", () => {
    // Mesuré sur un vrai Frappe : il peut créer et retirer un message, pas le modifier. Le rôle est posé d'abord.
    const finir = source.slice(source.indexOf("finir: async (message, v) => {"), source.indexOf("retirer: (message)"));
    assert.ok(finir.indexOf("await assurerEcritureMessages(target);") > 0);
    assert.ok(finir.indexOf("await assurerEcritureMessages(target);") < finir.indexOf('"frappe.client.set_value"'));
    assert.match(finir, /message_id: v\.identifiant,\s+has_attachment: v\.pieces > 0 \? 1 : 0,/);
    // Et les écritures passent par le délai LONG : nettoyer un long message ou écrire dix mégaoctets prend plus de dix secondes.
    assert.equal(source.match(/\{ attendTiers: true \}/g)?.length, 2);
  });
});
