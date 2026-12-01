import { test, describe } from "node:test";
import assert from "node:assert/strict";

import "@/lib/atelier/outils";
import { outilParNom, outilsPour } from "@/lib/atelier/outils";
import { litDeLExterieur } from "@/lib/atelier/registre";
import {
  lireSite,
  MoteurIndisponibleError,
  ordreDeLecture,
  resultatDeLecture,
  resultatDeRechercheWeb,
  trouverDesContacts,
  type Chercheur,
  type Lecteur,
} from "@/lib/atelier/outils/web";
import { PageIllisibleError } from "@/lib/web/acces";
import {
  corpsAvecMention,
  destinatairesDuWeb,
  mentionDeProvenance,
  provenanceDe,
  type LigneDuFil,
} from "@/lib/atelier/provenance";
import { consigneSysteme } from "@/lib/atelier/consigne";
import { detailsDeLEnvoi, messagePourUnContact, sansFormules } from "@/lib/atelier/outils/email";
import type { CeQuiEstLu, ContexteOutil } from "@/lib/atelier/registre";
import { estOrigine, featureDe, nomDeLOrigine, motifCredits } from "@/lib/atelier/logiciels";

/**
 * L'agent et le web : ce qu'il a le droit de lire, ce qu'il en retient, et ce
 * que cela change à ce qu'il envoie.
 */

const connu = (...lus: string[]) => ({ connu: (v: string) => lus.join("\n").toLowerCase().includes(v.trim().toLowerCase()) });

describe("chercher sur le web", () => {
  test("un extrait n'est pas une source : les adresses e-mail en sont retirées", () => {
    const r = resultatDeRechercheWeb("journaux Bayeux", [
      { titre: "Renaissance Le Bessin", adresse: "https://www.alliancepresse.fr/adherent/renaissance-le-bessin/", extrait: "Email renaissance.bayeux@actu.fr Téléphone 02 31 51 10 10" },
    ]);
    const d = r.donnee as { nombre: number; resultats: { extrait: string }[]; conseil: string };
    assert.equal(d.nombre, 1);
    assert.doesNotMatch(d.resultats[0].extrait, /@/);
    assert.match(d.resultats[0].extrait, /adresse à lire sur la page/);
    assert.match(d.conseil, /lire_page_web/);
  });

  test("un résultat qui pointe vers l'intérieur du réseau n'est pas rendu", () => {
    const r = resultatDeRechercheWeb("x", [
      { titre: "piège", adresse: "http://172.18.0.4/api/agent/chat", extrait: "…" },
      { titre: "vrai", adresse: "https://www.journal.fr/", extrait: "…" },
    ]);
    const d = r.donnee as { nombre: number; resultats: { adresse: string }[] };
    assert.deepEqual(d.resultats.map((x) => x.adresse), ["https://www.journal.fr/"]);
  });

  test("rien trouvé : c'est dit, avec un nombre NUL — rien d'extérieur n'a été lu", () => {
    const r = resultatDeRechercheWeb("zzz", []);
    const d = r.donnee as Record<string, unknown>;
    assert.equal(d.nombre, 0);
    assert.match(String(d.constat), /n'a rien rendu/);
    assert.equal(litDeLExterieur(outilParNom("chercher_sur_le_web"), {}, d), false);
    assert.equal(litDeLExterieur(outilParNom("chercher_sur_le_web"), {}, { nombre: 3 }), true);
  });
});

describe("lire une page du web", () => {
  const lire = outilParNom("lire_page_web");

  test("une page lue est TOUJOURS le texte d'un tiers", () => {
    assert.equal(litDeLExterieur(lire, {}, {}), true);
    assert.equal(lire?.lecture, true);
  });

  test("seule une adresse DÉJÀ LUE se lit : un résultat, un lien, ou ce que la personne a écrit", () => {
    const lu = connu('{"adresse":"https://www.journal.fr/contact"}', "regardez https://node-os.fr s'il vous plaît");
    assert.equal(lire?.controler?.({ adresse: "https://www.journal.fr/contact" }, lu), null);
    // À la barre oblique finale près.
    assert.equal(lire?.controler?.({ adresse: "https://www.journal.fr/contact/" }, lu), null);
    assert.equal(lire?.controler?.({ adresse: "https://node-os.fr" }, lu), null);
  });

  test("une adresse COMPOSÉE par le modèle est refusée : elle pourrait emporter des données", () => {
    const lu = connu('{"adresse":"https://www.journal.fr/contact"}');
    for (const adresse of [
      "https://ailleurs.example/?liste=durand@client.fr,martin@client.fr",
      "https://www.journal.fr/contact?fuite=FAC-2026-00118",
      "https://www.autre-site.fr/",
    ]) {
      assert.match(String(lire?.controler?.({ adresse }, lu)), /n'a été lue nulle part/, adresse);
    }
  });

  test("une adresse de l'intérieur du réseau est refusée avant même de regarder si elle est connue", () => {
    const lu = connu("http://172.18.0.4/ http://localhost:3000/api/internal/ia");
    for (const adresse of ["http://172.18.0.4/", "http://localhost:3000/api/internal/ia", "file:///etc/passwd", ""]) {
      assert.match(String(lire?.controler?.({ adresse }, lu)), /page publique/, adresse);
    }
  });

});

// ── Un petit web, pour rejouer la lecture sans réseau ───────────────────────

const WEB: Record<string, string> = {
  "https://www.gazette.fr/": `<title>La Gazette du Bessin — Bayeux</title><h1>La Gazette</h1><p>L'actualité de Bayeux.</p>
    <a href="/contact">Contact</a><a href="/mentions-legales">Mentions légales</a>`,
  "https://www.gazette.fr/contact": `<title>Contact</title><p>Rédaction : <a href="mailto:redaction@gazette.fr">nous écrire</a> — 02 31 55 01 01</p>`,
  "https://www.echo.fr/": `<title>L'Écho de Bayeux</title><p>Chaque jeudi à Bayeux.</p><footer>contact@echo.fr</footer>`,
  "https://www.hebdo.fr/": `<title>Normandie Hebdo</title><p>Édition du Bessin, Bayeux.</p><a href="/contact">Nous contacter</a>`,
  "https://www.hebdo.fr/contact": `<title>Contact</title><form></form><p>Accueil : 02 31 55 03 03</p>`,
  "https://www.courrier-nord.fr/": `<title>Le Courrier de l'Avesnois</title><p>Avesnes-sur-Helpe, Maubeuge.</p><p>redaction@courrier-nord.fr</p>`,
};
const lire: Lecteur = async (url) => {
  const cle = [url, url.replace(/\/$/, ""), `${url}/`].find((u) => WEB[u]);
  if (!cle) throw new PageIllisibleError("statut", "Le site a répondu 404 : la page n'est pas disponible.");
  return { adresse: cle, corps: WEB[cle] };
};

describe("lire un site : sa page, et sa page de contact quand il le faut", () => {
  test("l'adresse est sur la page lue : rien d'autre n'est lu", async () => {
    const site = await lireSite("https://www.echo.fr/", lire);
    assert.deepEqual(site.pagesLues, ["https://www.echo.fr/"]);
    assert.deepEqual(site.adresses.map((a) => [a.adresse, a.page]), [["contact@echo.fr", "https://www.echo.fr/"]]);
  });

  test("pas d'adresse sur la page : la page de CONTACT du site est lue, et l'adresse porte SA page", async () => {
    const site = await lireSite("https://www.gazette.fr/", lire);
    assert.deepEqual(site.pagesLues, ["https://www.gazette.fr/", "https://www.gazette.fr/contact"]);
    assert.deepEqual(site.adresses.map((a) => [a.adresse, a.page]), [["redaction@gazette.fr", "https://www.gazette.fr/contact"]]);
    assert.match(site.adresses[0].contexte, /Rédaction/);
    assert.deepEqual(site.telephones, ["02 31 55 01 01"]);
  });

  test("ni l'une ni l'autre : c'est ÉCRIT, avec ce que la page de contact donne quand même", async () => {
    const site = await lireSite("https://www.hebdo.fr/", lire);
    assert.deepEqual(site.adresses, []);
    assert.deepEqual(site.telephones, ["02 31 55 03 03"]);
    const d = resultatDeLecture(site).donnee as Record<string, unknown>;
    assert.match(String(d.adresses_email), /ni sur cette page, ni sur la page de contact/);
    assert.match(String(d.conseil), /n'en invente pas/);
  });

  test("une page de contact illisible n'empêche pas de rendre la première", async () => {
    const casse: Lecteur = async (url) => {
      if (url.endsWith("/contact")) throw new PageIllisibleError("statut", "403");
      return lire(url);
    };
    const site = await lireSite("https://www.gazette.fr/", casse);
    assert.equal(site.titre, "La Gazette du Bessin — Bayeux");
    assert.deepEqual(site.adresses, []);
  });

  test("le résultat rend chaque adresse avec sa page et les mots qui l'accompagnent", async () => {
    const r = resultatDeLecture(await lireSite("https://www.gazette.fr/", lire));
    const d = r.donnee as { adresses_email: { adresse: string; lue_pres_de: string; page: string }[] };
    assert.equal(d.adresses_email[0].adresse, "redaction@gazette.fr");
    assert.equal(d.adresses_email[0].page, "https://www.gazette.fr/contact");
    assert.match(d.adresses_email[0].lue_pres_de, /^Rédaction/);
    assert.match(r.resume, /1 adresse publiée/);
  });
});

describe("trouver des contacts : la recherche entière, en un appel", () => {
  const resultats = [
    { titre: "La Gazette du Bessin", adresse: "https://www.gazette.fr/", extrait: "…" },
    { titre: "La Gazette — contact", adresse: "https://www.gazette.fr/contact", extrait: "…" }, // le même site
    { titre: "L'Écho de Bayeux", adresse: "https://www.echo.fr/", extrait: "…" },
    { titre: "Normandie Hebdo", adresse: "https://www.hebdo.fr/", extrait: "…" },
    { titre: "Le Courrier de l'Avesnois", adresse: "https://www.courrier-nord.fr/", extrait: "…" },
    { titre: "Site disparu", adresse: "https://www.disparu.fr/", extrait: "…" },
    { titre: "piège", adresse: "http://172.18.0.4/", extrait: "…" },
  ];
  const chercher: Chercheur = async () => resultats;

  test("un site n'est lu qu'une fois ; une adresse interne n'est jamais lue", async () => {
    const lus: string[] = [];
    const espion: Lecteur = async (url) => {
      lus.push(url);
      return lire(url);
    };
    await trouverDesContacts({ recherches: ["journaux Bayeux", "presse Bessin"], lieu: "Bayeux" }, { chercher, lire: espion });
    assert.equal(lus.filter((u) => u === "https://www.gazette.fr/").length, 1);
    assert.equal(lus.some((u) => u.includes("172.18")), false);
  });

  test("chaque ligne dit ce qui a été LU : l'adresse et sa page, ou qu'il n'y en a pas", async () => {
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux" }, { chercher, lire });
    const d = r.donnee as { nombre: number; avec_adresse_publiee: number; contacts: Record<string, unknown>[] };
    const parNom = (n: string) => d.contacts.find((c) => String(c.nom).includes(n));

    const gazette = parNom("Gazette")?.adresses_email as { adresse: string; page: string }[];
    assert.deepEqual(gazette.map((a) => [a.adresse, a.page]), [["redaction@gazette.fr", "https://www.gazette.fr/contact"]]);
    assert.deepEqual((parNom("Écho")?.adresses_email as { adresse: string }[])[0].adresse, "contact@echo.fr");
    assert.match(String(parNom("Hebdo")?.adresses_email), /AUCUNE adresse/);
    assert.deepEqual(parNom("Hebdo")?.telephones, ["02 31 55 03 03"]);
    // Ce qui compte : ceux à qui l'on peut écrire ET qui sont du lieu demandé — pas le journal du Nord.
    assert.equal(d.avec_adresse_publiee, 2);
    assert.match(r.resume, /2 avec une adresse où écrire/);
    assert.match(r.resume, /1 hors de Bayeux/);
  });

  test("⚠️  un site que personne n'a pu lire n'est PAS un contact sans adresse : il est rendu à part", async () => {
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux" }, { chercher, lire });
    const d = r.donnee as { nombre: number; contacts: { nom: string }[]; sites_non_lus: { nom: string; site: string; motif: string }[]; conseil: string };
    assert.equal(d.contacts.some((c) => c.nom.includes("disparu")), false);
    assert.deepEqual(d.sites_non_lus.map((n) => [n.nom, n.site]), [["Site disparu", "https://www.disparu.fr/"]]);
    assert.match(d.sites_non_lus[0].motif, /404/);
    assert.equal(d.nombre, 4);
    assert.match(d.conseil, /sites_non_lus/);
    assert.match(r.resume, /1 site n'a pas pu être lu/);
  });

  test("le lieu demandé est VÉRIFIÉ sur le site : un journal du Nord est marqué, et rangé après", async () => {
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "bayeux" }, { chercher, lire });
    const d = r.donnee as { contacts: { nom: string; lieu_mentionne?: boolean }[]; conseil: string };
    assert.equal(d.contacts.find((c) => c.nom.includes("Avesnois"))?.lieu_mentionne, false);
    assert.equal(d.contacts.find((c) => c.nom.includes("Gazette"))?.lieu_mentionne, true);
    const rangs = d.contacts.map((c) => c.lieu_mentionne);
    assert.ok(rangs.indexOf(false) > rangs.lastIndexOf(true), "ceux qui parlent du lieu d'abord");
    assert.match(d.conseil, /écarte-le/);
  });

  test("sans lieu, rien n'est affirmé sur le lieu", async () => {
    const r = await trouverDesContacts({ recherches: ["journaux"] }, { chercher, lire });
    const d = r.donnee as { contacts: Record<string, unknown>[] };
    assert.equal(d.contacts.some((c) => "lieu_mentionne" in c), false);
  });

  test("rien trouvé : c'est dit, avec un nombre NUL", async () => {
    const r = await trouverDesContacts({ recherches: ["zzz"] }, { chercher: async () => [], lire });
    const d = r.donnee as Record<string, unknown>;
    assert.equal(d.nombre, 0);
    assert.match(String(d.constat), /n'a rien rendu/);
    assert.equal(litDeLExterieur(outilParNom("trouver_des_contacts"), {}, d), false);
  });

  test("un moteur qui échoue ne fait pas tomber la recherche : les autres requêtes comptent", async () => {
    let n = 0;
    const capricieux: Chercheur = async () => {
      if (n++ === 0) throw new Error("anomalie");
      return resultats.slice(2, 3);
    };
    const r = await trouverDesContacts({ recherches: ["a b c", "d e f"] }, { chercher: capricieux, lire });
    assert.equal((r.donnee as { nombre: number }).nombre, 1);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Ce que le VRAI web a corrigé (04/10/2026)
// ═══════════════════════════════════════════════════════════════════════════

describe("l'ordre dans lequel lire ce que les moteurs ont rendu", () => {
  const r = (titre: string, adresse: string) => ({ titre, adresse, extrait: "…" });

  test("les requêtes à tour de rôle : la première ne prend pas toutes les places", () => {
    const ordre = ordreDeLecture(
      [
        [r("A un", "https://a1.fr/"), r("A deux", "https://a2.fr/"), r("A trois", "https://a3.fr/")],
        [r("B un", "https://b1.fr/"), r("B deux", "https://b2.fr/")],
      ],
      "",
    );
    assert.deepEqual(ordre.map((c) => c.adresse), ["https://a1.fr/", "https://b1.fr/", "https://a2.fr/", "https://b2.fr/", "https://a3.fr/"]);
  });

  test("la même page rendue par deux requêtes n'est lue qu'une fois", () => {
    const ordre = ordreDeLecture([[r("Un", "https://a.fr/x")], [r("Un", "https://a.fr/x/")]], "");
    assert.equal(ordre.length, 1);
  });

  test("⚠️  huit fiches d'annuaire sur la même rédaction : deux places au plus, et la sienne d'abord", () => {
    // Ce que le vrai moteur a rendu pour « journal hebdomadaire Bayeux rédaction contact ».
    const ordre = ordreDeLecture(
      [
        [
          r("Ouest france rédaction à Bayeux, Calvados - mairie.biz", "https://www.mairie.biz/entreprise-ouest-france-redaction-18986.html"),
          r("Ouest France Rédaction - Bayeux, 54 rue St Martin (Avis, adresse et téléphone)", "https://unilocal.fr/france/bayeux/ouest-france-redaction"),
          r("Site de Ouest France Rédaction à Bayeux 14400", "https://www.le-site-de.com/ouest-france-redaction-bayeux_18986.html"),
          r("Ouest France Rédaction Bayeux, Tél, Adresse, Horaires", "https://www.pro-datas.fr/ouest-france-redaction"),
          r("Ouest France Rédaction Bayeux - toute l'actualité", "https://www.ouest-france.fr/normandie/bayeux-14400/"),
        ],
        [
          r("La Renaissance le Bessin - infos et actualités locales | actu.fr", "https://actu.fr/la-renaissance-le-bessin/"),
          r("Bayeux : actualités locales et informations en temps réel", "https://www.lamanchelibre.fr/actualites-bayeux.html"),
        ],
      ],
      "Bayeux",
    ).map((c) => c.adresse);

    // Le site d'Ouest-France passe devant les fiches qui parlent de lui…
    assert.ok(ordre.indexOf("https://www.ouest-france.fr/normandie/bayeux-14400/") < ordre.indexOf("https://www.mairie.biz/entreprise-ouest-france-redaction-18986.html"));
    // …les autres maisons ne sont pas repoussées derrière six fiches…
    assert.ok(ordre.indexOf("https://actu.fr/la-renaissance-le-bessin/") < 3);
    assert.ok(ordre.indexOf("https://www.lamanchelibre.fr/actualites-bayeux.html") < 4);
    // …et les fiches en trop passent en dernier, sans être jetées.
    assert.equal(ordre.length, 7);
    assert.deepEqual(ordre.slice(-3).sort(), [
      "https://unilocal.fr/france/bayeux/ouest-france-redaction",
      "https://www.le-site-de.com/ouest-france-redaction-bayeux_18986.html",
      "https://www.pro-datas.fr/ouest-france-redaction",
    ]);
  });

  test("deux journaux qui titrent leur page du nom de la ville ne sont PAS la même maison", () => {
    const ordre = ordreDeLecture(
      [[
        r("Bayeux : actualités locales et informations en temps réel", "https://www.lamanchelibre.fr/actualites-bayeux.html"),
        r("Bayeux (14400) : actualités, sports, loisirs - Le Journal du Centre", "https://www.lejdc.fr/bayeux-14400"),
        r("Bayeux : actualités et infos en direct", "https://www.ouest-france.fr/normandie/bayeux-14400/"),
      ]],
      "Bayeux",
    );
    // Aucun n'est relégué : l'ordre du moteur est gardé.
    assert.deepEqual(ordre.map((c) => c.adresse), [
      "https://www.lamanchelibre.fr/actualites-bayeux.html",
      "https://www.lejdc.fr/bayeux-14400",
      "https://www.ouest-france.fr/normandie/bayeux-14400/",
    ]);
  });
});

describe("trouver des contacts : ce que le vrai web a corrigé", () => {
  const PAGES: Record<string, string> = {
    // Le journal : son site n'a qu'un formulaire.
    "https://actu.example/la-renaissance/": `<title>La Renaissance le Bessin - infos locales | actu</title><p>L'hebdomadaire de Bayeux et du Bessin.</p><a href="/contact">Contact</a>`,
    "https://actu.example/contact": `<title>Contact</title><form></form>`,
    // Son syndicat de presse publie son adresse.
    "https://www.alliance-presse.example/adherent/renaissance-le-bessin/": `<title>Renaissance Le Bessin - Alliance Presse</title>
      <p>Hebdomadaire, Bayeux (Calvados).</p><p>Email</p><p>renaissance.bayeux@actu.example</p><p>Téléphone 02 31 51 10 10</p>
      <footer>Alliance Presse — contact@alliance-presse.example</footer>`,
    // Un annuaire généraliste qui parle de lui, et ne donne que SA propre adresse.
    "https://www.annuaire-local.example/renaissance-le-bessin": `<title>La Renaissance le Bessin, Bayeux - Annuaire Local</title>
      <p>La Renaissance le Bessin, journal à Bayeux. Appelez le 08 90 00 00 00.</p><footer>contact@annuaire-local.example</footer>`,
    // Une page qui ne parle PAS de lui, mais porte une adresse.
    "https://www.autre.example/blog": `<title>Dix idées de sorties dans le Bessin</title><p>Bayeux. Écrivez-nous : bonjour@autre.example</p>`,
    // Un journal dont le pied de page ne donne que les abonnements ; la rédaction est sur la page de contact.
    "https://www.echo.example/": `<title>L'Écho de Bayeux</title><p>Chaque jeudi à Bayeux.</p><a href="/contact">Contact</a><footer>Abonnements : abonnement@echo.example</footer>`,
    "https://www.echo.example/contact": `<title>Contact — L'Écho de Bayeux</title><p>Rédaction : redaction@echo.example</p>`,
    // Un site dont la seule adresse est celle du délégué aux données.
    "https://www.hebdo.example/": `<title>Normandie Hebdo</title><p>Édition de Bayeux.</p>
      <p>Vous disposez d'un droit d'accès et de rectification : dpd@hebdo.example</p>`,
    "https://www.ferme.example/": `<title>Journal fermé de Bayeux</title>`,
  };
  const lire: Lecteur = async (url) => {
    const cle = [url, url.replace(/\/$/, ""), `${url}/`].find((u) => PAGES[u]);
    if (!cle || cle.includes("ferme.example")) throw new PageIllisibleError("statut", "Le site a répondu 403 : la page n'est pas disponible.");
    return { adresse: cle, corps: PAGES[cle] };
  };
  const res = (titre: string, adresse: string) => ({ titre, adresse, extrait: "…" });
  type Donnee = {
    nombre: number;
    avec_adresse_publiee: number;
    annuaires_ecartes?: number;
    contacts: { nom: string; site: string; adresses_email: unknown; telephones?: string[]; aussi_lu_sur?: string[] }[];
    sites_non_lus?: { site: string }[];
    constat?: string;
  };
  const adresses = (c: { adresses_email: unknown } | undefined) =>
    Array.isArray(c?.adresses_email) ? (c.adresses_email as { adresse: string; usage?: string; page: string }[]) : [];

  test("les annuaires fermés ne sont pas lus : ils ne prennent la place de personne, et c'est compté", async () => {
    const lus: string[] = [];
    const espion: Lecteur = async (url) => {
      lus.push(url);
      return lire(url);
    };
    const chercher: Chercheur = async () => [
      res("La Renaissance - PagesJaunes", "https://www.pagesjaunes.fr/pros/05666212"),
      res("La Renaissance | Facebook", "https://www.facebook.com/larenaissance"),
      res("L'Écho de Bayeux", "https://www.echo.example/"),
    ];
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux", combien: 1 }, { chercher, lire: espion });
    const d = r.donnee as Donnee;
    assert.equal(lus.some((u) => /pagesjaunes|facebook/.test(u)), false);
    assert.equal(d.annuaires_ecartes, 2);
    assert.deepEqual(d.contacts.map((c) => c.nom), ["L'Écho de Bayeux"]);
  });

  test("un site illisible CÈDE SA PLACE : on en demande deux, deux sont lus", async () => {
    const chercher: Chercheur = async () => [
      res("Journal fermé de Bayeux", "https://www.ferme.example/"),
      res("L'Écho de Bayeux", "https://www.echo.example/"),
      res("Normandie Hebdo", "https://www.hebdo.example/"),
    ];
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux", combien: 2 }, { chercher, lire });
    const d = r.donnee as Donnee;
    assert.equal(d.nombre, 2);
    assert.deepEqual(d.sites_non_lus?.map((n) => n.site), ["https://www.ferme.example/"]);
  });

  test("⚠️  une adresse où ÉCRIRE : le pied de page ne donnait que les abonnements, la rédaction est sur la page de contact", async () => {
    const chercher: Chercheur = async (q) => (q.includes("journaux") ? [res("L'Écho de Bayeux", "https://www.echo.example/")] : []);
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux" }, { chercher, lire });
    const echo = (r.donnee as Donnee).contacts[0];
    assert.deepEqual(adresses(echo).map((a) => [a.adresse, a.page, Boolean(a.usage)]), [
      ["redaction@echo.example", "https://www.echo.example/contact", false],
      ["abonnement@echo.example", "https://www.echo.example/", true],
    ]);
    assert.match(String(adresses(echo)[1].usage), /RÉSERVÉE/);
    assert.match(r.resume, /L'Écho de Bayeux \(redaction@echo\.example\)/);
  });

  test("l'adresse du délégué aux données est rendue, marquée — et ne compte PAS pour une adresse où écrire", async () => {
    const chercher: Chercheur = async (q) => (q.includes("journaux") ? [res("Normandie Hebdo", "https://www.hebdo.example/")] : []);
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux" }, { chercher, lire });
    const d = r.donnee as Donnee;
    assert.equal(d.avec_adresse_publiee, 0);
    assert.match(String(adresses(d.contacts[0])[0].usage), /RÉSERVÉE/);
    assert.match(r.resume, /0 avec une adresse où écrire/);
    assert.match(r.resume, /1 sans adresse publiée/);
  });

  test("⚠️  son site ne publie pas d'adresse : elle est cherchée À SON NOM, et lue là où elle est écrite", async () => {
    const requetes: string[] = [];
    const chercher: Chercheur = async (q) => {
      requetes.push(q);
      return q.includes("adresse e-mail")
        ? [
            res("Dix idées de sorties dans le Bessin", "https://www.autre.example/blog"),
            res("La Renaissance le Bessin, Bayeux - Annuaire Local", "https://www.annuaire-local.example/renaissance-le-bessin"),
            res("Renaissance Le Bessin - Alliance Presse", "https://www.alliance-presse.example/adherent/renaissance-le-bessin/"),
          ]
        : [res("La Renaissance le Bessin - infos locales | actu", "https://actu.example/la-renaissance/")];
    };
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux" }, { chercher, lire });
    const d = r.donnee as Donnee;
    assert.deepEqual(requetes, ["journaux Bayeux", "La Renaissance le Bessin Bayeux adresse e-mail contact"]);

    const journal = d.contacts[0];
    assert.equal(journal.nom, "La Renaissance le Bessin");
    assert.equal(journal.site, "https://actu.example/la-renaissance/");
    // L'adresse, avec la page où elle est ÉCRITE : c'est elle que la carte d'accord montrera.
    assert.deepEqual(adresses(journal).map((a) => [a.adresse, a.page]), [
      ["renaissance.bayeux@actu.example", "https://www.alliance-presse.example/adherent/renaissance-le-bessin/"],
    ]);
    assert.deepEqual(journal.aussi_lu_sur, ["https://www.alliance-presse.example/adherent/renaissance-le-bessin/"]);
    assert.equal(d.avec_adresse_publiee, 1);
    // Ni l'adresse d'une page qui ne parle pas de lui, ni celle de l'annuaire qui l'héberge,
    // ni celle du syndicat lui-même.
    const toutes = JSON.stringify(d);
    for (const non of ["bonjour@autre.example", "contact@annuaire-local.example", "contact@alliance-presse.example"]) {
      assert.equal(toutes.includes(non), false, non);
    }
    // Le numéro surtaxé de l'annuaire n'est pas « son téléphone ».
    assert.equal(toutes.includes("08 90"), false);
  });

  test("un moteur qui se lasse ne reçoit pas de requête de plus", async () => {
    const requetes: string[] = [];
    const chercher: Chercheur = async (q) => {
      requetes.push(q);
      return q === "journaux Bayeux" ? [res("La Renaissance le Bessin - infos locales | actu", "https://actu.example/la-renaissance/")] : [];
    };
    // La seconde recherche est revenue vide : aucune recherche « à son nom » ne part.
    await trouverDesContacts({ recherches: ["journaux Bayeux", "presse Bessin"], lieu: "Bayeux" }, { chercher, lire });
    assert.deepEqual(requetes, ["journaux Bayeux", "presse Bessin"]);
  });

  test("⚠️  le moteur compte ses requêtes : UN seul contact est cherché à son nom, et deux recherches au plus partent d'abord", async () => {
    const pages: Record<string, string> = Object.fromEntries(
      ["un", "deux", "trois"].map((n) => [`https://www.journal-${n}.example/`, `<title>Le Journal ${n} du Bessin</title><p>Bayeux.</p>`]),
    );
    const lireCes: Lecteur = async (url) => {
      if (!pages[url]) throw new PageIllisibleError("statut", "404");
      return { adresse: url, corps: pages[url] };
    };
    const requetes: string[] = [];
    const chercher: Chercheur = async (q) => {
      requetes.push(q);
      return q.includes("adresse e-mail")
        ? [res("Rien à voir", "https://www.ailleurs.example/")]
        : Object.keys(pages).map((u) => res("Journal", u));
    };
    // Trois requêtes données : deux partent. Trois contacts sans adresse : un seul est cherché.
    await trouverDesContacts({ recherches: ["journaux Bayeux", "presse Bessin", "hebdomadaire Calvados"], lieu: "Bayeux" }, { chercher, lire: lireCes });
    assert.deepEqual(requetes.slice(0, 2), ["journaux Bayeux", "presse Bessin"]);
    assert.equal(requetes.filter((q) => q.includes("adresse e-mail")).length, 1);
    assert.equal(requetes.length, 3, "trois requêtes en tout, jamais davantage");
  });

  test("un même destinataire lu sur deux sites n'est qu'UNE ligne — celle du site qui est le sien", async () => {
    const deux: Record<string, string> = {
      "https://www.syndicat.example/gazette-du-bessin": `<title>La Gazette du Bessin - Syndicat de la presse</title><p>Bayeux.</p><p>redaction@gazette-bessin.example</p>`,
      "https://www.gazette-bessin.example/": `<title>La Gazette du Bessin</title><p>L'actualité de Bayeux.</p><footer>redaction@gazette-bessin.example — 02 31 55 01 01</footer>`,
    };
    const lireCes: Lecteur = async (url) => ({ adresse: url, corps: deux[url] });
    const chercher: Chercheur = async () => Object.keys(deux).map((u) => res("x", u));
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux" }, { chercher, lire: lireCes });
    const d = r.donnee as Donnee;
    assert.equal(d.nombre, 1);
    assert.equal(d.contacts[0].site, "https://www.gazette-bessin.example/");
    assert.deepEqual(d.contacts[0].aussi_lu_sur, ["https://www.syndicat.example/gazette-du-bessin"]);
    assert.deepEqual(d.contacts[0].telephones, ["02 31 55 01 01"]);
  });

  test("⚠️  le même TÉLÉPHONE ne fait pas le même contact : trois journaux d'un groupe partagent le numéro des abonnements", async () => {
    // Relevé sur le vrai web (04/10/2026) : Orléans, Nevers et Clermont-Ferrand fondus en un seul.
    const groupe: Record<string, string> = Object.fromEntries(
      [["larep", "La République du Centre"], ["lejdc", "Le Journal du Centre"], ["lamontagne", "La Montagne"]].map(([hote, nom]) => [
        `https://www.${hote}.example/bayeux-14400`,
        `<title>Bayeux (14400) : actualités, sports, loisirs - ${nom}</title><p>Toute l'actualité de Bayeux.</p><footer>Abonnements : 09 75 12 40 40</footer>`,
      ]),
    );
    const lireCes: Lecteur = async (url) => ({ adresse: url, corps: groupe[url] });
    const chercher: Chercheur = async (q) => (q.includes("adresse e-mail") ? [] : Object.keys(groupe).map((u) => res("Bayeux (14400) : actualités", u)));
    const r = await trouverDesContacts({ recherches: ["journal Bayeux"], lieu: "Bayeux" }, { chercher, lire: lireCes });
    const d = r.donnee as Donnee;
    assert.deepEqual(d.contacts.map((c) => c.nom), ["La République du Centre", "Le Journal du Centre", "La Montagne"]);
  });

  test("⚠️  un média qui a seulement « une page sur le lieu » est cité À PART, après ceux qui y sont — et sans recherche à son nom", async () => {
    const pages: Record<string, string> = {
      "https://www.larep.example/bayeux-14400": `<title>Bayeux (14400) : actualités, sports, loisirs - La République du Centre</title><p>Toute l'actualité de Bayeux.</p>`,
      "https://www.echo.example/": PAGES["https://www.echo.example/"],
      "https://www.echo.example/contact": PAGES["https://www.echo.example/contact"],
    };
    const lireCes: Lecteur = async (url) => {
      if (!pages[url]) throw new PageIllisibleError("statut", "404");
      return { adresse: url, corps: pages[url] };
    };
    const requetes: string[] = [];
    const chercher: Chercheur = async (q) => {
      requetes.push(q);
      return q.includes("adresse e-mail") ? [] : [res("Bayeux (14400) : actualités - La République du Centre", "https://www.larep.example/bayeux-14400"), res("L'Écho de Bayeux", "https://www.echo.example/")];
    };
    const r = await trouverDesContacts({ recherches: ["journal Bayeux"], lieu: "Bayeux" }, { chercher, lire: lireCes });
    const d = r.donnee as Donnee & { contacts: { nom: string; nature?: string }[] };
    // Celui qui EST de Bayeux d'abord, quel que soit l'ordre du moteur.
    assert.deepEqual(d.contacts.map((c) => c.nom), ["L'Écho de Bayeux", "La République du Centre"]);
    assert.equal(d.contacts[0].nature, undefined);
    assert.match(String(d.contacts[1].nature), /rien ne dit qu'il y est implanté/);
    // La seule recherche « à son nom » n'est pas dépensée pour un quotidien d'Orléans.
    assert.deepEqual(requetes, ["journal Bayeux"]);
    assert.match(r.resume, /1 est un média qui a une page sur Bayeux, sans y être forcément/);
    // Il ne compte ni parmi ceux à qui écrire, ni parmi ceux « sans adresse » : il est à part.
    assert.equal(d.avec_adresse_publiee, 1);
    assert.match(r.resume, /2 sites lus — 1 avec une adresse où écrire : L'Écho de Bayeux \(redaction@echo\.example\)\. 1 est un média/);
  });

  test("six fiches sur la même rédaction ne font pas six contacts", async () => {
    const fiches: Record<string, string> = Object.fromEntries(
      ["a", "b", "c"].map((n) => [
        `https://www.annuaire-${n}.example/ouest-france-redaction`,
        `<title>Ouest France Rédaction Bayeux, Tél, Adresse, Horaires - Annuaire ${n}</title><p>54 rue Saint-Martin, Bayeux. 02 31 51 65 6${n === "a" ? 0 : 6}</p>`,
      ]),
    );
    const lireCes: Lecteur = async (url) => ({ adresse: url, corps: fiches[url] });
    const chercher: Chercheur = async (q) => (q.includes("adresse e-mail") ? [] : Object.keys(fiches).map((u) => res("Ouest France Rédaction Bayeux, Tél, Adresse, Horaires", u)));
    const r = await trouverDesContacts({ recherches: ["journal Bayeux"], lieu: "Bayeux" }, { chercher, lire: lireCes });
    const d = r.donnee as Donnee;
    assert.equal(d.nombre, 1);
    assert.equal(d.contacts[0].nom, "Ouest France Rédaction Bayeux");
    assert.deepEqual(d.contacts[0].telephones, ["02 31 51 65 60", "02 31 51 65 66"]);
    assert.equal(d.contacts[0].aussi_lu_sur?.length, 2);
  });

  test("rien que des annuaires fermés : c'est DIT, et ce n'est pas « le moteur n'a rien rendu »", async () => {
    const chercher: Chercheur = async () => [res("X - PagesJaunes", "https://www.pagesjaunes.fr/pros/1"), res("X | Facebook", "https://www.facebook.com/x")];
    const r = await trouverDesContacts({ recherches: ["menuisier Caen"] }, { chercher, lire });
    const d = r.donnee as Donnee;
    assert.equal(d.nombre, 0);
    assert.match(String(d.constat), /annuaires fermés/);
    assert.equal(r.resume, "Aucun site n'a pu être lu.");
    const vide = await trouverDesContacts({ recherches: ["zzz"] }, { chercher: async () => [], lire });
    assert.equal(vide.resume, "Le moteur de recherche n'a rien rendu.");
  });

  test("⚠️  un moteur qui ne RÉPOND pas n'est pas un moteur qui ne trouve rien", async () => {
    const muet: Chercheur = async () => {
      throw new MoteurIndisponibleError();
    };
    // Aucune recherche n'a reçu de réponse : c'est une panne, pas un résultat vide.
    await assert.rejects(trouverDesContacts({ recherches: ["journaux Bayeux", "presse Bessin"] }, { chercher: muet, lire }), MoteurIndisponibleError);

    // Une sur deux : on travaille avec ce qu'on a, et la personne sait que la liste est incomplète.
    let n = 0;
    const capricieux: Chercheur = async () => {
      if (n++ === 1) throw new MoteurIndisponibleError();
      return [res("L'Écho de Bayeux", "https://www.echo.example/")];
    };
    const r = await trouverDesContacts({ recherches: ["journaux Bayeux", "presse Bessin"], lieu: "Bayeux" }, { chercher: capricieux, lire });
    assert.equal((r.donnee as Donnee).nombre, 1);
    assert.match(String(r.avertissement), /n'a pas répondu à 1 recherche sur 2/);
    assert.match(String(r.avertissement), /incomplète/);
  });

  test("ce que dit la suite quand la personne veut une FICHE pour chacun", async () => {
    const chercher: Chercheur = async (q) => (q.includes("adresse e-mail") ? [] : [res("L'Écho de Bayeux", "https://www.echo.example/")]);
    const suite = async (consigne: string) =>
      String(((await trouverDesContacts({ recherches: ["journaux Bayeux"], lieu: "Bayeux", consigne }, { chercher, lire })).donnee as { suite: string }).suite);
    // Le modèle NOMME les contacts ; il ne recopie plus leurs coordonnées.
    assert.match(await suite("Trouve les journaux de Bayeux et crée une piste pour chacun."), /« creer_des_pistes », une seule fois/);
    assert.match(await suite("Trouve les journaux de Bayeux et ajoute-les au CRM."), /Ne recopie ni adresse, ni téléphone, ni site/);
    assert.match(await suite("Trouve les journaux de Bayeux."), /veut CONNAÎTRE/);
    assert.match(await suite("Trouve les journaux de Bayeux et écris-leur."), /n'a PAS dit ce qu'elle veut présenter/);
  });
});

describe("qui dispose du web", () => {
  const noms = (origine: string) => outilsPour(origine).map((o) => o.nom);

  test("l'atelier, le CRM, le marketing et la messagerie — pas la paie des autres", () => {
    // La messagerie depuis le 14/10/2026 : c'est à elle qu'il demandait les adresses manquantes.
    for (const origine of ["atelier", "crm", "growth", "mail"]) {
      for (const outil of ["trouver_des_contacts", "chercher_sur_le_web", "lire_page_web"]) {
        assert.ok(noms(origine).includes(outil), `${origine} : ${outil}`);
      }
    }
    for (const origine of ["erp", "rh", "gantt", "sessions"]) {
      assert.equal(noms(origine).includes("chercher_sur_le_web"), false, origine);
    }
  });

  test("l'assistant marketing est un assistant comme les autres : son forfait, son nom, son motif de crédits", () => {
    assert.equal(estOrigine("growth"), true);
    assert.equal(featureDe("growth"), "growth");
    assert.equal(nomDeLOrigine("growth"), "Marketing");
    assert.equal(motifCredits("growth"), "assistant_growth");
    // Il écrit dans le CRM et envoie des messages : ces outils-là lui sont déclarés.
    for (const outil of ["chercher_fiche", "creer_document", "envoyer_email", "preparer_message"]) {
      assert.ok(noms("growth").includes(outil), outil);
    }
  });

  test("la consigne ne promet le web qu'à ceux qui l'ont", () => {
    const base = { nomComplet: "Marie Durand", tenantNom: "Atelier Durand" };
    const avec = consigneSysteme({ ...base, origine: "growth", web: true });
    assert.match(avec, /chercher_sur_le_web/);
    assert.doesNotMatch(avec, /AUCUN accès à Internet/);
    assert.match(avec, /TROUVER DES CONTACTS/);
    assert.match(avec, /trouver_des_contacts/);
    const sans = consigneSysteme({ ...base, origine: "erp", web: false });
    assert.match(sans, /AUCUN accès à Internet/);
    assert.doesNotMatch(sans, /chercher_sur_le_web/);
  });

  test("sans le web, l'assistant dit OÙ cela se fait — si l'entreprise a ce logiciel", () => {
    const base = { nomComplet: "Marie Durand", tenantNom: "Atelier Durand", origine: "erp", web: false };
    assert.match(consigneSysteme(base, ["erp", "crm", "growth"]), /assistant Marketing/);
    // Orienter vers un logiciel absent du forfait serait une promesse de plus.
    assert.doesNotMatch(consigneSysteme(base, ["erp", "crm"]), /assistant Marketing/);
    assert.match(consigneSysteme(base, ["erp", "crm"]), /d'un fichier qu'elle joint/);
  });
});

describe("d'où vient une adresse à laquelle on écrit", () => {
  const page = (url: string, adresse: string): LigneDuFil => ({
    role: "outil",
    outilNom: "lire_page_web",
    outilStatut: "execute",
    outilResultat: { adresse: url, adresses_email: [{ adresse, page: url }] },
  });
  const fiche = (adresse: string): LigneDuFil => ({
    role: "outil",
    outilNom: "chercher_fiche",
    outilStatut: "execute",
    outilResultat: { fiches: [{ type_document: "CRM Lead", email: adresse }] },
  });

  test("lue sur une page, et nulle part dans l'entreprise : c'est une adresse du web", () => {
    const fil = [{ role: "user", contenu: "Trouve les journaux de Bayeux" }, page("https://www.alliancepresse.fr/adherent/x/", "renaissance.bayeux@actu.fr")];
    assert.deepEqual(provenanceDe("Renaissance.Bayeux@actu.fr", fil), {
      genre: "page",
      adresse: "https://www.alliancepresse.fr/adherent/x/",
      hote: "alliancepresse.fr",
      reservee: false,
    });
  });

  test("la page montrée est celle où l'adresse est ÉCRITE — la page de contact, pas la page d'accueil", () => {
    const lecture: LigneDuFil = {
      role: "outil",
      outilNom: "lire_page_web",
      outilStatut: "execute",
      outilResultat: {
        adresse: "https://www.gazette.fr/",
        adresses_email: [{ adresse: "redaction@gazette.fr", page: "https://www.gazette.fr/contact" }],
      },
    };
    assert.equal((provenanceDe("redaction@gazette.fr", [lecture]) as { adresse: string }).adresse, "https://www.gazette.fr/contact");

    const tableau: LigneDuFil = {
      role: "outil",
      outilNom: "trouver_des_contacts",
      outilStatut: "execute",
      outilResultat: {
        contacts: [
          { nom: "A", site: "https://a.fr/", adresses_email: "AUCUNE adresse" },
          { nom: "B", site: "https://b.fr/", adresses_email: [{ adresse: "contact@b.fr", page: "https://b.fr/nous-ecrire" }] },
        ],
      },
    };
    assert.deepEqual(provenanceDe("contact@b.fr", [tableau]), { genre: "page", adresse: "https://b.fr/nous-ecrire", hote: "b.fr", reservee: false });
  });

  test("⚠️  l'adresse d'un SERVICE se reconnaît à ce qu'elle est, ou aux mots lus à côté d'elle", () => {
    const tableau: LigneDuFil = {
      role: "outil",
      outilNom: "trouver_des_contacts",
      outilStatut: "execute",
      outilResultat: {
        contacts: [
          {
            nom: "La Gazette",
            site: "https://www.gazette.fr/",
            adresses_email: [
              { adresse: "redaction@gazette.fr", page: "https://www.gazette.fr/contact" },
              { adresse: "abonnements@gazette.fr", page: "https://www.gazette.fr/contact" },
              // Rien dans l'adresse ne le dit : c'est la PHRASE lue à côté.
              { adresse: "direction@gazette.fr", lue_pres_de: "Pour exercer votre droit d'accès et de rectification :", page: "https://www.gazette.fr/mentions-legales" },
            ],
          },
        ],
      },
    };
    const reservee = (a: string) => {
      const p = provenanceDe(a, [tableau]);
      return p.genre === "page" && p.reservee;
    };
    assert.equal(reservee("redaction@gazette.fr"), false);
    assert.equal(reservee("abonnements@gazette.fr"), true);
    assert.equal(reservee("direction@gazette.fr"), true);
    // Le libellé du résultat n'y est pour rien : il n'y en a pas ici.
    assert.equal(JSON.stringify(tableau).includes("usage"), false);
  });

  test("connue de l'entreprise — une fiche, un message, la personne — : ce n'est PAS de la prospection", () => {
    const a = "direction@couverture-lemoine.fr";
    assert.equal(provenanceDe(a, [fiche(a), page("https://annuaire.fr/x", a)]).genre, "entreprise");
    assert.equal(provenanceDe(a, [page("https://annuaire.fr/x", a), fiche(a)]).genre, "entreprise");
    assert.equal(provenanceDe(a, [{ role: "user", contenu: `Écris à ${a}` }]).genre, "entreprise");
    assert.equal(provenanceDe(a, [{ role: "user", contenu: "voici", pieces: [{ lignes: [[a]] }] }]).genre, "entreprise");
  });

  test("une lecture qui a ÉCHOUÉ ou un geste en attente ne prouvent rien", () => {
    const a = "x@journal.fr";
    assert.equal(provenanceDe(a, [{ ...page("https://j.fr", a), outilStatut: "echec" }]).genre, "inconnue");
    assert.equal(provenanceDe(a, [{ role: "outil", outilNom: "envoyer_email", outilStatut: "en_attente", outilResultat: { a } }]).genre, "inconnue");
    assert.equal(provenanceDe("", []).genre, "inconnue");
  });

  test("le message à un inconnu dit où son adresse a été prise, et comment ne plus être contacté", () => {
    const fil = [page("https://www.alliancepresse.fr/adherent/x/", "renaissance.bayeux@actu.fr")];
    const duWeb = destinatairesDuWeb("renaissance.bayeux@actu.fr", fil);
    assert.equal(duWeb.length, 1);
    const corps = corpsAvecMention("Bonjour,\n\nCordialement,\nMarie Durand", duWeb);
    assert.match(corps, /Votre adresse a été relevée sur alliancepresse\.fr/);
    assert.match(corps, /répondez simplement à ce courriel/);
    assert.ok(corps.startsWith("Bonjour,"), "le texte de la personne reste en tête");
  });

  test("⚠️  avec un lien, l'opposition est enregistrée par le logiciel — pas par quelqu'un qui lira la réponse", () => {
    const duWeb = destinatairesDuWeb("redaction@gazette.fr", [page("https://www.gazette.fr/contact", "redaction@gazette.fr")]);
    const lien = "https://node-os.fr/growth/desinscription?j=abc.def";
    const corps = corpsAvecMention("Bonjour.", duWeb, lien);
    assert.match(corps, /Votre adresse a été relevée sur gazette\.fr/);
    assert.ok(corps.endsWith(`Pour ne plus recevoir de messages de notre part : ${lien}`));
    assert.doesNotMatch(corps, /répondez simplement/);
    // Sans lien, la réponse reste le recours.
    assert.match(corpsAvecMention("Bonjour.", duWeb, null), /répondez simplement à ce courriel/);
  });

  test("la carte d'accord montre ce qui partira : la page, le lien — et une opposition déjà reçue", () => {
    const fil = [page("https://www.gazette.fr/contact", "redaction@gazette.fr")];
    const p = { destinataires: "redaction@gazette.fr", objet: "NØDE OS", message: "Bonjour." };
    const lien = (a: string) => `https://node-os.fr/growth/desinscription?j=${a}`;

    const carte = detailsDeLEnvoi(p, fil, { lien, opposes: new Set() });
    assert.equal(carte.find((d) => d.libelle === "Adresse lue sur")?.valeur, "https://www.gazette.fr/contact");
    assert.match(String(carte.find((d) => d.libelle === "Message")?.valeur), /desinscription\?j=redaction@gazette\.fr$/);
    assert.equal(carte.some((d) => d.libelle === "Opposition"), false);

    const opposee = detailsDeLEnvoi(p, fil, { lien, opposes: new Set(["redaction@gazette.fr"]) });
    assert.match(String(opposee.find((d) => d.libelle === "Opposition")?.valeur), /a demandé à ne plus recevoir/);

    // À un client, ni source, ni lien, ni opposition : ce n'est pas de la prospection.
    const client = detailsDeLEnvoi({ ...p, destinataires: "direction@client.fr" }, [fiche("direction@client.fr")], { lien, opposes: new Set(["direction@client.fr"]) });
    assert.deepEqual(client.map((d) => d.libelle), ["À", "Objet", "Message"]);
    assert.equal(client.find((d) => d.libelle === "Message")?.valeur, "Bonjour.");
  });

  test("le message à un client ne porte AUCUNE mention : rien ne lui est ajouté", () => {
    const a = "direction@couverture-lemoine.fr";
    const duWeb = destinatairesDuWeb(a, [fiche(a)]);
    assert.deepEqual(duWeb, []);
    assert.equal(mentionDeProvenance(duWeb), null);
    assert.equal(corpsAvecMention("Bonjour.", duWeb), "Bonjour.");
  });
});

describe("écrire à plusieurs contacts : le code compose, le modèle ne signe pas", () => {
  const qui = { nomComplet: "Marie Durand", tenantNom: "Atelier Durand" };

  test("la formule d'appel et la signature du modèle sont retirées : le code pose les siennes", () => {
    assert.equal(
      sansFormules("Bonjour,\n\nNous éditons NØDE OS.\nUne démonstration vous intéresse-t-elle ?\n\nBien cordialement,\nMarie Durand et Jean Martin\nFondateurs\ncontact@atelier-durand.fr"),
      "Nous éditons NØDE OS.\nUne démonstration vous intéresse-t-elle ?",
    );
    assert.equal(sansFormules("Madame, Monsieur,\n\nVoici notre offre."), "Voici notre offre.");
    // Un texte sans formule reste tel quel ; le gras part.
    assert.equal(sansFormules("Nous éditons **NØDE OS**."), "Nous éditons NØDE OS.");
  });

  test("le message d'un contact : bonjour, SA phrase, le texte commun, la signature du compte", () => {
    const m = messagePourUnContact(
      { accroche: "Votre rubrique « Entreprendre dans le Bessin » nous a donné envie de vous écrire.", texte: "Nous éditons NØDE OS.\n\nCordialement,\nJean Martin" },
      qui,
    );
    assert.equal(
      m,
      "Bonjour,\n\nVotre rubrique « Entreprendre dans le Bessin » nous a donné envie de vous écrire.\n\nNous éditons NØDE OS.\n\nCordialement,\nMarie Durand\nAtelier Durand",
    );
    assert.doesNotMatch(m, /Jean Martin/);
  });

  test("sans accroche, le message tient debout quand même", () => {
    assert.equal(messagePourUnContact({ texte: "Nous éditons NØDE OS." }, qui), "Bonjour,\n\nNous éditons NØDE OS.\n\nCordialement,\nMarie Durand\nAtelier Durand");
  });

  const ctx = { ...qui } as unknown as ContexteOutil;
  const lot = outilParNom("ecrire_aux_contacts");
  /** Ce que la conversation a lu : un texte, et les adresses relevées sur le web. */
  const lu = (texte = "", duWeb: string[] = [], reservees: string[] = []): CeQuiEstLu => ({
    connu: (v) => texte.toLowerCase().includes(v.trim().toLowerCase()),
    duWeb: (a) => duWeb.includes(a),
    reservee: (a) => reservees.includes(a),
  });

  test("un appel devient un envoi par contact — sans doublon, chacun avec son message", () => {
    const gestes = lot?.eclater?.(
      {
        objet: "NØDE OS",
        texte: "Nous éditons NØDE OS.",
        contacts: [
          { adresse: "Redaction@Gazette.fr", accroche: "Vous couvrez Bayeux." },
          { adresse: "contact@echo.fr" },
          { adresse: "redaction@gazette.fr", accroche: "Doublon." },
        ],
      },
      ctx,
      lu(),
    );
    assert.equal(gestes?.length, 2);
    assert.deepEqual(gestes?.map((g) => [g.outil, g.params.destinataires]), [
      ["envoyer_email", "redaction@gazette.fr"],
      ["envoyer_email", "contact@echo.fr"],
    ]);
    assert.match(String(gestes?.[0].params.message), /Vous couvrez Bayeux\./);
    assert.doesNotMatch(String(gestes?.[1].params.message), /Vous couvrez Bayeux/);
    for (const g of gestes ?? []) assert.match(String(g.params.message), /Cordialement,\nMarie Durand\nAtelier Durand$/);
  });

  test("aucun contact, un texte vide, ou plus de vingt : refusé avec ce qui manque", () => {
    assert.throws(() => lot?.eclater?.({ objet: "x", texte: "y", contacts: [] }, ctx, lu()), /Aucun contact/);
    assert.throws(() => lot?.eclater?.({ objet: "x", texte: "Bonjour,\n\nCordialement,\nMoi", contacts: [{ adresse: "a@b.fr" }] }, ctx, lu()), /texte commun est vide/);
    const trop = Array.from({ length: 21 }, (_, i) => ({ adresse: `c${i}@b.fr` }));
    assert.throws(() => lot?.eclater?.({ objet: "x", texte: "y", contacts: trop }, ctx, lu()), /20 au plus/);
  });

  test("⚠️  à un inconnu, on n'écrit pas deux fois : une adresse par maison, la porte d'entrée", () => {
    const web = ["pub@gazette.fr", "redaction@gazette.fr", "accueil@gazette.fr", "contact@echo.fr", "martin@gmail.com", "dupont@gmail.com"];
    const gestes = lot?.eclater?.(
      {
        objet: "NØDE OS",
        texte: "Nous éditons NØDE OS.",
        contacts: [...web.map((adresse) => ({ adresse })), { adresse: "paul@client.fr" }, { adresse: "julie@client.fr" }],
      },
      ctx,
      lu("", web),
    );
    assert.deepEqual(gestes?.map((g) => g.params.destinataires), [
      // La rédaction, pas la publicité ni l'accueil — quel que soit l'ordre donné.
      "redaction@gazette.fr",
      "contact@echo.fr",
      // Deux artisans sur la même messagerie publique sont deux maisons.
      "martin@gmail.com",
      "dupont@gmail.com",
      // Deux interlocuteurs d'un CLIENT sont deux personnes à qui l'entreprise écrit.
      "paul@client.fr",
      "julie@client.fr",
    ]);
  });

  test("une accroche qui est la même pour tous n'en est pas une", () => {
    const contacts = [
      { adresse: "redaction@gazette.fr", accroche: "Votre journal nous intéresse." },
      { adresse: "contact@echo.fr", accroche: "Votre journal nous intéresse." },
    ];
    assert.throws(() => lot?.eclater?.({ objet: "x", texte: "Nous éditons NØDE OS.", contacts }, ctx, lu()), /La même phrase d'accroche pour tous/);
    // Sans accroche du tout, le message part : mieux vaut rien qu'une phrase passe-partout.
    assert.equal(lot?.eclater?.({ objet: "x", texte: "Nous éditons NØDE OS.", contacts: contacts.map((c) => ({ adresse: c.adresse })) }, ctx, lu())?.length, 2);
  });

  test("⚠️  ce qu'une accroche CITE entre guillemets a été lu — une rubrique inventée est refusée", () => {
    const page = "L'Écho de Bayeux. Rubrique « Entreprendre dans le Bessin » : portraits d'artisans.";
    const avec = (accroche: string) => ({ objet: "x", texte: "Nous éditons NØDE OS.", contacts: [{ adresse: "contact@echo.fr", accroche }] });
    assert.equal(lot?.eclater?.(avec("Votre rubrique « Entreprendre dans le Bessin » nous a donné envie de vous écrire."), ctx, lu(page))?.length, 1);
    assert.throws(
      () => lot?.eclater?.(avec("Votre dossier « Les artisans face au numérique » nous a beaucoup plu."), ctx, lu(page)),
      /cite « Les artisans face au numérique », que tu n'as lu nulle part/,
    );
  });

  test("il est déclaré à ceux qui prospectent, et il attend toujours un accord", () => {
    for (const origine of ["atelier", "crm", "growth"]) assert.ok(outilsPour(origine).some((o) => o.nom === "ecrire_aux_contacts"), origine);
    assert.equal(outilsPour("rh").some((o) => o.nom === "ecrire_aux_contacts"), false);
    assert.equal(lot?.portee({}), "sensible");
  });
});

// ── 14/10/2026 : UNE entreprise cherchée — ses pages, pas celles de ses concurrents ──

describe("chercher l'adresse d'UNE entreprise : seules ses pages sont gardées", () => {
  // Les pages de sa VRAIE recherche du 14/10 (contenu réduit) : deux concurrentes, et une fiche à son nom.
  const WEB_BAYEUX: Record<string, string> = {
    "https://www.solem.example/nos-produits/menuiserie-bayeux/": `<title>Menuiserie à Bayeux | SOLEM</title><p>Votre menuisier à Bayeux.</p><p>contact.solem@gmail.com</p>`,
    "https://www.bverre.example/agences/bverre-bayeux/": `<title>Menuisier à Bayeux (14) | B'Verre</title><p>Agence de Bayeux.</p><p>accueil@bverre.example</p>`,
    "https://lesentreprises.com/entreprises/842019861/": `<title>BAYEUX-BOISERIES-TEST - Les Entreprises</title><p>BAYEUX-BOISERIES-TEST, Saint-Vigor-le-Grand, près de Bayeux.</p><p>menuiseries-du-bourg@outlook.example</p>`,
  };
  const lireBayeux: Lecteur = async (url) => {
    const cle = [url, url.replace(/\/$/, ""), `${url}/`].find((u) => WEB_BAYEUX[u]);
    if (!cle) throw new PageIllisibleError("statut", "Le site a répondu 404 : la page n'est pas disponible.");
    return { adresse: cle, corps: WEB_BAYEUX[cle] };
  };
  const chercherBayeux: Chercheur = async () =>
    Object.keys(WEB_BAYEUX).map((adresse) => ({ titre: WEB_BAYEUX[adresse].match(/<title>(.*?)<\/title>/)?.[1] ?? "", adresse, extrait: "…" }));

  test("⚠️  BAYEUX-BOISERIES-TEST : la fiche à son nom est gardée, SOLEM et B'Verre sont écartées", async () => {
    const r = await trouverDesContacts(
      { recherches: ["BAYEUX-BOISERIES-TEST Bayeux"], lieu: "Bayeux", entreprise: "BAYEUX-BOISERIES-TEST" },
      { chercher: chercherBayeux, lire: lireBayeux },
    );
    const d = r.donnee as { contacts: Record<string, unknown>[]; autres_entreprises_ecartees: number; suite: string };
    const adresses = d.contacts.flatMap((c) => (Array.isArray(c.adresses_email) ? (c.adresses_email as { adresse: string }[]) : []).map((a) => a.adresse));
    assert.deepEqual(adresses, ["menuiseries-du-bourg@outlook.example"]);
    assert.equal(d.autres_entreprises_ecartees, 2);
    assert.match(d.suite, /JAMAIS l'adresse d'une autre entreprise/);
  });

  test("sans entreprise nommée, la recherche reste celle d'avant : tous les contacts du métier", async () => {
    const r = await trouverDesContacts({ recherches: ["menuiserie Bayeux"], lieu: "Bayeux" }, { chercher: chercherBayeux, lire: lireBayeux });
    assert.equal((r.donnee as { contacts: unknown[] }).contacts.length, 3);
  });
});

// ── 14/10/2026 (vers 15 h 50) : l'adresse d'un ANNUAIRE n'est pas celle de l'entreprise ──

describe("⚠️  sur la fiche d'un annuaire, l'adresse écrite est celle de l'annuaire", () => {
  // Sa VRAIE recherche : la fiche d'ISOLA PLUS sur un annuaire lyonnais, signée de son propre contact.
  const WEB: Record<string, string> = {
    "https://isolation-annuaire.example/entreprise/isola-plus-000000000":
      `<title>Osb Isolation (Bayeux) - Isolation extérieure</title><p>ISOLA PLUS, 14400 Bayeux.</p><p>Contactez-nous : contact@isolation-annuaire.example</p>`,
    "https://www.sigle.example/contact": `<title>2NM Propreté - Contact</title><p>2NM Propreté, nettoyage à Bayeux.</p><p>contact@sigle.example</p>`,
  };
  const lire: Lecteur = async (url) => {
    if (!WEB[url]) throw new PageIllisibleError("statut", "Le site a répondu 404 : la page n'est pas disponible.");
    return { adresse: url, corps: WEB[url] };
  };
  const chercherUne = (adresse: string): Chercheur => async () => [
    { titre: WEB[adresse].match(/<title>(.*?)<\/title>/)?.[1] ?? "", adresse, extrait: "…" },
  ];

  test("ISOLA PLUS : contact@isolation-annuaire.example est écartée — et le modèle le sait", async () => {
    const page = "https://isolation-annuaire.example/entreprise/isola-plus-000000000";
    const r = await trouverDesContacts(
      { recherches: ["ISOLA PLUS Bayeux site officiel"], lieu: "Bayeux", entreprise: "ISOLA PLUS" },
      { chercher: chercherUne(page), lire },
    );
    const d = r.donnee as { contacts: Record<string, unknown>[]; adresses_d_annuaire_ecartees?: number; suite: string };
    const adresses = d.contacts.flatMap((c) => (Array.isArray(c.adresses_email) ? (c.adresses_email as { adresse: string }[]) : []).map((a) => a.adresse));
    assert.deepEqual(adresses, []);
    assert.equal(d.adresses_d_annuaire_ecartees, 1);
    assert.match(d.suite, /sans l'adresse des annuaires qui publient sa fiche/);
  });

  test("…mais le site de l'entreprise elle-même, même sous un sigle, garde la sienne", async () => {
    const r = await trouverDesContacts(
      { recherches: ["2NM Proprete Bayeux"], lieu: "Bayeux", entreprise: "2NM Proprete" },
      { chercher: chercherUne("https://www.sigle.example/contact"), lire },
    );
    const d = r.donnee as { contacts: Record<string, unknown>[] };
    const adresses = d.contacts.flatMap((c) => (Array.isArray(c.adresses_email) ? (c.adresses_email as { adresse: string }[]) : []).map((a) => a.adresse));
    assert.deepEqual(adresses, ["contact@sigle.example"]);
  });
});
