import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CATEGORIES,
  ETIQUETTES,
  MOTIFS_DESINSCRIPTION,
  PREFIXE_ETIQUETTE,
  ROBOTS,
  adressesDe,
  categorieDesEtiquettes,
  classer,
  estConversation,
  estTransactionnel,
  etiquettesPosees,
  lireAdresse,
  type SignauxMessage,
} from "@/lib/mail/tri-regles";
import { filtresListe } from "@/lib/mail/messages";

/**
 * Le tri de la messagerie.
 *
 * Presque tous les cas ci-dessous viennent de la première boîte réellement
 * raccordée (408 messages, 21/09/2026) : ce sont les classements que la
 * première version des règles a RATÉS, ou qu'elle devait absolument tenir.
 * Les adresses de personnes ont été remplacées ; celles des robots sont vraies.
 */

const m = (expediteur: string, objet: string, plus: Partial<SignauxMessage> = {}): SignauxMessage => ({
  expediteur,
  objet,
  aLienDesinscription: false,
  correspondantConnu: false,
  ...plus,
});
const pub = { aLienDesinscription: true };

describe("dans le doute, Principale", () => {
  test("une personne reste en Principale, même si son message traîne un lien de désinscription", () => {
    // Le défaut trouvé à l'essai : une réponse « Re: » citant une lettre
    // d'information partait en Promotions.
    assert.equal(classer(m("jean.dupont@gmail.com", "Re:", pub)).categorie, "principal");
    assert.equal(classer(m("marie@orange.fr", "Devis pour la terrasse", pub)).categorie, "principal");
    assert.equal(classer(m("l.martin@menuiserie-martin.fr", "TR: plans de l'escalier", pub)).categorie, "principal");
    assert.equal(classer(m("contact@menuiserie-martin.fr", "Votre demande de devis")).categorie, "principal");
  });

  test("les boîtes partagées d'une PME ne sont pas des robots", () => {
    for (const locale of ["info", "contact", "support", "facturation", "compta", "commercial"]) {
      const c = classer(m(`${locale}@fournisseur-acier.fr`, "Facture F-2026-0918"));
      assert.equal(c.categorie, "principal", locale);
    }
  });

  test("un correspondant connu n'est jamais déclassé, quoi que dise son message", () => {
    const sans = classer(m("hello@agence-web.fr", "Nos nouveautés de septembre", pub));
    assert.equal(sans.categorie, "promotions");
    assert.equal(sans.aVerifier, true, "c'est pour lui que la passe interroge le CRM");
    const avec = classer(m("hello@agence-web.fr", "Nos nouveautés de septembre", { ...pub, correspondantConnu: true }));
    assert.equal(avec.categorie, "principal");
  });

  test("on n'interroge pas le CRM pour un robot", () => {
    assert.equal(classer(m("no-reply@revolut.com", "Nouveautés", pub)).aVerifier, false);
  });

  test("un collègue n'est pas un expéditeur à classer — sauf chez une messagerie grand public", () => {
    const maison = { ...pub, domainesMaison: ["atelier-dupont.fr", "gmail.com"] };
    assert.equal(classer(m("paul@atelier-dupont.fr", "Point de la semaine", maison)).raison, "même organisation");
    // Le robot de la maison reste un robot.
    assert.equal(classer(m("ne-pas-repondre@atelier-dupont.fr", "Votre facture", maison)).categorie, "notifications");
  });

  test("une adresse illisible n'est pas un indice de publicité", () => {
    assert.equal(classer(m("", "Offre spéciale", pub)).categorie, "principal");
    assert.equal(classer(m("pas-une-adresse", "Offre spéciale", pub)).categorie, "principal");
  });

  test("le domaine « noreply-conseil.example » est une entreprise, pas un robot", () => {
    assert.equal(classer(m("julie@noreply-conseil.example", "Votre commande de tôles")).categorie, "principal");
    assert.equal(classer(m("node-crm@noreply.github.com", "[org/depot] Correctif (PR #12)", pub)).categorie, "notifications");
  });
});

describe("deux indices pour un envoi en nombre, jamais un seul", () => {
  test("un pied de page RGPD ne fait pas d'une personne une publicité", () => {
    // Les cas de l'audit : la première version tenait le lien seul pour une
    // preuve, et « marketing@ » aussi.
    assert.equal(classer(m("sophie@menuiserie-martin.fr", "Suite à notre rendez-vous", pub)).categorie, "principal");
    assert.equal(classer(m("client@exemple.com", "Désinscription", pub)).categorie, "principal");
    assert.equal(classer(m("julie@startup.fr", "Une question sur votre offre", pub)).categorie, "principal");
    assert.equal(classer(m("marketing@grande-surface.fr", "Commande de flyers pour octobre")).categorie, "principal");
    assert.equal(classer(m("pub@journal-local.fr", "Parution du 12 octobre")).categorie, "principal");
    assert.equal(classer(m("offres@negoce-bois.fr", "Prix du chêne au 1er octobre")).categorie, "principal");
  });

  test("le lien PLUS un mot d'adresse, ou un sous-domaine d'envoi, ou un robot : envoi en nombre", () => {
    assert.equal(classer(m("hello@agence-web.fr", "Nos nouveautés", pub)).categorie, "promotions");
    assert.equal(classer(m("welcome@openrouter.ai", "Requests can now stay in the EU", pub)).categorie, "promotions");
    assert.equal(classer(m("contact@actu.helloasso.com", "Bienvenue", pub)).categorie, "promotions");
    assert.equal(classer(m("news@emails.hellowork.com", "Les offres", pub)).categorie, "promotions");
    assert.equal(classer(m("news@insideapple.apple.com", "Voici le nouvel iPhone")).categorie, "promotions");
    assert.equal(classer(m("noreply@exemple.com", "Nouveautés", pub)).categorie, "promotions");
    // Un lien PLUS un objet qui vend : c'est une réclame, même depuis `contact@`.
    assert.equal(classer(m("uber@uber.com", "60% offerts sur vos courses", pub)).categorie, "promotions");
    assert.equal(classer(m("contact@medisante.example", "Et si ta prépa était offerte ?", pub)).categorie, "promotions");
  });

  test("les préfixes de passerelle n'empêchent pas de reconnaître une réponse", () => {
    assert.equal(estConversation("[EXTERNE] RE: Commande de septembre"), true);
    assert.equal(estConversation("EXT: Re: plans"), true);
    assert.equal(estConversation("[EXTERNE] Nouveautés"), false);
    assert.equal(classer(m("paul@fournisseur.fr", "[EXTERNE] RE: Commande de septembre", pub)).categorie, "principal");
  });

  test("une personne chez un outil ou un réseau peut être un correspondant", () => {
    const outil = classer(m("julie@stripe.com", "Suite à notre échange"));
    assert.equal(outil.categorie, "principal");
    const outilPub = classer(m("julie@stripe.com", "Suite à notre échange", pub));
    assert.deepEqual([outilPub.categorie, outilPub.aVerifier], ["notifications", true]);
    assert.equal(classer(m("julie@stripe.com", "Suite à notre échange", { ...pub, correspondantConnu: true })).categorie, "principal");
    const reseau = classer(m("anne.petit@linkedin.com", "Partenariat"));
    assert.deepEqual([reseau.categorie, reseau.aVerifier], ["reseaux", true]);
    assert.equal(classer(m("messages-noreply@linkedin.com", "Vous avez un message", pub)).aVerifier, false);
  });

  test("un nom affiché entre chevrons ne fait pas un robot", () => {
    assert.equal(classer(m("Alerte Martin <a.martin@client.fr>", "Devis")).categorie, "principal");
  });
});

describe("les administrations se lisent", () => {
  test("un message personnel d'une administration reste en Principale, robot et sous-domaine d'envoi compris", () => {
    // Partait en Promotions : « emailing » dans le sous-domaine.
    assert.equal(
      classer(m("nepasrepondre@emailing.caf.fr", "Déclarez maintenant vos ressources trimestrielles", pub)).categorie,
      "principal",
    );
    assert.equal(
      classer(m("assurance-maladie@info.ameli.fr", "Votre dossier nécessite un complément d'information", pub)).categorie,
      "principal",
    );
    assert.equal(classer(m("ne-pas-repondre@dgfip.finances.gouv.fr", "Avis d'impôt disponible")).categorie, "principal");
  });

  test("leurs lettres d'information descendent en Notifications, pas en Promotions", () => {
    const c = classer(m("assurance-maladie@info.ameli.fr", "Trois raisons de télécharger l'appli carte Vitale", pub));
    assert.equal(c.categorie, "notifications");
  });
});

describe("robots, publicité, réseaux", () => {
  test("réseaux sociaux, sous-domaines compris", () => {
    for (const a of ["invitations@linkedin.com", "edm.support@tiktok.com", "notification@facebookmail.com", "info@e.linkedin.com"]) {
      assert.equal(classer(m(a, "Vous avez une invitation", pub)).categorie, "reseaux", a);
    }
    // « x.com » ne doit pas attraper tout domaine finissant par x.com.
    assert.notEqual(classer(m("contact@linux.com", "Bonjour")).categorie, "reseaux");
  });

  test("un outil de travail est une notification, même avec son lien « se désabonner »", () => {
    // 56 messages sur 408 : sans cette règle, GitHub partait en Promotions.
    assert.equal(classer(m("notifications@github.com", "[org/depot] Nouveau commentaire", pub)).categorie, "notifications");
    assert.equal(classer(m("receipts@stripe.com", "Your receipt from ACME", pub)).categorie, "notifications");
  });

  test("chez un même robot, l'objet départage la facture de la réclame", () => {
    assert.equal(classer(m("notification@thefork.fr", "Votre réservation est confirmée", pub)).categorie, "notifications");
    assert.equal(classer(m("notification@thefork.fr", "-50% ce week-end dans votre ville", pub)).categorie, "promotions");
    assert.equal(classer(m("noreply-accounts@google.com", "Alerte de sécurité")).categorie, "notifications");
    assert.equal(classer(m("no-reply@revolut.com", "Your statement is ready", pub)).categorie, "notifications");
  });

  test("une adresse d'envoi commercial est une promotion", () => {
    assert.equal(classer(m("newsletter@emails.hellowork.com", "Les offres de la semaine", pub)).categorie, "promotions");
    assert.equal(classer(m("news@insideapple.apple.com", "Voici le nouvel iPhone")).categorie, "promotions");
    assert.equal(classer(m("hello@announce.deliveroo.com", "Nouveau sur Deliveroo", pub)).categorie, "promotions");
    // « hello@ » SANS lien de désinscription : ce n'est pas un indice suffisant.
    assert.equal(classer(m("hello@jeune-pousse.fr", "Suite à notre échange")).categorie, "principal");
  });
});

describe("un objet transactionnel", () => {
  test("un mot ne suffit pas : il doit être À LA PERSONNE, ou ne servir qu'à cela", () => {
    // Les trois faux positifs de la première version, relevés sur la vraie boîte.
    assert.equal(estTransactionnel("Dernière chance ! -40% sur votre prochaine commande !"), false);
    assert.equal(estTransactionnel("Solutions de paiement en ligne, WooCommerce et meilleurs CRM"), false);
    assert.equal(estTransactionnel("Use Kimi K3 in Codex and Claude Code"), false);

    for (const o of [
      "Votre facture de septembre",
      "Your order has shipped",
      "Votre nouvelle facture est disponible",
      "Code de vérification : 482913",
      "Alerte de sécurité",
      "Réinitialisation de votre mot de passe",
      "Rappel : échéance du 30 septembre",
      // Ratés par la première version, relevés par l'audit du 23/09/2026.
      "Facture F-2026-0918",
      "Invoice INV-2026-001",
      "Nouvelle facture",
      "Payment received",
      "Paiement reçu",
      "Booking confirmation",
      "Relevé de compte de septembre",
      "Facture n° 118 – TVA 20 %",
      "Votre facture Free Pro est disponible",
    ]) {
      assert.equal(estTransactionnel(o), true, o);
    }
  });

  test("un objet qui VEND l'emporte sur la tournure transactionnelle qu'il contient", () => {
    assert.equal(estTransactionnel("Votre commande : -20% si vous validez ce soir"), false);
    assert.equal(estTransactionnel("Livraison gratuite sur votre commande"), false);
  });
});

describe("la règle de la personne, et le pourriel", () => {
  test("la règle posée par la personne bat tout, même le marquage de l'hébergeur", () => {
    const c = classer(m("newsletter@fournisseur.fr", "[SPAM] Tarifs d'octobre", { ...pub, regle: "principal" }));
    assert.deepEqual([c.categorie, c.indesirable], ["principal", false]);
    assert.equal(classer(m("paul@gmail.com", "Bonjour", { regle: "promotions" })).categorie, "promotions");
  });

  test("seul un objet MARQUÉ par l'hébergeur part aux indésirables — jamais une devinette", () => {
    for (const o of ["[SPAM] Gagnez un iPhone", "***SPAM*** offre", "[***SPAM***] offre", "[Suspected Spam] hello", "{Spam?} bonjour"]) {
      assert.equal(classer(m("x@exemple.com", o)).indesirable, true, o);
    }
    // Un client qui PARLE de spam n'en est pas un — ni le résumé de quarantaine
    // de l'hébergeur, ni une alerte Spamhaus.
    for (const o of ["Spam sur notre formulaire de contact", "Re: [SPAM] que faire de ces messages ?", "GAGNEZ 1000 € MAINTENANT !!!", "[Spamhaus] Listing notification", "[Indésirables] Résumé du jour"]) {
      assert.equal(classer(m("client@exemple.com", o)).indesirable, false, o);
    }
    // Un correspondant CONNU dont l'hébergeur doute reste un correspondant : la
    // passe vérifie avant de marquer (`aVerifier`), et le connu l'emporte.
    assert.equal(classer(m("client@exemple.com", "[SPAM] Commande urgente")).aVerifier, true);
    assert.equal(classer(m("client@exemple.com", "[SPAM] Commande urgente", { correspondantConnu: true })).indesirable, false);
    assert.equal(classer(m("no-reply@x.com", "[SPAM] offre")).aVerifier, false);
    // Sorti des indésirables, il doit reparaître en Principale.
    assert.equal(classer(m("x@exemple.com", "[SPAM] offre", pub)).categorie, "principal");
  });
});

describe("les étiquettes", () => {
  test("une par catégorie, toutes sous le même préfixe, et elles ne bougent plus", () => {
    // ⚠️  Ces chaînes sont écrites dans la base de chaque client. Si ce test
    //     casse parce qu'on les a « renommées », il faut annuler le renommage.
    assert.deepEqual(ETIQUETTES, {
      principal: "nodeos-tri-principal",
      notifications: "nodeos-tri-notifications",
      promotions: "nodeos-tri-promotions",
      reseaux: "nodeos-tri-reseaux",
    });
    for (const c of CATEGORIES) assert.ok(ETIQUETTES[c].startsWith(PREFIXE_ETIQUETTE));
    // Aucune n'est le préfixe d'une autre : `LIKE '%nodeos-tri-promo%'` n'attraperait rien d'autre.
    for (const a of CATEGORIES) for (const b of CATEGORIES) if (a !== b) assert.ok(!ETIQUETTES[a].includes(ETIQUETTES[b]));
  });

  test("relit la colonne de Frappe, étiquettes de l'utilisateur comprises", () => {
    assert.equal(categorieDesEtiquettes(",nodeos-tri-promotions"), "promotions");
    assert.equal(categorieDesEtiquettes(",urgent,nodeos-tri-reseaux,client"), "reseaux");
    assert.equal(categorieDesEtiquettes(",urgent"), null);
    assert.equal(categorieDesEtiquettes(null), null);
    // Deux étiquettes (anormal) : c'est l'onglet que la LISTE affiche qui gagne —
    // et la liste filtre Principale par négation des trois autres. Rendre
    // « principal » ici faisait annoncer un rangement que l'écran ne montrait pas.
    assert.equal(categorieDesEtiquettes(",nodeos-tri-promotions,nodeos-tri-principal"), "promotions");
    assert.deepEqual(etiquettesPosees(",nodeos-tri-promotions,urgent,nodeos-tri-principal"), ["principal", "promotions"]);
  });
});

describe("les filtres de la liste", () => {
  const base = { comptes: ["contact"], vue: "reception" as const };
  // Les étiquettes des ONGLETS : l'exclusion des dossiers (18/10/2026) a son
  // propre test, plus bas.
  const surEtiquettes = (f: unknown[]) =>
    (f as unknown[][]).filter((x) => x[0] === "_user_tags" && !String(x[2]).includes("nodeos-dossier-"));

  test("« Principale » est la NÉGATION des trois autres : un message pas encore classé s'y trouve", () => {
    const f = surEtiquettes(filtresListe({ ...base, categorie: "principal" }));
    assert.equal(f.length, 3);
    for (const x of f) assert.equal(x[1], "not like");
    assert.ok(!JSON.stringify(f).includes(ETIQUETTES.principal), "filtrer sur l'étiquette « principal » cacherait le courrier non classé");
  });

  test("un autre onglet est un LIKE sur sa seule étiquette ; « Tous » ne filtre rien", () => {
    assert.deepEqual(surEtiquettes(filtresListe({ ...base, categorie: "promotions" })), [
      ["_user_tags", "like", "%nodeos-tri-promotions%"],
    ]);
    assert.deepEqual(surEtiquettes(filtresListe({ ...base, categorie: null })), []);
  });

  test("un message rangé dans un dossier quitte la réception, quel que soit l'onglet", () => {
    for (const categorie of ["principal", "promotions", null] as const) {
      const f = filtresListe({ ...base, categorie }) as unknown[][];
      assert.deepEqual(f.find((x) => String(x[2]).includes("nodeos-dossier-")), ["_user_tags", "not like", "%nodeos-dossier-%"], String(categorie));
    }
    // Les autres vues ne l'excluent pas : un message envoyé reste dans « envoyés ».
    for (const vue of ["envoyes", "corbeille", "indesirables", "suivis"] as const) {
      assert.ok(!JSON.stringify(filtresListe({ comptes: ["contact"], vue })).includes("nodeos-dossier-"), vue);
    }
  });

  test("la vue d'un dossier : son étiquette seule, sans corbeille ni indésirables ; sans étiquette valide, RIEN", () => {
    const f = filtresListe({ comptes: ["contact"], vue: "dossier", etiquetteDossier: "nodeos-dossier-ab12cd34" }) as unknown[][];
    assert.ok(f.some((x) => x[0] === "_user_tags" && x[1] === "like" && x[2] === "%nodeos-dossier-ab12cd34%"));
    assert.ok(f.some((x) => x[0] === "email_status" && x[1] === "not in"));
    assert.deepEqual(f.find((x) => x[0] === "email_account"), ["email_account", "in", ["contact"]]);
    for (const etiquette of [null, "", "nodeos-tri-promotions", "nodeos-dossier-%"]) {
      const v = filtresListe({ comptes: ["contact"], vue: "dossier", etiquetteDossier: etiquette }) as unknown[][];
      assert.deepEqual(v.find((x) => x[0] === "name"), ["name", "in", []], String(etiquette));
    }
  });

  test("l'onglet ne s'applique qu'à la réception, et ne remplace jamais le cloisonnement", () => {
    for (const vue of ["envoyes", "corbeille", "indesirables", "suivis"] as const) {
      assert.deepEqual(surEtiquettes(filtresListe({ comptes: ["contact"], vue, categorie: "promotions" })), [], vue);
    }
    const f = filtresListe({ ...base, categorie: "promotions" }) as unknown[][];
    assert.deepEqual(f.find((x) => x[0] === "email_account"), ["email_account", "in", ["contact"]]);
  });
});

describe("les listes et les motifs", () => {
  test("tout ce que `expediteur.ts` tient pour un robot, le tri aussi", () => {
    // Les deux listes sont recopiées (l'une porte `server-only`) : ce test est
    // ce qui les empêche de diverger.
    const source = readFileSync(new URL("../src/lib/mail/expediteur.ts", import.meta.url), "utf8");
    const liste = source.slice(source.indexOf("const AUTOMATIQUES = ["), source.indexOf("];", source.indexOf("const AUTOMATIQUES = [")));
    const motifs = [...liste.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.ok(motifs.length >= 10);
    for (const motif of motifs) assert.ok(ROBOTS.includes(motif), `« ${motif} » manque au tri`);
  });

  test("les racines de désinscription attrapent les trois graphies, pas « s'abonner »", () => {
    const comme = (motif: string, texte: string) =>
      new RegExp(motif.replace(/%/g, ".*"), "i").test(texte);
    const trouve = (texte: string) => MOTIFS_DESINSCRIPTION.some((x) => comme(x, texte));
    for (const t of ["Unsubscribe here", "Se désinscrire", "se desinscrire", "Se d&eacute;sinscrire", "Me désabonner", "pour ne plus recevoir nos messages"]) {
      assert.ok(trouve(t), t);
    }
    assert.ok(!trouve("Cliquez ici pour s'abonner"));
    assert.ok(!trouve("Bonjour, voici le devis demandé."));
  });

  test("lit une adresse et une liste de destinataires", () => {
    assert.deepEqual(lireAdresse("Hello@Announce.Deliveroo.com")?.sousDomaines, ["announce"]);
    assert.deepEqual(lireAdresse("newsletter.fr@clickandboat.com")?.motsLocaux, ["newsletter", "fr"]);
    assert.equal(lireAdresse("sans-arobase"), null);
    assert.deepEqual(adressesDe('"Jean Dupont" <jean@exemple.fr>, MARIE@exemple.fr'), ["jean@exemple.fr", "marie@exemple.fr"]);
  });
});

describe("le droit de modifier un message", () => {
  const lire = (f: string) => readFileSync(new URL(`../src/lib/mail/${f}`, import.meta.url), "utf8");

  test("tout ce qui ÉCRIT sur un message s'assure d'abord du droit d'écriture", () => {
    // Frappe ne donne à AUCUN rôle l'écriture sur `Communication`. Sans cet
    // appel, la corbeille, les indésirables et le tri répondent 403 — et la
    // messagerie a l'air de marcher, puisque LIRE marche. Trois semaines ainsi.
    const tri = lire("tri.ts");
    const marquage = lire("marquage.ts");
    assert.ok(tri.split("assurerEcritureMessages(target)").length - 1 >= 2, "la passe ET le rangement à la main");
    assert.match(marquage, /assurerEcritureMessages\(target\)/);
    // Et l'appel précède la première écriture de chaque fonction.
    assert.ok(marquage.indexOf("assurerEcritureMessages(target)") < marquage.indexOf('"frappe.client.set_value"'));
  });

  test("un refus n'est plus avalé : il est journalisé", () => {
    assert.doesNotMatch(lire("marquage.ts"), /catch \{\s*\/\/ Un message qui refuse/);
  });

  test("le journal annonce ce qui a été ÉCRIT, pas ce qui a été lu", () => {
    const tri = lire("tri.ts");
    assert.match(tri, /classes \+= b\.ecrits/);
    assert.doesNotMatch(tri, /classes \+= b\.lus/);
  });
});

describe("ce que l'audit du 23/09/2026 a fait fermer", () => {
  const lire = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

  test("la route interne n'a plus de mode « à blanc » : le jeton seul ne lit le courrier de personne", () => {
    const route = lire("../src/app/api/internal/mail-tri/route.ts");
    // Le CODE ne lit plus le paramètre, ni n'appelle la passe à blanc. Le
    // commentaire, lui, dit pourquoi : on le retire avant de chercher.
    const code = route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /searchParams|passeDeTri\(|a_blanc/);
    assert.match(route, /derniere/);
  });

  test("l'écriture sur les messages va à un rôle DÉDIÉ, et Tag Link n'est plus lisible par « All »", () => {
    const d = lire("../src/lib/mail/droit-ecriture.ts");
    assert.match(d, /ROLE_MESSAGERIE = "NodeOS Mail Service"/);
    // System Manager (le Dirigeant) ne garde pas l'écriture accordée par erreur.
    assert.match(d, /"System Manager", "write", 0\)/);
    // La règle « All » de Tag Link est retirée, et le résultat RELU.
    assert.match(d, /doctype: "Tag Link",\s*role: "All"/);
    assert.match(d, /!regles\.some\(\(r\) => r\.role === "All"\)/);
    // `update` sur un rôle sans ligne ne fait rien : `add` d'abord.
    assert.ok(d.indexOf(`\${PERMISSIONS}.add`) < d.indexOf(`"write", 1)`));
  });

  test("les gestes qui écrivent chez Frappe sont bridés par personne", () => {
    const marquage = lire("../src/app/api/mail/marquage/route.ts");
    const regles = lire("../src/app/api/mail/regles-tri/route.ts");
    assert.match(marquage, /enforceRateLimit\("mailTri", userId\)/);
    assert.match(regles, /enforceRateLimit\("mailTri", userId\)/);
  });

  test("plus d'échappement LIKE : Frappe double déjà les antislashs", () => {
    for (const f of ["../src/lib/mail/tri.ts", "../src/lib/mail/messages.ts"]) {
      assert.doesNotMatch(lire(f), /replace\(\/\[%_\\\\\]\/g|replace\(\/\[%_\]\/g/, f);
    }
  });

  test("la question « déjà écrit » est posée boîte par boîte, et un échec n'est pas un « non »", () => {
    const tri = lire("../src/lib/mail/tri.ts");
    assert.match(tri, /\["email_account", "=", compte\]/);
    assert.match(tri, /complet: boolean/);
    assert.match(tri, /bilan\.reportes\+\+/);
  });
});

describe("l'écran des règles de tri", () => {
  const lire = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  const tri = lire("../src/lib/mail/tri.ts");
  const route = lire("../src/app/api/mail/regles-tri/route.ts");

  test("la route est derrière la session, et n'offre pas de POST", () => {
    // Une règle se pose depuis un message qu'on a sous les yeux, jamais depuis
    // un formulaire à froid où l'adresse serait tapée de mémoire.
    assert.match(route, /export async function GET/);
    assert.match(route, /export async function DELETE/);
    assert.doesNotMatch(route, /export async function (POST|PUT)/);
    for (const m of route.matchAll(/export async function \w+[\s\S]*?\n\}/g)) {
      assert.match(m[0], /requireSession\(\)/, m[0].slice(0, 40));
    }
  });

  test("le retrait vérifie que la boîte est à l'appelant AVANT de toucher la base", () => {
    const fn = tri.slice(tri.indexOf("export async function supprimerRegle"));
    const controle = fn.indexOf("comptes.includes(compteFrappe)");
    const ecriture = fn.indexOf("DELETE FROM mail_regles_tri");
    assert.ok(controle > 0 && ecriture > controle, "le contrôle doit précéder le DELETE");
    // Et l'adresse est normalisée comme à la pose : sinon « Jean@… » ne
    // trouverait jamais la règle posée pour « jean@… ».
    assert.match(fn, /expediteur\.trim\(\)\.toLowerCase\(\)/);
  });

  test("retirer une règle rend ses messages au tri automatique, après la réponse", () => {
    const fn = tri.slice(tri.indexOf("export async function supprimerRegle"));
    // TOUTES les étiquettes de tri du message, pas seulement la gagnante.
    assert.match(fn, /etiquettesPosees\(l\._user_tags\)/);
    assert.match(fn, /retirerEtiquette\(target, c, l\.name\)/);
    assert.match(fn, /passeUnique\(tenantId\)/);
    assert.match(route, /after\(\(\) => r\.suite\(\)/);
  });

  test("la liste ne perd ni les règles d'une boîte retirée, ni celles d'un auteur parti", () => {
    const fn = tri.slice(tri.indexOf("export async function reglesVisibles"), tri.indexOf("export async function supprimerRegle"));
    // Les deux jointures, nommées — un simple comptage attraperait aussi le
    // commentaire qui explique pourquoi elles sont là.
    assert.match(fn, /LEFT JOIN LATERAL \(/);
    assert.match(fn, /LEFT JOIN users u ON u\.id = r\.cree_par/);
    assert.match(fn, /r\.compte_frappe = ANY\(\$1::varchar\[\]\)/);
  });
});
