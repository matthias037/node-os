import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
process.env.TENANT_DOMAIN = "node-os.fr";
process.env.NODE_OS_PUBLIC_URL = "https://node-os.fr";

import { CAPACITES, PORTEES_DE_BASE, capaciteAccordee, nomCourt, porteesDemandees, porteesGraph } from "@/config/microsoft365";
import type { ElementAgenda } from "@/lib/agenda/ics";
import { CalendrierAbsent, executerMiroir, type DepotMiroir, type LigneMiroir } from "@/lib/agenda/miroir";
import { ACCES_REFUSE, INTROUVABLE, JETON_REFUSE, SANS_BOITE, fauxGraph } from "./donnees/faux-graph";

const { MARQUE, agendaOutlook, evenementOutlook } = await import("@/lib/microsoft365/agenda-outlook");
const { ErreurDeFournisseur, adresseSure, clientGraph, litteral, natureDe } = await import("@/lib/microsoft365/graph");
const {
  CHEMIN_RETOUR,
  RefusDeJeton,
  adresseDApprobation,
  adresseDAutorisation,
  classerRefus,
  echangerCode,
  estUnComptePersonnel,
  identifiantsComptesPersonnels,
  motifDuRetour,
  renouveler,
} = await import("@/lib/microsoft365/oauth");
const { espaceEnEssai, espaceOuvert } = await import("@/lib/comptes-relies/ouverture");
const { estUnEtatPersonnel, fournisseurDeLEtat, poserTemoin, retirerTemoin } = await import("@/lib/comptes-relies/etats");
const { JETONS } = await import("@/lib/comptes-relies/registre");
const { RACCORDS } = await import("@/lib/comptes-relies/fournisseurs");
const { estUnEtatDApprobation, etatDApprobation, lireEtatDApprobation } = await import("@/lib/microsoft365/approbation");
const { sonderLAgenda } = await import("@/lib/agenda/sonde");

/**
 * La liaison Microsoft 365 : ce qu'on demande à Microsoft, ce qu'on comprend de
 * ses réponses, et ce qu'on écrit dans l'agenda Outlook d'une personne.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Deux choses ici ne pardonnent pas. Le JETON d'une personne ouvre son agenda :
 * il ne doit partir que chez Microsoft, quoi que dise une réponse. Et un REFUS
 * mal lu coûte cher dans les deux sens — prendre une panne de dix minutes pour
 * une liaison rompue oblige toute une entreprise à relier de nouveau ; prendre
 * « ce compte n'a pas de boîte » pour « cet événement n'existe plus » fait
 * recréer chaque échéance à chaque passe, pour toujours.
 *
 * ⚠️  Les réponses de Microsoft citées ici sont les VRAIES, relevées sur le
 *     service le 06/10/2026 (sans jeton, avec un jeton inventé, sur le point de
 *     jeton). Ce qui tient au faux Graph (`tests/donnees/faux-graph.ts`) éprouve
 *     notre logique, pas le comportement de Microsoft.
 */

const jour = (uid: string, premierJour: string, o: Partial<ElementAgenda> = {}): ElementAgenda =>
  ({
    uid,
    titre: `Échéance ${uid}`,
    detail: `Ouvrir dans NØDE OS : https://atelier.node-os.fr/x/${uid}`,
    categorie: "Tâche",
    modifie: new Date("2026-10-01T08:00:00Z"),
    jourEntier: true,
    premierJour,
    dernierJour: premierJour,
    ...o,
  }) as ElementAgenda;

describe("ce qu'on demande à Microsoft", () => {
  test("⚠️  rien d'autre que ce dont une fonction EN SERVICE a besoin", () => {
    const enService = CAPACITES.filter((c) => c.enService);
    assert.deepEqual(porteesGraph(), [...new Set(enService.flatMap((c) => c.portees))]);
    // Qui relie son AGENDA ne se voit rien demander de son courrier — pas même
    // le droit d'envoyer, qui appartient à une autre fonction (`porteesPour`).
    for (const interdite of ["Mail.Read", "Mail.ReadWrite", "Mail.Send", "User.Read", "Files.ReadWrite.All", "Sites.Read.All", "User.Read.All"]) {
      assert.equal(porteesDemandees().some((p) => nomCourt(p) === interdite.toLowerCase()), false, interdite);
    }
  });

  test("la demande porte de quoi renouveler la liaison, et les autorisations de Graph par leur adresse", () => {
    assert.deepEqual(porteesDemandees().slice(0, 4), [...PORTEES_DE_BASE]);
    assert.ok(porteesDemandees().includes("offline_access"), "sans lui, la liaison meurt au bout d'une heure");
    assert.ok(porteesDemandees().includes("https://graph.microsoft.com/Calendars.ReadWrite"));
  });

  test("une fonction en suspens n'entre pas dans la demande", () => {
    const avecSuspens = [...CAPACITES, { ...CAPACITES[0], portees: ["Mail.Read"], enService: false }];
    assert.equal(porteesDemandees(avecSuspens).some((p) => p.endsWith("Mail.Read")), false);
  });

  test("ce que Microsoft a accordé se compare sans la casse ni l'adresse de Graph", () => {
    const agenda = CAPACITES.find((c) => c.id === "agenda")!;
    assert.equal(capaciteAccordee(["openid", "https://graph.microsoft.com/Calendars.ReadWrite"], agenda), true);
    assert.equal(capaciteAccordee(["calendars.readwrite", "profile"], agenda), true);
    assert.equal(capaciteAccordee(["Calendars.Read", "openid"], agenda), false, "lire n'est pas écrire");
    assert.equal(capaciteAccordee([], agenda), false);
  });

  test("chaque fonction dit AVANT ce qu'elle fera dans le compte", () => {
    for (const c of CAPACITES) {
      assert.ok(c.acces.length > 60, c.id);
      assert.ok(c.portees.length > 0, c.id);
    }
  });
});

describe("les adresses où l'on envoie la personne", () => {
  const commun = { clientId: "0008655f-b8ed-40be-8fb7-c054fd6006b2", retour: `https://node-os.fr${CHEMIN_RETOUR}`, portees: porteesDemandees(), etat: "m365.abc" };

  test("relier son compte : comptes professionnels seulement, PKCE, et TOUJOURS le choix du compte", () => {
    const u = new URL(adresseDAutorisation({ ...commun, defi: "DEFI", indice: "paul@atelier.fr" }));
    assert.equal(`${u.origin}${u.pathname}`, "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize");
    assert.equal(u.searchParams.get("response_type"), "code");
    assert.equal(u.searchParams.get("code_challenge"), "DEFI");
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.equal(u.searchParams.get("state"), "m365.abc");
    assert.equal(u.searchParams.get("login_hint"), "paul@atelier.fr");
    // Sans cela Microsoft prend en silence le compte déjà ouvert dans le navigateur.
    assert.equal(u.searchParams.get("prompt"), "select_account");
    assert.equal(u.searchParams.get("scope"), porteesDemandees().join(" "));
  });

  test("⚠️  la SEULE adresse de retour déclarée chez Microsoft : celle de la connexion", () => {
    assert.equal(CHEMIN_RETOUR, "/api/auth/microsoft/callback");
    const u = new URL(adresseDAutorisation({ ...commun, defi: "D" }));
    assert.equal(u.searchParams.get("redirect_uri"), "https://node-os.fr/api/auth/microsoft/callback");
  });

  test("l'approbation de l'administrateur demande exactement ce que chacun utilisera", () => {
    const u = new URL(adresseDApprobation({ ...commun, etat: "m365a.x" }));
    assert.equal(`${u.origin}${u.pathname}`, "https://login.microsoftonline.com/organizations/v2.0/adminconsent");
    assert.equal(u.searchParams.get("scope"), porteesDemandees().join(" "));
    assert.equal(u.searchParams.get("redirect_uri"), "https://node-os.fr/api/auth/microsoft/callback");
    assert.equal(u.searchParams.get("state"), "m365a.x");
  });
});

describe("⚠️  ce qu'un refus du point de jeton veut dire, et qui doit agir", () => {
  const refus = (error: string, numeros: number[] = []) => classerRefus(400, { error, error_codes: numeros });

  test("la liaison de la personne ne vaut plus : elle doit relier de nouveau", () => {
    for (const numero of [70008, 700082, 50173, 50076, 53003]) {
      assert.equal(refus("invalid_grant", [numero]).nature, "rompue", String(numero));
    }
    assert.equal(refus("interaction_required", [50079]).nature, "rompue");
    // La réponse RÉELLE à un jeton de renouvellement illisible (relevée le 06/10/2026).
    assert.equal(refus("invalid_grant", [9002313]).nature, "rompue");
  });

  test("l'accord de l'organisation manque : c'est à son administrateur d'agir — même sous « invalid_grant »", () => {
    assert.equal(refus("invalid_grant", [65001]).nature, "accord");
    assert.equal(refus("consent_required").nature, "accord");
    assert.equal(refus("access_denied", [90094]).nature, "accord");
  });

  test("⚠️  NOTRE application est refusée : aucune liaison ne doit être tenue pour rompue", () => {
    // Le secret expiré : la panne la plus prévisible du produit.
    assert.equal(refus("invalid_client", [7000222]).nature, "application");
    assert.equal(refus("invalid_client", [7000215]).nature, "application");
    assert.equal(refus("unauthorized_client", [700016]).nature, "application");
    // La réponse RÉELLE à une demande mal formée (relevée le 06/10/2026) : « offline_access » seul.
    assert.equal(refus("invalid_scope", [70011]).nature, "application");
  });

  test("⚠️  une panne n'est pas une rupture : obliger une entreprise à relier pour dix minutes d'incident serait pire que l'incident", () => {
    assert.equal(classerRefus(503, null).nature, "passager");
    assert.equal(classerRefus(0, { error: "reseau" }).nature, "passager");
    assert.equal(refus("temporarily_unavailable").nature, "passager");
    assert.equal(classerRefus(500, "<html>erreur</html>").nature, "passager");
    assert.equal(classerRefus(429, { error: "slow_down" }).nature, "passager");
  });

  test("le refus garde le code et les numéros, jamais un jeton", () => {
    const r = refus("invalid_grant", [70008]);
    assert.ok(r instanceof RefusDeJeton);
    assert.equal(r.code, "invalid_grant");
    assert.deepEqual(r.numeros, [70008]);
    assert.match(r.message, /invalid_grant 70008/);
  });
});

describe("l'échange du code et le renouvellement", () => {
  // Un jeton d'identité tel que Microsoft le forme : seule la partie du milieu nous intéresse.
  const jetonIdentite = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString("base64url")}.signature`;
  const REVENDICATIONS = {
    tid: "AE01A323-3934-4475-A32D-AF1274312BB0",
    oid: "266efe5a-0fd7-4edd-877b-b2d1e561f193",
    preferred_username: "Paul.Durand@Atelier-Durand.fr",
    name: "Paul Durand",
  };
  const reponse = (plus: Record<string, unknown> = {}) => ({
    statut: 200,
    corps: {
      token_type: "Bearer",
      scope: "openid profile email https://graph.microsoft.com/Calendars.ReadWrite",
      expires_in: 3599,
      access_token: "ACCES",
      refresh_token: "RENOUVELLEMENT",
      id_token: jetonIdentite(REVENDICATIONS),
      ...plus,
    },
  });
  const commun = { clientId: "app", clientSecret: "secret" };

  test("le code devient des jetons et une identité, lue dans le jeton d'identité", async () => {
    let recu: { adresse: string; champs: Record<string, string> } | null = null;
    const { jetons, identite } = await echangerCode(
      { ...commun, code: "CODE", retour: "https://node-os.fr/api/auth/microsoft/callback", verificateur: "VERIF" },
      async (adresse, champs) => {
        recu = { adresse, champs };
        return reponse();
      },
    );
    assert.equal(recu!.adresse, "https://login.microsoftonline.com/organizations/oauth2/v2.0/token");
    assert.deepEqual(recu!.champs, {
      client_id: "app",
      client_secret: "secret",
      grant_type: "authorization_code",
      code: "CODE",
      redirect_uri: "https://node-os.fr/api/auth/microsoft/callback",
      code_verifier: "VERIF",
    });
    assert.deepEqual(jetons, {
      acces: "ACCES",
      rafraichissement: "RENOUVELLEMENT",
      dureeSecondes: 3599,
      portees: ["openid", "profile", "email", "https://graph.microsoft.com/Calendars.ReadWrite"],
    });
    assert.deepEqual(identite, {
      compte: "paul.durand@atelier-durand.fr",
      nom: "Paul Durand",
      identifiant: "266efe5a-0fd7-4edd-877b-b2d1e561f193",
      annuaire: "ae01a323-3934-4475-a32d-af1274312bb0",
    });
  });

  test("⚠️  sans de quoi renouveler, la liaison est refusée d'emblée : elle mourrait dans l'heure", async () => {
    await assert.rejects(
      echangerCode({ ...commun, code: "C", retour: "r", verificateur: "v" }, async () => reponse({ refresh_token: undefined })),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "sans_renouvellement",
    );
  });

  test("un compte personnel, ou un jeton d'identité sans annuaire, n'est pas relié", async () => {
    const personnel = jetonIdentite({ ...REVENDICATIONS, tid: "9188040d-6c67-4c5b-b112-36a304b66dad" });
    await assert.rejects(
      echangerCode({ ...commun, code: "C", retour: "r", verificateur: "v" }, async () => reponse({ id_token: personnel })),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "compte_personnel",
    );
    for (const manque of [{ tid: undefined }, { oid: undefined }, { preferred_username: undefined }, { tid: "../autre" }]) {
      await assert.rejects(
        echangerCode({ ...commun, code: "C", retour: "r", verificateur: "v" }, async () =>
          reponse({ id_token: jetonIdentite({ ...REVENDICATIONS, ...manque }) }),
        ),
        (err: unknown) => err instanceof RefusDeJeton && err.code === "identite_illisible",
      );
    }
  });

  test("le renouvellement se fait chez l'annuaire de la personne, et REDEMANDE les autorisations", async () => {
    let recu: { adresse: string; champs: Record<string, string> } | null = null;
    const jetons = await renouveler(
      { ...commun, annuaire: "AE01A323-3934-4475-A32D-AF1274312BB0", rafraichissement: "ANCIEN", portees: porteesDemandees() },
      async (adresse, champs) => {
        recu = { adresse, champs };
        return reponse({ refresh_token: "NEUF", id_token: undefined });
      },
    );
    assert.equal(recu!.adresse, "https://login.microsoftonline.com/ae01a323-3934-4475-a32d-af1274312bb0/oauth2/v2.0/token");
    assert.equal(recu!.champs.grant_type, "refresh_token");
    assert.equal(recu!.champs.refresh_token, "ANCIEN");
    // Relevé sur le vrai service : « offline_access » seul est refusé (AADSTS70011).
    assert.equal(recu!.champs.scope, porteesDemandees().join(" "));
    assert.equal(jetons.rafraichissement, "NEUF", "Microsoft en rend un neuf à chaque usage");
  });

  test("⚠️  un annuaire qui n'a pas la forme d'un identifiant n'entre JAMAIS dans l'adresse de l'appel", async () => {
    let appele = false;
    for (const annuaire of ["organizations/../evil", "evil.example/x", "", "common"]) {
      await assert.rejects(
        renouveler({ ...commun, annuaire, rafraichissement: "R", portees: [] }, async () => {
          appele = true;
          return reponse();
        }),
        (err: unknown) => err instanceof RefusDeJeton && err.code === "annuaire_illisible",
      );
    }
    assert.equal(appele, false);
  });

  test("un refus au renouvellement est rangé, pas avalé", async () => {
    await assert.rejects(
      renouveler({ ...commun, annuaire: REVENDICATIONS.tid, rafraichissement: "R", portees: ["x"] }, async () => ({
        statut: 400,
        corps: { error: "invalid_grant", error_codes: [700082], error_description: "AADSTS700082: The refresh token has expired due to inactivity." },
      })),
      (err: unknown) => err instanceof RefusDeJeton && err.nature === "rompue",
    );
  });

  test("une durée absente ou farfelue : le jeton est tenu pour bref, jamais pour éternel", async () => {
    const lire = async (expires_in: unknown) =>
      (await renouveler({ ...commun, annuaire: REVENDICATIONS.tid, rafraichissement: "R", portees: ["x"] }, async () => reponse({ expires_in })))
        .dureeSecondes;
    assert.equal(await lire(undefined), 300);
    assert.equal(await lire(-5), 300);
    assert.equal(await lire("abc"), 300);
    assert.equal(await lire(99_999_999), 86_400);
  });
});

describe("⚠️  les boîtes outlook.com : une autre application, une autre porte", () => {
  const MSA = "9188040d-6c67-4c5b-b112-36a304b66dad";
  const jetonIdentite = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString("base64url")}.signature`;
  const PERSONNELLES = { tid: MSA, oid: "00000000-0000-0000-4a1b-2c3d4e5f6a7b", preferred_username: "Atelier.Durand@Hotmail.fr", name: "Atelier Durand" };
  const reponse = (claims: Record<string, unknown>) => ({
    statut: 200,
    corps: {
      access_token: "ACCES",
      refresh_token: "RENOUVELLEMENT",
      expires_in: 3600,
      scope: "https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read openid profile email",
      id_token: jetonIdentite(claims),
    },
  });
  const echange = { clientId: "app-outlook", clientSecret: "secret", code: "C", retour: "https://node-os.fr/api/auth/microsoft/callback", verificateur: "v" };

  test("relier une boîte outlook.com part par la porte des comptes PERSONNELS ; la connexion et Microsoft 365 n'en changent pas", () => {
    const commun = { clientId: "app-outlook", retour: "https://node-os.fr/api/auth/microsoft/callback", portees: ["openid"], etat: "m365.p.abc", defi: "D" };
    const perso = new URL(adresseDAutorisation({ ...commun, personnel: true }));
    assert.equal(`${perso.origin}${perso.pathname}`, "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize");
    // Le reste du parcours ne change pas : PKCE, et toujours le choix du compte.
    assert.equal(perso.searchParams.get("code_challenge_method"), "S256");
    assert.equal(perso.searchParams.get("prompt"), "select_account");
    assert.equal(perso.searchParams.get("redirect_uri"), "https://node-os.fr/api/auth/microsoft/callback", "la même adresse de retour");
    for (const pro of [undefined, false]) {
      const u = new URL(adresseDAutorisation({ ...commun, personnel: pro }));
      assert.equal(u.pathname, "/organizations/oauth2/v2.0/authorize");
    }
    // ⚠️  La connexion, elle, ne connaît qu'`organizations` — et ne doit rien savoir de cette porte.
    const connexion = readFileSync("src/lib/oauth/microsoft.ts", "utf8");
    assert.match(connexion, /const AUTORITE = "https:\/\/login\.microsoftonline\.com\/organizations";/);
    assert.equal(/consumers|MICROSOFT_OUTLOOK/.test(connexion), false);
  });

  test("le code s'échange à la porte d'où il est parti, et l'annuaire des comptes personnels est gardé", async () => {
    let adresse = "";
    const { identite } = await echangerCode({ ...echange, personnel: true }, async (a) => {
      adresse = a;
      return reponse(PERSONNELLES);
    });
    assert.equal(adresse, "https://login.microsoftonline.com/consumers/oauth2/v2.0/token");
    assert.deepEqual(identite, { compte: "atelier.durand@hotmail.fr", nom: "Atelier Durand", identifiant: PERSONNELLES.oid, annuaire: MSA });
  });

  test("⚠️  dans les deux sens, une sorte de compte n'en passe pas pour l'autre", async () => {
    // Un compte professionnel revenu par la porte des comptes personnels : refusé, avec sa raison.
    await assert.rejects(
      echangerCode({ ...echange, personnel: true }, async () => reponse({ ...PERSONNELLES, tid: "ae01a323-3934-4475-a32d-af1274312bb0" })),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "compte_professionnel" && err.nature === "rompue",
    );
    // Et un compte personnel par la porte professionnelle reste refusé, comme avant.
    await assert.rejects(
      echangerCode(echange, async () => reponse(PERSONNELLES)),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "compte_personnel",
    );
  });

  test("le renouvellement d'un compte personnel se fait à SA porte — jamais à une adresse tirée de l'annuaire", async () => {
    for (const annuaire of [MSA, MSA.toUpperCase()]) {
      let adresse = "";
      await renouveler({ clientId: "app-outlook", clientSecret: "s", annuaire, rafraichissement: "R", portees: ["offline_access"] }, async (a) => {
        adresse = a;
        return reponse(PERSONNELLES);
      });
      assert.equal(adresse, "https://login.microsoftonline.com/consumers/oauth2/v2.0/token", annuaire);
    }
  });

  test("⚠️  un compte personnel se renouvelle avec SON application, et rien d'autre — même quand l'autre est posée", async () => {
    const avant = { ...process.env };
    try {
      process.env.MICROSOFT_OAUTH_CLIENT_ID = "app-pro";
      process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-pro";
      delete process.env.MICROSOFT_OUTLOOK_CLIENT_ID;
      delete process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET;
      assert.equal(identifiantsComptesPersonnels(), null);
      assert.equal(await JETONS.microsoft.identifiants({ annuaire: MSA }), null, "pas l'application professionnelle à sa place");
      assert.deepEqual(await JETONS.microsoft.identifiants(), { clientId: "app-pro", clientSecret: "secret-pro" });

      process.env.MICROSOFT_OUTLOOK_CLIENT_ID = " app-outlook ";
      assert.equal(identifiantsComptesPersonnels(), null, "un demi-secret ne configure rien");
      process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET = "secret-outlook";
      assert.deepEqual(await JETONS.microsoft.identifiants({ annuaire: MSA }), { clientId: "app-outlook", clientSecret: "secret-outlook" });
      for (const annuaire of [undefined, null, "", "ae01a323-3934-4475-a32d-af1274312bb0"]) {
        assert.deepEqual(await JETONS.microsoft.identifiants({ annuaire }), { clientId: "app-pro", clientSecret: "secret-pro" }, String(annuaire));
      }
    } finally {
      for (const cle of ["MICROSOFT_OAUTH_CLIENT_ID", "MICROSOFT_OAUTH_CLIENT_SECRET", "MICROSOFT_OUTLOOK_CLIENT_ID", "MICROSOFT_OUTLOOK_CLIENT_SECRET"]) {
        if (avant[cle] === undefined) delete process.env[cle];
        else process.env[cle] = avant[cle];
      }
    }
  });

  test("un compte personnel se reconnaît à son annuaire, et à lui seul", () => {
    assert.equal(estUnComptePersonnel(MSA), true);
    assert.equal(estUnComptePersonnel(` ${MSA.toUpperCase()} `), true);
    for (const autre of [null, undefined, "", "ae01a323-3934-4475-a32d-af1274312bb0", "consumers", `${MSA}x`]) {
      assert.equal(estUnComptePersonnel(autre), false, String(autre));
    }
  });

  test("⚠️  l'état d'une liaison outlook.com porte sa marque — que le hasard ne peut pas produire", () => {
    assert.equal(estUnEtatPersonnel("m365.p.Ab3_x-Y"), true);
    // Le retour partagé avec la connexion l'aiguille toujours vers les liaisons Microsoft.
    assert.equal(fournisseurDeLEtat("m365.p.Ab3_x-Y"), "microsoft");
    for (const autre of ["m365.pAb3", "m365.Ab3", "gagenda.p.Ab3", "dbx.p.Ab3", "p.m365.Ab3", "eyJwIjoxfQ"]) {
      assert.equal(estUnEtatPersonnel(autre), false, autre);
    }
    // La partie aléatoire d'un état est en base64url : jamais de point, donc jamais « p. » par hasard.
    for (let i = 0; i < 2_000; i += 1) assert.equal(randomBytes(32).toString("base64url").includes("."), false);
  });

  test("revenu sans code : pour un compte personnel, c'est la personne qui a dit non — jamais « votre administrateur »", () => {
    assert.equal(motifDuRetour("access_denied", null, null, true), "annule");
    assert.equal(motifDuRetour("access_denied", "cancel", null, true), "annule");
    assert.equal(motifDuRetour("access_denied", null, "AADSTS65004: User declined to consent", true), "annule");
    assert.equal(motifDuRetour("consent_required", null, null, true), "annule");
    assert.equal(motifDuRetour("temporarily_unavailable", null, null, true), "indisponible");
    assert.equal(motifDuRetour("invalid_request", null, "AADSTS50011: redirect URI mismatch", true), "refuse");
    // Rien ne change pour un compte professionnel.
    assert.equal(motifDuRetour("access_denied", null, null), "accord_requis");
  });
});

describe("pourquoi le parcours est revenu sans code", () => {
  test("la personne a refermé, ou Microsoft a demandé l'accord de l'administrateur", () => {
    assert.equal(motifDuRetour("access_denied", "cancel", null), "annule");
    assert.equal(motifDuRetour("access_denied", null, "AADSTS90094: needs permission to access resources…"), "accord_requis");
    assert.equal(motifDuRetour("access_denied", null, "AADSTS65004: User declined to consent"), "accord_requis");
    assert.equal(motifDuRetour("consent_required", null, null), "accord_requis");
    assert.equal(motifDuRetour("access_denied", null, null), "accord_requis");
  });

  test("une panne de Microsoft, ou un refus que nous ne savons pas lire", () => {
    assert.equal(motifDuRetour("server_error", null, null), "indisponible");
    assert.equal(motifDuRetour("temporarily_unavailable", null, null), "indisponible");
    assert.equal(motifDuRetour("invalid_request", null, "AADSTS50011: redirect URI mismatch"), "refuse");
  });
});

describe("⚠️  le jeton ne part que chez Microsoft", () => {
  test("une adresse de Graph, et rien d'autre", () => {
    assert.equal(adresseSure("https://graph.microsoft.com/v1.0/me/calendars"), true);
    assert.equal(adresseSure("https://graph.microsoft.com/v1.0/me/events?$skip=100"), true);
    for (const autre of [
      "http://graph.microsoft.com/v1.0/me",
      "https://graph.microsoft.com.evil.example/v1.0/me",
      "https://evil.example/v1.0/me",
      "https://graph.microsoft.com@evil.example/v1.0/me",
      "https://moi:secret@graph.microsoft.com/v1.0/me",
      "https://graph.microsoft.com:8443/v1.0/me",
      "https://graph.microsoft.com/beta/me",
      "https://graph.microsoft.com/",
      "//graph.microsoft.com/v1.0/me",
      "pas une adresse",
    ]) {
      assert.equal(adresseSure(autre), false, autre);
    }
  });

  test("⚠️  une « page suivante » qui désigne un autre serveur n'est PAS suivie — et le jeton n'y part pas", async () => {
    const recues: string[] = [];
    const graph = clientGraph("jeton-secret", async ({ adresse }) => {
      recues.push(adresse);
      return { statut: 200, corps: { value: [{ id: 1 }], "@odata.nextLink": "https://evil.example/v1.0/me/calendars?$skip=1" }, attendreS: null };
    });
    await assert.rejects(graph.lister("/me/calendars"), (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "adresse_refusee");
    assert.deepEqual(recues, ["https://graph.microsoft.com/v1.0/me/calendars"], "un seul appel est parti, chez Microsoft");
  });

  test("une liste qui se rend elle-même comme page suivante ne tourne pas sans fin", async () => {
    let appels = 0;
    const graph = clientGraph("j", async ({ adresse }) => {
      appels++;
      return { statut: 200, corps: { value: [], "@odata.nextLink": adresse }, attendreS: null };
    });
    assert.deepEqual(await graph.lister("/me/calendars"), []);
    assert.equal(appels, 200);
  });

  test("la liste s'arrête à la borne demandée", async () => {
    const graph = clientGraph("j", async ({ adresse }) => ({
      statut: 200,
      corps: { value: [1, 2, 3], "@odata.nextLink": `${adresse.split("?")[0]}?$skip=3` },
      attendreS: null,
    }));
    assert.equal((await graph.lister("/me/events", { max: 7 })).length, 7);
  });

  test("dans un filtre, l'apostrophe se double : une identité ne peut pas en sortir", () => {
    assert.equal(litteral("relance-12@atelier.node-os.fr"), "'relance-12@atelier.node-os.fr'");
    assert.equal(litteral("x' or 1 eq 1 or '"), "'x'' or 1 eq 1 or '''");
  });
});

describe("⚠️  ce qu'un refus de Graph veut dire", () => {
  test("le CODE avant le statut : « pas de boîte » arrive en 404, et n'est pas « cet événement n'existe plus »", () => {
    assert.equal(natureDe(404, "MailboxNotEnabledForRESTAPI"), "boite");
    assert.equal(natureDe(404, "ErrorItemNotFound"), "absent");
    assert.equal(natureDe(404, ""), "absent");
  });

  test("chaque statut a sa nature", () => {
    assert.equal(natureDe(401, "InvalidAuthenticationToken"), "jeton");
    assert.equal(natureDe(403, "ErrorAccessDenied"), "droit");
    assert.equal(natureDe(409, "ErrorFolderExists"), "conflit");
    assert.equal(natureDe(429, "TooManyRequests"), "trop");
    assert.equal(natureDe(503, "ServiceUnavailable"), "panne");
    assert.equal(natureDe(400, "ErrorInvalidRequest"), "requete");
  });

  test("les réponses RÉELLES de Graph à un jeton absent ou illisible (relevées le 06/10/2026)", async () => {
    const f = fauxGraph();
    const graph = clientGraph("un-autre-jeton", f.transport);
    await assert.rejects(graph.appeler("GET", "/me/calendars"), (err: unknown) => {
      assert.ok(err instanceof ErreurDeFournisseur);
      assert.deepEqual([err.nature, err.statut, err.code], ["jeton", 401, "InvalidAuthenticationToken"]);
      return true;
    });
    assert.deepEqual((JETON_REFUSE.corps as { error: { code: string } }).error.code, "InvalidAuthenticationToken");
  });

  test("« trop de requêtes » rend le délai demandé ; le réseau coupé est une panne, pas un refus", async () => {
    const trop = clientGraph("j", async () => ({ statut: 429, corps: { error: { code: "TooManyRequests" } }, attendreS: 37 }));
    await assert.rejects(trop.appeler("GET", "/me/calendars"), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "trop" && err.attendreS === 37);
    const coupe = clientGraph("j", async () => ({ statut: 0, corps: null, attendreS: null }));
    await assert.rejects(coupe.appeler("GET", "/me/calendars"), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "panne");
  });

  test("l'erreur ne porte ni le jeton ni le message de Microsoft, qui cite des identifiants", async () => {
    const graph = clientGraph("jeton-tres-secret", async () => ACCES_REFUSE);
    await assert.rejects(graph.appeler("GET", "/me/calendars"), (err: unknown) => {
      assert.ok(err instanceof ErreurDeFournisseur);
      assert.equal(JSON.stringify({ ...err, message: err.message }).includes("jeton-tres-secret"), false);
      assert.equal(err.message, "Le fournisseur a répondu 403 (ErrorAccessDenied).");
      return true;
    });
  });
});

describe("ce qui s'écrit dans Outlook", () => {
  test("une journée entière : de minuit à minuit, heure de Paris, la fin EXCLUE", () => {
    const e = evenementOutlook(jour("conge-7", "2026-10-12", { dernierJour: "2026-10-16", titre: "Congé", occupe: true } as Partial<ElementAgenda>));
    assert.equal(e.isAllDay, true);
    assert.deepEqual(e.start, { dateTime: "2026-10-12T00:00:00", timeZone: "Europe/Paris" });
    // ⚠️  Un congé du 12 au 16 s'écrit « jusqu'au 17 à minuit » : écrire le 16 le raccourcirait d'un jour.
    assert.deepEqual(e.end, { dateTime: "2026-10-17T00:00:00", timeZone: "Europe/Paris" });
    assert.equal(e.showAs, "oof", "un congé rend la personne absente pour ses collègues");
    assert.equal(e.isReminderOn, false, "pas de sonnerie la veille à 18 h pour chaque échéance");
  });

  test("une journée seule finit le lendemain, y compris au passage du mois et de l'année", () => {
    assert.deepEqual((evenementOutlook(jour("t", "2026-10-31")).end as { dateTime: string }).dateTime, "2026-11-01T00:00:00");
    assert.deepEqual((evenementOutlook(jour("t", "2026-12-31")).end as { dateTime: string }).dateTime, "2027-01-01T00:00:00");
    assert.deepEqual((evenementOutlook(jour("t", "2028-02-28")).end as { dateTime: string }).dateTime, "2028-02-29T00:00:00");
  });

  test("une relance à heure dite : en temps universel, avec un rappel un quart d'heure avant", () => {
    const e = evenementOutlook({
      uid: "relance-12@atelier.node-os.fr",
      titre: "Relance : rappeler Mme Martin",
      modifie: new Date(0),
      jourEntier: false,
      debut: new Date("2026-10-07T08:30:00.000Z"),
      fin: new Date("2026-10-07T09:00:00.000Z"),
    });
    assert.equal(e.isAllDay, false);
    assert.deepEqual(e.start, { dateTime: "2026-10-07T08:30:00", timeZone: "UTC" });
    assert.deepEqual(e.end, { dateTime: "2026-10-07T09:00:00", timeZone: "UTC" });
    assert.deepEqual([e.isReminderOn, e.reminderMinutesBeforeStart], [true, 15]);
    assert.equal(e.showAs, "free", "une échéance ne bloque pas la journée");
  });

  test("⚠️  le texte est du TEXTE : rien de ce qu'un client a saisi ne devient une mise en page", () => {
    const e = evenementOutlook(jour("t", "2026-10-08", { titre: "<b>Urgent</b> <script>x</script>", detail: '<a href="https://piege.example">ici</a>' } as Partial<ElementAgenda>));
    assert.deepEqual(e.body, { contentType: "text", content: '<a href="https://piege.example">ici</a>' });
    assert.equal(e.subject, "<b>Urgent</b> <script>x</script>");
  });

  test("chaque événement porte NOTRE marque, avec l'identité de l'échéance", () => {
    const e = evenementOutlook(jour("tache-TASK-2026-00042@atelier.node-os.fr", "2026-10-08"));
    assert.deepEqual(e.singleValueExtendedProperties, [{ id: MARQUE, value: "tache-TASK-2026-00042@atelier.node-os.fr" }]);
  });

  test("⚠️  la marque ne change JAMAIS : la changer rendrait orphelin tout ce qui est déjà écrit chez les clients", () => {
    assert.equal(MARQUE, "String {1c50dfb5-edc2-4da0-b28c-70ed09748c87} Name NodeOsEcheance");
  });

  test("un intitulé interminable est coupé, pas refusé", () => {
    assert.equal((evenementOutlook(jour("t", "2026-10-08", { titre: "x".repeat(900) } as Partial<ElementAgenda>)).subject as string).length, 250);
  });
});

describe("l'agenda Outlook, par Graph", () => {
  const prete = (o: { pageDe?: number } = {}) => {
    const f = fauxGraph(o);
    return { f, agenda: agendaOutlook(clientGraph("jeton-valide", f.transport)) };
  };

  test("le calendrier est créé s'il n'existe pas, retrouvé s'il existe", async () => {
    const { f, agenda } = prete();
    const cree = await agenda.calendrier("NØDE OS");
    assert.equal(cree.retrouve, false);
    assert.deepEqual([...f.calendriers.values()], [{ name: "NØDE OS", canEdit: true }]);
    assert.deepEqual(await agenda.calendrier("NØDE OS"), { id: cree.id, retrouve: true });
    assert.equal(f.calendriers.size, 1);
  });

  test("un calendrier du même nom où l'on ne peut PAS écrire n'est pas le nôtre", async () => {
    const { f, agenda } = prete();
    f.calendriers.set("cal-partage", { name: "NØDE OS", canEdit: false });
    // Le faux refuse alors la création (même nom) : on ne s'en sert pas pour autant.
    await assert.rejects(agenda.calendrier("NØDE OS"), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "conflit");
  });

  test("créé entre-temps par une autre passe : le conflit fait le reprendre, pas échouer", async () => {
    const { f, agenda } = prete();
    // La liste est vide au premier regard, puis le calendrier apparaît avant notre création.
    f.forcer({ statut: 200, corps: { value: [] }, attendreS: null }, (a) => a === "GET /me/calendars");
    f.calendriers.set("cal-autre-passe", { name: "NØDE OS", canEdit: true });
    assert.deepEqual(await agenda.calendrier("NØDE OS"), { id: "cal-autre-passe", retrouve: true });
  });

  test("⚠️  seuls les événements qui portent notre marque sont rendus — page après page", async () => {
    const { f, agenda } = prete({ pageDe: 2 });
    const { id } = await agenda.calendrier("NØDE OS");
    for (const uid of ["a", "b", "c", "d", "e"]) await agenda.creer(id, jour(uid, "2026-10-08"), `tx-${uid}`);
    // Ajouté à la main par la personne : pas de marque.
    f.evenements.set("evt-perso", { id: "evt-perso", calendrier: id, corps: { subject: "Dentiste" } });
    // Marqué par un AUTRE logiciel, avec sa propre propriété : pas à nous non plus.
    f.evenements.set("evt-autre", {
      id: "evt-autre",
      calendrier: id,
      corps: { singleValueExtendedProperties: [{ id: "String {00000000-0000-0000-0000-000000000000} Name Autre", value: "x" }] },
    });

    const marques = await agenda.marques(id);
    assert.deepEqual(marques.map((m) => m.uid).sort(), ["a", "b", "c", "d", "e"]);
    assert.ok(f.journal.filter((a) => a.startsWith("GET /me/calendars/") && a.endsWith("/events")).length >= 4, "la liste a été suivie de page en page");
  });

  test("retrouver une échéance par sa marque — apostrophe comprise", async () => {
    const { agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const evt = await agenda.creer(id, jour("relance-l'été@atelier.node-os.fr", "2026-10-08"), "tx-1");
    assert.equal(await agenda.trouver(id, "relance-l'été@atelier.node-os.fr"), evt);
    assert.equal(await agenda.trouver(id, "inconnue"), null);
  });

  test("une création rejouée avec le même numéro ne crée pas de second événement", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const premier = await agenda.creer(id, jour("a", "2026-10-08"), "tx-meme");
    assert.equal(await agenda.creer(id, jour("a", "2026-10-08"), "tx-meme"), premier);
    assert.equal(f.evenements.size, 1);
  });

  test("modifier et supprimer : un événement déjà parti n'est pas une erreur", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const evt = await agenda.creer(id, jour("a", "2026-10-08"), "tx-1");
    assert.equal(await agenda.modifier(evt, jour("a", "2026-10-09")), true);
    assert.deepEqual((f.evenements.get(evt)!.corps.start as { dateTime: string }).dateTime, "2026-10-09T00:00:00");
    assert.equal(f.marqueDe(evt), "a", "la marque survit à la modification");

    await agenda.supprimer(evt);
    await agenda.supprimer(evt);
    assert.equal(await agenda.modifier(evt, jour("a", "2026-10-10")), false);
  });

  test("⚠️  le calendrier supprimé se reconnaît — à l'existence, à la création, à la liste", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    assert.equal(await agenda.existe(id), true);
    f.calendriers.clear();
    assert.equal(await agenda.existe(id), false);
    await assert.rejects(agenda.creer(id, jour("a", "2026-10-08"), "tx"), CalendrierAbsent);
    await assert.rejects(agenda.marques(id), CalendrierAbsent);
    await assert.rejects(agenda.trouver(id, "a"), CalendrierAbsent);
  });

  test("⚠️  « pas de boîte » n'est JAMAIS pris pour « n'existe plus » : sinon tout serait recréé à chaque passe", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const evt = await agenda.creer(id, jour("a", "2026-10-08"), "tx-1");
    for (const geste of [
      () => agenda.existe(id),
      () => agenda.modifier(evt, jour("a", "2026-10-09")),
      () => agenda.supprimer(evt),
      () => agenda.creer(id, jour("b", "2026-10-09"), "tx-2"),
      () => agenda.marques(id),
    ]) {
      f.forcer(SANS_BOITE);
      await assert.rejects(geste(), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "boite");
    }
  });

  test("un accès refusé remonte tel quel : c'est la passe qui décide d'arrêter", async () => {
    const { f, agenda } = prete();
    f.forcer(ACCES_REFUSE);
    await assert.rejects(agenda.calendrier("NØDE OS"), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "droit");
    assert.deepEqual((INTROUVABLE.corps as { error: { code: string } }).error.code, "ErrorItemNotFound");
  });
});

describe("le miroir, de bout en bout, sur le faux Graph", () => {
  function memoire(): { depot: DepotMiroir; lignes: Map<string, LigneMiroir>; calendrier: () => string | null } {
    const lignes = new Map<string, LigneMiroir>();
    let calendrier: string | null = null;
    return {
      lignes,
      calendrier: () => calendrier,
      depot: {
        lignes: async () => [...lignes.values()].map((l) => ({ ...l })),
        poserCalendrier: async (id) => void (calendrier = id),
        adopter: async (marques) => {
          lignes.clear();
          for (const m of marques) lignes.set(m.uid, { ...m, empreinte: "" });
        },
        preparer: async (uid, transaction) => void lignes.set(uid, { uid, evenement: null, transaction, empreinte: "" }),
        confirmer: async (uid, evenement, empreinte) => void Object.assign(lignes.get(uid) ?? {}, { evenement, empreinte }),
        oublier: async (uid) => void lignes.delete(uid),
      },
    };
  }

  test("trois passes : tout écrire, ne rien refaire, puis suivre ce qui a bougé", async () => {
    const f = fauxGraph();
    const m = memoire();
    let t = 0;
    const passe = (elements: ElementAgenda[]) =>
      executerMiroir({
        distant: agendaOutlook(clientGraph("jeton-valide", f.transport)),
        depot: m.depot,
        nom: "NØDE OS",
        calendrier: m.calendrier(),
        elements,
        budget: 100,
        transaction: () => `tx-${++t}`,
        aujourdhui: "2026-10-06",
      });

    const depart = [jour("tache-1", "2026-10-08"), jour("conge-2", "2026-10-12", { dernierJour: "2026-10-16", occupe: true } as Partial<ElementAgenda>)];
    assert.deepEqual([(await passe(depart)).crees, f.evenements.size], [2, 2]);

    const avant = f.journal.length;
    await passe(depart);
    assert.deepEqual(f.journal.slice(avant), [`GET /me/calendars/${m.calendrier()}`], "un seul appel : le calendrier existe-t-il encore ?");

    const bilan = await passe([jour("tache-1", "2026-10-09"), jour("tache-3", "2026-10-20")]);
    assert.deepEqual([bilan.crees, bilan.modifies, bilan.supprimes, bilan.aJour], [1, 1, 1, 2]);
    assert.deepEqual([...f.evenements.keys()].map((id) => f.marqueDe(id)).sort(), ["tache-1", "tache-3"]);
  });

  test("le compte relié une seconde fois : le calendrier est retrouvé, rien n'est doublé, l'événement de la personne reste", async () => {
    const f = fauxGraph();
    const premiere = memoire();
    let t = 0;
    const passe = (m: ReturnType<typeof memoire>, elements: ElementAgenda[]) =>
      executerMiroir({
        distant: agendaOutlook(clientGraph("jeton-valide", f.transport)),
        depot: m.depot,
        nom: "NØDE OS",
        calendrier: m.calendrier(),
        elements,
        budget: 100,
        transaction: () => `tx-${++t}`,
        aujourdhui: "2026-10-06",
      });
    const elements = [jour("tache-1", "2026-10-08"), jour("tache-2", "2026-10-09")];
    await passe(premiere, elements);
    f.evenements.set("evt-perso", { id: "evt-perso", calendrier: premiere.calendrier()!, corps: { subject: "Dentiste" } });

    // La liaison est défaite puis refaite : nous n'avons plus aucune mémoire.
    const seconde = memoire();
    const bilan = await passe(seconde, [jour("tache-2", "2026-10-09"), jour("tache-3", "2026-10-10")]);

    assert.equal(f.calendriers.size, 1);
    assert.deepEqual([bilan.crees, bilan.modifies, bilan.supprimes], [1, 1, 1]);
    assert.ok(f.evenements.has("evt-perso"), "⚠️  le rendez-vous de la personne n'a pas bougé");
    assert.deepEqual(
      [...f.evenements.keys()].map((id) => f.marqueDe(id)).filter(Boolean).sort(),
      ["tache-2", "tache-3"],
    );
  });
});

describe("à qui la liaison est ouverte", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";

  test("⚠️  FERMÉE par défaut : un réglage oublié ne doit montrer le bouton à personne", () => {
    assert.equal(espaceOuvert(A, undefined), false);
    assert.equal(espaceOuvert(A, ""), false);
    assert.equal(espaceOuvert(A, "  ,  "), false);
  });

  test("ouverte aux espaces nommés, puis à tous d'une étoile", () => {
    assert.equal(espaceOuvert(A, `${A}, ${B}`), true);
    assert.equal(espaceOuvert(A, A.toUpperCase()), true);
    assert.equal(espaceOuvert(A, B), false);
    assert.equal(espaceOuvert(A, "*"), true);
    assert.equal(espaceOuvert(B, ` ${A} , * `), true);
  });
});

describe("le lien d'approbation, et le témoin du navigateur", () => {
  const ESPACE = "11111111-1111-4111-8111-111111111111";
  const T0 = new Date("2026-10-06T10:00:00.000Z");
  const dans = (jours: number) => new Date(T0.getTime() + jours * 86_400_000);

  test("le lien d'approbation dit de quelle entreprise il vient, pendant trente jours", () => {
    const etat = etatDApprobation(ESPACE, T0);
    assert.equal(estUnEtatDApprobation(etat), true);
    assert.equal(fournisseurDeLEtat(etat), null, "ce n'est PAS un état de liaison : il ne relie le compte de personne");
    assert.equal(lireEtatDApprobation(etat, T0), ESPACE);
    assert.equal(lireEtatDApprobation(etat, dans(29)), ESPACE);
    assert.equal(lireEtatDApprobation(etat, dans(31)), null);
  });

  test("⚠️  il ne se fabrique pas, ne se transpose pas à une autre entreprise, ne se prolonge pas", () => {
    const etat = etatDApprobation(ESPACE, T0);
    const [prefixe, , echeance, sceau] = [etat.slice(0, 6), ...etat.slice(6).split(".")];
    const autre = "22222222-2222-4222-8222-222222222222";
    assert.equal(lireEtatDApprobation(`${prefixe}${autre}.${echeance}.${sceau}`, T0), null);
    assert.equal(lireEtatDApprobation(`${prefixe}${ESPACE}.${(Number.parseInt(echeance, 36) + 1000).toString(36)}.${sceau}`, T0), null);
    assert.equal(lireEtatDApprobation(`${etat}x`, T0), null);
    assert.equal(lireEtatDApprobation(`${etat}.x`, T0), null);
    for (const rien of [null, undefined, 42, "", "m365a.", "m365a.pas-un-uuid.x.y", "m365.abc"]) {
      assert.equal(lireEtatDApprobation(rien, T0), null, String(rien));
    }
  });

  test("un état de liaison ne se confond avec aucun autre — c'est lui qui aiguille le retour partagé", () => {
    assert.equal(fournisseurDeLEtat("m365.AbC"), "microsoft");
    assert.equal(fournisseurDeLEtat("gagenda.AbC"), "google");
    assert.equal(fournisseurDeLEtat("m365a.x"), null, "l'approbation n'est pas une liaison");
    // L'état de la CONNEXION par compte Microsoft ou Google : du JSON en base64, jamais ces préfixes.
    const connexion = Buffer.from(JSON.stringify({ c: "auth:connexion", n: "nonce" })).toString("base64url");
    assert.equal(fournisseurDeLEtat(connexion), null);
    assert.equal(estUnEtatDApprobation(connexion), false);
    // Aucun préfixe n'est le début d'un autre : sinon un retour serait aiguillé chez le mauvais fournisseur.
    const prefixes = [...Object.values(RACCORDS).map((r) => r.prefixe), "m365a."];
    for (const a of prefixes) for (const b of prefixes) if (a !== b) assert.equal(a.startsWith(b), false, `${a} / ${b}`);
  });

  test("⚠️  le témoin : illisible par la page, étroit, sur le domaine parent, et bref — chez chacun des deux", () => {
    for (const [fournisseur, chemin] of [["microsoft", "/api/auth/microsoft/callback"], ["google", "/api/auth/google/callback"]] as const) {
      const pose = poserTemoin(fournisseur, "VALEUR");
      assert.ok(pose.startsWith(`${RACCORDS[fournisseur].temoin}=VALEUR; `), fournisseur);
      assert.ok(pose.includes(`; Path=${chemin};`), "il n'accompagne que le retour de SON fournisseur");
      assert.match(pose, /; HttpOnly/);
      assert.match(pose, /; SameSite=Lax/);
      assert.match(pose, /; Secure/);
      // La liaison part du sous-domaine du client et revient sur le domaine racine.
      assert.match(pose, /; Domain=node-os\.fr(;|$)/);
      assert.match(pose, /; Max-Age=1800/);
      assert.match(retirerTemoin(fournisseur), new RegExp(`^${RACCORDS[fournisseur].temoin}=; .*Max-Age=0`));
    }
    assert.notEqual(RACCORDS.microsoft.temoin, RACCORDS.google.temoin);
  });
});

describe("l'essai de la liaison sur un vrai compte", () => {
  const T = new Date("2026-10-06T14:05:09.000Z");

  test("dix gestes dans un calendrier d'essai — et l'agenda est comme avant", async () => {
    const f = fauxGraph();
    f.calendriers.set("cal-perso", { name: "Calendrier", canEdit: true });
    f.evenements.set("evt-perso", { id: "evt-perso", calendrier: "cal-perso", corps: { subject: "Dentiste" } });

    const etapes = await sonderLAgenda(agendaOutlook(clientGraph("jeton-valide", f.transport)), "Microsoft", T);

    assert.deepEqual(etapes.filter((e) => !e.ok), [], "chaque étape réussit sur le faux Graph");
    assert.equal(etapes.length, 10);
    assert.deepEqual([...f.calendriers.keys()], ["cal-perso"], "le calendrier d'essai a été supprimé");
    assert.deepEqual([...f.evenements.keys()], ["evt-perso"], "rien d'autre n'a été touché");
    // L'essai ne rapporte rien de ce que contient l'agenda de la personne.
    assert.equal(JSON.stringify(etapes).includes("Dentiste"), false);
    assert.equal(etapes[0].nom, "Créer un calendrier d'essai");
  });

  test("⚠️  une étape qui échoue n'empêche pas le ménage : le calendrier d'essai est supprimé quand même", async () => {
    const f = fauxGraph();
    // La création de l'événement est refusée par Microsoft.
    f.forcer(ACCES_REFUSE, (a) => a.startsWith("POST /me/calendars/") && a.endsWith("/events"));
    const etapes = await sonderLAgenda(agendaOutlook(clientGraph("jeton-valide", f.transport)), "Microsoft", T);

    const echec = etapes.find((e) => !e.ok);
    assert.equal(echec?.nom, "Y écrire une échéance d'une journée entière");
    assert.equal(echec?.detail, "Microsoft a répondu 403 (ErrorAccessDenied).");
    assert.equal(f.calendriers.size, 0, "rien ne reste dans l'agenda");
    assert.equal(etapes.at(-1)?.nom, "Constater qu'il n'existe plus");
  });

  test("sans accès à l'agenda, l'essai s'arrête à la première étape et le dit par le code de Microsoft", async () => {
    const etapes = await sonderLAgenda(agendaOutlook(clientGraph("mauvais-jeton", fauxGraph().transport)), "Microsoft", T);
    assert.deepEqual(etapes, [
      { nom: "Créer un calendrier d'essai", ok: false, detail: "Microsoft a répondu 401 (InvalidAuthenticationToken)." },
    ]);
  });

  test("⚠️  un Microsoft qui ne reconnaît PAS la répétition est vu, dit, et le doublon est retiré", async () => {
    const f = fauxGraph();
    // Un Graph qui ignorerait le numéro de création : chaque POST crée un événement.
    const transport: typeof f.transport = (o) =>
      f.transport(o.methode === "POST" && typeof o.corps === "string" ? { ...o, corps: o.corps.replace(/"transactionId":"[^"]+"/, '"transactionId":null') } : o);
    const etapes = await sonderLAgenda(agendaOutlook(clientGraph("jeton-valide", transport)), "Microsoft", T);
    const rejeu = etapes.find((e) => e.nom.startsWith("Rejouer"));
    assert.equal(rejeu?.ok, false);
    assert.match(rejeu?.detail ?? "", /SECOND événement/);
    assert.equal(f.evenements.size, 0, "les deux événements d'essai sont partis");
    assert.equal(f.calendriers.size, 0);
  });

  test("l'essai n'est proposé qu'aux espaces NOMMÉS — jamais à ceux que l'étoile a ouverts", async () => {
    const A = "11111111-1111-4111-8111-111111111111";
    assert.equal(espaceEnEssai(A, A), true);
    assert.equal(espaceEnEssai(A, `*, ${A}`), true);
    assert.equal(espaceEnEssai(A, "*"), false);
    assert.equal(espaceEnEssai(A, ""), false);
    assert.equal(espaceEnEssai(A, undefined), false);
  });
});
