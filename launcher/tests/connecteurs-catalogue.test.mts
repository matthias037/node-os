import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  DEJA_RELIES,
  EN_TETES_WEBHOOK,
  EVENEMENTS,
  EXEMPLE_WEBHOOK,
  GENRES_CANAL,
  PAS_ENCORE,
  SOURCES_AGENDA,
  evenementsOuverts,
  evenementsValides,
  SOURCES_PAR_DEFAUT,
} from "@/config/connecteurs";
import { CONNECTEURS } from "@/config/confiance";
import { SERVICES_CONNECTES } from "@/config/legal";
import { TOUTES_RESSOURCES } from "@/config/ressources";
import { REVERSIBILITE, SOCLE } from "@/config/vitrine";
import { quand } from "@/lib/connecteurs/affichage";
import { chargeDuWebhook, decrire, ficheDExemple } from "@/lib/connecteurs/messages";

/**
 * Le registre des connecteurs, et tout ce qui en parle.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Pendant un mois, l'écran a montré sept connecteurs dont aucun ne pouvait
 * fonctionner, la page publique a vendu « notifications Slack, sauvegardes sur
 * Dropbox », et une formation a appris aux clients à « raccorder Google Agenda
 * pour que l'assistant lise vos rendez-vous ». Rien de tout cela n'existait.
 * Aucun test ne pouvait le voir : chaque phrase était écrite à la main, à côté
 * du code, sans que rien ne les tienne ensemble.
 *
 * Ces tests tiennent ensemble ce qui peut l'être : ce que l'écran promet, ce
 * que le code envoie, ce que les pages publiques et légales en disent, et ce
 * que le serveur doit lancer pour que cela tourne.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(RACINE, relatif), "utf8");

/** Tous les fichiers de code de l'application. */
function sources(dossier = path.join(RACINE, "src")): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom);
    if (statSync(chemin).isDirectory()) return sources(chemin);
    return /\.(ts|tsx)$/.test(nom) ? [chemin] : [];
  });
}

const ecrans = new Set(TOUTES_RESSOURCES.map((r) => `${r.base}/${r.slug}`));

describe("le registre tient debout", () => {
  test("chaque événement renvoie vers un écran qui existe", () => {
    for (const e of EVENEMENTS) assert.ok(ecrans.has(e.ecran), `${e.id} → ${e.ecran}`);
  });

  test("⚠️  les sources par défaut sont celles que la DERNIÈRE migration d'agenda (087) écrit dans les deux tables", () => {
    assert.ok(SOURCES_PAR_DEFAUT.includes("rendezvous"), "un agenda neuf montre les rendez-vous enregistrés");
    const migration = readFileSync(new URL("../migrations/087_planning_equipe.up.sql", import.meta.url), "utf8");
    const defauts = [...migration.matchAll(/SET DEFAULT ARRAY\[([^\]]+)\]/g)].map((m) => m[1].split(",").map((v) => v.trim().replace(/'/g, "")));
    assert.equal(defauts.length, 2, "agenda_abonnements et agenda_miroirs");
    for (const d of defauts) assert.deepEqual(d, [...SOURCES_PAR_DEFAUT]);
  });

  test("chaque source d'agenda dépend d'un écran qui existe — c'est lui que le Dirigeant retire", () => {
    for (const s of SOURCES_AGENDA) if (s.ecran) assert.ok(ecrans.has(s.ecran), `${s.cle} → ${s.ecran}`);
    // Sans écran, les rendez-vous enregistrés et « Mon planning » — qui ne vivent d'aucun écran retirable.
    assert.deepEqual(SOURCES_AGENDA.filter((s) => !s.ecran).map((s) => s.cle), ["rendezvous", "planning"]);
  });

  test("⚠️  les événements suivent le forfait : sans la gestion, ni commande, ni facture, ni paiement", () => {
    assert.deepEqual(evenementsOuverts("freemium").map((e) => e.id), ["piste_creee", "affaire_creee", "affaire_gagnee"]);
    assert.equal(evenementsOuverts("starter").length, EVENEMENTS.length);
    // Ce qu'un navigateur envoie n'est pas ce qui est enregistré.
    assert.deepEqual(evenementsValides(["facture_emise", "piste_creee", "inconnu", "piste_creee", 4], "freemium"), ["piste_creee"]);
    assert.deepEqual(evenementsValides("piste_creee", "starter"), []);
  });

  test("chaque service dit où trouver son adresse, et renvoie à une page d'aide en https", () => {
    assert.deepEqual(GENRES_CANAL.map((g) => g.genre), ["slack", "discord", "google_chat", "teams", "whatsapp", "webhook"]);
    for (const g of GENRES_CANAL) {
      assert.ok(g.obtenir.length >= 3, `${g.genre} : les gestes, un par un`);
      // Un service « par invitation » n'a ni adresse à coller ni page d'aide : tout se passe chez nous.
      if (g.parInvitation) continue;
      assert.ok(g.aide.startsWith("https://"), g.genre);
      assert.ok(g.exemple.startsWith("https://"), g.genre);
    }
  });

  test("⚠️  seul WhatsApp se branche par invitation : aucune adresse, et la raison est dite", () => {
    const parInvitation = GENRES_CANAL.filter((g) => g.parInvitation);
    assert.deepEqual(parInvitation.map((g) => g.genre), ["whatsapp"]);
    const [whatsapp] = parInvitation;
    assert.equal(whatsapp.famille, "discussion");
    assert.equal(whatsapp.exemple, "");
    assert.equal(whatsapp.aide, "");
    // Ni Teams ni WhatsApp ne se confirment de la même façon : l'un par l'œil du Dirigeant, l'autre par le téléphone de la personne.
    assert.equal(whatsapp.confirmation, undefined);
    assert.match(whatsapp.reserve ?? "", /C'est la personne qui s'inscrit, depuis son téléphone/);
    assert.match(whatsapp.reserve ?? "", /en répondant STOP/);
    // Les gestes ne demandent jamais de saisir un numéro.
    assert.equal(/numéro|\+33|06 /.test(whatsapp.obtenir.join(" ")), false);
  });

  test("« déjà relié » ne renvoie que vers des écrans qui existent", () => {
    for (const d of DEJA_RELIES) {
      if (!d.href) continue;
      const page = path.join(RACINE, "src", "app", "(shell)", d.href, "page.tsx");
      assert.ok(existsSync(page), `${d.nom} → ${d.href}`);
      assert.ok(d.libelleLien, `${d.nom} : un lien sans libellé`);
    }
  });

  test("⚠️  « pas encore » ne porte ni lien ni bouton : un bouton qui mène à un refus est pire qu'une absence", () => {
    for (const p of PAS_ENCORE) {
      const admises = new Set(["nom", "pourquoi", "enAttendant", "saufSiOuvert"]);
      assert.deepEqual(Object.keys(p).filter((cle) => !admises.has(cle)), [], p.nom);
      assert.equal(/https?:\/\/|href/.test(JSON.stringify(p)), false, p.nom);
    }
  });

  test("⚠️  seul Teams demande « le message est-il arrivé ? » — et la base admet exactement les genres du registre", () => {
    assert.deepEqual(GENRES_CANAL.filter((g) => g.confirmation).map((g) => g.genre), ["teams"]);
    // La contrainte de la DERNIÈRE migration qui la pose est la liste du registre, ni plus ni moins.
    // ⚠️  La 069 (WhatsApp) a remplacé celle de la 060 : c'est elle qu'il faut lire.
    const sql = lire("migrations/069_whatsapp.up.sql");
    const admis = /CHECK \(genre IN \(([^)]+)\)\)/.exec(sql)?.[1].split(",").map((v) => v.trim().replace(/'/g, ""));
    assert.deepEqual([...(admis ?? [])].sort(), GENRES_CANAL.map((g) => g.genre).sort());
    // Aucune migration plus récente ne la redéfinit dans le dos de ce test.
    const plusRecentes = readdirSync(path.join(RACINE, "migrations")).filter((f) => f.endsWith(".up.sql") && f > "069_whatsapp.up.sql");
    for (const f of plusRecentes) assert.equal(lire(`migrations/${f}`).includes("connecteurs_canaux_genre_check"), false, f);
    // Le retour arrière ne laisse pas un canal que l'ancienne contrainte refuserait.
    for (const [fichier, genre] of [["060_connecteurs_teams", "teams"], ["069_whatsapp", "whatsapp"]] as const) {
      const retour = lire(`migrations/${fichier}.down.sql`);
      assert.ok(retour.indexOf(`DELETE FROM connecteurs_canaux WHERE genre = '${genre}'`) < retour.indexOf("ADD CONSTRAINT"), fichier);
    }
  });

  test("ce qui dépend d'un compte à relier sous « pas encore » disparaît là où la liaison est ouverte", async () => {
    const conditionnelles = PAS_ENCORE.filter((p) => p.saufSiOuvert);
    assert.deepEqual(
      conditionnelles.map((p) => [p.saufSiOuvert, p.nom]),
      [
        ["microsoft", "Votre agenda Outlook, tenu à jour par votre compte Microsoft 365"],
        ["google", "Votre Google Agenda, tenu à jour par votre compte Google"],
        ["courrier-microsoft", "Vos e-mails envoyés depuis votre boîte Microsoft 365"],
        ["contacts-microsoft", "Vos contacts Outlook, ajoutés à vos pistes"],
        ["contacts-google", "Vos contacts Google, ajoutés à vos pistes"],
        ["documents-microsoft", "Vos devis et vos factures, rangés dans votre OneDrive"],
        ["documents-google", "Vos devis et vos factures, rangés dans votre Google Drive"],
        ["reception-microsoft", "Lire votre messagerie Outlook dans NØDE OS"],
        ["rendezvous-microsoft", "Vos rendez-vous Outlook, affichés dans NØDE OS"],
        ["rendezvous-google", "Vos rendez-vous Google Agenda, affichés dans NØDE OS"],
        ["whatsapp", "WhatsApp, pour prévenir votre équipe"],
        ["dossiers-microsoft", "Vos dossiers OneDrive, lus par votre assistant"],
        ["dossiers-google", "Vos dossiers Google Drive, lus par votre assistant"],
      ],
    );
    const { pasEncorePour } = await import("@/config/connecteurs");
    const noms = (ouvertes: Parameters<typeof pasEncorePour>[0]) => pasEncorePour(ouvertes).map((p) => p.nom);
    assert.equal(noms([]).length, PAS_ENCORE.length, "rien d'ouvert : tout reste « pas encore »");
    // ⚠️  WhatsApp ouvert retire « prévenir votre équipe », PAS « écrire à vos clients » : cela, personne ne l'a.
    assert.equal(noms(["whatsapp"]).includes("WhatsApp, pour prévenir votre équipe"), false);
    assert.equal(noms(["whatsapp"]).includes("WhatsApp, pour écrire à vos clients"), true);
    assert.equal(PAS_ENCORE.find((p) => p.nom === "WhatsApp, pour écrire à vos clients")?.saufSiOuvert, undefined);
    assert.equal(noms(["google"]).includes("Votre Google Agenda, tenu à jour par votre compte Google"), false);
    // ⚠️  L'agenda Outlook ouvert ne retire PAS l'envoi d'e-mails : deux fonctions, deux réglages.
    assert.equal(noms(["microsoft"]).includes("Vos e-mails envoyés depuis votre boîte Microsoft 365"), true);
    assert.equal(noms(["courrier-microsoft"]).includes("Vos e-mails envoyés depuis votre boîte Microsoft 365"), false);
    assert.equal(noms(["courrier-microsoft"]).includes("Votre agenda Outlook, tenu à jour par votre compte Microsoft 365"), true);
    assert.equal(noms(["microsoft", "google", "courrier-microsoft"]).length, PAS_ENCORE.length - 3);
    // ⚠️  L'envoi ouvert ne retire PAS la réception : lire une boîte est une autre décision, et un autre réglage.
    assert.equal(noms(["courrier-microsoft"]).includes("Lire votre messagerie Outlook dans NØDE OS"), true);
    assert.equal(noms(["reception-microsoft"]).includes("Lire votre messagerie Outlook dans NØDE OS"), false);
    assert.equal(noms(["reception-microsoft"]).includes("Vos e-mails envoyés depuis votre boîte Microsoft 365"), true);
    // ⚠️  L'agenda Google ouvert ne retire PAS l'import des contacts Google, et un carnet n'ouvre pas l'autre.
    assert.equal(noms(["google"]).includes("Vos contacts Google, ajoutés à vos pistes"), true);
    assert.equal(noms(["contacts-google"]).includes("Vos contacts Google, ajoutés à vos pistes"), false);
    assert.equal(noms(["contacts-google"]).includes("Vos contacts Outlook, ajoutés à vos pistes"), true);
    assert.equal(noms(["contacts-google"]).includes("Votre Google Agenda, tenu à jour par votre compte Google"), true);
    assert.equal(noms(["contacts-microsoft"]).includes("Vos contacts Outlook, ajoutés à vos pistes"), false);
    // ⚠️  Ni l'agenda ni le carnet n'ouvrent le rangement des documents, et un stockage n'ouvre pas l'autre.
    assert.equal(noms(["google", "contacts-google"]).includes("Vos devis et vos factures, rangés dans votre Google Drive"), true);
    assert.equal(noms(["documents-google"]).includes("Vos devis et vos factures, rangés dans votre Google Drive"), false);
    assert.equal(noms(["documents-google"]).includes("Vos devis et vos factures, rangés dans votre OneDrive"), true);
    assert.equal(noms(["documents-microsoft"]).includes("Vos devis et vos factures, rangés dans votre OneDrive"), false);
    // Dropbox est retiré (23/10/2026, Matthias : « enlève Dropbox ») : aucune ligne ne le nomme plus.
    assert.equal(PAS_ENCORE.some((x) => /dropbox/i.test(`${x.nom} ${x.pourquoi}`)), false);
    assert.equal(PAS_ENCORE.some((x) => /n'est pas branché/.test(`${x.nom} ${x.pourquoi}`)), false);
    // ⚠️  Jusqu'au 10/10/2026 : une seule ligne, « La lecture de vos dossiers par l'assistant », qu'aucun
    //     réglage n'ouvrait. Elle s'ouvre désormais par fournisseur (`lib/dossiers`) — et le rangement ne l'ouvre PAS :
    //     déposer des factures chez soi et laisser lire ses dossiers sont deux décisions.
    assert.equal(PAS_ENCORE.some((x) => x.nom === "La lecture de vos dossiers par l'assistant"), false);
    assert.equal(noms(["documents-google", "documents-microsoft", "google"]).includes("Vos dossiers Google Drive, lus par votre assistant"), true);
    assert.equal(noms(["dossiers-google"]).includes("Vos dossiers Google Drive, lus par votre assistant"), false);
    assert.equal(noms(["dossiers-google"]).includes("Vos dossiers OneDrive, lus par votre assistant"), true);
    assert.equal(noms(["dossiers-microsoft"]).includes("Vos dossiers OneDrive, lus par votre assistant"), false);
    assert.equal(noms(["dossiers-microsoft"]).includes("Vos devis et vos factures, rangés dans votre OneDrive"), true);
    // Et plus aucune ligne ne dit que l'assistant ne lit « aucun de vos dossiers, chez personne ».
    assert.equal(PAS_ENCORE.some((x) => /aucun de vos dossiers, chez personne/.test(x.pourquoi)), false);
    // ⚠️  Relier son agenda n'ouvre PAS la lecture de ses rendez-vous — c'est le sens inverse, et une autre décision.
    assert.equal(noms(["google", "microsoft"]).includes("Vos rendez-vous Google Agenda, affichés dans NØDE OS"), true);
    assert.equal(noms(["google", "microsoft"]).includes("Vos rendez-vous Outlook, affichés dans NØDE OS"), true);
    assert.equal(noms(["rendezvous-google"]).includes("Vos rendez-vous Google Agenda, affichés dans NØDE OS"), false);
    assert.equal(noms(["rendezvous-google"]).includes("Vos rendez-vous Outlook, affichés dans NØDE OS"), true);
    assert.equal(noms(["rendezvous-microsoft"]).includes("Vos rendez-vous Outlook, affichés dans NØDE OS"), false);
    // Et la ligne d'avant — « une autorisation bien plus large, que nous ne demandons pas » — n'est plus écrite nulle part.
    assert.equal(PAS_ENCORE.some((x) => /rendez-vous/i.test(x.nom) && /ne demandons pas/.test(x.pourquoi)), false);
    // L'écran applique bien la condition : sans cela il dirait « pas encore » à côté du bouton.
    const ecran = lire("src/components/ia/connecteurs.tsx");
    assert.match(ecran, /pasEncorePour\(\[\s*\.\.\.FOURNISSEURS\.filter\(\(f\) => comptes\[f\]\.ouvert\),\s*\.\.\.\(courrierMicrosoft \? \(\["courrier-microsoft"\] as const\) : \[\]\),\s*\.\.\.\(receptionMicrosoft \? \(\["reception-microsoft"\] as const\) : \[\]\),\s*\.\.\.\(contacts\?\.fournisseurs \?\? \[\]\)\.map\(\(f\) => `contacts-\$\{f\}` as const\),\s*\.\.\.\(rangement\?\.fournisseurs \?\? \[\]\)\.map\(\(f\) => `documents-\$\{f\}` as const\),\s*\.\.\.\(rendezvous\?\.fournisseurs \?\? \[\]\)\.map\(\(f\) => `rendezvous-\$\{f\}` as const\),\s*\.\.\.\(dossiers\?\.fournisseurs \?\? \[\]\)\.map\(\(f\) => `dossiers-\$\{f\}` as const\),\s*\.\.\.\(whatsappOuvert \? \(\["whatsapp"\] as const\) : \[\]\),\s*\]\)/);
    // ⚠️  « whatsappOuvert » est dit à TOUS (un salarié ne doit pas lire « pas encore » sur ce que son Dirigeant a branché) ;
    //     le compte des messages du mois, lui, n'est lu que pour le Dirigeant.
    assert.match(lire("src/app/(shell)/ia/connecteurs/page.tsx"), /whatsappOuvert=\{whatsappOuvertA\(session\.tenantId\)\}/);
    assert.match(lire("src/app/(shell)/ia/connecteurs/page.tsx"), /session\.isManager \? etatWhatsApp\(session\.tenantId\) : Promise\.resolve\(null\),/);
    assert.equal(/\bPAS_ENCORE\b/.test(ecran), false, "l'écran ne lit jamais la liste entière");
    // Et la page lui dit, d'après les réglages du SERVEUR, si l'envoi et la réception sont ouverts à l'espace.
    const page = lire("src/app/(shell)/ia/connecteurs/page.tsx");
    assert.match(page, /const offre = await offreMicrosoft\(session\.tenantId\);/);
    assert.match(page, /courrierMicrosoft=\{offre\.ouvert\}\s+receptionMicrosoft=\{offre\.reception\}/);
    // ⚠️  « reception » vient de SON réglage, jamais de celui de l'envoi.
    assert.match(lire("src/lib/mail/offre-microsoft.ts"), /reception: receptionOuverteA\(tenantId\),/);
    // Et la ligne d'avant — « une autorisation bien plus large que celle d'envoyer, que nous ne demandons pas » — n'est plus écrite nulle part.
    assert.equal(PAS_ENCORE.some((x) => /messagerie Outlook/i.test(x.nom) && /ne demandons pas/.test(x.pourquoi)), false);
  });
});

describe("⚠️  ce que l'écran montre d'un envoi est ce que le code envoie", () => {
  const C = { espace: "Votre entreprise", lienDe: (chemin: string) => `https://votre-espace.node-os.fr${chemin}` };
  const reel = JSON.parse(
    chargeDuWebhook(decrire("affaire_gagnee", ficheDExemple("affaire_gagnee"), C), C, { cle: "k", maintenant: new Date() }).corps,
  ) as Record<string, unknown>;

  test("l'exemple affiché a exactement les clés d'un véritable envoi", () => {
    assert.deepEqual(Object.keys(EXEMPLE_WEBHOOK), Object.keys(reel));
    assert.deepEqual(Object.keys(EXEMPLE_WEBHOOK.document).sort(), Object.keys(reel.document as object).sort());
    assert.equal(EXEMPLE_WEBHOOK.evenement, reel.evenement);
    assert.equal(EXEMPLE_WEBHOOK.libelle, reel.libelle);
  });

  test("les en-têtes nommés à l'écran sont ceux qui partent", () => {
    const charge = chargeDuWebhook(decrire("piste_creee", ficheDExemple("piste_creee"), C), C, { cle: "k", maintenant: new Date() });
    assert.deepEqual(Object.keys(charge.enTetes).sort(), Object.values(EN_TETES_WEBHOOK).sort());
    // Et l'écran nomme les trois : un en-tête envoyé que personne n'explique ne sert à rien.
    // (Depuis la refonte du 07/10/2026, les canaux ont leur fichier.)
    const ecran = lire("src/components/ia/connecteurs-canaux.tsx");
    for (const cle of Object.keys(EN_TETES_WEBHOOK)) assert.ok(ecran.includes(`EN_TETES_WEBHOOK.${cle}`), cle);
    // …et ce passage est bien posé sur le panneau des automatisations.
    assert.match(lire("src/components/ia/connecteurs.tsx"), /<CeQueRecoitVotreOutil exemple=\{EXEMPLE_WEBHOOK\} \/>/);
  });
});

describe("⚠️  l'ancien écran est parti en entier — pas seulement ses cartes", () => {
  const code = sources();

  test("ses routes n'existent plus", () => {
    assert.equal(existsSync(path.join(RACINE, "src", "app", "api", "connectors")), false);
    for (const disparu of ["src/lib/connector-status.ts", "src/config/ia.config.ts", "src/config/connectors-oauth.ts", "src/components/ia/connector-grid.tsx"]) {
      assert.equal(existsSync(path.join(RACINE, disparu)), false, disparu);
    }
  });

  test("et plus rien n'y renvoie : une route supprimée qu'un bouton appelle encore est une panne", () => {
    for (const fichier of code) {
      const texte = readFileSync(fichier, "utf8");
      assert.equal(/\/api\/connectors\//.test(texte), false, path.relative(RACINE, fichier));
      assert.equal(/config\/ia\.config|connector-status|connectors-oauth/.test(texte), false, path.relative(RACINE, fichier));
    }
  });

  test("⚠️  le launcher n'écrit plus dans les intégrations d'origine de Frappe", () => {
    // Ces doctypes sont ceux dont l'écran affichait l'état. Y écrire de nouveau,
    // c'est rouvrir un connecteur qui passe à « Branché » sans rien envoyer.
    const interdits = /"(Google Settings|Google Calendar|Google Contacts|Google Drive|Dropbox Settings|Slack Webhook URL)"/;
    // ⚠️  UNE exception : le NOM du service où NØDE OS range les documents
    //     (« Google Drive ») s'écrit à l'écran, une seule fois, dans un fichier
    //     de textes qui ne peut joindre Frappe par aucun chemin — vérifié
    //     ci-dessous. Ce n'est pas le doctype de l'ancienne intégration.
    const NOM_AFFICHE = "src/config/rangement.ts";
    for (const fichier of code) {
      const relatif = path.relative(RACINE, fichier);
      if (relatif === NOM_AFFICHE) continue;
      assert.equal(interdits.test(readFileSync(fichier, "utf8")), false, relatif);
    }
    const textes = lire(NOM_AFFICHE);
    assert.deepEqual(
      [...textes.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]),
      ["@/lib/comptes-relies/fournisseurs"],
      "ce fichier de textes ne doit rien importer qui puisse joindre Frappe",
    );
    assert.equal(/OnTarget|api\/resource|api\/method|fetch\(/.test(textes), false);
  });
});

describe("ce que les pages publiques et légales en disent", () => {
  const publie = JSON.stringify({ CONNECTEURS, SERVICES_CONNECTES, SOCLE, REVERSIBILITE });

  // Jusqu'au 08/10/2026 : « Dropbox n'est cité que là où il est écrit qu'il
  // n'existe pas ». Il reçoit désormais les devis et les factures, comme les
  // deux autres — écrit, et fermé. La règle est la même pour les trois.
  test("⚠️  Drive et OneDrive ne sont cités que pour ce qui existe — le rangement, la lecture des dossiers — et jamais « en service »", () => {
    for (const c of CONNECTEURS) {
      const dit = `${c.nom} ${c.texte}`;
      // Le rangement est écrit, et fermé : ni « en service », ni « à l'essai ».
      if (/Drive|Dropbox/.test(dit)) assert.ok(c.etat === "bientot" || c.etat === "absent", `${c.nom} : ${c.etat}`);
    }
    const rangement = CONNECTEURS.find((c) => /^Vos devis et vos factures, rangés dans Google Drive ou OneDrive$/.test(c.nom));
    assert.equal(rangement?.etat, "bientot");
    assert.match(rangement?.texte ?? "", /pas encore éprouvé sur un vrai compte : ce n'est donc pas ouvert/);
    // Dropbox est retiré (23/10/2026) : plus aucune ligne ne le nomme.
    assert.equal(CONNECTEURS.some((c) => /Dropbox/.test(`${c.nom} ${c.texte}`)), false);
    // ⚠️  Jusqu'au 10/10/2026 : « absent ». La lecture des dossiers est écrite, et fermée : elle dit ce qu'elle a de large, et que Dropbox n'en est pas.
    const lecture = CONNECTEURS.find((c) => c.nom === "Vos dossiers, lus par votre assistant");
    assert.match(lecture?.texte ?? "", /accordent la lecture de tout le stockage : c'est NØDE OS qui s'en tient aux dossiers cochés/);
    assert.match(lecture?.texte ?? "", /Google doit encore valider l'application pour cette autorisation : ce n'est donc pas ouvert/);
    assert.equal(CONNECTEURS.some((c) => /aucun assistant ne lit vos dossiers/.test(c.texte)), false);
    // ⚠️  « Sauvegardes sur Dropbox » a été vendu un mois sans qu'aucune n'y parte : aucune phrase ne rapproche les deux mots.
    for (const c of CONNECTEURS) for (const phrase of c.texte.split(/(?<=[.:;—])\s/)) assert.ok(!(/sauvegard/i.test(phrase) && /Dropbox/.test(phrase)), phrase);
    // Ce qui n'existe toujours pas ne se lit ni dans le socle vendu, ni dans la réversibilité.
    assert.equal(/Dropbox|Drive/.test(JSON.stringify({ SOCLE, REVERSIBILITE })), false);
    // La page des services branchés par le client dit ce que le rangement transmet, chez les trois, en une seule ligne —
    // et la lecture des dossiers a la sienne, sans Dropbox.
    const cites = SERVICES_CONNECTES.filter((x) => /Drive|Dropbox/.test(`${x.nom} ${x.usage}`));
    assert.deepEqual(cites.map((x) => x.nom), [
      "Votre Google Drive ou votre OneDrive (rangement de vos documents)",
      "Votre Google Drive ou votre OneDrive (lecture de vos dossiers par votre assistant)",
    ]);
    assert.match(cites[1].usage, /une autorisation de lecture qui couvre tout votre stockage/);
    assert.match(cites[1].usage, /un PDF lui est transmis tel quel/);
    assert.equal(/Dropbox/.test(cites[1].usage), false);
    assert.match(cites[0].usage, /coordonnées de vos clients comprises/);
    assert.match(cites[0].usage, /n'y lit rien, n'y modifie rien et n'en supprime rien/);
    assert.match(cites[0].usage, /arrêter le rangement n'en retire aucun/);
    // Ce que Dropbox a de particulier est dit : son compte ne survit pas au rangement.
    assert.match(cites[0].usage, /Chez Dropbox, dont le compte ne sert qu'à cela, retirer le rangement délie le compte : le jeton est détruit et l'accès révoqué\./);
  });

  test("chaque service qu'un canal peut joindre est nommé dans la page des services branchés par le client", () => {
    const legal = JSON.stringify(SERVICES_CONNECTES);
    for (const nom of ["Microsoft Teams", "Slack", "Discord", "Google Chat", "Zapier", "Make", "n8n", "Google Agenda", "Outlook", "Apple", "Microsoft 365"]) {
      assert.ok(legal.includes(nom), `${nom} manque à la page légale`);
    }
  });

  test("ce qui tourne est dit « en service », l'agenda par le compte relié ne l'est pas encore", () => {
    const etat = (motif: RegExp) => CONNECTEURS.find((c) => motif.test(c.nom))?.etat;
    assert.equal(etat(/^Votre agenda$/), "tourne");
    assert.equal(etat(/^Slack, Discord, Google Chat$/), "tourne");
    assert.equal(etat(/^Zapier, Make, n8n$/), "tourne");
    assert.equal(etat(/^Votre Google Agenda, par votre compte Google$/), "bientot");
    // Afficher ses rendez-vous est écrit, et fermé : ni « en service », ni « absent ».
    // (Jusqu'au 07/10/2026 : « Lire vos rendez-vous », « absent » — nous ne le demandions pas.)
    assert.equal(etat(/^Lire vos rendez-vous$/), undefined);
    assert.equal(etat(/^Vos rendez-vous, affichés dans NØDE OS$/), "bientot");
    // L'import des contacts est écrit, et fermé : ni « en service », ni « absent ».
    assert.equal(etat(/^Vos contacts Google ou Outlook, ajoutés à vos pistes$/), "bientot");
    assert.ok(publie.includes("un seul sens"), "la page de confiance dit que l'agenda est à sens unique");
  });

  test("⚠️  ce qui est livré sans avoir été vu tourner est dit « à l'essai », jamais « en service »", () => {
    const etat = (motif: RegExp) => CONNECTEURS.find((c) => motif.test(c.nom))?.etat;
    // Teams : le canal existe, aucun message n'a encore été vu dans un vrai Teams.
    assert.equal(etat(/^Microsoft Teams$/), "essai");
    // L'agenda par le compte relié, chez Microsoft comme chez Google : écrit, mais fermé aux clients par défaut.
    assert.equal(etat(/agenda Outlook, par votre compte Microsoft 365/), "bientot");
    assert.equal(etat(/Google Agenda, par votre compte Google/), "bientot");
    assert.equal(etat(/^Messagerie Microsoft 365/), "bientot");
    for (const c of CONNECTEURS) {
      if (c.etat === "tourne") assert.equal(/Teams|Microsoft 365/.test(c.nom), false, `${c.nom} : annoncé en service`);
    }
    // La page sait afficher les quatre états, et range « à l'essai » avec ce qui est dans le produit.
    const page = lire("src/app/confiance/page.tsx");
    assert.match(page, /essai: \{ libelle: "À l'essai"/);
    assert.match(page, /c\.etat === "tourne" \|\| c\.etat === "essai"/);
  });

  test("la page de vente ne compte pas Teams parmi « ce qui existe » tant qu'il est à l'essai", () => {
    const socle = JSON.stringify(SOCLE);
    assert.equal(/Teams/.test(socle), false, "il n'entre dans le socle que le jour où il a été vu fonctionner");
    assert.match(lire("src/config/vitrine.ts"), /Ce qui est à l'essai : un message dans Microsoft Teams/);
  });
});

describe("ce que le serveur doit lancer pour que cela tourne", () => {
  test("l'ordonnanceur appelle la relève, et la route qu'il appelle existe", () => {
    const ordonnanceur = lire("../ops/scheduler.sh");
    assert.match(ordonnanceur, /\$LAUNCHER_URL\/api\/internal\/connecteurs/);
    assert.match(ordonnanceur, /run_connecteurs \|\| true/);
    assert.ok(existsSync(path.join(RACINE, "src", "app", "api", "internal", "connecteurs", "route.ts")));
  });

  test("⚠️  le compte de service a le rôle qui lui ouvre les tâches — dans les DEUX listes du créateur de sites", () => {
    // Sans lui, l'agenda perd les tâches de projet sans que rien ne le dise :
    // Frappe répond 403 et la source est écartée. Mesuré sur le bac à sable.
    const createur = lire("../ops/site-provisioner/server.py");
    assert.equal((createur.match(/"Projects User",/g) ?? []).length, 2);
  });

  test("la migration crée les cinq tables, cloisonnées, et ne donne à l'exploitation que deux colonnes", () => {
    const sql = lire("migrations/059_connecteurs.up.sql");
    const tables = ["agenda_abonnements", "connecteurs_canaux", "connecteurs_curseurs", "connecteurs_occurrences", "connecteurs_envois"];
    for (const t of tables) {
      assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${t} \\(`), t);
      assert.match(sql, new RegExp(`ALTER TABLE ${t}\\s+FORCE ROW LEVEL SECURITY`), `${t} : cloisonnement forcé`);
      assert.match(sql, new RegExp(`CREATE POLICY tenant_isolation ON ${t}\\b`), t);
    }
    // Le rôle qui lit en travers de toutes les entreprises ne voit NI l'adresse NI la clé d'un canal.
    assert.deepEqual(sql.match(/GRANT [^;]+ TO nodeos_admin;/g), ["GRANT SELECT (tenant_id, actif) ON connecteurs_canaux TO nodeos_admin;"]);
    // ⚠️  Et le retrait qui précède : sans lui, les privilèges par défaut de la
    //     base laissent ce rôle lire la table entière, adresse comprise.
    assert.ok(
      sql.indexOf("REVOKE ALL ON connecteurs_canaux FROM nodeos_admin;") > 0 &&
        sql.indexOf("REVOKE ALL ON connecteurs_canaux FROM nodeos_admin;") < sql.indexOf("GRANT SELECT (tenant_id, actif)"),
    );
    const retour = lire("migrations/059_connecteurs.down.sql");
    for (const t of tables) assert.match(retour, new RegExp(`DROP TABLE IF EXISTS ${t};`), t);
  });
});

describe("les comptes reliés (Microsoft 365, Google) : ce que le serveur doit lancer, et ce qu'il doit taire", () => {
  test("la migration crée les cinq tables ; quatre sont cloisonnées, et l'exploitation ne lit QUE qui relever", () => {
    const sql = lire("migrations/061_comptes_relies.up.sql");
    const cloisonnees = ["comptes_relies", "comptes_relies_approbations", "agenda_miroirs", "agenda_miroir_elements"];
    for (const t of [...cloisonnees, "comptes_relies_etats"]) assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${t} \\(`), t);
    for (const t of cloisonnees) {
      assert.match(sql, new RegExp(`ALTER TABLE ${t}\\s+FORCE ROW LEVEL SECURITY`), `${t} : cloisonnement forcé`);
      assert.match(sql, new RegExp(`CREATE POLICY tenant_isolation ON ${t}\\b`), t);
    }
    // Les consentements en cours n'ont PAS de RLS (le retour arrive sans entreprise courante) :
    // c'est dit dans la migration, et l'application n'a pas le droit de les modifier.
    assert.equal(/ALTER TABLE comptes_relies_etats/.test(sql), false);
    assert.match(sql, /GRANT SELECT, INSERT, DELETE\s+ON comptes_relies_etats\s+TO nodeos_app;/);

    // ⚠️  Le rôle qui lit en travers des entreprises : tout lui est retiré, puis rendu colonne par colonne.
    for (const t of [...cloisonnees, "comptes_relies_etats"]) {
      assert.match(sql, new RegExp(`REVOKE ALL ON ${t}\\s+FROM nodeos_admin;`), `${t} : la lecture par défaut n'est pas retirée`);
    }
    const rendus = sql.match(/GRANT [^;]+ TO nodeos_admin;/g) ?? [];
    assert.deepEqual(rendus, [
      "GRANT SELECT (id, tenant_id, user_id, fournisseur, rompue_le) ON comptes_relies TO nodeos_admin;",
      "GRANT SELECT (compte_id, tenant_id, user_id, actif, derniere_passe_le, echecs_de_suite) ON agenda_miroirs TO nodeos_admin;",
    ]);
    assert.equal(/jeton|compte\b|calendrier|verificateur|identifiant|portees/.test(rendus.join(" ")), false, "ni jeton, ni adresse de compte, ni calendrier");
    assert.ok(sql.lastIndexOf("REVOKE ALL") < sql.indexOf("GRANT SELECT (id, tenant_id, user_id, fournisseur"), "le retrait précède le don");

    const retour = lire("migrations/061_comptes_relies.down.sql");
    for (const t of [...cloisonnees, "comptes_relies_etats"]) assert.match(retour, new RegExp(`DROP TABLE IF EXISTS ${t};`), t);
  });

  test("⚠️  la base n'admet que les fournisseurs que le code sait servir — et chacun a tout ce qu'il lui faut", async () => {
    const { FOURNISSEURS, RACCORDS } = await import("@/lib/comptes-relies/fournisseurs");
    const { TEXTES_DES_COMPTES } = await import("@/config/comptes-agenda");
    const sql = lire("migrations/061_comptes_relies.up.sql");
    const admis = /CHECK \(fournisseur IN \(([^)]+)\)\)/.exec(sql)?.[1].split(",").map((v) => v.trim().replace(/'/g, ""));
    assert.deepEqual([...(admis ?? [])].sort(), [...FOURNISSEURS].sort());
    for (const f of FOURNISSEURS) {
      // L'adresse de retour est celle de la connexion : le fichier existe, et il aiguille.
      const retour = lire(`src/app/api${RACCORDS[f].cheminRetour.replace(/^\/api/, "")}/route.ts`);
      assert.match(retour, new RegExp(`fournisseurDeLEtat\\(stateBrut\\) === "${f}"\\) return retourDeLiaison\\(request, "${f}", stateBrut\\)`), f);
      // Le réglage d'ouverture atteint le conteneur, et il est documenté.
      for (const compose of ["../docker-compose.yml", "../docker-compose.prod.yml"]) {
        assert.ok(lire(compose).includes(`${RACCORDS[f].reglage}: \${${RACCORDS[f].reglage}:-}`), `${compose} : ${RACCORDS[f].reglage}`);
      }
      assert.match(lire("../.env.example"), new RegExp(`^${RACCORDS[f].reglage}=$`, "m"), f);
      assert.ok(lire("../ops/set-vps-keys.sh").includes(`|${RACCORDS[f].reglage}"`), `${f} : le réglage ne se pose pas par le script`);
      assert.ok(TEXTES_DES_COMPTES[f].retours.relie?.ton === "ok", f);
    }
  });

  test("l'ordonnanceur appelle la passe des agendas, et la route qu'il appelle existe", () => {
    const ordonnanceur = lire("../ops/scheduler.sh");
    assert.match(ordonnanceur, /\$LAUNCHER_URL\/api\/internal\/agendas/);
    assert.match(ordonnanceur, /run_agendas \|\| true/);
    assert.ok(existsSync(path.join(RACINE, "src", "app", "api", "internal", "agendas", "route.ts")));
    assert.match(lire("src/app/api/internal/agendas/route.ts"), /enforceInternalToken\(request\)/);
  });

  test("⚠️  le retour partagé avec la connexion aiguille AVANT de lire quoi que ce soit d'autre — chez les deux", () => {
    for (const [fournisseur, echange] of [["microsoft", "echangerCodeMicrosoft("], ["google", "exchangeGoogleCode("]] as const) {
      const retour = lire(`src/app/api/auth/${fournisseur}/callback/route.ts`);
      const aiguillage = retour.indexOf(`return retourDeLiaison(request, "${fournisseur}", stateBrut)`);
      assert.ok(aiguillage > 0, `${fournisseur} : l'aiguillage a disparu — relier son compte tomberait dans la connexion`);
      assert.ok(aiguillage < retour.indexOf("parseState(stateBrut)"), `${fournisseur} : avant de lire l'état de la connexion`);
      assert.ok(aiguillage < retour.lastIndexOf(echange), `${fournisseur} : avant tout échange de code`);
      assert.ok(aiguillage < retour.indexOf("OAUTH_STATE_COOKIE)?.value"), `${fournisseur} : et sans rien partager avec elle`);
    }
    // L'approbation de l'administrateur Microsoft revient au même endroit, et s'aiguille de même.
    assert.match(lire("src/app/api/auth/microsoft/callback/route.ts"), /estUnEtatDApprobation\(stateBrut\)\) return retourDApprobation\(request, stateBrut\)/);
  });

  test("chaque route de la liaison exige une session — sauf le lien d'approbation, qui se garde par sa signature", () => {
    const route = (nom: string) => lire(`src/app/api/comptes-agenda/[fournisseur]/${nom}/route.ts`);
    for (const nom of ["relier", "delier", "agenda"]) {
      const source = route(nom);
      assert.match(source, /const garde = await requireSession\(\);\s+if \(!garde\.ok\) return garde\.response;/, nom);
      // Le fournisseur vient de l'adresse : il est contrôlé avant tout le reste.
      assert.ok(source.indexOf("if (!estUnFournisseur(fournisseur))") < source.indexOf("requireSession()"), nom);
    }
    const approbation = lire("src/app/api/microsoft365/approbation/route.ts");
    assert.equal(/requireSession|requireManager/.test(approbation), false, "le lien est fait pour être transmis à qui n'a pas de compte");
    assert.match(approbation, /lireEtatDApprobation\(etat, new Date\(\)\)/);
  });

  test("chaque issue d'un retour a sa phrase à l'écran, chez chacun des deux", async () => {
    const { TEXTES_DES_COMPTES } = await import("@/config/comptes-agenda");
    const retour = lire("src/lib/comptes-relies/retour.ts");
    const issues = new Set([
      ...[...retour.matchAll(/\bvers\("([a-z_]+)"\)/g)].map((m) => m[1]),
      ...[...retour.matchAll(/ecran\([^,]+, fournisseur, "([a-z_]+)"[,)]/g)].map((m) => m[1]),
      // Les motifs que le fournisseur peut rendre sans code.
      "annule",
      "accord_requis",
      "indisponible",
      "refuse",
    ]);
    assert.ok(issues.has("relie") && issues.has("navigateur") && issues.has("ferme") && issues.has("agenda_refuse"));
    // Deux issues ne se produisent que chez l'un : Google ne refuse pas les comptes personnels,
    // et Microsoft ne laisse pas décocher l'agenda.
    const propres: Record<string, string> = { compte_personnel: "microsoft", agenda_refuse: "google" };
    // Une issue ne se produit que pour le rangement des documents, qui a son propre
    // écran d'arrivée et ses propres phrases (`tests/rangement.test.mts`).
    assert.ok(issues.delete("fichiers_refuses"), "le retour ne sait plus dire que le Drive a été décoché");
    // De même pour l'affichage des rendez-vous (`tests/rendezvous.test.mts`).
    assert.ok(issues.delete("rendezvous_refuses"), "le retour ne sait plus dire que la lecture des rendez-vous a été décochée");
    // Et pour la lecture des dossiers par l'assistant (`tests/dossiers.test.mts`).
    assert.ok(issues.delete("dossiers_refuses"), "le retour ne sait plus dire que la lecture des dossiers a été décochée");
    // Et quatre pour la réception des messages d'une boîte Microsoft 365, qui
    // ramène sur les réglages de la messagerie (plus bas, et `tests/reception-microsoft.test.mts`).
    const deLaReception = ["recoit", "lecture_refusee", "reception_fermee", "reception_a_reprendre"];
    for (const issue of deLaReception) assert.ok(issues.delete(issue), `le retour ne sait plus dire « ${issue} »`);
    // Et deux pour la boîte outlook.com : elles ne ramènent que sur les réglages
    // de la messagerie, avec les phrases d'une boîte outlook.com (plus bas).
    const deLOutlook = ["deja_pro", "compte_professionnel"];
    for (const issue of deLOutlook) assert.ok(issues.delete(issue), `le retour ne sait plus dire « ${issue} »`);
    for (const [fournisseur, textes] of Object.entries(TEXTES_DES_COMPTES)) {
      for (const issue of issues) {
        if (propres[issue] && propres[issue] !== fournisseur) continue;
        assert.ok((textes.retours[issue]?.texte.length ?? 0) > 30, `${fournisseur} : « ${issue} » n'a pas de phrase — la personne reviendrait sur un écran muet`);
      }
    }

    // ── Le même parcours ramène aussi sur les réglages de la messagerie ──────
    // Quand la liaison a été demandée pour la BOÎTE d'envoi (Microsoft 365),
    // l'écran d'arrivée n'est pas le même, et ses phrases non plus.
    const { RETOURS_BOITE_MICROSOFT } = await import("@/config/boite-microsoft");
    const boite = lire("src/lib/mail/boite-microsoft.ts");
    const issuesDeBoite = [...boite.matchAll(/\| \{ issue: "([a-z_]+)"/g)].map((m) => m[1]).filter((i) => i !== "reliee");
    assert.deepEqual(issuesDeBoite.sort(), ["adresse_prise", "sans_boite"], "les issues propres à la mise en place d'une boîte");
    assert.match(retour, /if \(boite\.issue !== "reliee"\) return vers\(boite\.issue\);/, "elles sont renvoyées telles quelles à l'écran");
    assert.match(retour, /if \(usage === "courrier"\) return vers\("relie"\);/);
    for (const issue of [...issues, ...issuesDeBoite]) {
      // L'agenda décoché est une issue de Google : elle ne peut pas arriver ici.
      if (issue === "agenda_refuse") continue;
      assert.ok((RETOURS_BOITE_MICROSOFT[issue]?.texte.length ?? 0) > 30, `messagerie : « ${issue} » n'a pas de phrase`);
    }
    // Les issues de la réception arrivent sur ce même écran, avec leurs propres phrases.
    const { RETOURS_RECEPTION } = await import("@/config/reception-microsoft");
    for (const issue of deLaReception) assert.ok((RETOURS_RECEPTION[issue]?.texte.length ?? 0) > 30, `messagerie : « ${issue} » n'a pas de phrase`);
    assert.deepEqual(Object.keys(RETOURS_RECEPTION).sort(), [...deLaReception].sort(), "aucune phrase que le retour ne sache produire");
    // Celles d'une boîte outlook.com ont les leurs, sur ce même écran.
    const { RETOURS_OUTLOOK } = await import("@/config/boite-microsoft");
    for (const issue of deLOutlook) assert.ok((RETOURS_OUTLOOK[issue]?.texte.length ?? 0) > 30, `messagerie : « ${issue} » n'a pas de phrase`);
    // Et l'écran d'arrivée dépend de l'usage noté avec l'état, jamais d'un paramètre de l'adresse.
    assert.match(retour, /usage === "courrier" \|\| usage === "reception"\s+\? tenantUrl\(site, `\/settings\/messagerie\?/);
    assert.match(retour, /const \{ tenantId, userId, site, verificateur, usage, personnel \} = issue\.liaison;/);
  });

  test("⚠️  aucune réponse au navigateur ne porte un jeton", () => {
    for (const fichier of [
      "src/lib/agenda/etat-comptes.ts",
      "src/app/api/comptes-agenda/[fournisseur]/agenda/route.ts",
      "src/app/api/comptes-agenda/[fournisseur]/delier/route.ts",
    ]) {
      assert.equal(/NextResponse\.json\([^)]*(jeton|rafraichissement)/.test(lire(fichier)), false, fichier);
    }
    // L'état rendu à l'écran est construit champ par champ, jamais par recopie d'une ligne de la base.
    assert.equal(/decryptSecret|jeton_acces|jeton_rafraichissement/.test(lire("src/lib/agenda/etat-comptes.ts")), false);
  });
});

describe("⚠️  le lien d'agenda et le pare-feu du serveur", () => {
  test("la route de l'agenda ne répond JAMAIS 429 : vingt en cinq minutes font bannir l'adresse du client", () => {
    // `ops/fail2ban` bannit sur les 429 — c'est voulu pour une attaque. Mais ce
    // lien est lu par l'application d'agenda d'un client, depuis son bureau :
    // un agenda qui s'emballe ne doit pas couper toute une entreprise du produit.
    const jail = lire("../ops/fail2ban/filter.d/nodeos-abuse.conf");
    assert.match(jail, /"status":429/, "si le pare-feu ne bannit plus sur 429, cette garde peut partir");
    const route = lire("src/app/api/agenda/[jeton]/agenda.ics/route.ts");
    assert.equal(/status:\s*429/.test(route), false);
    assert.equal(/tooManyRequests/.test(route), false);
    assert.match(route, /status: 503, headers: \{ "Retry-After": String\(frein\.retryAfter\) \}/);
  });

  test("ni 401 sur une adresse de connexion : la seule autre réponse que le pare-feu compte", () => {
    const route = lire("src/app/api/agenda/[jeton]/agenda.ics/route.ts");
    assert.equal(/status:\s*401/.test(route), false);
  });
});

describe("une date à l'écran", () => {
  test("⚠️  à l'heure de Paris, quel que soit le fuseau de la machine — le serveur et le navigateur écrivent la même", () => {
    assert.equal(quand("2026-10-06T10:02:00.000Z"), "le 06/10/2026 à 12:02");
    assert.equal(quand("2026-12-06T10:02:00.000Z"), "le 06/12/2026 à 11:02", "l'hiver, une heure de moins");
    assert.equal(quand("2026-10-06T22:30:00.000Z"), "le 07/10/2026 à 00:30", "passé minuit à Paris, c'est le lendemain");
  });

  test("ce qui n'est pas une date ne s'affiche pas", () => {
    for (const v of [null, undefined, "", "bientôt"]) assert.equal(quand(v), null);
  });
});
