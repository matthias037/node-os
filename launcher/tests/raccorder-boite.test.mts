import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { toApiError, errorMessage, ApiError } from "@/lib/api-errors";
import { FOURNISSEURS, fournisseurPour } from "@/config/messagerie";
import { hebergeurDuDomaine, indiceDHebergeur, type ResoudreMx } from "@/lib/mail/hebergeur";
import { traduireErreurFrappe } from "@/lib/mail/comptes";

/**
 * « Je n'arrive pas à connecter mon mail Hostinger. »
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 12/10/2026, le propriétaire a tenté deux fois de raccorder sa boîte. Deux
 * refus, et pour toute explication : « La requête a été refusée (code 422) ».
 *
 * Trois défauts empilés :
 *   1. le serveur DONNAIT la raison — une phrase, dans `error` — et l'écran la
 *      jetait : il ne savait lire qu'un code ;
 *   2. Hostinger n'était pas parmi les hébergeurs proposés : il fallait
 *      connaître le nom de ses serveurs, et un nom faux est refusé en un
 *      instant, avant même que le mot de passe soit essayé (mesuré sur son
 *      site : 0,1 s pour un nom faux, 4 à 5 s pour un mot de passe refusé — ses
 *      deux essais ont pris moins d'une seconde) ;
 *   3. rien ne disait lesquels seraient les bons, alors que le MX de son
 *      domaine le sait.
 */

const reponse = (statut: number, corps: unknown, entetes: Record<string, string> = {}) =>
  new Response(typeof corps === "string" ? corps : JSON.stringify(corps), { status: statut, headers: entetes });

describe("⚠️  la raison que le serveur écrit est celle que l'écran affiche", () => {
  test("une PHRASE dans « error » est le message — plus jamais « code 422 »", async () => {
    const raison = "Le serveur indiqué est introuvable. Vérifiez son nom auprès de votre hébergeur (une faute de frappe suffit).";
    const err = await toApiError(reponse(422, { error: raison }));
    assert.ok(err instanceof ApiError);
    assert.equal(err.message, raison);
    assert.equal(errorMessage(err), raison);
    assert.equal(err.status, 422);
    // Les refus courts aussi : ceux que le formulaire reçoit avant toute tentative.
    assert.equal((await toApiError(reponse(400, { error: "Adresse e-mail invalide." }))).message, "Adresse e-mail invalide.");
    assert.equal((await toApiError(reponse(404, { error: "Boîte introuvable." }))).message, "Boîte introuvable.");
  });

  test("⚠️  le message brut d'une exception n'est pas montré tel quel : ni code HTTP, ni nom de classe, ni technologie", async () => {
    const brut = "Frappe a répondu 417 — frappe.exceptions.ValidationError: Le message de test n'est pas parti";
    assert.equal((await toApiError(reponse(502, { error: brut }))).message, "Le message de test n'est pas parti.");
    assert.equal((await toApiError(reponse(400, { error: "Frappe a répondu 403 — frappe.exceptions.PermissionError: No permission for Email Account" }))).message, "Vous n'avez pas accès à cette information.");
  });

  test("un CODE connu garde son libellé, et un code inconnu n'est jamais montré tel quel", async () => {
    assert.equal(
      (await toApiError(reponse(403, { error: "forbidden_manager_only" }))).message,
      "Cette action est réservée aux Dirigeants de votre entreprise.",
    );
    // « hote_inconnu » n'est pas une phrase : l'afficher n'aiderait personne.
    const inconnu = await toApiError(reponse(400, { error: "hote_inconnu" }));
    assert.equal(inconnu.message, "La requête a été refusée (code 400).");
    assert.equal(inconnu.code, "hote_inconnu", "le code reste lisible par l'appelant");
  });

  test("« message » l'emporte toujours, et le corps reste entier pour qui sait s'en servir", async () => {
    const err = await toApiError(reponse(402, { error: "insufficient_credits", message: "3 crédits disponibles, 5 nécessaires.", balance: 3 }));
    assert.equal(err.message, "3 crédits disponibles, 5 nécessaires.");
    assert.deepEqual(err.details, { error: "insufficient_credits", message: "3 crédits disponibles, 5 nécessaires.", balance: 3 });
    // Même quand « error » est une phrase : « message » est le plus précis des deux.
    assert.equal((await toApiError(reponse(400, { error: "Une raison générale.", message: "La raison précise." }))).message, "La raison précise.");
  });

  test("sans rien d'exploitable : le statut, seul repère — et une panne n'est pas un refus", async () => {
    assert.equal((await toApiError(reponse(422, "pas du JSON"))).message, "La requête a été refusée (code 422).");
    assert.equal((await toApiError(reponse(422, {}))).message, "La requête a été refusée (code 422).");
    assert.equal((await toApiError(reponse(422, { error: "   " }))).message, "La requête a été refusée (code 422).");
    assert.equal((await toApiError(reponse(502, {}))).message, "Le service a rencontré une erreur. Réessayez dans un instant.");
    const bride = await toApiError(reponse(429, { error: "rate_limited" }, { "Retry-After": "12" }));
    assert.equal(bride.retryAfter, 12);
  });
});

describe("Hostinger parmi les hébergeurs proposés", () => {
  const hostinger = FOURNISSEURS.find((f) => f.id === "hostinger");

  test("ses serveurs et ses ports : ceux qui répondent (relevés depuis notre serveur le 12/10/2026)", () => {
    assert.ok(hostinger, "Hostinger est proposé");
    assert.deepEqual(
      [hostinger.imap, hostinger.imapPort, hostinger.smtp, hostinger.smtpPort, hostinger.smtpSsl],
      ["imap.hostinger.com", 993, "smtp.hostinger.com", 465, true],
    );
    // Ce qui fait échouer en premier : le mot de passe du compte client, pas celui de la boîte.
    assert.match(hostinger.avertissement ?? "", /celui de la boîte e-mail .* pas celui de votre compte Hostinger/);
  });

  test("« Autre » reste le DERNIER choix, et aucun domaine d'entreprise n'est deviné à l'adresse", () => {
    assert.equal(FOURNISSEURS[FOURNISSEURS.length - 1].id, "autre");
    assert.equal(new Set(FOURNISSEURS.map((f) => f.id)).size, FOURNISSEURS.length);
    assert.equal(fournisseurPour("contact@node-tech.eu"), null);
    assert.equal(fournisseurPour("matthias@gmail.com")?.id, "gmail");
  });

  test("chaque hébergeur proposé porte de quoi se connecter en chiffré : 993 en réception, 465 ou 587 en envoi", () => {
    for (const f of FOURNISSEURS) {
      assert.equal(f.imapPort, 993, f.id);
      assert.ok(f.smtpPort === 465 || f.smtpPort === 587, f.id);
      // 465 est du SSL implicite, 587 du STARTTLS : l'un sans l'autre est refusé d'emblée.
      assert.equal(f.smtpSsl, f.smtpPort === 465, f.id);
      if (f.id !== "autre") assert.ok(f.imap && f.smtp, f.id);
    }
  });
});

describe("⚠️  l'hébergeur d'un domaine, lu à son MX", () => {
  const mx = (...hotes: string[]): ResoudreMx => async () => hotes.map((exchange) => ({ exchange }));

  test("un domaine chez Hostinger est reconnu — ni la casse, ni le point final ne comptent", async () => {
    assert.equal((await hebergeurDuDomaine("contact@node-tech.eu", mx("mx1.hostinger.com", "mx2.hostinger.com")))?.id, "hostinger");
    assert.equal((await hebergeurDuDomaine("Contact@Node-Tech.eu", mx("MX1.Hostinger.com.")))?.id, "hostinger");
  });

  test("les autres hébergeurs dont le MX désigne les serveurs sans ambiguïté", async () => {
    assert.equal((await hebergeurDuDomaine("a@b.fr", mx("spool.mail.gandi.net", "fb.mail.gandi.net")))?.id, "gandi");
    assert.equal((await hebergeurDuDomaine("a@b.fr", mx("mx00.ionos.fr", "mx01.ionos.fr")))?.id, "ionos");
    assert.equal((await hebergeurDuDomaine("a@b.fr", mx("mta-gw.infomaniak.ch")))?.id, "infomaniak");
    assert.equal((await hebergeurDuDomaine("a@b.fr", mx("aspmx.l.google.com", "alt1.aspmx.l.google.com")))?.id, "gmail");
  });

  test("⚠️  OVH n'est PAS deviné : ses trois offres partagent leurs MX, pas leurs serveurs", async () => {
    assert.equal(await hebergeurDuDomaine("a@b.fr", mx("mx1.mail.ovh.net", "mx2.mail.ovh.net")), null);
  });

  test("un nom qui RESSEMBLE ne suffit pas, et deux maisons ne se devinent pas", async () => {
    assert.equal(await hebergeurDuDomaine("a@b.fr", mx("mx.faux-hostinger.com.pirate.net")), null);
    assert.equal(await hebergeurDuDomaine("a@b.fr", mx("hostinger.com.exemple.fr")), null);
    assert.equal(await hebergeurDuDomaine("a@b.fr", mx("mx1.fauxhostinger.com")), null, "« fauxhostinger.com » n'est pas un sous-domaine d'Hostinger");
    assert.equal(await hebergeurDuDomaine("a@b.fr", mx("mx1.hostinger.com", "filtre.antispam-tiers.fr")), null);
    assert.equal(await hebergeurDuDomaine("a@b.fr", mx()), null);
  });

  test("le résolveur qui échoue, une adresse sans domaine : on ne sait pas — et rien n'est levé", async () => {
    const enPanne: ResoudreMx = async () => {
      throw new Error("ENOTFOUND");
    };
    assert.equal(await hebergeurDuDomaine("a@b.fr", enPanne), null);
    let appels = 0;
    const compte: ResoudreMx = async () => (appels++, []);
    assert.equal(await hebergeurDuDomaine("pas-une-adresse", compte), null);
    assert.equal(await hebergeurDuDomaine("a@localhost", compte), null);
    assert.equal(appels, 0, "un domaine illisible n'est pas demandé au résolveur");
  });
});

describe("l'indice ajouté au refus", () => {
  const hostinger = FOURNISSEURS.find((f) => f.id === "hostinger")!;
  const saisie = (imap: string, smtp: string, o: { entrant?: boolean; sortant?: boolean } = {}) => ({
    imap,
    smtp,
    entrant: o.entrant ?? true,
    sortant: o.sortant ?? true,
  });

  test("⚠️  des serveurs qui ne sont pas ceux de l'hébergeur : les bons sont DITS, avec leurs ports", () => {
    assert.equal(
      indiceDHebergeur(hostinger, saisie("imap.node-tech.eu", "smtp.node-tech.eu")),
      "Le courrier de ce domaine est hébergé chez Hostinger : choisissez « Hostinger » sous « Votre hébergeur » — " +
        "réception imap.hostinger.com, port 993 ; envoi smtp.hostinger.com, port 465.",
    );
    // Un seul des deux est faux — l'envoi, ou la réception : l'indice vaut encore.
    assert.ok(indiceDHebergeur(hostinger, saisie("imap.hostinger.com", "mail.hostinger.com")));
    assert.ok(indiceDHebergeur(hostinger, saisie("mail.hostinger.com", "smtp.hostinger.com")));
  });

  test("⚠️  les bons serveurs sont déjà saisis : PAS d'indice — le refus vient d'ailleurs, du mot de passe", () => {
    assert.equal(indiceDHebergeur(hostinger, saisie("imap.hostinger.com", "smtp.hostinger.com")), null);
    assert.equal(indiceDHebergeur(hostinger, saisie(" IMAP.Hostinger.com ", "SMTP.HOSTINGER.COM")), null, "ni la casse ni les espaces");
  });

  test("une boîte d'envoi seul ne se juge pas sur un serveur de réception qu'elle n'a pas", () => {
    assert.equal(indiceDHebergeur(hostinger, saisie("", "smtp.hostinger.com", { entrant: false })), null);
    assert.ok(indiceDHebergeur(hostinger, saisie("", "smtp.autre.fr", { entrant: false })));
    assert.equal(indiceDHebergeur(hostinger, saisie("imap.hostinger.com", "", { sortant: false })), null);
  });

  test("hébergeur inconnu, ou « Autre » : rien à dire", () => {
    assert.equal(indiceDHebergeur(null, saisie("imap.x.fr", "smtp.x.fr")), null);
    assert.equal(indiceDHebergeur(FOURNISSEURS.find((f) => f.id === "autre")!, saisie("imap.x.fr", "smtp.x.fr")), null);
  });
});

describe("les refus du site, tels qu'il les écrit (relevés sur le vrai site le 12/10/2026)", () => {
  const INTROUVABLE = /^Le serveur indiqué est introuvable\./;
  const CHIFFREE = /^La connexion chiffrée a échoué\./;
  const IDENTIFIANTS = /^Identifiant ou mot de passe refusé par votre hébergeur\./;

  test("un nom de serveur faux — refusé en un instant, le mot de passe n'est pas essayé", () => {
    assert.match(traduireErreurFrappe("Frappe a répondu 500 — socket.gaierror: [Errno -2] Name or service not known"), INTROUVABLE);
  });

  test("un port qui ne parle pas le chiffrement attendu, en réception comme en envoi", () => {
    assert.match(traduireErreurFrappe("Frappe a répondu 500 — ssl.SSLError: [SSL: WRONG_VERSION_NUMBER] wrong version number (_ssl.c:992)"), CHIFFREE);
    assert.match(
      traduireErreurFrappe("Frappe a répondu 417 — frappe.exceptions.ValidationError: Serveur de messagerie sortant ou port invalide : [SSL: WRONG_VERSION_NUMBER] wrong version number (_ssl.c:992)"),
      CHIFFREE,
    );
  });

  test("des identifiants refusés : le site répond en FRANÇAIS, et le refus de l'hébergeur y reste lisible", () => {
    assert.match(
      traduireErreurFrappe("Frappe a répondu 417 — frappe.email.smtp.InvalidEmailCredentials: Veuillez vérifier vos identifiants de connexion e-mail. imaplib.IMAP4.error: b'[AUTHENTICATIONFAILED] Authentication failed.'"),
      IDENTIFIANTS,
    );
    assert.match(
      traduireErreurFrappe("Frappe a répondu 417 — frappe.email.smtp.InvalidEmailCredentials: Veuillez vérifier vos identifiants de connexion e-mail. smtplib.SMTPAuthenticationError: (535, b'5.7.8 Error: authentication failed: (reason unavailable)')"),
      IDENTIFIANTS,
    );
  });

  test("⚠️  un doublon : le NOM affiché ou l'adresse — le message ne dit plus que l'adresse", () => {
    const attendu = "Une boîte porte déjà ce nom affiché ou cette adresse dans votre espace. Donnez un autre nom à celle-ci, ou corrigez la boîte existante.";
    assert.equal(traduireErreurFrappe("Frappe a répondu 409 — frappe.exceptions.DuplicateEntryError: ('Email Account', 'matthias', IntegrityError(1062, \"Duplicate entry 'matthias' for key 'PRIMARY'\"))"), attendu);
    assert.equal(traduireErreurFrappe("Frappe a répondu 409 — Email Account matthias already exists"), attendu);
    assert.equal(traduireErreurFrappe("Frappe a répondu 409 — Compte de messagerie matthias existe déjà"), attendu);
  });

  test("notre propre appel qui expire n'est pas pris pour un port fermé chez l'hébergeur", () => {
    assert.match(traduireErreurFrappe("Frappe n'a pas répondu en 45 s."), /^Votre serveur de messagerie n'a pas répondu à temps\./);
  });
});

describe("⚠️  plusieurs boîtes : « ramener les réponses » se DÉPLACE, il ne bloque plus la deuxième", () => {
  /**
   * Le 14/10/2026, en production, le propriétaire raccorde une deuxième boîte
   * en cochant « Ramener les réponses sur le devis ou la facture concernée ».
   * Refus : « La liaison automatique ne peut être activée que pour un seul
   * compte de messagerie. » — sa première boîte la portait déjà. L'écran
   * promettait de la déplacer ; seule notre base le faisait, pas Frappe.
   */
  const lire = (chemin: string) => readFileSync(chemin, "utf8");

  test("le refus de Frappe, en anglais comme en français, devient une phrase qui dit quoi faire", () => {
    for (const brut of [
      "La liaison automatique ne peut être activée que pour un seul compte de messagerie.",
      "frappe.exceptions.ValidationError: Automatic Linking can be activated only for one Email Account.",
    ]) {
      const dit = traduireErreurFrappe(brut);
      assert.match(dit, /une seule peut le faire/, brut);
      assert.match(dit, /Décochez « Ramener les réponses sur le devis ou la facture concernée »/, brut);
    }
  });

  test("Frappe : retiré des autres AVANT d'être posé — et rendu à qui l'avait si la pose échoue", () => {
    const comptes = lire("src/lib/mail/comptes.ts");
    const debut = comptes.indexOf("export async function confierLeRattachement(");
    assert.ok(debut > 0);
    const corps = comptes.slice(debut, comptes.indexOf("\n}\n", debut));
    const retrait = corps.indexOf('updateDocOnTarget(target, "Email Account", p.name, { enable_automatic_linking: 0 })');
    const pose = corps.indexOf('updateDocOnTarget(target, "Email Account", nomFrappe, { enable_automatic_linking: 1 })');
    assert.ok(retrait > 0 && pose > retrait, "retirer, puis poser");
    assert.match(corps, /if \(p\.name === nomFrappe\) continue;/, "jamais retiré à celle qui le reçoit");
    assert.match(corps, /for \(const nom of retires\) \{\s+await updateDocOnTarget\(target, "Email Account", nom, \{ enable_automatic_linking: 1 \}\)/);
  });

  test("raccorder : la boîte est créée SANS, puis il lui est confié — un mot de passe refusé ne touche à rien", () => {
    const route = lire("src/app/api/settings/messagerie/route.ts");
    const creation = route.indexOf("await creerCompteFrappe(tenantId, { ...compte, adressageDirect: false })");
    const confie = route.indexOf("await confierLeRattachement(tenantId, nomFrappe)");
    const declaree = route.indexOf("await declarerBoite(tenantId, { userId, isManager }, { ...declaration, adressageDirect: rattachement }, nomFrappe)");
    assert.ok(creation > 0 && confie > creation && declaree > confie, "créer, confier, puis écrire chez nous ce que Frappe a fait");
    // Notre base suit Frappe : sans déplacement réussi, la boîte est déclarée sans le rattachement.
    assert.match(route, /let rattachement = false;/);
    assert.match(route, /\.\.\.\(avertissement \? \{ avertissement \} : \{\}\)/);
  });

  test("corriger une boîte : seul un rattachement qu'une AUTRE porte se déplace ; celle qui le porte le garde", () => {
    const route = lire("src/app/api/settings/messagerie/[id]/route.ts");
    assert.match(route, /const aDeplacer = declaration\.adressageDirect && !existante\.adressageDirect;/);
    assert.match(route, /majCompteFrappe\(tenantId, existante\.compteFrappe, aDeplacer \? \{ \.\.\.compte, adressageDirect: false \} : compte\)/);
    const confie = route.indexOf("await confierLeRattachement(tenantId, existante.compteFrappe)");
    assert.ok(confie > 0 && confie < route.indexOf("await majBoite(tenantId, acces, id, { ...declaration, adressageDirect: rattachement })"));
  });

  test("le rattachement suppose la réception — Frappe le refuse à une boîte qui ne relève rien", () => {
    assert.match(lire("src/app/api/settings/messagerie/route.ts"), /adressageDirect: isManager && corps\.adressageDirect === true && corps\.entrant !== false,/);
    assert.match(
      lire("src/app/api/settings/messagerie/[id]/route.ts"),
      /adressageDirect: \(isManager \? corps\.adressageDirect === true : existante\.adressageDirect\) && corps\.entrant !== false,/,
    );
  });

  test("l'écran affiche l'avertissement quand le déplacement n'a pas pu se faire", () => {
    const ecran = lire("src/components/settings/messagerie.tsx");
    assert.match(ecran, /typeof lu\?\.avertissement === "string"\s+\? lu\.avertissement/);
  });
});
