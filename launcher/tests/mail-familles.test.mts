import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";

import {
  FAMILLES_D_ENVOI,
  adresseDeReponse,
  adresseNue,
  adresseValide,
  boitesDEnvoi,
  etatDesFamilles,
  expeditionDeLaFamille,
  identifiantsSmtp,
  type Environnement,
} from "@/lib/mail/familles";
import { diagnosticMail, envoyerEmail, verifierTransport } from "@/lib/mail/mailer";

/**
 * Une boîte d'envoi par famille de messages automatiques (12/10/2026).
 *
 * Tout partait d'une seule adresse. Désormais les notifications, la
 * facturation et la lettre d'information peuvent partir chacune de sa boîte —
 * et chacune s'y authentifie pour elle-même, sans quoi le serveur refuse
 * l'envoi.
 *
 * Deux sortes d'essais :
 *
 *   • les règles, sur le module pur (`lib/mail/familles.ts`) ;
 *   • le VRAI envoi, par le vrai `envoyerEmail`, contre un serveur SMTP tenu
 *     ici même : il note qui s'est authentifié, avec quel mot de passe, et ce
 *     que porte le message. Aucun appel ne sort de la machine.
 */

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const UNE_BOITE: Environnement = {
  MAIL_TRANSPORT: "smtp",
  MAIL_FROM: "NØDE OS <support@exemple.test>",
  SMTP_HOST: "smtp.exemple.test",
  SMTP_USER: "support@exemple.test",
  SMTP_PASSWORD: "commun",
};

describe("d'où part chaque famille", () => {
  test("sans rien régler de plus, tout part de la boîte par défaut — comme avant", () => {
    for (const famille of [undefined, "notifications", "facturation", "nouveautes"] as const) {
      assert.deepEqual(expeditionDeLaFamille(UNE_BOITE, famille), {
        expediteur: "NØDE OS <support@exemple.test>",
        adresse: "support@exemple.test",
        propre: false,
      });
    }
    assert.deepEqual(boitesDEnvoi(UNE_BOITE), [{ adresse: "support@exemple.test" }]);
    assert.ok(etatDesFamilles(UNE_BOITE).every((f) => !f.propre && f.adresse === "support@exemple.test" && !f.probleme));
  });

  test("une famille qui a sa boîte en part, et les autres ne bougent pas", () => {
    const env = { ...UNE_BOITE, MAIL_FROM_FACTURATION: "Facturation NØDE OS <Billing@Exemple.test>" };
    assert.deepEqual(expeditionDeLaFamille(env, "facturation"), {
      expediteur: "Facturation NØDE OS <Billing@Exemple.test>",
      adresse: "billing@exemple.test",
      propre: true,
    });
    assert.equal(expeditionDeLaFamille(env, "notifications")?.adresse, "support@exemple.test");
    assert.equal(expeditionDeLaFamille(env, "nouveautes")?.adresse, "support@exemple.test");
    assert.equal(expeditionDeLaFamille(env)?.adresse, "support@exemple.test");
  });

  test("l'adresse seule prend le nom affiché de la boîte par défaut", () => {
    const env = { ...UNE_BOITE, MAIL_FROM_FACTURATION: "billing@exemple.test" };
    assert.equal(expeditionDeLaFamille(env, "facturation")?.expediteur, "NØDE OS <billing@exemple.test>");
    // Sans nom à emprunter, l'adresse reste telle quelle.
    const nue = { ...env, MAIL_FROM: "support@exemple.test" };
    assert.equal(expeditionDeLaFamille(nue, "facturation")?.expediteur, "billing@exemple.test");
  });

  test("⚠️  un réglage illisible ne fait partir le message d'aucune adresse inventée : boîte par défaut, et c'est DIT", () => {
    for (const illisible of ["billing", "billing@", "@exemple.test", "bil ling@exemple.test", "a@b", "a@b@c.fr", "NØDE OS <pas une adresse>"]) {
      const env = { ...UNE_BOITE, MAIL_FROM_FACTURATION: illisible };
      assert.equal(expeditionDeLaFamille(env, "facturation")?.adresse, "support@exemple.test", illisible);
      assert.equal(expeditionDeLaFamille(env, "facturation")?.propre, false, illisible);
      const etat = etatDesFamilles(env).find((f) => f.famille === "facturation");
      assert.match(etat?.probleme ?? "", /MAIL_FROM_FACTURATION ne porte pas une adresse lisible/, illisible);
    }
    // Des espaces autour ne sont pas une faute.
    assert.equal(expeditionDeLaFamille({ ...UNE_BOITE, MAIL_FROM_FACTURATION: "  billing@exemple.test  " }, "facturation")?.adresse, "billing@exemple.test");
  });

  test("sans expéditeur par défaut, il n'y a pas d'envoi du tout — une boîte de famille n'y change rien", () => {
    const env = { MAIL_FROM_FACTURATION: "billing@exemple.test" };
    assert.equal(expeditionDeLaFamille(env, "facturation"), null);
    assert.deepEqual(etatDesFamilles(env), []);
    assert.deepEqual(boitesDEnvoi(env), []);
  });

  test("ce qu'est une adresse acceptable", () => {
    for (const bonne of ["a@b.fr", "billing@node-os.fr", "matthias.vandewalle@xn--nde-0na.tech", "a+b@sous.domaine.example"]) {
      assert.equal(adresseValide(bonne), true, bonne);
    }
    for (const mauvaise of ["", "a", "a@b", "a@.fr", "a b@c.fr", "a@b.fr,c@d.fr", "a@b.fr;", "<a@b.fr>", "a@b.fr."]) {
      assert.equal(adresseValide(mauvaise), false, mauvaise);
    }
    assert.equal(adresseNue("NØDE OS <Support@Exemple.TEST>"), "support@exemple.test");
    assert.equal(adresseNue("  a@b.fr "), "a@b.fr");
  });
});

describe("chaque boîte s'authentifie pour elle-même", () => {
  const env = {
    ...UNE_BOITE,
    MAIL_FROM_FACTURATION: "billing@exemple.test",
    MAIL_FROM_NOUVEAUTES: "updates@exemple.test",
    SMTP_PASSWORD_NOUVEAUTES: "le-sien",
  };
  const de = (famille?: "notifications" | "facturation" | "nouveautes") =>
    identifiantsSmtp(env, expeditionDeLaFamille(env, famille)!, famille);

  test("⚠️  l'identifiant d'une famille est SON adresse, jamais celle de la boîte par défaut", () => {
    // Un serveur authentifié n'expédie que depuis la boîte qui s'est
    // authentifiée : « de la part de billing@ » sous l'identité du support est
    // refusé au moment de l'envoi.
    assert.equal(de("facturation").user, "billing@exemple.test");
    assert.equal(de("nouveautes").user, "updates@exemple.test");
    assert.equal(de("notifications").user, "support@exemple.test");
    assert.equal(de().user, "support@exemple.test");
  });

  test("son mot de passe s'il est réglé, sinon celui de la boîte par défaut", () => {
    assert.equal(de("nouveautes").pass, "le-sien");
    assert.equal(de("facturation").pass, "commun");
    assert.equal(de("notifications").pass, "commun");
    // Le mot de passe d'une famille ne sert JAMAIS à la boîte par défaut.
    const sansBoite = { ...UNE_BOITE, SMTP_PASSWORD_FACTURATION: "le-sien" };
    assert.equal(identifiantsSmtp(sansBoite, expeditionDeLaFamille(sansBoite, "facturation")!, "facturation").pass, "commun");
  });

  test("un serveur sans authentification : aucune famille ne s'authentifie", () => {
    const relais = { ...env, SMTP_USER: "" };
    for (const famille of [undefined, "facturation", "nouveautes"] as const) {
      assert.deepEqual(identifiantsSmtp(relais, expeditionDeLaFamille(relais, famille)!, famille), {});
    }
  });

  test("les boîtes à éprouver : celle par défaut d'abord, puis chaque boîte distincte, une fois", () => {
    assert.deepEqual(boitesDEnvoi(env), [
      { adresse: "support@exemple.test" },
      { adresse: "billing@exemple.test", famille: "facturation" },
      { adresse: "updates@exemple.test", famille: "nouveautes" },
    ]);
    // Deux familles dans la même boîte, ou une famille dans la boîte par défaut : une seule ligne.
    const partagee = { ...UNE_BOITE, MAIL_FROM_NOTIFICATIONS: "auto@exemple.test", MAIL_FROM_FACTURATION: "AUTO@exemple.test", MAIL_FROM_NOUVEAUTES: "support@exemple.test" };
    assert.deepEqual(boitesDEnvoi(partagee), [{ adresse: "support@exemple.test" }, { adresse: "auto@exemple.test", famille: "notifications" }]);
  });
});

describe("où arrive la réponse", () => {
  test("l'adresse de réponse, quand elle est lisible", () => {
    assert.equal(adresseDeReponse({ MAIL_REPLY_TO: "aide@exemple.test" }), "aide@exemple.test");
    assert.equal(adresseDeReponse({ MAIL_REPLY_TO: "Aide <aide@exemple.test>" }), "Aide <aide@exemple.test>");
    assert.equal(adresseDeReponse({}), null);
    assert.equal(adresseDeReponse({ MAIL_REPLY_TO: "  " }), null);
    // Illisible : on ne pose pas un en-tête faux.
    assert.equal(adresseDeReponse({ MAIL_REPLY_TO: "aide" }), null);
  });
});

describe("chaque message automatique dit sa famille", () => {
  const sources: [string, string, RegExp][] = [
    ["src/lib/mail/abonnement.ts", "facturation", /await envoyerEmail\(\{ \.\.\.message, famille: "facturation" \}\);/],
    ["src/lib/mail/invitation.ts", "notifications", /await envoyerEmail\(\{ \.\.\.composer\(invitation\), famille: "notifications" \}\);/],
    ["src/lib/mail/code-verification.ts", "notifications", /await envoyerEmail\(\{ \.\.\.composer\(destinataire, code\), famille: "notifications" \}\);/],
    // Le code d'un compte NØDE CAD (24/10/2026).
    ["src/lib/mail/code-node-cad.ts", "notifications", /await envoyerEmail\(\{ \.\.\.composer\(destinataire, code, depuis\), famille: "notifications" \}\);/],
    // La demande d'essai de NØDE IA, à l'exploitant (24/10/2026).
    ["src/lib/mail/essai-node-cad.ts", "notifications", /await envoyerEmail\(\{ \.\.\.composer\(destinataire, demandeur\), famille: "notifications" \}\);/],
    ["src/lib/mail/reinitialisation.ts", "notifications", /await envoyerEmail\(\{ \.\.\.composer\(r\), famille: "notifications" \}\);/],
    ["src/lib/mail/newsletter.ts", "nouveautes", /await envoyerEmail\(\{ \.\.\.composerLettre\(lettre, jeton\), destinataire, famille: "nouveautes" \}\);/],
  ];

  for (const [fichier, famille, appel] of sources) {
    test(`${fichier} → ${famille}`, () => {
      const source = lire(fichier);
      assert.match(source, appel);
      // Un seul envoi par module, et il porte sa famille : un second, ajouté
      // sans elle, repartirait de la boîte par défaut sans que rien le dise.
      assert.equal((source.match(/await envoyerEmail\(/g) ?? []).length, 1);
    });
  }

  test("les cinq messages d'abonnement passent tous par cet envoi-là", () => {
    const abonnement = lire("src/lib/mail/abonnement.ts");
    assert.equal((abonnement.match(/return expedier\(/g) ?? []).length, 5);
  });

  test("l'essai de l'exploitant part de CHAQUE boîte, et ne s'arrête pas au premier refus", () => {
    const route = lire("src/app/api/admin/mail-test/route.ts");
    assert.match(route, /const boites = boitesDEnvoi\(process\.env\);/);
    assert.match(route, /for \(const boite of boites\) \{\s+try \{\s+await envoyerEmail\(\{\s+famille: boite\.famille,\s+destinataire,/);
    // Après un refus, la boucle CONTINUE : rien entre la ligne qui le note et
    // la fin du tour — ni `break`, ni `return`.
    assert.match(
      route,
      /essais\.push\(\{ adresse: boite\.adresse, ok: false, detail: [^\n]+\}\);\n    \}\n  \}\n\n  const refuses = essais\.filter\(\(e\) => !e\.ok\);/,
    );
    // Le destinataire reste l'exploitant connecté — jamais un paramètre.
    assert.match(route, /const destinataire = guard\.admin\.email;/);
    assert.doesNotMatch(route, /request\.json|searchParams/);
  });

  test("aucun autre envoi de la plateforme n'a été oublié", () => {
    // Les seuls fichiers qui appellent `envoyerEmail` : les cinq ci-dessus et
    // la route d'essai. Un sixième doit venir s'inscrire ici, avec sa famille.
    const connus = new Set([...sources.map(([f]) => f), "src/app/api/admin/mail-test/route.ts"]);
    for (const fichier of connus) assert.match(lire(fichier), /envoyerEmail\(/, fichier);
    const mailer = lire("src/lib/mail/mailer.ts");
    assert.match(mailer, /famille\?: FamilleDEnvoi;/);
    assert.match(mailer, /const expedition = expeditionDeLaFamille\(process\.env, message\.famille\)!;/);
  });
});

describe("les réglages arrivent jusqu'au conteneur", () => {
  const variables = [...FAMILLES_D_ENVOI.flatMap((f) => [f.variable, f.motDePasse]), "MAIL_REPLY_TO"];

  test("trois familles, sept réglages", () => {
    assert.deepEqual(FAMILLES_D_ENVOI.map((f) => f.famille), ["notifications", "facturation", "nouveautes"]);
    assert.equal(variables.length, 7);
    assert.equal(new Set(variables).size, 7);
  });

  test("⚠️  les deux fichiers Compose les transmettent : ils énumèrent les variables une par une", () => {
    // Une variable posée dans `.env` que Compose ne transmet pas n'existe pas
    // dans le conteneur — et rien ne le dit.
    for (const fichier of ["../docker-compose.prod.yml", "../docker-compose.yml"]) {
      const compose = lire(fichier);
      for (const v of variables) {
        assert.match(compose, new RegExp(`^      ${v}: \\$\\{${v}:-\\}$`, "m"), `${v} absent de ${fichier}`);
      }
    }
  });

  test("le fichier d'exemple les décrit, et le script des clés les connaît", () => {
    const exemple = lire("../.env.example");
    const cles = lire("../ops/set-vps-keys.sh");
    for (const v of variables) {
      assert.match(exemple, new RegExp(`^${v}=$`, "m"), `${v} absent de .env.example`);
      assert.match(cles, new RegExp(`\\|${v}"$`, "m"), `${v} inconnu de set-vps-keys.sh`);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Le vrai envoi, contre un serveur SMTP tenu ici
// ════════════════════════════════════════════════════════════════════════════

interface Recu {
  /** Qui s'est authentifié pour l'expédier. */
  identifiant: string | null;
  de: string;
  a: string;
  enTetes: Record<string, string>;
}

describe("le vrai envoi : qui s'authentifie, et d'où part le message", () => {
  /** Le mot de passe que ce serveur accepte pour chaque boîte. */
  const motsDePasse = new Map<string, string>();
  const recus: Recu[] = [];
  const prises = new Set<net.Socket>();
  let serveur: net.Server;
  const avant = { ...process.env };

  /** Un en-tête replié et encodé (« =?UTF-8?Q?…?= ») rendu lisible. */
  const decoder = (valeur: string) =>
    valeur.replace(/=\?UTF-8\?([QB])\?([^?]*)\?=/gi, (_tout, mode: string, corps: string) =>
      mode.toUpperCase() === "B"
        ? Buffer.from(corps, "base64").toString("utf8")
        : Buffer.from(
            corps.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))),
            "latin1",
          ).toString("utf8"),
    );

  before(async () => {
    serveur = net.createServer((prise) => {
      prises.add(prise);
      prise.on("close", () => prises.delete(prise));
      prise.on("error", () => {});
      let identifiant: string | null = null;
      let enAttente: "identifiant" | "mot-de-passe" | null = null;
      let candidat = "";
      let de = "";
      let a = "";
      let corps: string | null = null;
      let tampon = "";
      const dire = (ligne: string) => prise.write(`${ligne}\r\n`);
      const juger = (user: string, pass: string) => {
        if (motsDePasse.get(user) === pass) {
          identifiant = user;
          dire("235 2.7.0 Authentication successful");
        } else {
          dire("535 5.7.8 Error: authentication failed");
        }
      };
      dire("220 essai ESMTP");
      prise.on("data", (morceau) => {
        tampon += morceau.toString("utf8");
        for (;;) {
          if (corps !== null) {
            const fin = tampon.indexOf("\r\n.\r\n");
            if (fin < 0) return;
            corps += tampon.slice(0, fin);
            tampon = tampon.slice(fin + 5);
            const entete = corps.split("\r\n\r\n")[0].replace(/\r\n[ \t]+/g, " ");
            const enTetes: Record<string, string> = {};
            for (const ligne of entete.split("\r\n")) {
              const i = ligne.indexOf(":");
              if (i > 0) enTetes[ligne.slice(0, i).toLowerCase()] = decoder(ligne.slice(i + 1).trim());
            }
            recus.push({ identifiant, de, a, enTetes });
            corps = null;
            dire("250 2.0.0 Ok: queued");
            continue;
          }
          const finDeLigne = tampon.indexOf("\r\n");
          if (finDeLigne < 0) return;
          const ligne = tampon.slice(0, finDeLigne);
          tampon = tampon.slice(finDeLigne + 2);
          if (enAttente === "identifiant") {
            candidat = Buffer.from(ligne, "base64").toString("utf8");
            enAttente = "mot-de-passe";
            dire("334 UGFzc3dvcmQ6");
            continue;
          }
          if (enAttente === "mot-de-passe") {
            enAttente = null;
            juger(candidat, Buffer.from(ligne, "base64").toString("utf8"));
            continue;
          }
          const commande = ligne.toUpperCase();
          if (commande.startsWith("EHLO") || commande.startsWith("HELO")) {
            prise.write("250-essai\r\n250 AUTH PLAIN LOGIN\r\n");
          } else if (commande.startsWith("AUTH PLAIN")) {
            const [, user, pass] = Buffer.from(ligne.slice(11), "base64").toString("utf8").split("\0");
            juger(user ?? "", pass ?? "");
          } else if (commande.startsWith("AUTH LOGIN")) {
            enAttente = "identifiant";
            dire("334 VXNlcm5hbWU6");
          } else if (commande.startsWith("MAIL FROM:")) {
            de = /<([^>]*)>/.exec(ligne)?.[1] ?? "";
            dire("250 2.1.0 Ok");
          } else if (commande.startsWith("RCPT TO:")) {
            a = /<([^>]*)>/.exec(ligne)?.[1] ?? "";
            dire("250 2.1.5 Ok");
          } else if (commande === "DATA") {
            corps = "";
            dire("354 End data with <CR><LF>.<CR><LF>");
          } else if (commande === "QUIT") {
            dire("221 2.0.0 Bye");
            prise.end();
          } else {
            dire("250 Ok");
          }
        }
      });
    });
    await new Promise<void>((pret) => serveur.listen(0, "127.0.0.1", pret));
    const { port } = serveur.address() as net.AddressInfo;

    Object.assign(process.env, {
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(port),
      SMTP_SECURE: "0",
      SMTP_USER: "support@exemple.test",
      SMTP_PASSWORD: "commun",
      MAIL_FROM: "NØDE OS <support@exemple.test>",
      MAIL_FROM_FACTURATION: "billing@exemple.test",
      MAIL_FROM_NOUVEAUTES: "La lettre <updates@exemple.test>",
      SMTP_PASSWORD_NOUVEAUTES: "le-sien",
      MAIL_REPLY_TO: "aide@exemple.test",
    });
    delete process.env.MAIL_FROM_NOTIFICATIONS;
    delete process.env.SMTP_PASSWORD_NOTIFICATIONS;
    delete process.env.SMTP_PASSWORD_FACTURATION;
  });

  beforeEach(() => {
    recus.length = 0;
    motsDePasse.clear();
    motsDePasse.set("support@exemple.test", "commun");
    motsDePasse.set("billing@exemple.test", "commun");
    motsDePasse.set("updates@exemple.test", "le-sien");
  });

  after(async () => {
    for (const cle of Object.keys(process.env)) if (!(cle in avant)) delete process.env[cle];
    Object.assign(process.env, avant);
    // Les transports gardent leurs connexions ouvertes : c'est le serveur qui
    // les ferme, sans quoi l'essai ne finirait pas.
    for (const prise of prises) prise.destroy();
    await new Promise<void>((ferme) => serveur.close(() => ferme()));
  });

  const message = (famille?: "notifications" | "facturation" | "nouveautes") => ({
    famille,
    destinataire: "marie@client.example",
    objet: "Essai",
    html: "<p>Essai</p>",
    texte: "Essai",
  });

  test("⚠️  un message de facturation s'authentifie comme la boîte de la facturation, et en part", async () => {
    await envoyerEmail(message("facturation"));
    assert.equal(recus.length, 1);
    const [m] = recus;
    assert.equal(m.identifiant, "billing@exemple.test");
    assert.equal(m.de, "billing@exemple.test", "l'enveloppe aussi : c'est elle que SPF juge");
    assert.equal(m.enTetes.from, "NØDE OS <billing@exemple.test>");
    assert.equal(m.a, "marie@client.example");
  });

  test("une famille sans boîte part de la boîte par défaut, sous son identité", async () => {
    await envoyerEmail(message("notifications"));
    await envoyerEmail(message());
    assert.deepEqual(recus.map((m) => [m.identifiant, m.de, m.enTetes.from]), [
      ["support@exemple.test", "support@exemple.test", "NØDE OS <support@exemple.test>"],
      ["support@exemple.test", "support@exemple.test", "NØDE OS <support@exemple.test>"],
    ]);
  });

  test("⚠️  une boîte qui a SON mot de passe s'authentifie avec lui — pas avec le commun", async () => {
    // Ce serveur refuse « commun » pour cette boîte : le message ne peut
    // arriver que si le mot de passe de la famille a servi.
    await envoyerEmail({ ...message("nouveautes"), enTetes: { "List-Unsubscribe": "<https://exemple.test/d>" } });
    assert.equal(recus.length, 1);
    assert.equal(recus[0].identifiant, "updates@exemple.test");
    assert.equal(recus[0].enTetes.from, "La lettre <updates@exemple.test>", "son nom à elle, quand elle en a un");
    assert.equal(recus[0].enTetes["list-unsubscribe"], "<https://exemple.test/d>", "les en-têtes du message suivent");
  });

  test("la réponse va là où quelqu'un la lira — sauf quand le message en part déjà", async () => {
    await envoyerEmail(message("facturation"));
    assert.equal(recus[0].enTetes["reply-to"], "aide@exemple.test");

    recus.length = 0;
    process.env.MAIL_REPLY_TO = "Support@exemple.test";
    try {
      await envoyerEmail(message("notifications"));
      assert.equal("reply-to" in recus[0].enTetes, false);
      await envoyerEmail(message("facturation"));
      assert.equal(recus[1].enTetes["reply-to"], "Support@exemple.test");
    } finally {
      process.env.MAIL_REPLY_TO = "aide@exemple.test";
    }
  });

  test("le bilan nomme les boîtes des familles, et les éprouve UNE PAR UNE", async () => {
    assert.deepEqual(diagnosticMail(), {
      ok: true,
      detail: `SMTP 127.0.0.1:${process.env.SMTP_PORT} en tant que support@exemple.test ; facturation : billing@exemple.test, nouveautés : updates@exemple.test`,
    });
    const tout = await verifierTransport();
    assert.equal(tout.ok, true);
    assert.deepEqual(tout.boites?.map((b) => [b.adresse, b.ok]), [
      ["support@exemple.test", true],
      ["billing@exemple.test", true],
      ["updates@exemple.test", true],
    ]);
    assert.match(tout.detail, /pour 3 boîtes$/);
  });

  test("⚠️  une boîte refusée est NOMMÉE, et n'empêche pas de voir que les autres passent", async () => {
    // Le mot de passe de cette boîte a changé chez l'hébergeur.
    motsDePasse.set("updates@exemple.test", "un-autre");
    // Une authentification refusée sur une connexion déjà ouverte ne se
    // rejoue pas : c'est une boîte que ce processus n'a pas encore ouverte.
    process.env.MAIL_FROM_NOTIFICATIONS = "alertes@exemple.test";
    try {
      const tout = await verifierTransport();
      assert.equal(tout.ok, false);
      assert.match(tout.detail, /^alertes@exemple\.test : /);
      const parAdresse = new Map(tout.boites?.map((b) => [b.adresse, b.ok]));
      assert.equal(parAdresse.get("support@exemple.test"), true);
      assert.equal(parAdresse.get("billing@exemple.test"), true);
      assert.equal(parAdresse.get("alertes@exemple.test"), false);
      // Et l'envoi de CETTE famille lève — l'appelant le journalise, sans faire échouer le reste.
      await assert.rejects(envoyerEmail(message("notifications")));
      await envoyerEmail(message("facturation"));
      assert.equal(recus.at(-1)?.identifiant, "billing@exemple.test");
    } finally {
      delete process.env.MAIL_FROM_NOTIFICATIONS;
    }
  });

  // ── Le script qui pose la boîte d'envoi (`ops/set-mail.sh`) ────────────────
  //
  // Le 12/10/2026 il a basculé la production sur une boîte dont le mot de
  // passe était refusé, et annoncé « OK » : le bilan de santé ne juge que la
  // cohérence des réglages. Il présente désormais le mot de passe au serveur
  // d'envoi AVANT d'écrire. Sa sonde est jouée ici telle qu'elle est écrite
  // dans le script, contre ce serveur.
  const script = lire("../ops/set-mail.sh");
  const sonde = /<<"JSEOF"\n([\s\S]+?)\nJSEOF\n/.exec(script)?.[1] ?? "";

  const sonder = (boite: string, motDePasse: string, port = process.env.SMTP_PORT ?? "") =>
    new Promise<string>((rendre) => {
      const environnement: NodeJS.ProcessEnv = {
        NODE_ENV: "test",
        PATH: process.env.PATH ?? "",
        SONDE_HOTE: "127.0.0.1",
        SONDE_PORT: port,
        SONDE_TLS: "0",
        SONDE_BOITE: boite,
      };
      const enfant = spawn(process.execPath, ["--input-type=module", "-e", sonde], {
        env: environnement,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let ecrit = "";
      enfant.stdout.on("data", (d: Buffer) => (ecrit += String(d)));
      enfant.stderr.on("data", (d: Buffer) => (ecrit += String(d)));
      enfant.on("close", () => rendre(ecrit.trim()));
      enfant.stdin.end(motDePasse);
    });

  test("⚠️  la sonde du script dit si le serveur ACCEPTE ce mot de passe pour cette boîte — ou le REFUSE", async () => {
    assert.ok(sonde.length > 500, "la sonde est introuvable dans ops/set-mail.sh");
    assert.match(await sonder("billing@exemple.test", "commun"), /^ACCEPTE 235/);
    // Le bon mot de passe d'une AUTRE boîte : c'est l'erreur du 12/10/2026.
    assert.match(await sonder("updates@exemple.test", "commun"), /^REFUS 535/);
    assert.match(await sonder("inconnue@exemple.test", "commun"), /^REFUS 535/);
    // Un serveur qui ne répond pas n'est ni un oui, ni un non.
    assert.match(await sonder("billing@exemple.test", "commun", "1"), /^INJOIGNABLE /);
  });

  test("⚠️  le script éprouve AVANT d'écrire : refusé, il ne sauvegarde ni ne modifie rien", () => {
    const distant = script.slice(script.indexOf("SCRIPT='"), script.indexOf("\n'\n", script.indexOf("SCRIPT='")));
    const essai = distant.indexOf('VERDICT=$(printf "%s" "$MOTDEPASSE" | docker compose -f "$COMPOSE" exec -T');
    const copie = distant.indexOf('cp .env "$SAUVE"');
    const ecriture = distant.indexOf('printf "%s" "$MOTDEPASSE" | REGLAGES="$REGLAGES" python3 "$PROG"');
    const recreation = distant.indexOf("up -d --force-recreate launcher");
    assert.ok(essai > 0 && copie > essai && ecriture > copie && recreation > ecriture, "l'ordre : éprouver, sauvegarder, écrire, recréer");
    // Les deux issues qui ne sont pas un « oui » sortent en erreur, avant la sauvegarde.
    const jugement = distant.slice(essai, copie);
    // Chaque branche est BORNÉE (aucun « ;; » avant son `exit 1`) : une épingle
    // paresseuse irait chercher celui de la branche suivante.
    assert.match(jugement, /REFUS\*\)(?:(?!;;)[\s\S])*?Rien n a été modifié(?:(?!;;)[\s\S])*?\n {6}exit 1\n {6};;/);
    assert.match(jugement, /\n {4}\*\)\n\s+echo "  ✘ Impossible d éprouver(?:(?!;;)[\s\S])*?\n {6}exit 1\n {6};;\n {2}esac/);
    assert.match(jugement, /ACCEPTE\*\)\s+echo "  ✓ le serveur d envoi accepte ce mot de passe[^\n]+\n\s+;;/);
    // Le mot de passe passe par l'entrée standard : jamais en argument, jamais en variable d'environnement.
    assert.doesNotMatch(jugement, /-e [A-Z_]*=?"?\$MOTDEPASSE/);
    assert.equal((jugement.match(/\$MOTDEPASSE/g) ?? []).length, 1);
    // Le programme distant est une chaîne entre apostrophes : une seule de trop le couperait.
    assert.equal((distant.slice("SCRIPT='".length).match(/'/g) ?? []).length, 0);
    // Écrire sans éprouver reste possible, et c'est un choix explicite.
    assert.match(distant, /if \[ "\$\{3:-0\}" != "1" \]; then/);
    assert.match(script, /docker-compose\.yml "\$\{SANS_ESSAI:-0\}"/);
    assert.match(script, /docker-compose\.prod\.yml '\$\{SANS_ESSAI:-0\}'/);
  });

  test("un réglage de famille illisible rend le bilan FAUX, et le message part de la boîte par défaut", async () => {
    process.env.MAIL_FROM_FACTURATION = "billing";
    try {
      const bilan = diagnosticMail();
      assert.equal(bilan.ok, false);
      assert.match(bilan.detail, /MAIL_FROM_FACTURATION ne porte pas une adresse lisible/);
      await envoyerEmail(message("facturation"));
      assert.equal(recus.at(-1)?.identifiant, "support@exemple.test");
      assert.equal(recus.at(-1)?.enTetes.from, "NØDE OS <support@exemple.test>");
    } finally {
      process.env.MAIL_FROM_FACTURATION = "billing@exemple.test";
    }
  });
});
