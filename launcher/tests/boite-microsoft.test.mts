import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CAPACITES, PORTEES_DE_BASE, capaciteAccordee, nomCourt, porteesDApprobation, porteesDemandees, porteesPour } from "@/config/microsoft365";
import { RETOURS_BOITE_MICROSOFT, RETOURS_OUTLOOK, ETATS_DE_LIAISON, ETATS_DE_MA_LIAISON, TEXTES_BOITE_MICROSOFT, TEXTES_OUTLOOK } from "@/config/boite-microsoft";
import { MESSAGERIE_NON_PRISE_EN_CHARGE, MICROSOFT365_A_RELIER, MICROSOFT365_PAS_ENCORE, OUTLOOK_A_RELIER, estMicrosoft } from "@/config/messagerie";
import { RETOURS_RECEPTION } from "@/config/reception-microsoft";
import { RACCORDS } from "@/lib/comptes-relies/fournisseurs";
import { ACCES_REFUSE, SANS_BOITE, fauxGraph } from "./donnees/faux-graph";

const { adresseDeLaBoite } = await import("@/lib/mail/boite-microsoft");
const { chezMicrosoft365 } = await import("@/lib/mail/hebergeur");
const { usageEnEssai, usageOuvert, usagesOuverts } = await import("@/lib/microsoft365/ouvertures");
const { clientGraph } = await import("@/lib/microsoft365/graph");
const { ErreurDeFournisseur } = await import("@/lib/comptes-relies/erreurs");
const { PIECES_MAX_OCTETS } = await import("@/lib/microsoft365/courrier");

/**
 * La boîte Microsoft 365 dans la messagerie : ce qui se demande à Microsoft, à
 * qui la fonction est ouverte, comment une adresse se reconnaît, et ce que les
 * routes doivent garder.
 */

const lire = (chemin: string) => readFileSync(chemin, "utf8");
const courts = (portees: readonly string[]) => portees.map(nomCourt);

describe("⚠️  ce qu'on demande à Microsoft dépend de ce que la personne relie", () => {
  const courrier = CAPACITES.find((c) => c.id === "courrier")!;
  const agenda = CAPACITES.find((c) => c.id === "agenda")!;

  test("relier sa boîte : le droit d'ENVOYER et de lire son propre profil — rien qui lise le courrier", () => {
    const demande = courts(porteesPour("courrier"));
    assert.deepEqual(demande, [...PORTEES_DE_BASE, "user.read", "mail.send"]);
    for (const interdite of ["Mail.Read", "Mail.ReadWrite", "Mail.ReadBasic", "Mail.Send.Shared", "Contacts.Read", "Calendars.ReadWrite", "Files.ReadWrite.All", "User.Read.All"]) {
      assert.equal(demande.includes(interdite.toLowerCase()), false, interdite);
    }
    assert.ok(porteesPour("courrier").includes("https://graph.microsoft.com/Mail.Send"), "écrites comme Microsoft les attend");
  });

  test("relier son agenda ne demande pas d'envoyer ses e-mails — et l'inverse", () => {
    assert.deepEqual(courts(porteesPour("agenda")), [...PORTEES_DE_BASE, "calendars.readwrite"]);
    assert.deepEqual(porteesDemandees(), porteesPour("agenda"), "la demande de l'agenda est restée ce qu'elle était");
    assert.equal(courts(porteesPour("courrier")).includes("calendars.readwrite"), false);
  });

  test("⚠️  ce qui était déjà accordé est redemandé avec : relier sa boîte ne fait pas perdre son agenda", () => {
    const deja = ["openid", "offline_access", "https://graph.microsoft.com/Calendars.ReadWrite"];
    assert.deepEqual(courts(porteesPour("courrier", deja)), [...PORTEES_DE_BASE, "calendars.readwrite", "user.read", "mail.send"]);
    const dejaLesDeux = [...deja, "User.Read", "Mail.Send"];
    assert.deepEqual(courts(porteesPour("agenda", dejaLesDeux)), [...PORTEES_DE_BASE, "calendars.readwrite", "user.read", "mail.send"]);
    // Une autorisation inconnue de nous, restée d'ailleurs, n'est pas redemandée.
    assert.equal(courts(porteesPour("agenda", [...deja, "Files.ReadWrite.All"])).includes("files.readwrite.all"), false);
    // « Lire » le courrier ne compte pas comme le droit d'envoyer.
    assert.equal(courts(porteesPour("agenda", ["Mail.Read", "User.Read"])).includes("mail.send"), false);
  });

  test("une fonction en suspens n'est jamais demandée, même pour son propre usage", () => {
    const enSuspens = CAPACITES.map((c) => (c.id === "courrier" ? { ...c, enService: false } : c));
    assert.deepEqual(courts(porteesPour("courrier", [], enSuspens)), [...PORTEES_DE_BASE]);
    assert.deepEqual(courts(porteesDApprobation(["agenda", "courrier"], enSuspens)), [...PORTEES_DE_BASE, "calendars.readwrite"]);
  });

  test("l'administrateur approuve les fonctions OUVERTES à l'entreprise — ni plus, ni moins", () => {
    assert.deepEqual(courts(porteesDApprobation(["courrier"])), [...PORTEES_DE_BASE, "user.read", "mail.send"]);
    assert.deepEqual(courts(porteesDApprobation(["agenda"])), [...PORTEES_DE_BASE, "calendars.readwrite"]);
    assert.deepEqual(courts(porteesDApprobation(["agenda", "courrier"])), [...PORTEES_DE_BASE, "calendars.readwrite", "user.read", "mail.send"]);
    assert.deepEqual(courts(porteesDApprobation([])), [...PORTEES_DE_BASE]);
  });

  test("ce qui est accordé se vérifie fonction par fonction", () => {
    assert.equal(capaciteAccordee(["User.Read", "https://graph.microsoft.com/Mail.Send"], courrier), true);
    assert.equal(capaciteAccordee(["User.Read", "Mail.Read"], courrier), false, "lire n'est pas envoyer");
    assert.equal(capaciteAccordee(["Mail.Send"], courrier), false, "sans le profil, l'adresse de la boîte ne se lit pas");
    assert.equal(capaciteAccordee(["Calendars.ReadWrite"], courrier), false);
    assert.equal(capaciteAccordee(["User.Read", "Mail.Send"], agenda), false);
  });
});

describe("⚠️  fermé par défaut, fonction par fonction", () => {
  const A = "0b003245-3a55-4d0c-9a51-2a8f5f1c7d10";
  const B = "1c114356-4b66-4e1d-8b62-3b906a2d8e21";
  const avant = { agenda: process.env.MICROSOFT365_ESPACES, courrier: process.env.MICROSOFT365_COURRIER_ESPACES };
  afterEach(() => {
    process.env.MICROSOFT365_ESPACES = avant.agenda ?? "";
    process.env.MICROSOFT365_COURRIER_ESPACES = avant.courrier ?? "";
  });

  test("rien de réglé : personne n'envoie par Microsoft 365", () => {
    process.env.MICROSOFT365_ESPACES = "";
    process.env.MICROSOFT365_COURRIER_ESPACES = "";
    assert.equal(usageOuvert("courrier", A), false);
    assert.deepEqual(usagesOuverts(A), []);
    delete process.env.MICROSOFT365_COURRIER_ESPACES;
    assert.equal(usageOuvert("courrier", A), false, "un réglage absent n'ouvre rien");
  });

  test("⚠️  l'agenda ouvert n'ouvre PAS l'envoi d'e-mails, et l'inverse : un réglage chacun", () => {
    process.env.MICROSOFT365_ESPACES = "*";
    process.env.MICROSOFT365_COURRIER_ESPACES = "";
    assert.deepEqual([usageOuvert("agenda", A), usageOuvert("courrier", A)], [true, false]);
    assert.deepEqual(usagesOuverts(A), ["agenda"]);

    process.env.MICROSOFT365_ESPACES = "";
    process.env.MICROSOFT365_COURRIER_ESPACES = A;
    assert.deepEqual([usageOuvert("agenda", A), usageOuvert("courrier", A)], [false, true]);
    assert.deepEqual(usagesOuverts(A), ["courrier"]);
    assert.equal(usageOuvert("courrier", B), false, "nommer une entreprise n'ouvre pas à sa voisine");
  });

  test("l'essai n'est proposé qu'aux espaces NOMMÉS — jamais à ceux que l'étoile a ouverts", () => {
    process.env.MICROSOFT365_COURRIER_ESPACES = `${A.toUpperCase()} , ${B}`;
    assert.deepEqual([usageOuvert("courrier", A), usageEnEssai("courrier", A)], [true, true]);
    process.env.MICROSOFT365_COURRIER_ESPACES = "*";
    assert.deepEqual([usageOuvert("courrier", A), usageEnEssai("courrier", A)], [true, false]);
    process.env.MICROSOFT365_COURRIER_ESPACES = "ferme";
    assert.deepEqual([usageOuvert("courrier", A), usageEnEssai("courrier", A)], [false, false]);
  });

  test("le réglage de l'agenda est bien celui que tout le reste du code lit", () => {
    assert.equal(CAPACITES.find((c) => c.id === "agenda")!.reglage, RACCORDS.microsoft.reglage);
    assert.equal(CAPACITES.find((c) => c.id === "courrier")!.reglage, "MICROSOFT365_COURRIER_ESPACES");
  });

  test("⚠️  les deux réglages atteignent le conteneur : posés dans le `.env` sans y être listés, ils ne vaudraient rien", () => {
    for (const fichier of ["../docker-compose.yml", "../docker-compose.prod.yml"]) {
      const compose = lire(fichier);
      assert.match(compose, /MICROSOFT365_COURRIER_ESPACES: \$\{MICROSOFT365_COURRIER_ESPACES:-\}/, fichier);
      assert.match(compose, /MICROSOFT365_ESPACES: \$\{MICROSOFT365_ESPACES:-\}/, fichier);
    }
    assert.match(lire("../.env.example"), /^MICROSOFT365_COURRIER_ESPACES=$/m, "vide dans le modèle : fermé tant que personne ne l'ouvre");
  });
});

describe("l'adresse de la boîte vient de Microsoft, pas de la personne", () => {
  test("c'est l'adresse de la BOÎTE qui est rendue, pas l'identifiant de connexion", async () => {
    const f = fauxGraph({ boite: "Paul.Durand@Atelier-Essai.fr", identifiant: "pdurand@atelier-essai.onmicrosoft.com" });
    assert.equal(await adresseDeLaBoite(clientGraph("jeton-valide", f.transport)), "paul.durand@atelier-essai.fr");
    assert.deepEqual(f.journal, ["GET /me"]);
  });

  test("un compte sans boîte Exchange Online n'a pas d'adresse : `null`, pas une erreur", async () => {
    assert.equal(await adresseDeLaBoite(clientGraph("jeton-valide", fauxGraph({ boite: null }).transport)), null);
    const f = fauxGraph();
    f.forcer(SANS_BOITE);
    assert.equal(await adresseDeLaBoite(clientGraph("jeton-valide", f.transport)), null);
  });

  test("⚠️  une adresse que Microsoft rendrait mal formée n'est pas adoptée", async () => {
    for (const mail of ["pas une adresse", "a@b.fr, c@d.fr", "", 42]) {
      const graph = clientGraph("j", async () => ({ statut: 200, corps: { mail }, attendreS: null }));
      assert.equal(await adresseDeLaBoite(graph), null, String(mail));
    }
  });

  test("un refus de Microsoft n'est pas pris pour « pas de boîte »", async () => {
    const f = fauxGraph();
    f.forcer(ACCES_REFUSE);
    await assert.rejects(adresseDeLaBoite(clientGraph("jeton-valide", f.transport)), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "droit");
  });
});

describe("⚠️  l'adresse d'une boîte outlook.com", () => {
  const graphe = (o: Parameters<typeof fauxGraph>[0]) => clientGraph("jeton-valide", fauxGraph(o).transport);

  test("Graph ne rend pas `mail` pour un compte personnel : l'adresse est son identifiant de connexion", async () => {
    const g = graphe({ boite: "Atelier.Durand@Hotmail.fr", personnel: true });
    assert.equal(await adresseDeLaBoite(g, true), "atelier.durand@hotmail.fr");
  });

  test("⚠️  ce repli ne vaut QUE pour un compte personnel : chez Microsoft 365, `mail` vide veut dire « pas de boîte »", async () => {
    const g = graphe({ boite: "paul@atelier-essai.fr", personnel: true, identifiant: "pdurand@atelier-essai.onmicrosoft.com" });
    assert.equal(await adresseDeLaBoite(g), null);
    assert.equal(await adresseDeLaBoite(g, false), null);
  });

  test("un identifiant de connexion qui n'est pas une adresse (un numéro de téléphone) n'est pas adopté", async () => {
    for (const userPrincipalName of ["+33612345678", "atelier durand", "", null]) {
      const g = clientGraph("j", async () => ({ statut: 200, corps: { mail: null, userPrincipalName }, attendreS: null }));
      assert.equal(await adresseDeLaBoite(g, true), null, String(userPrincipalName));
    }
  });

  test("quand Graph rend quand même `mail`, c'est lui qui compte", async () => {
    const g = clientGraph("j", async () => ({ statut: 200, corps: { mail: "Vraie@Outlook.fr", userPrincipalName: "autre@gmail.com" }, attendreS: null }));
    assert.equal(await adresseDeLaBoite(g, true), "vraie@outlook.fr");
  });
});

describe("⚠️  ce que l'écran dit d'une boîte outlook.com", () => {
  /** Les issues qu'une liaison outlook.com peut rendre (`lib/comptes-relies/retour.ts`, branche de la messagerie). */
  const ISSUES = [
    "relie", "recoit", "annule", "accord_requis", "indisponible", "refuse", "ferme", "navigateur", "sans_boite",
    "adresse_prise", "compte_professionnel", "deja_pro", "lecture_refusee", "reception_fermee", "reception_a_reprendre",
  ];

  test("chaque issue a sa phrase, et l'adresse de retour la laisse passer", () => {
    for (const issue of ISSUES) {
      assert.ok(RETOURS_OUTLOOK[issue] ?? RETOURS_RECEPTION[issue], issue);
      assert.match(issue, /^[a-z_]{1,24}$/, `${issue} : la page n'affiche que ce que sa garde laisse passer`);
    }
    const page = lire("src/app/(shell)/settings/messagerie/page.tsx");
    assert.match(page, /const retourOutlook = retourMicrosoft !== null && compte === "personnel";/);
  });

  test("⚠️  aucune ne parle d'administrateur ni d'Exchange Online : un compte personnel n'a ni l'un ni l'autre", () => {
    for (const [issue, r] of Object.entries(RETOURS_OUTLOOK)) {
      assert.equal(/administrateur|Exchange/i.test(r.texte), false, issue);
      // Et aucune ne dit qu'un compte personnel « ne se relie pas » — par cette porte, c'est lui qu'on attend.
      assert.equal(/seuls les comptes professionnels/i.test(r.texte), false, issue);
    }
    assert.equal("compte_personnel" in RETOURS_OUTLOOK, false);
  });

  test("le formulaire et la route disent où se relie une adresse outlook.com — avec le libellé du bouton tel qu'il est", () => {
    const bouton = "Relier ma boîte Outlook.com";
    assert.ok(OUTLOOK_A_RELIER.includes(`« ${bouton} »`));
    assert.ok(lire("src/components/settings/boite-microsoft.tsx").includes(`"${bouton}"`));
    const route = lire("src/app/api/settings/messagerie/route.ts");
    assert.match(route, /error: offre\.ouvert && offre\.outlook \? OUTLOOK_A_RELIER : MESSAGERIE_NON_PRISE_EN_CHARGE/);
    assert.match(lire("src/components/settings/messagerie.tsx"), /\{outlookSeRelie \? OUTLOOK_A_RELIER : MESSAGERIE_NON_PRISE_EN_CHARGE\}/);
    assert.ok(TEXTES_OUTLOOK.quelsComptes.includes("hotmail"));
  });

  test("⚠️  un bouton par sorte de compte, et seulement celui qui va au compte déjà relié", () => {
    const bloc = lire("src/components/settings/boite-microsoft.tsx");
    assert.match(bloc, /const boutonPro = monCompte !== "personnel";/);
    assert.match(bloc, /const boutonOutlook = outlook && monCompte !== "professionnel";/);
    assert.match(bloc, /href: `\$\{RELIER\}\?compte=professionnel\$\{pourRecevoir\}`/);
    assert.match(bloc, /href: `\$\{RELIER\}\?compte=personnel\$\{pourRecevoir\}`/);
    // L'administrateur n'existe que derrière un compte Microsoft 365.
    assert.match(bloc, /const lienDAdministrateur = monCompte === "personnel" \? null : offre\.lienDApprobation;/);
    assert.match(bloc, /\{!boutonPro \? null : approuve \? \(/);
  });
});

describe("⚠️  une boîte outlook.com ne prend jamais la place d'un compte Microsoft 365", () => {
  const relier = lire("src/app/api/settings/messagerie/microsoft/relier/route.ts");
  const retour = lire("src/lib/comptes-relies/retour.ts");

  test("au départ : la sorte de compte est demandée, ou celle du compte déjà relié ; et un compte pro relié la refuse avant tout", () => {
    assert.match(relier, /const personnel = demande === "personnel" \|\| \(demande !== "professionnel" && deja\?\.personnel === true\);/);
    assert.match(relier, /JETONS\.microsoft\.identifiants\(personnel \? \{ annuaire: TENANT_COMPTES_PERSONNELS \} : undefined\)/);
    const refus = relier.indexOf("if (personnel && deja && !deja.personnel) {");
    assert.ok(refus > 0 && refus < relier.indexOf("ouvrirLiaison("), "rien n'est ouvert chez Microsoft");
    assert.match(relier, /microsoft=deja_pro&compte=personnel#boite-microsoft/);
  });

  test("au retour : relu avant d'enregistrer quoi que ce soit, et le code s'échange avec l'application de sa porte", () => {
    const relu = retour.indexOf('if (deja && !deja.personnel) return vers("deja_pro");');
    assert.ok(relu > 0 && relu < retour.indexOf("await enregistrerCompte("), "avant l'enregistrement");
    assert.match(retour, /if \(personnel && usage !== "courrier" && usage !== "reception"\) return vers\("refuse"\);/);
    assert.match(retour, /JETONS\[fournisseur\]\.identifiants\(personnel \? \{ annuaire: TENANT_COMPTES_PERSONNELS \} : undefined\)/);
    assert.match(retour, /if \(q\.get\("error"\)\) return vers\(liaison\.motif\(q, personnel\)\);/);
    assert.match(retour, /relierBoiteMicrosoft\(\{ tenantId, userId, graph: clientGraph\(jetons\.acces\), personnel \}\)/);
  });

  test("⚠️  la garde des jetons renouvelle chaque compte avec l'application qui l'a relié", () => {
    assert.match(lire("src/lib/comptes-relies/depot.ts"), /const identifiants = await raccord\.identifiants\(\{ annuaire: l\.annuaire \}\);/);
  });

  test("la preuve du domaine liste les deux applications, sans doublon", () => {
    const route = lire("src/app/api/microsoft-identity-association/route.ts");
    assert.match(route, /const applications = \[\.\.\.new Set\(\[creds\.clientId, \.\.\.\(outlook \? \[outlook\.clientId\] : \[\]\)\]\)\];/);
  });
});

describe("reconnaître une adresse d'entreprise hébergée chez Microsoft 365", () => {
  const mx = (...hotes: string[]) => async () => hotes.map((exchange) => ({ exchange }));

  test("au MX du domaine — c'est le seul signe quand l'adresse est celle de l'entreprise", async () => {
    assert.equal(await chezMicrosoft365("contact@menuiserie-durand.fr", [], mx("menuiserie-durand-fr.mail.protection.outlook.com")), true);
    assert.equal(await chezMicrosoft365("contact@menuiserie-durand.fr", [], mx("Menuiserie-Durand-fr.Mail.Protection.Outlook.com.")), true, "ni la casse, ni le point final");
    assert.equal(await chezMicrosoft365("contact@menuiserie-durand.fr", [], mx("menuiserie-durand-fr.r-v1.mx.microsoft")), true);
    assert.equal(await chezMicrosoft365("contact@menuiserie-durand.fr", [], mx("mx1.mail.ovh.net", "mx2.mail.ovh.net")), false);
    assert.equal(await chezMicrosoft365("contact@menuiserie-durand.fr", [], mx("aspmx.l.google.com")), false);
  });

  test("⚠️  un sosie n'est pas Microsoft", async () => {
    assert.equal(await chezMicrosoft365("a@exemple.fr", [], mx("mail.protection.outlook.com.exemple.fr")), false);
    assert.equal(await chezMicrosoft365("a@exemple.fr", [], mx("faux-mail.protection.outlook.com.evil.example")), false);
    assert.equal(await chezMicrosoft365("a@exemple.fr", ["office365.com.exemple.fr"], mx()), false);
  });

  test("aux serveurs saisis — sans même interroger le DNS", async () => {
    let interroge = false;
    const jamais = async () => {
      interroge = true;
      return [];
    };
    assert.equal(await chezMicrosoft365("contact@exemple.fr", ["outlook.office365.com", "smtp.office365.com"], jamais), true);
    assert.equal(await chezMicrosoft365("contact@exemple.fr", [" SMTP.Office365.com "], jamais), true);
    assert.equal(interroge, false);
    assert.equal(await chezMicrosoft365("contact@exemple.fr", ["ssl0.ovh.net"], jamais), false);
  });

  test("⚠️  sans réponse du DNS, on ne sait pas — donc on ne bloque pas", async () => {
    const muet = async () => {
      throw new Error("ENOTFOUND");
    };
    assert.equal(await chezMicrosoft365("contact@exemple.fr", [], muet), false);
    assert.equal(await chezMicrosoft365("pas-une-adresse", [], muet), false);
    assert.equal(await chezMicrosoft365("a@domaine_interdit!.fr", [], mx("x.mail.protection.outlook.com")), false, "un domaine mal formé n'est pas résolu");
  });

  test("les boîtes personnelles de Microsoft restent reconnues à leur domaine, avec leur propre phrase", () => {
    assert.equal(estMicrosoft("jean@outlook.fr"), true);
    assert.equal(estMicrosoft("contact@menuiserie-durand.fr"), false, "d'où la question posée au MX");
    assert.match(MESSAGERIE_NON_PRISE_EN_CHARGE, /boîtes personnelles/);
  });

  test("les deux phrases disent la même vérité — Microsoft refuse le mot de passe — et une suite différente", () => {
    for (const phrase of [MICROSOFT365_A_RELIER, MICROSOFT365_PAS_ENCORE]) assert.match(phrase, /n'accepte plus de mot de passe/);
    assert.match(MICROSOFT365_A_RELIER, /Relier ma boîte Microsoft 365/);
    assert.match(MICROSOFT365_A_RELIER, /lecture de vos messages reste dans Outlook/);
    assert.match(MICROSOFT365_PAS_ENCORE, /pas encore ouverte/);
    assert.equal(/en cours d'essai/.test(MICROSOFT365_PAS_ENCORE), false, "rien n'a encore tourné sur une vraie boîte : la phrase ne le prétend pas");
  });
});

describe("ce que l'écran dit d'une boîte Microsoft 365", () => {
  test("AVANT de relier : NØDE OS envoie, il ne lit pas — et les réponses arrivent dans Outlook", () => {
    assert.match(TEXTES_BOITE_MICROSOFT.acces, /Il ne lit pas votre boîte/);
    assert.match(TEXTES_BOITE_MICROSOFT.acces, /réponses de vos clients arrivent dans Outlook, pas ici/);
  });

  test("les limites annoncées sont celles du code", () => {
    const mo = (PIECES_MAX_OCTETS / 1_000_000).toFixed(1).replace(".", ",");
    assert.ok(TEXTES_BOITE_MICROSOFT.limites.includes(`${mo} Mo`), "la taille des pièces jointes");
    assert.match(TEXTES_BOITE_MICROSOFT.limites, /pas d'envoi programmé/);
    assert.match(lire("src/lib/mail/envoi.ts"), /L'envoi programmé n'existe pas encore pour une boîte Microsoft 365/);
  });

  test("l'essai ne promet pas « arrivé » : Microsoft dit seulement s'il a pris le message", () => {
    assert.match(TEXTES_BOITE_MICROSOFT.essai, /c'est en le voyant arriver dans Outlook/);
    const route = lire("src/app/api/settings/messagerie/microsoft/essai/route.ts");
    assert.match(route, /Microsoft a pris le message en charge\./);
    assert.equal(/bien arrivé|est arrivé\b|a été reçu/.test(route.replace(/\/\*[\s\S]*?\*\//g, "")), false);
  });

  test("chaque état d'une liaison qui ne vaut plus dit QUI doit agir", () => {
    for (const phrase of Object.values(ETATS_DE_LIAISON)) assert.match(phrase, /son titulaire doit la relier de nouveau/i);
    // À la personne dont c'est la boîte, on dit « vous » — et chaque état a sa phrase des deux côtés.
    assert.deepEqual(Object.keys(ETATS_DE_MA_LIAISON).sort(), Object.keys(ETATS_DE_LIAISON).sort());
    for (const phrase of Object.values(ETATS_DE_MA_LIAISON)) {
      assert.match(phrase, /Reliez/);
      assert.equal(/titulaire/.test(phrase), false);
    }
    assert.ok(RETOURS_BOITE_MICROSOFT.relie.ton === "ok" && RETOURS_BOITE_MICROSOFT.sans_boite.ton === "erreur");
  });
});

describe("⚠️  ce que les routes de la boîte gardent", () => {
  const relier = lire("src/app/api/settings/messagerie/microsoft/relier/route.ts");
  const essai = lire("src/app/api/settings/messagerie/microsoft/essai/route.ts");

  test("aucune ne répond sans session, et aucune ne prend de « pour qui »", () => {
    for (const [nom, source] of [["relier", relier], ["essai", essai]] as const) {
      assert.match(source, /const garde = await requireSession\(\);\s+if \(!garde\.ok\) return garde\.response;/, nom);
    }
    const sansCommentaires = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.equal(/searchParams|request\.json\(\)|params\b/.test(sansCommentaires(essai)), false, "essai : rien ne se lit de la requête — chacun n'agit que sur la sienne");
    // « relier » lit DEUX mots de la requête, et eux seuls : « pour = reception »,
    // qui choisit ce qui est DEMANDÉ à Microsoft, et « compte = personnel »,
    // par quelle porte. Ni identifiant, ni adresse, ni « pour qui » : la
    // personne et son espace viennent de la session.
    const lu = sansCommentaires(relier);
    assert.equal(lu.match(/searchParams/g)?.length, 2, "relier : deux paramètres lus");
    assert.match(lu, /const usage = request\.nextUrl\.searchParams\.get\("pour"\) === "reception" \? "reception" : "courrier";/);
    assert.match(lu, /const demande = request\.nextUrl\.searchParams\.get\("compte"\);/);
    assert.equal(/request\.json\(\)|\bparams\b/.test(lu), false);
    assert.match(lu, /tenantId: session\.tenantId,\s+userId: session\.userId,/);
  });

  test("relier : fermé tant que le réglage ne l'ouvre pas, et l'usage est noté avec l'état", () => {
    assert.match(relier, /if \(!identifiants \|\| !usageOuvert\("courrier", session\.tenantId\)\) \{/);
    // La réception a SON réglage : l'envoi ouvert ne suffit pas à la demander.
    assert.match(relier, /if \(usage === "reception" && !receptionOuverteA\(session\.tenantId\)\) \{/);
    assert.match(relier, /personnel \? \{ \.\.\.commun, fournisseur: "microsoft", usage, personnel: true \} : \{ \.\.\.commun, fournisseur: "microsoft", usage \}/);
    // Ce qui avait été accordé est redemandé — au même compte, jamais à un autre.
    assert.match(relier, /dejaAccordees: deja && deja\.personnel === personnel \? deja\.portees : \[\]/);
    assert.ok(relier.indexOf("usageOuvert(") < relier.indexOf("ouvrirLiaison("), "la garde précède l'ouverture de la liaison");
    assert.ok(relier.indexOf("receptionOuverteA(session") < relier.indexOf("ouvrirLiaison("), "celle de la réception aussi");
  });

  test("⚠️  l'essai n'écrit qu'à l'adresse de la boîte : jamais un destinataire reçu de l'écran", () => {
    assert.match(essai, /destinataires: boite\.adresse,/);
    assert.match(essai, /if \(!offre\.ouvert \|\| !offre\.enEssai\) \{/);
    assert.match(essai, /await expedier\(tenantId, boite, \{/, "le VRAI chemin d'envoi, pas un raccourci");
  });

  test("⚠️  au retour, l'ouverture est RELUE et l'autorisation d'envoyer vérifiée avant de créer la boîte", () => {
    const retour = lire("src/lib/comptes-relies/retour.ts");
    assert.match(retour, /if \(usage === "courrier"\) return fournisseur === "microsoft" && usageOuvert\("courrier", tenantId\);/);
    // La même branche sert à qui demande aussi la réception : la boîte d'envoi se met en place de la même façon.
    const debut = retour.indexOf('if (usage === "courrier" || usage === "reception") {');
    assert.ok(debut > 0);
    const branche = retour.slice(debut);
    const verifiee = branche.indexOf('if (!capaciteAccordee(jetons.portees, COURRIER)) return vers("accord_requis");');
    assert.ok(verifiee > 0, "l'autorisation d'envoyer est vérifiée sur ce que Microsoft a RENDU");
    assert.ok(verifiee < branche.indexOf("relierBoiteMicrosoft("), "avant de créer la boîte");
    const fin = branche.indexOf('return vers("recoit");');
    assert.ok(fin > 0);
    assert.equal(/activerMiroir/.test(branche.slice(0, fin)), false, "relier sa boîte ne met pas l'agenda en service");
    // Qui n'a demandé que l'envoi n'obtient que l'envoi : la sortie précède tout ce qui touche à la réception.
    const sortie = branche.indexOf('if (usage === "courrier") return vers("relie");');
    assert.ok(sortie > 0 && sortie < branche.indexOf("mettreEnService("), "« courrier » ne met jamais la réception en service");
  });

  test("⚠️  relier son compte ne donne la main sur aucune boîte existante", () => {
    const boite = lire("src/lib/mail/boite-microsoft.ts");
    assert.match(boite, /if \(existante\.transport !== "microsoft" \|\| existante\.proprietaire !== o\.userId\) return \{ issue: "adresse_prise", adresse \};/);
    assert.match(boite, /if \(chezFrappe\.some\(\(c\) => c\.enable_incoming === 1 \|\| c\.enable_outgoing === 1\)\) return \{ issue: "adresse_prise", adresse \};/);
    // Le point d'ancrage est éteint dans les deux sens : Frappe ne s'en sert ni pour relever, ni pour envoyer.
    assert.match(boite, /enable_incoming: 0,\s+enable_outgoing: 0,/);
  });

  test("les réglages : une boîte Microsoft 365 ne reçoit ni serveur, ni mot de passe, et le formulaire ne touche pas à sa réception", () => {
    const route = lire("src/app/api/settings/messagerie/[id]/route.ts");
    const debut = route.indexOf('if (existante.transport === "microsoft") {');
    const fin = route.indexOf("return NextResponse.json({ ok: true });", debut);
    assert.ok(debut > 0 && fin > debut, "la branche rend avant d'atteindre les réglages IMAP/SMTP");
    assert.ok(fin < route.indexOf("const portee = PORTEES.has"));
    const branche = route.slice(debut, fin);
    // ⚠️  La réception se met en service et s'arrête ailleurs, par son titulaire,
    //     avec l'état de sa relève. Ce formulaire garde ce qui est en place : le
    //     forcer à « non » arrêterait la relève en laissant sa ligne derrière, et
    //     le lire dans la requête laisserait le Dirigeant l'allumer pour un autre.
    assert.match(branche, /entrant: existante\.entrant,/);
    assert.equal(/entrant: (?:true|false|corps)/.test(branche), false);
    assert.match(branche, /portee: "personnelle",/);
    assert.match(branche, /proprietaire: existante\.proprietaire,/, "son titulaire ne se change pas : c'est SON jeton qui envoie");
    assert.equal(/majCompteFrappe/.test(branche), false, "pousser des réglages IMAP/SMTP rallumerait le point d'ancrage");
  });

  test("un point d'ancrage éteint n'est pas présenté comme un compte orphelin « qui continue de relever »", () => {
    const route = lire("src/app/api/settings/messagerie/route.ts");
    assert.match(route, /const enService = \[\.\.\.etats\]\.filter\(\(\[, e\]\) => e\.enable_incoming === 1 \|\| e\.enable_outgoing === 1\)/);
    assert.match(route, /await comptesOrphelins\(tenantId, enService\)/);
  });
});

describe("⚠️  NØDE Growth : une règle qu'on ne peut pas tenir ne passe pas pour tenue", () => {
  test("« arrêter dès qu'on répond » depuis une boîte non relevée : la séquence est mise en pause, avec le motif", () => {
    const moteur = lire("src/lib/growth/moteur.ts");
    const garde = moteur.indexOf("if (s.regles.arretSiReponse && !boite.entrant) {");
    assert.ok(garde > 0);
    assert.ok(garde < moteur.indexOf("const enCours = await inscritsEnCours(tenantId, id);"), "avant le premier envoi de la passe");
    const bloc = moteur.slice(garde, garde + 900);
    assert.match(bloc, /await mettreEnPause\(tenantId, id, motif\);\s+return bilan;/);
    assert.match(bloc, /Arrêter dès qu'on répond/, "le libellé de la case, tel que l'écran l'affiche");
    assert.match(lire("src/components/growth/formulaire-sequence.tsx"), /Arrêter dès qu&apos;on répond/);
  });
});
