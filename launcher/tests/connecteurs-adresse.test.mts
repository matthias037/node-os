import { test, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { verifierAdresse } from "@/lib/connecteurs/adresse";
import { adressePublique, EnvoiImpossible, poster, resolutionGardee, type Transport } from "@/lib/connecteurs/envoi";

/**
 * L'adresse qu'un client colle, et la connexion qu'on ouvre vers elle.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le launcher écrit à cette adresse depuis l'intérieur de notre réseau, où
 * vivent la base, Redis, Frappe, le créateur de sites et la plateforme
 * d'agents. Chaque cas ci-dessous est une façon connue de faire parler un
 * serveur à ses propres services : une adresse en chiffres, un nom public qui
 * désigne une adresse interne, une redirection, une adresse IPv4 déguisée en
 * IPv6. Aucune ne doit passer — ni à la saisie, ni à la connexion.
 */

const NOUS = { domainesInternes: ["node-os.fr"] };
const refuse = (genre: Parameters<typeof verifierAdresse>[0], adresse: unknown) => {
  const v = verifierAdresse(genre, adresse, NOUS);
  assert.equal(v.ok, false, `« ${String(adresse)} » aurait dû être refusée`);
  return (v as { motif: string }).motif;
};
const accepte = (genre: Parameters<typeof verifierAdresse>[0], adresse: unknown) => {
  const v = verifierAdresse(genre, adresse, NOUS);
  assert.equal(v.ok, true, `« ${String(adresse)} » refusée : ${(v as { motif?: string }).motif}`);
  return v as { ok: true; adresse: string; apercu: string };
};

describe("Slack", () => {
  test("l'adresse d'un webhook entrant, et rien d'autre", () => {
    const v = accepte("slack", "  https://hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB/abcdefGHIJKL0123456789xy ");
    assert.equal(v.adresse, "https://hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB/abcdefGHIJKL0123456789xy");
  });

  test("⚠️  l'adresse d'un flux de travail ressemble à la bonne : le refus dit où trouver la bonne", () => {
    const motif = refuse("slack", "https://hooks.slack.com/triggers/T0AAAAAAA/123456/abcdef");
    assert.match(motif, /flux de travail/);
    assert.match(motif, /Incoming Webhooks/);
  });

  test("un autre hôte, une adresse tronquée, un sosie", () => {
    assert.match(refuse("slack", "https://slack.com/services/T/B/X"), /hooks\.slack\.com/);
    assert.match(refuse("slack", "https://hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB"), /incomplète/);
    refuse("slack", "https://hooks.slack.com.exemple.fr/services/T/B/X");
    refuse("slack", "https://exemple.fr/hooks.slack.com/services/T/B/X");
  });
});

describe("Microsoft Teams", () => {
  // Les deux formes qu'un flux Teams donne à son adresse — la signature est inventée.
  const LOGIC =
    "https://prod-12.francecentral.logic.azure.com:443/workflows/0123456789abcdef0123456789abcdef/triggers/manual/paths/invoke?api-version=2016-06-01&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";
  const PLATEFORME =
    "https://default0123456789abcdef0123456789abcd.ef.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/0123456789abcdef0123456789abcdef/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde";

  test("l'adresse d'un flux déclenché par webhook, sous ses deux formes", () => {
    const v = accepte("teams", ` ${LOGIC} `);
    // Le « :443 » que Microsoft écrit est le port par défaut : l'adresse gardée ne le porte plus.
    assert.ok(v.adresse.startsWith("https://prod-12.francecentral.logic.azure.com/workflows/"));
    assert.ok(v.adresse.endsWith("&sig=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"), "la signature est gardée entière");
    accepte("teams", PLATEFORME);
  });

  test("⚠️  l'aperçu ne montre que l'hôte et quatre caractères : pas de quoi écrire dans le canal", () => {
    const v = accepte("teams", LOGIC);
    assert.equal(v.apercu, "prod-12.francecentral.logic.azure.com · …bcde");
    assert.equal(v.apercu.includes("sig="), false);
  });

  test("⚠️  l'ancien connecteur, arrêté par Microsoft en mai 2026 : le refus dit quoi créer à la place", () => {
    for (const ancienne of [
      "https://contoso.webhook.office.com/webhookb2/11111111-2222-3333-4444-555555555555@66666666-7777-8888-9999-000000000000/IncomingWebhook/abcdef/11111111-2222-3333-4444-555555555555",
      "https://outlook.webhook.office365.com/webhook/abcdef",
    ]) {
      const motif = refuse("teams", ancienne);
      assert.match(motif, /ancien connecteur/);
      assert.match(motif, /Workflows/);
    }
  });

  test("⚠️  une adresse sans sa signature est tronquée : Microsoft la refuserait, autant le dire avant", () => {
    assert.match(refuse("teams", LOGIC.replace(/&sig=.*$/, "")), /tronquée/);
    assert.match(refuse("teams", LOGIC.replace(/sig=.*$/, "sig=")), /tronquée/);
  });

  test("ni la page du flux dans Power Automate, ni un autre chemin", () => {
    assert.match(
      refuse("teams", "https://make.powerautomate.com/environments/Default-0123/flows/0123-4567/details"),
      /logic\.azure\.com/,
    );
    assert.match(refuse("teams", "https://prod-12.francecentral.logic.azure.com/workflows/0123?sig=abc"), /Send webhook alerts/);
  });

  test("un autre hôte, un sosie, une adresse en clair", () => {
    refuse("teams", LOGIC.replace("logic.azure.com", "logic.azure.com.exemple.fr"));
    refuse("teams", LOGIC.replace("prod-12.francecentral.logic.azure.com", "exemple.fr/prod-12.francecentral.logic.azure.com"));
    refuse("teams", LOGIC.replace("https://", "http://"));
    // « logic.azure.com » tout court n'est l'adresse d'aucun flux : il faut un sous-domaine.
    refuse("teams", LOGIC.replace("prod-12.francecentral.logic.azure.com", "logic.azure.com"));
    refuse("teams", LOGIC.replace("https://", "https://moi:secret@"));
  });
});

describe("Discord", () => {
  test("l'adresse du webhook, sur les domaines de Discord", () => {
    accepte("discord", "https://discord.com/api/webhooks/123456789012345678/AbC_dEf-123");
    accepte("discord", "https://discordapp.com/api/webhooks/123456789012345678/AbC_dEf-123");
    accepte("discord", "https://discord.com/api/v10/webhooks/123456789012345678/AbC_dEf-123");
  });

  test("⚠️  la variante « /slack » est ramenée à l'adresse nue — c'est son format que nous écrivons", () => {
    assert.equal(
      accepte("discord", "https://discord.com/api/webhooks/123456789012345678/AbC_dEf-123/slack").adresse,
      "https://discord.com/api/webhooks/123456789012345678/AbC_dEf-123",
    );
  });

  test("le fil visé est gardé, tout autre paramètre est retiré", () => {
    assert.equal(
      accepte("discord", "https://discord.com/api/webhooks/1/tok?wait=true&thread_id=987654321").adresse,
      "https://discord.com/api/webhooks/1/tok?thread_id=987654321",
    );
    assert.equal(accepte("discord", "https://discord.com/api/webhooks/1/tok?wait=true").adresse, "https://discord.com/api/webhooks/1/tok");
  });

  test("l'adresse du salon n'est pas celle du webhook", () => {
    assert.match(refuse("discord", "https://discord.com/channels/123/456"), /Intégrations/);
    refuse("discord", "https://discord.gg/abcdef");
  });
});

describe("Google Chat", () => {
  test("l'adresse complète, avec sa clé et son jeton", () => {
    const v = accepte("google_chat", "https://chat.googleapis.com/v1/spaces/AAAAbbbbCCC/messages?key=AIzaSyXXXX&token=abcDEF123");
    assert.equal(new URL(v.adresse).searchParams.get("token"), "abcDEF123");
  });

  test("⚠️  une adresse coupée à la copie est reconnue comme telle", () => {
    assert.match(refuse("google_chat", "https://chat.googleapis.com/v1/spaces/AAAAbbbbCCC/messages?key=AIzaSyXXXX"), /tronquée/);
    assert.match(refuse("google_chat", "https://chat.google.com/room/AAAAbbbbCCC"), /chat\.googleapis\.com/);
  });
});

describe("une automatisation : n'importe quel service… d'Internet", () => {
  test("Zapier, Make, n8n, ou le serveur du client", () => {
    accepte("webhook", "https://hooks.zapier.com/hooks/catch/123456/abcdef/");
    accepte("webhook", "https://hook.eu2.make.com/abcdefghijklmnop");
    accepte("webhook", "https://n8n.atelier-durand.fr/webhook/5f6e7d8c?source=nodeos");
  });

  test("⚠️  http en clair, un port, un identifiant dans l'adresse", () => {
    assert.match(refuse("webhook", "http://exemple.fr/hook"), /https:\/\//);
    assert.match(refuse("webhook", "https://exemple.fr:8443/hook"), /port/);
    assert.match(refuse("webhook", "https://admin:secret@exemple.fr/hook"), /mot de passe/);
    accepte("webhook", "https://exemple.fr:443/hook");
  });

  test("⚠️  une adresse en chiffres, sous toutes ses écritures", () => {
    for (const a of [
      "https://127.0.0.1/hook",
      "https://10.0.0.5/hook",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/hook",
      "https://[::ffff:10.0.0.1]/hook",
      "https://2130706433/hook", // 127.0.0.1 écrit en un seul nombre
      "https://0x7f.0.0.1/hook", // …ou en hexadécimal
      "https://017700000001/hook", // …ou en octal
    ]) {
      refuse("webhook", a);
    }
  });

  test("⚠️  les noms de nos propres services, et ceux d'un réseau interne", () => {
    for (const a of [
      "https://localhost/hook",
      "https://launcher/api/internal/forfait",
      "https://frappe/api/method/ping",
      "https://node-os-site-provisioner/provision",
      "https://postgres.internal/hook",
      "https://serveur.local/hook",
      "https://nas.lan/hook",
      "https://quelquechose.localhost/hook",
    ]) {
      assert.match(refuse("webhook", a), /interne|chiffres/, a);
    }
  });

  test("⚠️  NØDE OS lui-même : un canal ne peut pas pointer vers un espace", () => {
    assert.match(refuse("webhook", "https://node-os.fr/api/agenda/x"), /NØDE OS lui-même/);
    assert.match(refuse("webhook", "https://autre-client.node-os.fr/api/resource/Customer"), /NØDE OS lui-même/);
    accepte("webhook", "https://mon-node-os.fr/hook");
  });

  test("⚠️  un point final ne fait pas un autre nom : « node-os.fr. » est toujours NØDE OS", () => {
    assert.match(refuse("webhook", "https://node-os.fr./api/agenda/x"), /NØDE OS lui-même/);
    assert.match(refuse("webhook", "https://autre-client.node-os.fr./api/resource/Customer"), /NØDE OS lui-même/);
    assert.match(refuse("webhook", "https://localhost./hook"), /interne/);
    // Et l'adresse gardée est celle sans le point : c'est elle qui sera jointe.
    assert.equal(accepte("webhook", "https://hooks.zapier.com./hooks/catch/1/abc").adresse, "https://hooks.zapier.com/hooks/catch/1/abc");
    assert.equal(accepte("slack", "https://hooks.slack.com./services/T0AAAAAAA/B0BBBBBBB/abcdefGHIJKL").adresse, "https://hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB/abcdefGHIJKL");
  });

  test("ce qui n'est pas une adresse", () => {
    for (const a of ["", "   ", "pas une adresse", "ftp://exemple.fr/x", "javascript:alert(1)", null, undefined, 42, `https://exemple.fr/${"a".repeat(2100)}`]) {
      refuse("webhook", a);
    }
  });
});

describe("ce que l'écran a le droit de montrer d'une adresse", () => {
  test("⚠️  le service et quatre caractères — jamais de quoi écrire dans le salon", () => {
    const secret = "abcdefGHIJKL0123456789xy";
    const v = accepte("slack", `https://hooks.slack.com/services/T0AAAAAAA/B0BBBBBBB/${secret}`);
    assert.equal(v.apercu, "hooks.slack.com · …89xy");
    assert.equal(v.apercu.includes(secret), false);
    assert.equal(v.apercu.includes("T0AAAAAAA"), false);

    const chat = accepte("google_chat", "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=CLE-PUBLIQUE&token=JETON-SECRET-1234");
    assert.equal(chat.apercu, "chat.googleapis.com · …1234");
    assert.equal(chat.apercu.includes("JETON-SECRET"), false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("⚠️  les adresses qu'on ne joint jamais", () => {
  test("la machine, les réseaux privés, Docker, les métadonnées de l'hébergeur", () => {
    for (const ip of [
      "127.0.0.1",
      "127.8.9.10",
      "10.0.0.1",
      "172.16.0.1",
      "172.18.0.5", // un réseau de Docker
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254", // métadonnées
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
      "::1",
      "::",
      "fe80::1",
      "fd00::1",
      "fc00::1",
      "ff02::1",
    ]) {
      assert.equal(adressePublique(ip), false, ip);
    }
  });

  test("⚠️  une adresse IPv4 déguisée en IPv6 est jugée comme l'IPv4 qu'elle est", () => {
    for (const ip of ["::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:192.168.1.1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002:7f00:1::1"]) {
      assert.equal(adressePublique(ip), false, ip);
    }
    assert.equal(adressePublique("::ffff:8.8.8.8"), true);
  });

  test("les adresses d'Internet passent ; ce qui n'est pas une adresse ne passe pas", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.255.255", "172.32.0.1", "192.167.1.1", "2606:4700:4700::1111", "2a00:1450:4007:80c::200e"]) {
      assert.equal(adressePublique(ip), true, ip);
    }
    for (const faux of ["", "exemple.fr", "999.1.1.1", "localhost"]) assert.equal(adressePublique(faux), false, faux);
  });
});

/** Une résolution de nom de poche : elle rend ce qu'on lui a confié. */
const faux =
  (adresses: Array<{ address: string; family: number }>) =>
  (_hote: string, _options: unknown, rappel: (err: null, a: Array<{ address: string; family: number }>) => void) =>
    rappel(null, adresses);

function resoudre(garde: ReturnType<typeof resolutionGardee>, options: object) {
  return new Promise<{ err: (Error & { code?: string }) | null; reste: unknown[] }>((resolve) => {
    garde("exemple.fr", options, (err: unknown, ...reste: unknown[]) => resolve({ err: err as never, reste }));
  });
}

describe("⚠️  le contrôle se fait à la CONNEXION, sur l'adresse réellement jointe", () => {
  test("un nom public qui désigne une adresse interne est refusé", async () => {
    const r = await resoudre(resolutionGardee(faux([{ address: "10.0.0.5", family: 4 }]) as never), { all: true });
    assert.equal(r.err?.code, "ENODE_INTERNE");
  });

  test("⚠️  un nom qui MÊLE une adresse publique et une interne est refusé en entier", async () => {
    const r = await resoudre(
      resolutionGardee(faux([{ address: "93.184.216.34", family: 4 }, { address: "127.0.0.1", family: 4 }]) as never),
      { all: true },
    );
    assert.equal(r.err?.code, "ENODE_INTERNE");
  });

  test("un nom qui ne désigne rien est refusé", async () => {
    assert.equal((await resoudre(resolutionGardee(faux([]) as never), { all: true })).err?.code, "ENODE_INTERNE");
  });

  test("un nom public est rendu sous la forme que Node a demandée", async () => {
    const publiques = [{ address: "93.184.216.34", family: 4 }, { address: "2606:2800:220:1::1", family: 6 }];
    const toutes = await resoudre(resolutionGardee(faux(publiques) as never), { all: true });
    assert.equal(toutes.err, null);
    assert.deepEqual(toutes.reste[0], publiques);
    const une = await resoudre(resolutionGardee(faux(publiques) as never), {});
    assert.deepEqual(une.reste, ["93.184.216.34", 4]);
  });

  test("une erreur de résolution remonte telle quelle", async () => {
    const enPanne = (_h: string, _o: unknown, rappel: (err: Error) => void) => rappel(Object.assign(new Error("introuvable"), { code: "ENOTFOUND" }));
    assert.equal((await resoudre(resolutionGardee(enPanne as never), { all: true })).err?.code, "ENOTFOUND");
  });
});

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Un service de poche, en clair et sur la machine : le transport des tests vise
 * ce serveur-là. La garde des adresses, elle, est éprouvée à part ci-dessus —
 * on ne peut pas à la fois l'appliquer et joindre 127.0.0.1.
 */
async function service(repondre: (req: http.IncomingMessage, corps: string, res: http.ServerResponse) => void) {
  const recus: Array<{ chemin: string; corps: string; enTetes: http.IncomingHttpHeaders; methode: string }> = [];
  const serveur = http.createServer((req, res) => {
    let corps = "";
    req.on("data", (m) => (corps += m));
    req.on("end", () => {
      recus.push({ chemin: req.url ?? "", corps, enTetes: req.headers, methode: req.method ?? "" });
      repondre(req, corps, res);
    });
  });
  await new Promise<void>((r) => serveur.listen(0, "127.0.0.1", r));
  const port = (serveur.address() as AddressInfo).port;
  const transport: Transport = {
    requete: http.request as never,
    resolution: ((_h: string, o: { all?: boolean }, rappel: (...a: unknown[]) => void) =>
      o?.all ? rappel(null, [{ address: "127.0.0.1", family: 4 }]) : rappel(null, "127.0.0.1", 4)) as never,
    protocole: "http:",
    port,
  };
  return { recus, transport, adresse: `http://service.exemple:${port}`, fermer: () => new Promise((r) => serveur.close(r)) };
}

describe("l'envoi", () => {
  test("le corps part tel quel, en POST, avec ses en-têtes", async () => {
    const s = await service((_req, _corps, res) => res.writeHead(200).end("ok"));
    try {
      const r = await poster(`${s.adresse}/services/T/B/X`, '{"text":"Bonjour — é"}', { "X-NodeOS-Evenement": "essai" }, { transport: s.transport });
      assert.deepEqual(r, { statut: 200, corps: "ok", attendreS: null });
      assert.equal(s.recus[0].methode, "POST");
      assert.equal(s.recus[0].chemin, "/services/T/B/X");
      assert.equal(s.recus[0].corps, '{"text":"Bonjour — é"}');
      assert.equal(s.recus[0].enTetes["content-type"], "application/json; charset=UTF-8");
      assert.equal(s.recus[0].enTetes["content-length"], String(Buffer.byteLength('{"text":"Bonjour — é"}')));
      assert.equal(s.recus[0].enTetes["x-nodeos-evenement"], "essai");
      assert.match(String(s.recus[0].enTetes["user-agent"]), /^NODE-OS-Connecteurs\//);
    } finally {
      await s.fermer();
    }
  });

  test("un refus du service est RENDU, pas levé : c'est lui qui dit pourquoi", async () => {
    const s = await service((_req, _corps, res) => res.writeHead(404, { "Retry-After": "30" }).end("no_service"));
    try {
      assert.deepEqual(await poster(`${s.adresse}/x`, "{}", {}, { transport: s.transport }), { statut: 404, corps: "no_service", attendreS: 30 });
    } finally {
      await s.fermer();
    }
  });

  test("⚠️  une redirection n'est PAS suivie : le contrôle ne vaudrait que pour le premier saut", async () => {
    const s = await service((req, _corps, res) => {
      if (req.url === "/depart") res.writeHead(302, { Location: "/arrivee" }).end();
      else res.writeHead(200).end("atteint");
    });
    try {
      const r = await poster(`${s.adresse}/depart`, "{}", {}, { transport: s.transport });
      assert.equal(r.statut, 302);
      assert.deepEqual(s.recus.map((x) => x.chemin), ["/depart"], "aucune seconde requête");
    } finally {
      await s.fermer();
    }
  });

  test("⚠️  la réponse est lue sur 2 Ko au plus — ce n'est pas un moyen de rapatrier un contenu", async () => {
    const s = await service((_req, _corps, res) => res.writeHead(500).end("x".repeat(200_000)));
    try {
      const r = await poster(`${s.adresse}/x`, "{}", {}, { transport: s.transport });
      assert.equal(r.statut, 500);
      assert.ok(r.corps.length <= 2048, `${r.corps.length} caractères lus`);
    } finally {
      await s.fermer();
    }
  });

  test("un service qui accepte la connexion puis se tait ne retient pas la relève", async () => {
    const s = await service(() => {
      /* ne répond jamais */
    });
    try {
      const debut = Date.now();
      await assert.rejects(
        poster(`${s.adresse}/x`, "{}", {}, { transport: s.transport, delaiMs: 150 }),
        (err: unknown) => err instanceof EnvoiImpossible && err.motif === "delai",
      );
      assert.ok(Date.now() - debut < 2000);
    } finally {
      await s.fermer();
    }
  });

  test("un service arrêté : l'envoi est impossible, et le dit", async () => {
    const s = await service((_req, _corps, res) => res.end());
    await s.fermer();
    await assert.rejects(
      poster(`${s.adresse}/x`, "{}", {}, { transport: s.transport, delaiMs: 2000 }),
      (err: unknown) => err instanceof EnvoiImpossible && err.motif === "injoignable",
    );
  });

  test("⚠️  un hôte en chiffres est refusé AVANT toute connexion — Node ne passerait pas par la garde", async () => {
    const s = await service((_req, _corps, res) => res.writeHead(200).end("atteint"));
    try {
      const port = s.transport.port;
      for (const a of [`http://127.0.0.1:${port}/x`, `http://[::1]:${port}/x`]) {
        await assert.rejects(poster(a, "{}", {}, { transport: s.transport }), (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse_interne");
      }
      assert.equal(s.recus.length, 0, "rien n'est parti");
    } finally {
      await s.fermer();
    }
  });

  test("⚠️  la garde réelle refuse la machine elle-même, nom compris", async () => {
    // Le transport par défaut, sans rien d'injecté : « localhost » se résout en
    // 127.0.0.1, que la garde refuse avant toute connexion.
    await assert.rejects(
      poster("https://localhost/x", "{}", {}, { delaiMs: 3000 }),
      (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse_interne",
    );
  });

  test("⚠️  la dernière porte ne suppose rien de qui l'appelle : ni http en clair, ni identifiant dans l'adresse", async () => {
    // La saisie refuse déjà les deux. Mais c'est ICI que part la requête : une
    // adresse arrivée par un autre chemin ne doit pas passer pour autant.
    await assert.rejects(poster("http://exemple.fr/x", "{}"), (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse");
    await assert.rejects(poster("https://admin:secret@exemple.fr/x", "{}"), (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse");
    await assert.rejects(poster("ftp://exemple.fr/x", "{}"), (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse");
  });

  test("un autre port que celui du protocole est refusé", async () => {
    await assert.rejects(poster("https://exemple.fr:8443/x", "{}"), (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse");
    await assert.rejects(poster("pas une adresse", "{}"), (err: unknown) => err instanceof EnvoiImpossible && err.motif === "adresse");
  });
});
