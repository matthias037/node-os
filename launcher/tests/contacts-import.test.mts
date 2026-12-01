import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  GOOGLE_API_NON_ACTIVEE,
  GOOGLE_JETON_REFUSE,
  GOOGLE_PORTEE_INSUFFISANTE,
  GOOGLE_TROP_VITE,
  OUTLOOK_ACCES_REFUSE,
  OUTLOOK_SANS_BOITE,
  fauxCarnetGoogle,
  fauxCarnetOutlook,
  personneGoogle,
} from "./donnees/faux-carnets";

const {
  CONTACTS_MAX,
  adressePersonnelle,
  carnetPropre,
  contactPropre,
  decompteDuCarnet,
  initialesDuContact,
  nomDuContact,
  pisteDuContact,
  rangsVisibles,
  sansDouteProfessionnel,
  teinteDuContact,
} = await import("@/lib/contacts/carnet");
const { CHAMPS_GOOGLE, CHAMPS_MICROSOFT, adresseGoogleSure, issueDeLecture, lireCarnetGoogle, lireCarnetOutlook, raisonGoogle } = await import(
  "@/lib/contacts/lecture"
);
const { ISSUES_D_IMPORT, lectureAccordee, lireEtDeposerLeCarnet } = await import("@/lib/contacts/import");
const { REFUS_DE_SUITE_MAX, ajouterLesPistes, estRegle, presenterLeBilan, resteAAjouter } = await import("@/lib/contacts/relecture");
const { RETOURS_CONTACTS, TEXTES_CONTACTS, TEXTES_PAR_FOURNISSEUR, resumeDesContacts, retourDesContacts } = await import("@/config/contacts-import");
const { CAPACITES, PORTEES_DE_BASE, porteesDApprobation, porteesPonctuelles, porteesPour } = await import("@/config/microsoft365");
const google = await import("@/lib/google-agenda/oauth");
const microsoft = await import("@/lib/microsoft365/oauth");
const { LIAISONS } = await import("@/lib/comptes-relies/liaisons");
const { USAGES } = await import("@/lib/comptes-relies/fournisseurs");
const { phraseDIssue } = await import("@/lib/connecteurs/affichage");
const { ErreurDeFournisseur, RefusDeJeton } = await import("@/lib/comptes-relies/erreurs");
const { clientGraph } = await import("@/lib/microsoft365/graph");
const { donneesPiste } = await import("@/lib/agents/donnees-execution");
const { PAS_ENCORE } = await import("@/config/connecteurs");

/**
 * L'import des contacts (Google, Outlook) dans les pistes du CRM.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS TIENNENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un carnet d'adresses est ce qu'une personne a de plus privé dans son compte :
 * ses clients, mais aussi sa famille et son médecin. Quatre promesses sont
 * faites à l'écran, et chacune doit être vraie DANS LE CODE :
 *
 *   • une lecture, une seule : rien n'est demandé qui permette de renouveler
 *     l'accès, et rien n'est gardé du jeton ;
 *   • six champs, pas un de plus : la requête les NOMME ;
 *   • rien n'entre dans le CRM sans avoir été coché ;
 *   • le carnet relu n'est qu'à la personne, vingt-quatre heures au plus.
 *
 * Les deux dernières tiennent à la base : `./ops/essai-connecteurs.sh` les
 * constate sur un vrai PostgreSQL. Ici : la demande, la lecture, le nettoyage.
 *
 * ⚠️  Les faux carnets éprouvent notre logique, pas le comportement de Google
 *     ni de Microsoft (`tests/donnees/faux-carnets.ts`).
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (chemin: string) => readFileSync(path.join(RACINE, chemin), "utf8");

const contact = (o: Partial<Record<"prenom" | "nom" | "organisation" | "fonction" | "email" | "telephone", string>>) => ({
  prenom: "",
  nom: "",
  organisation: "",
  fonction: "",
  email: "",
  telephone: "",
  ...o,
});

// ═════════════════════════════════════════════════════════════════════════════
describe("ce qu'on garde d'un contact", () => {
  test("six champs, nettoyés — et rien de ce qu'on n'a pas demandé", () => {
    const c = contactPropre({
      prenom: "  Hélène ",
      nom: "MARTIN\n",
      organisation: "Menuiserie   Martin",
      fonction: "Gérante",
      email: " Helene@Menuiserie-Martin.FR ",
      telephone: "+33 6 12 34 56 78",
      // Ce qu'un fournisseur pourrait rendre en plus ne traverse pas.
      ...({ adresse: "12 rue des Lilas", anniversaire: "1980-01-01", note: "allergique aux noix" } as object),
    });
    assert.deepEqual(c, {
      prenom: "Hélène",
      nom: "MARTIN",
      organisation: "Menuiserie Martin",
      fonction: "Gérante",
      email: "helene@menuiserie-martin.fr",
      telephone: "+33 6 12 34 56 78",
    });
    assert.deepEqual(Object.keys(c!).sort(), ["email", "fonction", "nom", "organisation", "prenom", "telephone"]);
  });

  test("un saut de ligne ou une tabulation au milieu d'un champ ne passe pas dans une fiche", () => {
    const c = contactPropre({ prenom: "Paul", fonction: "Conducteur\r\nde\ttravaux", organisation: "Durand\u0000 SARL", email: "p@x.fr" });
    assert.equal(c?.fonction, "Conducteur de travaux");
    assert.equal(c?.organisation, "Durand SARL");
  });

  test("ni nom ni organisation : inutilisable", () => {
    assert.equal(contactPropre({ email: "x@exemple.fr" }), null);
    assert.equal(contactPropre({ prenom: "   ", email: "x@exemple.fr" }), null);
  });

  test("aucun moyen de le joindre : inutilisable", () => {
    assert.equal(contactPropre({ prenom: "Paul", nom: "Durand" }), null);
    assert.equal(contactPropre({ prenom: "Paul", email: "pas une adresse" }), null);
  });

  test("une adresse illisible n'est pas gardée, mais le contact reste s'il a un téléphone", () => {
    for (const mauvaise of ["paul@", "paul durand <p@x.fr>", "a@b", "p@x.fr, q@x.fr", "p@x .fr", '"p"@x.fr']) {
      const c = contactPropre({ prenom: "Paul", email: mauvaise, telephone: "0612345678" });
      assert.equal(c?.email, "", mauvaise);
      assert.equal(c?.telephone, "0612345678");
    }
  });

  test("une valeur qui n'est pas du texte ne passe pas", () => {
    const c = contactPropre({ prenom: "Paul", nom: 42, organisation: { name: "x" }, email: ["p@x.fr"], telephone: "0612345678" });
    assert.deepEqual(c, contact({ prenom: "Paul", telephone: "0612345678" }));
  });

  test("chaque champ est borné : une fiche refuserait une valeur trop longue", () => {
    const c = contactPropre({ prenom: "a".repeat(500), organisation: "b".repeat(500), fonction: "c".repeat(500), telephone: "1".repeat(100), email: "p@x.fr" });
    assert.equal(c?.prenom.length, 140);
    assert.equal(c?.organisation.length, 140);
    assert.equal(c?.fonction.length, 140);
    assert.equal(c?.telephone.length, 40);
  });
});

describe("le carnet prêt à être relu", () => {
  test("sans doublon : la même adresse, quelle que soit la casse, ne compte qu'une fois", () => {
    const { contacts } = carnetPropre([
      { prenom: "Paul", nom: "Durand", email: "paul@durand.fr" },
      { prenom: "P.", nom: "Durand", email: "PAUL@Durand.fr", telephone: "0600000000" },
    ]);
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].prenom, "Paul", "le premier lu est gardé");
  });

  test("sans adresse : même nom, même organisation, même numéro — écrit autrement", () => {
    const { contacts } = carnetPropre([
      { prenom: "Paul", nom: "Durand", organisation: "Durand SARL", telephone: "06 12 34 56 78" },
      { prenom: "paul", nom: "DURAND", organisation: "durand sarl", telephone: "06.12.34.56.78" },
      // Un autre numéro : une autre personne, peut-être — on ne tranche pas pour elle.
      { prenom: "Paul", nom: "Durand", organisation: "Durand SARL", telephone: "06 99 99 99 99" },
    ]);
    assert.equal(contacts.length, 2);
  });

  test("trié par nom, puis prénom — comme un carnet", () => {
    const { contacts } = carnetPropre([
      { prenom: "Zoé", nom: "Martin", email: "z@m.fr" },
      { prenom: "Alice", nom: "Martin", email: "a@m.fr" },
      { prenom: "Élise", nom: "Bernard", email: "e@b.fr" },
      { organisation: "Atelier du Bois", email: "contact@atelier.fr" },
    ]);
    assert.deepEqual(
      contacts.map((c) => `${c.nom} ${c.prenom} ${c.organisation}`.trim()),
      ["Atelier du Bois", "Bernard Élise", "Martin Alice", "Martin Zoé"],
    );
  });

  test("borné, et il le dit — jamais tronqué en silence", () => {
    const bruts = Array.from({ length: 12 }, (_, i) => ({ prenom: `P${String(i).padStart(2, "0")}`, email: `p${i}@x.fr` }));
    const coupe = carnetPropre(bruts, 10);
    assert.equal(coupe.contacts.length, 10);
    assert.equal(coupe.tronque, true);
    const entier = carnetPropre(bruts, 12);
    assert.equal(entier.contacts.length, 12);
    assert.equal(entier.tronque, false, "exactement au plafond : rien n'a été laissé");
    assert.equal(CONTACTS_MAX, 5000);
  });

  test("ce qui est inutilisable ne compte pas dans le plafond", () => {
    const bruts = [{ prenom: "Sans moyen" }, { email: "sans@nom.fr" }, ...Array.from({ length: 3 }, (_, i) => ({ prenom: `P${i}`, email: `p${i}@x.fr` }))];
    const { contacts, tronque } = carnetPropre(bruts, 3);
    assert.equal(contacts.length, 3);
    assert.equal(tronque, false);
  });
});

describe("le filtre « sans doute professionnels » — proposé, jamais appliqué d'office", () => {
  test("une organisation, ou une adresse qui n'est pas celle d'une boîte personnelle", () => {
    assert.equal(sansDouteProfessionnel(contact({ prenom: "Paul", organisation: "Durand SARL", email: "paul@gmail.com" })), true);
    assert.equal(sansDouteProfessionnel(contact({ prenom: "Paul", email: "paul@durand-sarl.fr" })), true);
    assert.equal(sansDouteProfessionnel(contact({ prenom: "Maman", email: "maman@orange.fr" })), false);
    assert.equal(sansDouteProfessionnel(contact({ prenom: "Dr Petit", telephone: "0145000000" })), false, "un numéro seul ne dit rien");
  });

  test("les boîtes personnelles courantes en France sont reconnues", () => {
    for (const domaine of ["gmail.com", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "laposte.net", "hotmail.fr", "outlook.fr", "yahoo.fr", "icloud.com"]) {
      assert.equal(adressePersonnelle(`x@${domaine}`), true, domaine);
    }
    assert.equal(adressePersonnelle("x@menuiserie-martin.fr"), false);
    assert.equal(adressePersonnelle("x@gmail.com.exemple.fr"), false, "le domaine entier, pas son début");
  });

  test("la recherche regarde les six champs, sans casse ni accent, et rend des RANGS", () => {
    const carnet = [
      contact({ prenom: "Hélène", nom: "Martin", organisation: "Menuiserie Martin", email: "helene@menuiserie-martin.fr" }),
      contact({ prenom: "Paul", nom: "Durand", fonction: "Conducteur de travaux", telephone: "0612345678" }),
      contact({ prenom: "Maman", email: "maman@orange.fr" }),
      // Un nom à accents que RIEN d'autre ne répète sans accent (ni adresse, ni organisation).
      contact({ prenom: "Jérôme", nom: "Lefèvre", telephone: "0700000000" }),
    ];
    assert.deepEqual(rangsVisibles(carnet, "", "tous"), [0, 1, 2, 3]);
    assert.deepEqual(rangsVisibles(carnet, "  helene ", "tous"), [0]);
    assert.deepEqual(rangsVisibles(carnet, "jerome lefevre", "tous"), [3], "sans accent, on trouve le nom accentué");
    assert.deepEqual(rangsVisibles(carnet, "LEFÈVRE", "tous"), [3]);
    assert.deepEqual(rangsVisibles(carnet, "MENUISERIE", "tous"), [0]);
    assert.deepEqual(rangsVisibles(carnet, "travaux", "tous"), [1]);
    assert.deepEqual(rangsVisibles(carnet, "0612", "tous"), [1]);
    assert.deepEqual(rangsVisibles(carnet, "orange", "tous"), [2]);
    assert.deepEqual(rangsVisibles(carnet, "introuvable", "tous"), []);
    // Le tri s'ajoute à la recherche, il ne la remplace pas.
    assert.deepEqual(rangsVisibles(carnet, "", "pro"), [0]);
    assert.deepEqual(rangsVisibles(carnet, "maman", "pro"), []);
    // « Autres » est exactement ce que « Professionnels » laisse : les deux se partagent le carnet.
    assert.deepEqual(rangsVisibles(carnet, "", "perso"), [1, 2, 3]);
    assert.deepEqual(rangsVisibles(carnet, "maman", "perso"), [2]);
    assert.deepEqual(rangsVisibles(carnet, "helene", "perso"), []);
  });

  test("les onglets annoncent des nombres qui s'additionnent", () => {
    const carnet = [
      contact({ prenom: "Hélène", organisation: "Menuiserie Martin", email: "helene@menuiserie-martin.fr" }),
      contact({ prenom: "Paul", email: "paul@durand-sarl.fr" }),
      contact({ prenom: "Maman", email: "maman@orange.fr" }),
      contact({ prenom: "Dr Petit", telephone: "0145000000" }),
    ];
    const comptes = decompteDuCarnet(carnet);
    assert.deepEqual(comptes, { tous: 4, pro: 2, perso: 2 });
    for (const filtre of ["tous", "pro", "perso"] as const) assert.equal(rangsVisibles(carnet, "", filtre).length, comptes[filtre], filtre);
    assert.deepEqual(decompteDuCarnet([]), { tous: 0, pro: 0, perso: 0 });
  });
});

describe("la pastille d'un contact : ses initiales, sa teinte", () => {
  test("la première et la dernière partie du nom", () => {
    assert.equal(initialesDuContact(contact({ prenom: "Hélène", nom: "Martin" })), "HM");
    assert.equal(initialesDuContact(contact({ prenom: "Jean-Pierre", nom: "Martin" })), "JM");
    assert.equal(initialesDuContact(contact({ prenom: "Atelier du Bois" })), "AB", "ni « AD », ni trois lettres");
    assert.equal(initialesDuContact(contact({ organisation: "La Poste" })), "LP");
    assert.equal(initialesDuContact(contact({ prenom: "Maman" })), "M");
    assert.equal(initialesDuContact(contact({ prenom: "élise", nom: "bernard" })), "ÉB");
    assert.equal(initialesDuContact(contact({ organisation: "Mairie de Bayeux" })), "MB", "sans personne, l'organisation");
    assert.equal(initialesDuContact(contact({ prenom: "Marie", nom: "d'Aubigné" })), "MA");
    // Jamais une pastille muette.
    assert.equal(initialesDuContact(contact({ prenom: "…" })), "?");
    assert.equal(initialesDuContact(contact({})), "?");
  });

  test("on nomme la personne ; à défaut, son organisation", () => {
    assert.equal(nomDuContact(contact({ prenom: "Hélène", nom: "Martin", organisation: "Menuiserie Martin" })), "Hélène Martin");
    assert.equal(nomDuContact(contact({ nom: "Durand" })), "Durand");
    assert.equal(nomDuContact(contact({ organisation: "Atelier du Bois" })), "Atelier du Bois");
  });

  test("la teinte vient du nom : la même à chaque affichage, et pas la même pour tout le monde", () => {
    const helene = contact({ prenom: "Hélène", nom: "Martin" });
    assert.equal(teinteDuContact(helene, 6), teinteDuContact({ ...helene, email: "autre@x.fr" }, 6), "elle ne dépend que du nom");
    assert.equal(teinteDuContact(helene, 6), teinteDuContact(contact({ prenom: "HELENE", nom: "MARTIN" }), 6), "ni de la casse, ni des accents");
    const noms = ["Hélène Martin", "Paul Durand", "Karim Benali", "Sophie Colin", "Jérôme Lefèvre", "Nadia Roussel", "Thomas Petit", "Élise Bernard", "Luc Simon", "Dr Delorme"];
    const teintes = noms.map((n) => teinteDuContact(contact({ prenom: n }), 6));
    for (const t of teintes) assert.ok(Number.isInteger(t) && t >= 0 && t < 6, String(t));
    assert.ok(new Set(teintes).size >= 4, `dix contacts se partagent au moins quatre teintes (${[...new Set(teintes)].join(",")})`);
    // Sans nom, l'adresse en tient lieu ; et un nombre de teintes nul ne casse rien.
    assert.ok(teinteDuContact(contact({ email: "x@y.fr" }), 6) < 6);
    assert.equal(teinteDuContact(helene, 0), 0);
  });
});

describe("d'un contact à une piste", () => {
  test("la forme que le CRM sait déjà valider — et sa liste blanche l'accepte telle quelle", () => {
    const valeurs = pisteDuContact(contact({ prenom: "Hélène", nom: "Martin", organisation: "Menuiserie Martin", fonction: "Gérante", email: "helene@menuiserie-martin.fr", telephone: "+33612345678" }));
    assert.deepEqual(valeurs, {
      first_name: "Hélène",
      last_name: "Martin",
      organization: "Menuiserie Martin",
      job_title: "Gérante",
      email: "helene@menuiserie-martin.fr",
      mobile_no: "+33612345678",
    });
    const piste = donneesPiste({ type: "CreerPiste", defaults: valeurs });
    assert.equal(piste.ok, true);
    assert.deepEqual(piste.ok && piste.donnees, { ...valeurs, status: "New" });
    assert.equal(piste.ok && piste.avertissement, undefined, "rien n'est écarté d'un contact propre");
  });

  test("un nom seul tient lieu de prénom : c'est le seul champ qu'une piste exige", () => {
    assert.deepEqual(pisteDuContact(contact({ nom: "Durand", email: "d@x.fr" })), { first_name: "Durand", email: "d@x.fr" });
  });

  test("une organisation sans personne devient une piste à son nom", () => {
    const valeurs = pisteDuContact(contact({ organisation: "Atelier du Bois", telephone: "0231000000" }));
    assert.deepEqual(valeurs, { organization: "Atelier du Bois", mobile_no: "0231000000" });
    const piste = donneesPiste({ type: "CreerPiste", defaults: valeurs });
    assert.equal(piste.ok && piste.donnees.first_name, "Atelier du Bois");
  });

  test("un champ vide n'est pas écrit : pas de piste « sans e-mail » à l'adresse vide", () => {
    const valeurs = pisteDuContact(contact({ prenom: "Paul", telephone: "0612345678" }));
    assert.deepEqual(Object.keys(valeurs).sort(), ["first_name", "mobile_no"]);
  });

  test("un téléphone que Frappe refuserait est écarté par le CRM, et DIT — la piste, elle, est créée", () => {
    const piste = donneesPiste({ type: "CreerPiste", defaults: pisteDuContact(contact({ prenom: "Paul", email: "p@x.fr", telephone: "06 12 34 56 78 (bureau)" })) });
    assert.equal(piste.ok, true);
    assert.equal(piste.ok && "mobile_no" in piste.donnees, false);
    assert.match((piste.ok && piste.avertissement) || "", /téléphone/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("lire le carnet de Google", () => {
  const CARNET = [
    personneGoogle({
      prenom: "Hélène",
      nom: "Martin",
      emails: [{ valeur: "perso@gmail.com" }, { valeur: "helene@menuiserie-martin.fr", principal: true }],
      telephones: [{ valeur: "06 12 34 56 78", canonique: "+33612345678", principal: true }],
      organisations: [{ nom: "Menuiserie Martin", titre: "Gérante", principal: true }],
    }),
    personneGoogle({ affiche: "Atelier du Bois", telephones: [{ valeur: "02 31 00 00 00" }] }),
    personneGoogle({ prenom: "Sans", nom: "Moyen" }),
  ];

  test("⚠️  la requête NOMME ses champs : ni adresse postale, ni anniversaire, ni note ne traversent le réseau", async () => {
    const faux = fauxCarnetGoogle(CARNET);
    await lireCarnetGoogle("jeton-google", faux.transport);
    const u = new URL(faux.appels[0]);
    assert.equal(u.origin + u.pathname, "https://people.googleapis.com/v1/people/me/connections");
    assert.equal(u.searchParams.get("personFields"), "names,emailAddresses,phoneNumbers,organizations");
    assert.equal(CHAMPS_GOOGLE, "names,emailAddresses,phoneNumbers,organizations");
    for (const interdit of ["addresses", "birthdays", "biographies", "photos", "relations", "events", "userDefined", "memberships"]) {
      assert.equal(CHAMPS_GOOGLE.includes(interdit), false, interdit);
    }
    assert.equal(u.searchParams.get("pageSize"), "1000");
    assert.deepEqual(faux.enTetes[0], { Authorization: "Bearer jeton-google", Accept: "application/json" });
  });

  test("l'entrée principale de chaque champ, la forme canonique du numéro, et le nom affiché à défaut", async () => {
    const faux = fauxCarnetGoogle(CARNET);
    const { contacts, tronque } = await lireCarnetGoogle("jeton-google", faux.transport);
    assert.equal(tronque, false);
    assert.deepEqual(contacts, [
      contact({ prenom: "Atelier du Bois", telephone: "02 31 00 00 00" }),
      contact({ prenom: "Hélène", nom: "Martin", organisation: "Menuiserie Martin", fonction: "Gérante", email: "helene@menuiserie-martin.fr", telephone: "+33612345678" }),
    ]);
  });

  test("toutes les pages sont lues, par leur JETON de page — aucune adresse ne vient d'une réponse", async () => {
    const personnes = Array.from({ length: 25 }, (_, i) => personneGoogle({ prenom: `P${String(i).padStart(2, "0")}`, emails: [{ valeur: `p${i}@x.fr` }] }));
    const faux = fauxCarnetGoogle(personnes, { parPage: 10 });
    const { contacts } = await lireCarnetGoogle("jeton-google", faux.transport);
    assert.equal(contacts.length, 25);
    assert.equal(faux.appels.length, 3);
    assert.deepEqual(faux.appels.map((a) => new URL(a).searchParams.get("pageToken")), [null, "10", "20"]);
    for (const a of faux.appels) assert.equal(adresseGoogleSure(a), true, a);
  });

  test("une réponse qui se désigne elle-même comme page suivante ne fait pas tourner sans fin", async () => {
    const faux = fauxCarnetGoogle([personneGoogle({ prenom: "Paul", emails: [{ valeur: "p@x.fr" }] })], { tournerEnRond: true });
    const { contacts } = await lireCarnetGoogle("jeton-google", faux.transport);
    assert.equal(faux.appels.length, 20, "vingt pages, pas une de plus");
    assert.equal(contacts.length, 1, "et les doublons sont retirés");
  });

  test("un carnet démesuré s'arrête, et il le dit", async () => {
    const personnes = Array.from({ length: 2 * CONTACTS_MAX + 1500 }, (_, i) => personneGoogle({ prenom: `P${i}`, emails: [{ valeur: `p${i}@x.fr` }] }));
    const faux = fauxCarnetGoogle(personnes);
    const { contacts, tronque } = await lireCarnetGoogle("jeton-google", faux.transport);
    assert.equal(contacts.length, CONTACTS_MAX);
    assert.equal(tronque, true);
    assert.equal(faux.appels.length, 10, "la lecture s'arrête au double du plafond, sans relire tout le compte");
  });

  test("la lecture arrêtée en route est dite, même si ce qui reste tient sous le plafond", async () => {
    // Un compte plein de doublons : dix mille fiches lues, une seule gardée — et la suite jamais lue.
    const personnes = Array.from({ length: 2 * CONTACTS_MAX + 1500 }, () => personneGoogle({ prenom: "Paul", emails: [{ valeur: "paul@x.fr" }] }));
    const { contacts, tronque } = await lireCarnetGoogle("jeton-google", fauxCarnetGoogle(personnes).transport);
    assert.equal(contacts.length, 1);
    assert.equal(tronque, true, "il restait des pages : on ne dit pas « tout est là »");
    // Outlook : la même promesse.
    const outlook = Array.from({ length: 2 * CONTACTS_MAX + 150 }, () => ({ givenName: "Paul", emailAddresses: [{ address: "paul@x.fr" }] }));
    const faux = fauxCarnetOutlook(outlook);
    const lu = await lireCarnetOutlook(clientGraph("jeton-microsoft", faux.transport));
    assert.equal(lu.contacts.length, 1);
    assert.equal(lu.tronque, true);
    assert.equal(faux.appels.length, 101, "la lecture s'arrête dès qu'elle sait qu'il en reste — sans lire tout le compte");
  });

  test("⚠️  le jeton ne part que vers la lecture du carnet de la personne", () => {
    assert.equal(adresseGoogleSure("https://people.googleapis.com/v1/people/me/connections?personFields=names"), true);
    for (const ailleurs of [
      "https://people.googleapis.com.exemple.fr/v1/people/me/connections",
      "http://people.googleapis.com/v1/people/me/connections",
      "https://jeton@people.googleapis.com/v1/people/me/connections",
      "https://people.googleapis.com/v1/people/c123",
      "https://people.googleapis.com/v1/otherContacts",
      "https://people.googleapis.com/v1/people/me/connections/../../people:batchCreateContacts",
      "https://www.googleapis.com/calendar/v3/users/me/calendarList",
      "pas une adresse",
    ]) {
      assert.equal(adresseGoogleSure(ailleurs), false, ailleurs);
    }
  });

  test("⚠️  l'API non activée chez NOUS n'est pas prise pour un refus de l'organisation de la personne", async () => {
    // La raison est dans le SECOND détail : c'est la forme que Google rend.
    assert.equal(raisonGoogle(GOOGLE_API_NON_ACTIVEE.corps), "SERVICE_DISABLED");
    const faux = fauxCarnetGoogle([]);
    faux.forcer(GOOGLE_API_NON_ACTIVEE);
    const refus = await lireCarnetGoogle("jeton-google", faux.transport).catch((e: unknown) => e);
    assert.ok(refus instanceof ErreurDeFournisseur);
    assert.equal(refus.code, "SERVICE_DISABLED");
    assert.equal(issueDeLecture(refus), "pas_active");
    // L'ancienne forme (celle de l'agenda) dit la même chose.
    assert.equal(raisonGoogle({ error: { errors: [{ reason: "accessNotConfigured" }], status: "PERMISSION_DENIED" } }), "accessNotConfigured");
    assert.equal(issueDeLecture(new ErreurDeFournisseur("requete", 403, "accessNotConfigured")), "pas_active");
  });

  test("chaque refus dit à QUI il revient d'agir", async () => {
    const issue = async (reponse: Parameters<ReturnType<typeof fauxCarnetGoogle>["forcer"]>[0]) => {
      const faux = fauxCarnetGoogle([]);
      faux.forcer(reponse);
      return issueDeLecture(await lireCarnetGoogle("jeton-google", faux.transport).catch((e: unknown) => e));
    };
    // La forme RÉELLE du 401 (relevée le 07/10/2026) : ni `errors`, ni `details`.
    assert.equal(raisonGoogle(GOOGLE_JETON_REFUSE.corps), "UNAUTHENTICATED");
    assert.equal(await issue(GOOGLE_JETON_REFUSE), "accord_requis");
    assert.equal(await issue(GOOGLE_PORTEE_INSUFFISANTE), "accord_requis");
    assert.equal(await issue(GOOGLE_TROP_VITE), "indisponible");
    assert.equal(await issue({ statut: 503, corps: null, attendreS: null }), "indisponible");
    assert.equal(await issue({ statut: 0, corps: null, attendreS: null }), "indisponible", "réseau coupé");
    assert.equal(await issue({ statut: 400, corps: { error: { status: "INVALID_ARGUMENT" } }, attendreS: null }), "refuse");
    assert.equal(issueDeLecture(new Error("autre chose")), "refuse");
    assert.equal(raisonGoogle(null), "");
    assert.equal(raisonGoogle({ error: { details: [null, { reason: 12 }] } }), "");
  });

  test("un mauvais jeton est refusé — le faux carnet ne répond pas à n'importe qui", async () => {
    const faux = fauxCarnetGoogle(CARNET);
    const refus = await lireCarnetGoogle("un-autre-jeton", faux.transport).catch((e: unknown) => e);
    assert.ok(refus instanceof ErreurDeFournisseur);
    assert.equal(refus.nature, "jeton");
  });
});

describe("lire le carnet d'Outlook", () => {
  const CARNET = [
    { givenName: "Hélène", surname: "Martin", displayName: "Hélène Martin", companyName: "Menuiserie Martin", jobTitle: "Gérante", emailAddresses: [{ address: "Helene@Menuiserie-Martin.fr", name: "Hélène" }], mobilePhone: "+33 6 12 34 56 78", businessPhones: ["02 31 00 00 00"] },
    { displayName: "Atelier du Bois", emailAddresses: [], mobilePhone: null, businessPhones: ["02 31 11 11 11"] },
    { givenName: "Sans", surname: "Moyen", emailAddresses: [], businessPhones: [] },
  ];

  test("⚠️  la requête NOMME ses champs, et ne lit que le carnet", async () => {
    const faux = fauxCarnetOutlook(CARNET);
    await lireCarnetOutlook(clientGraph("jeton-microsoft", faux.transport));
    const [methode, adresse] = faux.appels[0].split(" ");
    const u = new URL(adresse);
    assert.equal(methode, "GET");
    assert.equal(u.origin + u.pathname, "https://graph.microsoft.com/v1.0/me/contacts");
    assert.equal(u.searchParams.get("$select"), CHAMPS_MICROSOFT);
    assert.equal(CHAMPS_MICROSOFT, "givenName,surname,displayName,companyName,jobTitle,emailAddresses,mobilePhone,businessPhones");
    for (const interdit of ["homeAddress", "businessAddress", "birthday", "personalNotes", "spouseName", "children", "homePhones", "imAddresses"]) {
      assert.equal(CHAMPS_MICROSOFT.includes(interdit), false, interdit);
    }
    assert.equal(faux.appels.every((a) => a.startsWith("GET ")), true, "aucune écriture");
  });

  test("le portable avant le fixe, le nom affiché à défaut, l'adresse en minuscules", async () => {
    const faux = fauxCarnetOutlook(CARNET);
    const { contacts, tronque } = await lireCarnetOutlook(clientGraph("jeton-microsoft", faux.transport));
    assert.equal(tronque, false);
    assert.deepEqual(contacts, [
      contact({ prenom: "Atelier du Bois", telephone: "02 31 11 11 11" }),
      contact({ prenom: "Hélène", nom: "Martin", organisation: "Menuiserie Martin", fonction: "Gérante", email: "helene@menuiserie-martin.fr", telephone: "+33 6 12 34 56 78" }),
    ]);
  });

  test("toutes les pages sont lues", async () => {
    const contacts = Array.from({ length: 250 }, (_, i) => ({ givenName: `P${String(i).padStart(3, "0")}`, emailAddresses: [{ address: `p${i}@x.fr` }] }));
    const faux = fauxCarnetOutlook(contacts);
    const lu = await lireCarnetOutlook(clientGraph("jeton-microsoft", faux.transport));
    assert.equal(lu.contacts.length, 250);
    assert.equal(faux.appels.length, 3, "cent par page");
  });

  test("un compte sans boîte n'a pas de carnet ; un accès refusé demande un accord", async () => {
    const issue = async (reponse: Parameters<ReturnType<typeof fauxCarnetOutlook>["forcer"]>[0]) => {
      const faux = fauxCarnetOutlook([]);
      faux.forcer(reponse);
      return issueDeLecture(await lireCarnetOutlook(clientGraph("jeton-microsoft", faux.transport)).catch((e: unknown) => e));
    };
    assert.equal(await issue(OUTLOOK_SANS_BOITE), "sans_boite");
    assert.equal(await issue(OUTLOOK_ACCES_REFUSE), "accord_requis");
    assert.equal(await issue({ statut: 429, corps: null, attendreS: 10 }), "indisponible");
    assert.equal(await issue({ statut: 503, corps: null, attendreS: null }), "indisponible");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("⚠️  une autorisation PONCTUELLE : rien n'est demandé qui permette de revenir", () => {
  const BASE = { clientId: "client", retour: "https://node-os.fr/api/auth/google/callback", etat: "gagenda.abc", defi: "defi" };

  test("Google : « online », et la seule lecture des contacts", () => {
    const portees = LIAISONS.google.portees({ usage: "contacts" });
    assert.deepEqual(portees, ["openid", "email", "https://www.googleapis.com/auth/contacts.readonly"]);
    const q = new URL(LIAISONS.google.adresse({ ...BASE, portees, usage: "contacts" })).searchParams;
    assert.equal(q.get("access_type"), "online", "« offline » rendrait un jeton de renouvellement");
    assert.equal(q.get("scope"), "openid email https://www.googleapis.com/auth/contacts.readonly");
    assert.equal(q.get("prompt"), "select_account");
    assert.equal(q.get("include_granted_scopes"), "false", "pas l'agenda que ce compte aurait déjà accordé");
    assert.equal(q.get("code_challenge_method"), "S256");
    assert.equal(q.get("state"), "gagenda.abc");
  });

  test("Google : ni l'écriture des contacts, ni les « autres contacts », ni l'agenda", () => {
    const demande = LIAISONS.google.portees({ usage: "contacts" }).join(" ");
    assert.equal(/auth\/contacts(\s|$)/.test(demande), false, "« contacts » tout court ouvre l'écriture");
    assert.equal(/contacts\.other|directory|calendar|gmail|drive/.test(demande), false);
    assert.equal(google.PORTEE_CONTACTS, "https://www.googleapis.com/auth/contacts.readonly");
  });

  test("Google : la liaison de l'agenda, elle, n'a pas bougé — et ne demande pas les contacts", () => {
    const portees = LIAISONS.google.portees({ usage: "agenda" });
    assert.deepEqual(portees, google.porteesDemandees());
    assert.equal(portees.join(" ").includes("contacts"), false);
    const q = new URL(LIAISONS.google.adresse({ ...BASE, portees, usage: "agenda" })).searchParams;
    assert.equal(q.get("access_type"), "offline");
    assert.equal(q.get("prompt"), "consent select_account");
    assert.equal(q.get("scope"), google.porteesDemandees().join(" "));
    // Sans usage : l'agenda, comme avant qu'il y en ait deux.
    assert.equal(new URL(LIAISONS.google.adresse({ ...BASE, portees })).searchParams.get("access_type"), "offline");
  });

  test("Microsoft : la lecture des contacts, de quoi savoir qui se présente — et PAS « offline_access »", () => {
    const portees = LIAISONS.microsoft.portees({ usage: "contacts" });
    assert.deepEqual(portees, ["openid", "profile", "email", "https://graph.microsoft.com/Contacts.Read"]);
    assert.equal(portees.includes("offline_access"), false, "sans lui, Microsoft ne remet aucun jeton de renouvellement");
    assert.deepEqual(porteesPonctuelles("contacts"), portees);
    const q = new URL(LIAISONS.microsoft.adresse({ ...BASE, retour: "https://node-os.fr/api/auth/microsoft/callback", etat: "m365.abc", portees, usage: "contacts" })).searchParams;
    assert.equal(q.get("scope"), "openid profile email https://graph.microsoft.com/Contacts.Read");
  });

  test("Microsoft : relire son carnet ne redemande ni l'agenda ni l'envoi déjà accordés", () => {
    const deja = ["Calendars.ReadWrite", "Mail.Send", "User.Read"];
    assert.deepEqual(porteesPour("contacts", deja), porteesPonctuelles("contacts"));
    assert.equal(/Calendars|Mail|User\.Read|ReadWrite/.test(LIAISONS.microsoft.portees({ usage: "contacts", dejaAccordees: deja }).join(" ")), false);
  });

  test("⚠️  Microsoft : relier son agenda ou sa boîte ne redemande JAMAIS la lecture des contacts", () => {
    // Même si un jeton l'a portée un jour : rien n'en est gardé, rien ne s'en redemande d'office.
    const deja = ["Calendars.ReadWrite", "Contacts.Read", "Mail.Send", "User.Read"];
    for (const usage of ["agenda", "courrier"] as const) {
      const portees = porteesPour(usage, deja);
      assert.equal(portees.some((p) => /Contacts/i.test(p)), false, usage);
      assert.equal(portees.includes("offline_access"), true, `${usage} : une liaison durable garde de quoi se renouveler`);
    }
    // (« email » contient « mail » : on cherche l'autorisation Graph, point compris.)
    assert.equal(porteesPour("agenda", []).some((p) => /Contacts\.|Mail\./.test(p)), false);
  });

  test("Microsoft : jamais l'écriture des contacts, ni ceux des autres", () => {
    const contacts = CAPACITES.find((c) => c.id === "contacts")!;
    assert.deepEqual(contacts.portees, ["Contacts.Read"]);
    assert.equal(contacts.ponctuelle, true);
    assert.equal(contacts.reglage, "MICROSOFT365_CONTACTS_ESPACES");
    assert.equal(/ReadWrite|Shared|People|Directory/.test(contacts.portees.join(" ")), false);
    // Une seule fonction est ponctuelle : les deux autres gardent leur liaison.
    assert.deepEqual(CAPACITES.filter((c) => c.ponctuelle).map((c) => c.id), ["contacts"]);
    assert.equal(PORTEES_DE_BASE.includes("offline_access"), true);
  });

  test("l'administrateur approuve ce qui est ouvert à l'entreprise — les contacts seulement s'ils le sont", () => {
    assert.equal(porteesDApprobation(["agenda", "contacts"]).includes("https://graph.microsoft.com/Contacts.Read"), true);
    assert.equal(porteesDApprobation(["agenda", "courrier"]).some((p) => /Contacts/.test(p)), false);
  });

  test("l'usage « contacts » est de ceux qu'une liaison peut porter, et la base l'admet", () => {
    assert.equal(USAGES.includes("contacts"), true);
    const sql = lire("migrations/063_contacts_imports.up.sql");
    assert.match(sql, /CHECK \(usage IN \('agenda', 'courrier', 'contacts'\)\)/);
    // Le retour arrière retire les liaisons « contacts » AVANT de resserrer la contrainte.
    const retour = lire("migrations/063_contacts_imports.down.sql");
    assert.ok(retour.indexOf("DELETE FROM comptes_relies_etats WHERE usage = 'contacts'") < retour.indexOf("ADD CONSTRAINT"));
    assert.match(retour, /CHECK \(usage IN \('agenda', 'courrier'\)\)/);
  });
});

describe("l'échange du code, pour un accès qui ne servira qu'une fois", () => {
  const enBase64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jetonIdentite = (charge: Record<string, unknown>) => `${enBase64({ alg: "RS256" })}.${enBase64(charge)}.signature`;
  const DEMANDE = { clientId: "client", clientSecret: "secret", code: "code", retour: "https://node-os.fr/retour", verificateur: "verificateur" };

  const reponseGoogle = (o: { scope: string; refresh?: string }) => async () => ({
    statut: 200,
    corps: {
      access_token: "acces-google",
      expires_in: 3599,
      scope: o.scope,
      token_type: "Bearer",
      id_token: jetonIdentite({ sub: "108000000000000000001", email: "Helene@Gmail.com", name: "Hélène Martin" }),
      ...(o.refresh ? { refresh_token: o.refresh } : {}),
    },
  });

  test("Google, ponctuel : accepté SANS jeton de renouvellement et sans l'agenda — c'est ce qu'on a demandé", async () => {
    const { jetons, identite } = await google.echangerCode(DEMANDE, reponseGoogle({ scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/contacts.readonly" }), "ponctuel");
    assert.equal(jetons.acces, "acces-google");
    assert.equal(jetons.rafraichissement, null);
    assert.equal(google.contactsAccordes(jetons.portees), true);
    assert.equal(identite.compte, "helene@gmail.com");
  });

  test("Google, durable : les deux exigences de la liaison de l'agenda tiennent toujours", async () => {
    const sansRenouvellement = await google.echangerCode(DEMANDE, reponseGoogle({ scope: google.PORTEE_AGENDA })).catch((e: unknown) => e);
    assert.ok(sansRenouvellement instanceof RefusDeJeton);
    assert.equal(sansRenouvellement.code, "sans_renouvellement");
    const sansAgenda = await google.echangerCode(DEMANDE, reponseGoogle({ scope: google.PORTEE_CONTACTS, refresh: "renouvellement" })).catch((e: unknown) => e);
    assert.ok(sansAgenda instanceof RefusDeJeton);
    assert.equal(sansAgenda.code, "agenda_refuse");
  });

  test("Google : la personne peut décocher la lecture des contacts — et on le voit", () => {
    assert.equal(google.contactsAccordes(["openid", "https://www.googleapis.com/auth/userinfo.email"]), false);
    assert.equal(google.contactsAccordes(["https://www.googleapis.com/auth/contacts"]), false, "l'écriture n'est pas la lecture qu'on a demandée");
    assert.equal(lectureAccordee("google", ["openid", google.PORTEE_CONTACTS]), true);
    assert.equal(lectureAccordee("google", [google.PORTEE_AGENDA]), false);
  });

  const reponseMicrosoft = (o: { scope: string; refresh?: string }) => async () => ({
    statut: 200,
    corps: {
      access_token: "acces-microsoft",
      expires_in: 3599,
      scope: o.scope,
      token_type: "Bearer",
      id_token: jetonIdentite({ tid: "11111111-2222-4333-8444-555555555555", oid: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", preferred_username: "Helene@Menuiserie-Martin.fr", name: "Hélène Martin" }),
      ...(o.refresh ? { refresh_token: o.refresh } : {}),
    },
  });

  test("Microsoft, ponctuel : accepté sans jeton de renouvellement ; durable : refusé", async () => {
    const { jetons, identite } = await microsoft.echangerCode(DEMANDE, reponseMicrosoft({ scope: "openid profile email https://graph.microsoft.com/Contacts.Read" }), "ponctuel");
    assert.equal(jetons.rafraichissement, null);
    assert.equal(identite.compte, "helene@menuiserie-martin.fr");
    assert.equal(lectureAccordee("microsoft", jetons.portees), true);
    const durable = await microsoft.echangerCode(DEMANDE, reponseMicrosoft({ scope: "Calendars.ReadWrite" })).catch((e: unknown) => e);
    assert.ok(durable instanceof RefusDeJeton);
    assert.equal(durable.code, "sans_renouvellement");
  });

  test("Microsoft : l'autorisation se reconnaît sous ses deux écritures, et pas sous celle d'une autre", () => {
    assert.equal(lectureAccordee("microsoft", ["Contacts.Read"]), true);
    assert.equal(lectureAccordee("microsoft", ["https://graph.microsoft.com/contacts.read"]), true);
    assert.equal(lectureAccordee("microsoft", ["Calendars.ReadWrite", "Mail.Send"]), false);
    assert.equal(lectureAccordee("microsoft", ["Contacts.Read.Shared"]), false);
    assert.equal(lectureAccordee("microsoft", []), false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("au retour : lire une fois, déposer, et ne rien garder de l'accès", () => {
  const DEMANDE = { tenantId: "t", userId: "u", fournisseur: "google" as const, jeton: "jeton-secret-a-ne-jamais-ecrire", portees: [google.PORTEE_CONTACTS], compte: "helene@gmail.com" };
  const UN = contact({ prenom: "Paul", email: "p@x.fr" });

  const moyens = (lecture: () => Promise<{ contacts: ReturnType<typeof contact>[]; tronque: boolean }>) => {
    const deposes: unknown[] = [];
    const lus: Array<{ fournisseur: string; jeton: string }> = [];
    return {
      deposes,
      lus,
      moyens: {
        lire: {
          google: async (jeton: string) => (lus.push({ fournisseur: "google", jeton }), lecture()),
          microsoft: async (jeton: string) => (lus.push({ fournisseur: "microsoft", jeton }), lecture()),
        },
        deposer: async (o: unknown) => void deposes.push(o),
      },
    };
  };

  test("le carnet lu est déposé pour la personne, chez son fournisseur — sans le jeton", async () => {
    const m = moyens(async () => ({ contacts: [UN], tronque: true }));
    assert.equal(await lireEtDeposerLeCarnet(DEMANDE, m.moyens), "pret");
    assert.deepEqual(m.lus, [{ fournisseur: "google", jeton: DEMANDE.jeton }]);
    assert.deepEqual(m.deposes, [{ tenantId: "t", userId: "u", fournisseur: "google", compte: "helene@gmail.com", contacts: [UN], tronque: true }]);
    assert.equal(JSON.stringify(m.deposes).includes(DEMANDE.jeton), false);
  });

  test("⚠️  autorisation décochée : rien n'est lu, rien n'est déposé", async () => {
    const m = moyens(async () => ({ contacts: [UN], tronque: false }));
    assert.equal(await lireEtDeposerLeCarnet({ ...DEMANDE, portees: ["openid", "email"] }, m.moyens), "contacts_refuses");
    assert.deepEqual(m.lus, []);
    assert.deepEqual(m.deposes, []);
  });

  test("le bon lecteur pour le bon fournisseur", async () => {
    const m = moyens(async () => ({ contacts: [UN], tronque: false }));
    assert.equal(await lireEtDeposerLeCarnet({ ...DEMANDE, fournisseur: "microsoft", portees: ["Contacts.Read"] }, m.moyens), "pret");
    assert.deepEqual(m.lus.map((l) => l.fournisseur), ["microsoft"]);
    assert.equal((m.deposes[0] as { fournisseur: string }).fournisseur, "microsoft");
  });

  test("un carnet vide ne laisse rien derrière lui", async () => {
    const m = moyens(async () => ({ contacts: [], tronque: false }));
    assert.equal(await lireEtDeposerLeCarnet(DEMANDE, m.moyens), "vide");
    assert.deepEqual(m.deposes, []);
  });

  test("un refus du fournisseur devient une issue de NOTRE liste, et rien n'est déposé", async () => {
    for (const [erreur, attendu] of [
      [new ErreurDeFournisseur("requete", 403, "SERVICE_DISABLED"), "pas_active"],
      [new ErreurDeFournisseur("droit", 403, "PERMISSION_DENIED"), "accord_requis"],
      [new ErreurDeFournisseur("boite", 404, "MailboxNotEnabledForRESTAPI"), "sans_boite"],
      [new ErreurDeFournisseur("trop", 429, ""), "indisponible"],
      [new Error("inattendu"), "refuse"],
    ] as const) {
      const m = moyens(async () => {
        throw erreur;
      });
      const erreurs: string[] = [];
      const origine = console.error;
      console.error = (...a: unknown[]) => void erreurs.push(a.map(String).join(" "));
      try {
        assert.equal(await lireEtDeposerLeCarnet(DEMANDE, m.moyens), attendu);
      } finally {
        console.error = origine;
      }
      assert.deepEqual(m.deposes, []);
      // ⚠️  Ce qui se journalise ne porte ni le jeton, ni l'adresse du compte.
      assert.equal(erreurs.join("\n").includes(DEMANDE.jeton), false);
      assert.equal(erreurs.join("\n").includes(DEMANDE.compte), false);
      // Ce qui casse chez NOUS est journalisé ; ce qui tient à la personne ou au réseau ne l'est pas.
      assert.equal(erreurs.length > 0, attendu === "pas_active" || attendu === "refuse", attendu);
    }
  });

  test("⚠️  dans le retour partagé, le carnet est lu AVANT tout enregistrement de compte — et l'échange est ponctuel", () => {
    const retour = lire("src/lib/comptes-relies/retour.ts");
    const contacts = retour.indexOf('if (usage === "contacts") {');
    const enregistrement = retour.indexOf("await enregistrerCompte(");
    assert.ok(contacts > 0 && enregistrement > 0);
    assert.ok(contacts < enregistrement, "enregistrer d'abord remplacerait la liaison de l'agenda par un jeton qui ne sait que lire des contacts");
    // La branche REND : rien de ce qui suit (compte, boîte, miroir) n'est atteint.
    assert.match(retour.slice(contacts, enregistrement), /return vers\(\s*await lireEtDeposerLeCarnet\(/);
    assert.match(retour, /ponctuel: usage === "contacts",/);
    // …et ce mot arrive jusqu'à l'échange, chez les deux fournisseurs.
    assert.equal((lire("src/lib/comptes-relies/liaisons.ts").match(/echangerCode\(o, undefined, o\.ponctuel \? "ponctuel" : "durable"[,)]/g) ?? []).length, 2);
    // Relu au retour : l'import a pu être refermé entre le départ et le retour.
    assert.match(retour, /if \(usage === "contacts"\) return contactsOuverts\(fournisseur, tenantId\);/);
    // Et la personne revient sur l'écran de relecture, pas sur celui de l'agenda.
    assert.match(retour, /usage === "contacts"\s*\? tenantUrl\(site, `\/ia\/connecteurs\/contacts\?\$\{fournisseur\}=\$\{issue\}`\)/);
  });

  test("hors des tests, chaque fournisseur est lu par SON lecteur", () => {
    assert.match(
      lire("src/lib/contacts/import.ts"),
      /google: \(jeton\) => lireCarnetGoogle\(jeton\),\s*microsoft: \(jeton\) => lireCarnetOutlook\(clientGraph\(jeton\)\),/,
    );
  });

  test("rien, dans l'import, ne touche aux comptes reliés ni ne garde un jeton", () => {
    for (const fichier of ["src/lib/contacts/import.ts", "src/lib/contacts/depot.ts", "src/lib/contacts/lecture.ts", "src/lib/contacts/etat.ts"]) {
      const code = lire(fichier).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      assert.equal(/enregistrerCompte|comptes_relies\b|chiffrer|rafraichissement/.test(code), false, fichier);
    }
    const sql = lire("migrations/063_contacts_imports.up.sql").replace(/--.*$/gm, "");
    assert.equal(/jeton|token|secret/i.test(sql), false, "la table du carnet n'a pas de colonne pour un jeton");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("ajouter les contacts cochés : l'un après l'autre, sans s'acharner", () => {
  const CARNET = Array.from({ length: 12 }, (_, i) => contact({ prenom: `P${i}`, email: `p${i}@x.fr` }));
  const ok = async () => ({ ok: true, message: "Piste ajoutée." });

  test("chaque contact part sous la forme d'une piste, dans l'ordre demandé, et dit son sort au fur et à mesure", async () => {
    const recus: Record<string, string>[] = [];
    const sorts: Array<[number, string, number]> = [];
    const bilan = await ajouterLesPistes({
      lot: [3, 0, 7],
      contacts: CARNET,
      creer: async (valeurs) => {
        recus.push(valeurs);
        return valeurs.email === "p0@x.fr" ? { ok: true, existant: true, message: "Déjà dans vos pistes." } : { ok: true, message: "Piste ajoutée." };
      },
      surSort: (rang, sort, faits) => void sorts.push([rang, sort.etat, faits]),
    });
    assert.deepEqual(recus, [3, 0, 7].map((i) => pisteDuContact(CARNET[i])));
    assert.deepEqual(sorts, [
      [3, "ajoutee", 1],
      [0, "deja", 2],
      [7, "ajoutee", 3],
    ]);
    assert.deepEqual(bilan, { ajoutees: 2, deja: 1, refusees: 0, arret: null, nonTentes: 0 });
  });

  test("un refus n'arrête pas la suite, et garde le motif du CRM tel quel", async () => {
    const sorts = new Map<number, { etat: string; message: string }>();
    const bilan = await ajouterLesPistes({
      lot: [0, 1, 2, 3],
      contacts: CARNET,
      creer: async (valeurs) => (valeurs.email === "p1@x.fr" ? { ok: false, message: "La piste n'a pas été ajoutée : numéro refusé." } : ok()),
      surSort: (rang, sort) => void sorts.set(rang, sort),
    });
    assert.deepEqual(bilan, { ajoutees: 3, deja: 0, refusees: 1, arret: null, nonTentes: 0 });
    assert.deepEqual(sorts.get(1), { etat: "refusee", message: "La piste n'a pas été ajoutée : numéro refusé." });
  });

  test("⚠️  cinq refus DE SUITE arrêtent tout : la cause est commune, insister ferait bloquer l'adresse", async () => {
    let appels = 0;
    const bilan = await ajouterLesPistes({
      lot: CARNET.map((_, i) => i),
      contacts: CARNET,
      creer: async () => {
        appels += 1;
        return { ok: false, message: "Le serveur demande de ralentir." };
      },
    });
    assert.equal(REFUS_DE_SUITE_MAX, 5);
    assert.equal(appels, 5, "pas un appel de plus");
    assert.deepEqual(bilan, { ajoutees: 0, deja: 0, refusees: 5, arret: "refus", nonTentes: 7 });
  });

  test("…mais des refus épars ne l'arrêtent pas : une réussite remet le compte à zéro", async () => {
    // Quatre refus, une réussite, quatre refus, une réussite, deux refus : jamais cinq de suite.
    const refuses = new Set([0, 1, 2, 3, 5, 6, 7, 8, 10, 11]);
    let appels = 0;
    const bilan = await ajouterLesPistes({
      lot: CARNET.map((_, i) => i),
      contacts: CARNET,
      creer: async (valeurs) => {
        appels += 1;
        return refuses.has(Number(valeurs.first_name.slice(1))) ? { ok: false, message: "refusé" } : ok();
      },
    });
    assert.equal(appels, 12);
    assert.deepEqual(bilan, { ajoutees: 2, deja: 0, refusees: 10, arret: null, nonTentes: 0 });
  });

  test("« déjà dans vos pistes » n'est pas un refus : il ne rapproche pas de l'arrêt", async () => {
    const bilan = await ajouterLesPistes({ lot: CARNET.map((_, i) => i), contacts: CARNET, creer: async () => ({ ok: true, existant: true, message: "Déjà là." }) });
    assert.deepEqual(bilan, { ajoutees: 0, deja: 12, refusees: 0, arret: null, nonTentes: 0 });
  });

  test("la personne arrête : le contact en cours finit, le suivant n'est pas tenté", async () => {
    let appels = 0;
    const bilan = await ajouterLesPistes({
      lot: [0, 1, 2, 3, 4],
      contacts: CARNET,
      creer: async () => {
        appels += 1;
        return ok();
      },
      arretDemande: () => appels >= 2,
    });
    assert.equal(appels, 2);
    assert.deepEqual(bilan, { ajoutees: 2, deja: 0, refusees: 0, arret: "demande", nonTentes: 3 });
  });

  test("une création qui lève n'interrompt pas le lot : c'est un refus, avec sa cause", async () => {
    const sorts = new Map<number, { etat: string; message: string }>();
    const bilan = await ajouterLesPistes({
      lot: [0, 1],
      contacts: CARNET,
      creer: async (valeurs) => {
        if (valeurs.email === "p0@x.fr") throw new Error("réseau coupé");
        return ok();
      },
      surSort: (rang, sort) => void sorts.set(rang, sort),
    });
    assert.deepEqual(bilan, { ajoutees: 1, deja: 0, refusees: 1, arret: null, nonTentes: 0 });
    assert.deepEqual(sorts.get(0), { etat: "refusee", message: "La piste n'a pas été ajoutée : réseau coupé" });
  });

  test("un rang qui n'est pas dans le carnet ne crée rien", async () => {
    let appels = 0;
    const dits: string[] = [];
    const bilan = await ajouterLesPistes({ lot: [99], contacts: CARNET, creer: async () => ((appels += 1), ok()), surSort: (_rang, sort) => void dits.push(sort.message) });
    assert.equal(appels, 0);
    assert.equal(bilan.refusees, 1);
    // …et le dit dans nos mots, pas dans ceux d'une erreur de programme.
    assert.deepEqual(dits, ["Ce contact n'est plus dans le carnet relu."]);
  });

  test("⚠️  un refus n'est pas définitif : le contact reste à ajouter ; ce qui est dans le CRM ne l'est plus", () => {
    assert.equal(estRegle(undefined), false);
    assert.equal(estRegle({ etat: "refusee", message: "" }), false);
    assert.equal(estRegle({ etat: "ajoutee", message: "" }), true);
    assert.equal(estRegle({ etat: "deja", message: "" }), true);
    const sorts = new Map([
      [2, { etat: "ajoutee" as const, message: "" }],
      [5, { etat: "refusee" as const, message: "" }],
      [7, { etat: "deja" as const, message: "" }],
      // Un sort resté d'un contact décoché depuis ne le fait pas revenir.
      [9, { etat: "refusee" as const, message: "" }],
    ]);
    assert.deepEqual(resteAAjouter(new Set([8, 7, 5, 2, 1]), sorts), [1, 5, 8], "dans l'ordre du carnet, refus compris");
  });

  test("ce que l'écran dit ensuite : le fait d'abord, puis ce qu'il y a à faire", () => {
    const b = (o: Partial<{ ajoutees: number; deja: number; refusees: number; arret: "demande" | "refus" | null; nonTentes: number }>) => ({
      ajoutees: 0,
      deja: 0,
      refusees: 0,
      arret: null,
      nonTentes: 0,
      ...o,
    });
    // Tout est entré : vert, et rien à faire.
    assert.deepEqual(presenterLeBilan(b({ ajoutees: 3 }), 0), { ton: "ok", titre: "3 contacts ajoutés à vos pistes", detail: "" });
    assert.deepEqual(presenterLeBilan(b({ ajoutees: 1 }), 0), { ton: "ok", titre: "1 contact ajouté à vos pistes", detail: "" });
    assert.deepEqual(presenterLeBilan(b({ ajoutees: 5, deja: 2 }), 0), {
      ton: "ok",
      titre: "5 contacts ajoutés à vos pistes",
      detail: "2 y étaient déjà : rien n'a été dédoublé.",
    });
    // Tout était déjà là : ce n'est pas un échec.
    assert.deepEqual(presenterLeBilan(b({ deja: 4 }), 0), { ton: "ok", titre: "Ces contacts étaient déjà dans vos pistes", detail: "Rien n'a été dédoublé." });
    assert.equal(presenterLeBilan(b({ deja: 1 }), 0).titre, "Ce contact était déjà dans vos pistes");
    // Une partie est entrée, une autre non : ambre, et la consigne.
    const mitige = presenterLeBilan(b({ ajoutees: 5, deja: 1, refusees: 1 }), 1);
    assert.equal(mitige.ton, "mitige");
    assert.equal(mitige.titre, "5 contacts ajoutés, 1 refusé");
    assert.equal(mitige.detail, "1 y était déjà : rien n'a été dédoublé. Le motif est écrit sous le contact refusé. Il reste coché : corrigez, puis réessayez.");
    assert.match(presenterLeBilan(b({ ajoutees: 2, refusees: 3 }), 3).detail, /sous chaque contact refusé\. Ils restent cochés/);
    // ⚠️  Les refusés restent cochés, et la consigne le dit : on ne le redit pas par « il en reste ».
    assert.equal(/reste à ajouter|restent à ajouter/.test(mitige.detail), false);
    // …sauf s'il en reste D'AUTRES (un carnet qui dépassait le lot).
    assert.match(presenterLeBilan(b({ ajoutees: 299, refusees: 1 }), 41).detail, /41 contacts cochés restent à ajouter\.$/);
    assert.match(presenterLeBilan(b({ ajoutees: 300 }), 40).detail, /^40 contacts cochés restent à ajouter\.$/);
    // Rien n'est entré : rouge.
    assert.deepEqual(presenterLeBilan(b({ refusees: 2 }), 2), {
      ton: "erreur",
      titre: "Aucun contact n'a pu être ajouté",
      detail: "Le motif est écrit sous chaque contact refusé. Ils restent cochés : corrigez, puis réessayez.",
    });
    assert.equal(presenterLeBilan(b({ refusees: 1 }), 1).titre, "Ce contact n'a pas pu être ajouté");
    // Des contacts déjà là et un refus : rien d'ajouté, mais ce n'est pas « aucun n'a pu ».
    const dejaEtRefus = presenterLeBilan(b({ deja: 2, refusees: 1 }), 1);
    assert.equal(dejaEtRefus.ton, "mitige");
    assert.match(dejaEtRefus.detail, /^2 contacts étaient déjà dans vos pistes\./);
    // L'ajout s'est arrêté de lui-même : rouge, la cause, et ce qui reste.
    const arrete = presenterLeBilan(b({ ajoutees: 2, refusees: 5, arret: "refus", nonTentes: 40 }), 45);
    assert.equal(arrete.ton, "erreur");
    assert.equal(arrete.titre, "L'ajout s'est arrêté après 5 refus de suite");
    assert.match(arrete.detail, /^2 contacts ajoutés avant l'arrêt\. Quand tout est refusé, la cause est la même pour tous/);
    assert.match(arrete.detail, /45 contacts cochés restent à ajouter\.$/);
    assert.equal(presenterLeBilan(b({ refusees: 5, arret: "refus", nonTentes: 7 }), 12).detail.startsWith("Quand tout est refusé"), true);
    // La personne a arrêté : ambre, et ce qui reste.
    const stoppe = presenterLeBilan(b({ ajoutees: 2, arret: "demande", nonTentes: 3 }), 3);
    assert.deepEqual(stoppe, { ton: "mitige", titre: "Arrêté : 2 contacts ajoutés à vos pistes", detail: "3 contacts cochés restent à ajouter." });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("les routes et l'écran", () => {
  test("le départ : la personne connectée, son usage noté avec l'état, et le refus AVANT de partir", () => {
    const route = lire("src/app/api/contacts/[fournisseur]/lire/route.ts");
    assert.match(route, /const garde = await requireSession\(\);/);
    assert.match(route, /\(await fournisseursDeContactsPour\(session\)\)\.includes\(fournisseur\)/);
    assert.match(route, /liaison\.portees\(\{ usage: "contacts" \}\)/);
    assert.equal((route.match(/usage: "contacts"/g) ?? []).length, 3, "les portées, l'état gardé en base, l'adresse");
    // Aucun paramètre ne dit « pour qui » : chacun ne lit que le sien.
    assert.equal(/searchParams|request\.json|nextUrl/.test(route), false);
    assert.ok(route.indexOf("fournisseursDeContactsPour") < route.indexOf("ouvrirLiaison("), "le refus précède le départ");
    assert.match(route, /enforceRateLimit\("connecteurs", session\.userId\)/);
  });

  test("effacer son carnet : le sien, tout de suite, même si l'import a été refermé", () => {
    const route = lire("src/app/api/contacts/[fournisseur]/route.ts");
    assert.match(route, /export async function DELETE/);
    assert.match(route, /await retirerCarnet\(session\.tenantId, session\.userId, fournisseur\);/);
    assert.equal(/contactsOuverts|fournisseursDeContacts/.test(route), false, "refermer l'import ne doit pas empêcher de retirer ce qu'on a lu");
    assert.equal(/export async function (GET|POST|PUT)/.test(route), false, "le carnet ne se lit pas par une route : la page le rend");
  });

  test("la page de relecture ne sert que le carnet de la personne connectée", () => {
    const page = lire("src/app/(shell)/ia/connecteurs/contacts/page.tsx");
    assert.match(page, /carnetDe\(session\.tenantId, session\.userId, fournisseur\)/);
    assert.match(page, /if \(!\(await pistesOuvertesA\(session\)\)\) redirect\("\/ia\/connecteurs"\);/);
    const depot = lire("src/lib/contacts/depot.ts");
    // Chaque lecture filtre sur la personne ET sur l'échéance.
    assert.equal((depot.match(/WHERE user_id = \$1 AND (fournisseur = \$2 AND )?expire_le > now\(\)/g) ?? []).length, 2);
  });

  test("⚠️  rien n'est coché d'avance, et une piste se crée avec la session de la personne", () => {
    const ecran = lire("src/components/ia/contacts-import.tsx");
    assert.match(ecran, /const \[coches, setCoches\] = useState<ReadonlySet<number>>\(new Set\(\)\);/);
    // Par défaut, c'est le CRM — avec la session de la personne — qui crée ; seule la planche de charte en passe un faux.
    assert.match(ecran, /const creerUnePiste = \(valeurs: Record<string, string>\): Promise<ResultatDeCreation> => executerProposition\(\{ type: "CreerPiste", defaults: valeurs \}\);/);
    assert.match(ecran, /creer = creerUnePiste,/);
    assert.equal((ecran.match(/executerProposition\(/g) ?? []).length, 1);
    assert.equal(/creer=\{/.test(lire("src/app/(shell)/ia/connecteurs/contacts/page.tsx")), false, "la vraie page ne remplace jamais la création");
    // Une fiche refusée reste cochée et se réessaie ; seule une fiche réglée se fige.
    assert.match(ecran, /const regle = estRegle\(sort\);/);
    assert.match(ecran, /disabled=\{regle \|\| occupe\}/);
    assert.match(ecran, /const restantsCoches = resteAAjouter\(coches, sorts\);/);
    // Pas de route du launcher pour créer : ce serait écrire avec le compte de service.
    assert.equal(/fetch\(`?\/api\/(?!contacts\/)/.test(ecran), false);
    assert.equal((ecran.match(/fetch\(/g) ?? []).length, 1, "un seul appel : effacer le carnet");
    assert.match(ecran, /method: "DELETE"/);
    // Au-delà de quelques fiches, le geste est redit avant d'être fait — en place, pas dans une boîte du navigateur.
    assert.match(ecran, /if \(lot\.length > SANS_CONFIRMATION\) setDemande\("ajout"\);\s*else void ajouter\(\);/);
    assert.equal(/window\.confirm|window\.alert/.test(ecran), false);
    // « Sélectionner les professionnels » est un geste de la personne : rien n'est coché au montage.
    assert.match(ecran, /<Button onClick=\{cocherLesProfessionnels\}>/);
    assert.equal((ecran.match(/cocherLesProfessionnels/g) ?? []).length, 2, "défini, et appelé par un seul bouton");
  });

  test("le bloc n'existe pas là où l'import est fermé, et « pas encore » le dit à sa place", () => {
    const ecran = lire("src/components/ia/contacts-import.tsx");
    assert.match(ecran, /if \(fournisseurs\.length === 0 && enAttente\.length === 0\) return null;/);
    // Sa tuile non plus : c'est le même calcul que pour l'état des autres branchements (`tests/connecteurs-vue`).
    assert.match(lire("src/components/ia/connecteurs.tsx"), /const tuiles = tuilesLogiciels\(\{ agenda, comptes, canaux, contacts, rangement, rendezvous, dossiers, estDirigeant, whatsappOuvert \}\);/);
    assert.deepEqual(
      PAS_ENCORE.filter((p) => /^contacts-/.test(p.saufSiOuvert ?? "")).map((p) => p.saufSiOuvert),
      ["contacts-microsoft", "contacts-google"],
    );
    // Et « pas encore » ne promet plus que « nous ne demandons pas » de lire les contacts.
    for (const p of PAS_ENCORE) {
      if (/contacts/i.test(p.pourquoi) && !p.saufSiOuvert) assert.equal(/ne demandons pas/.test(p.pourquoi), false, p.nom);
    }
  });

  test("Google refuse son écran dans une application : le bouton n'y est pas proposé", () => {
    assert.equal(TEXTES_PAR_FOURNISSEUR.google.navigateurSeulement, true);
    assert.equal(TEXTES_PAR_FOURNISSEUR.microsoft.navigateurSeulement, false);
    assert.equal(TEXTES_PAR_FOURNISSEUR.microsoft.avecApprobation, true);
    assert.equal(TEXTES_PAR_FOURNISSEUR.google.avecApprobation, false);
    const ecran = lire("src/components/ia/contacts-import.tsx");
    // Ni sur l'écran des connecteurs, ni sur l'écran du choix quand il propose de recommencer.
    assert.match(ecran, /horsNavigateur=\{TEXTES_PAR_FOURNISSEUR\[f\]\.navigateurSeulement && dansLeBureau\}/);
    assert.match(ecran, /ouverts\.filter\(\(f\) => !\(TEXTES_PAR_FOURNISSEUR\[f\]\.navigateurSeulement && dansLeBureau\)\)/);
  });

  test("chaque issue possible a sa phrase — aucun retour ne laisse l'écran muet", () => {
    // Ce que la lecture peut rendre, ce qu'un retour sans code veut dire, et ce que le retour partagé décide.
    const issues = new Set<string>([...ISSUES_D_IMPORT, "annule", "accord_requis", "indisponible", "refuse"]);
    const retour = lire("src/lib/comptes-relies/retour.ts");
    for (const [, mot] of retour.matchAll(/vers\("([a-z_]+)"\)/g)) issues.add(mot);
    for (const [, mot] of retour.matchAll(/ecran\(issue\.site, fournisseur, "([a-z_]+)"/g)) issues.add(mot);
    // Cinq issues ne concernent que d'autres usages : l'agenda décoché, le Drive décoché, la lecture des rendez-vous ou des dossiers décochée, et le compte ou la boîte « reliés ».
    for (const autre of ["agenda_refuse", "fichiers_refuses", "rendezvous_refuses", "dossiers_refuses", "relie"]) issues.delete(autre);
    // Et quatre, la réception des messages d'une boîte Microsoft 365 (`tests/reception-microsoft.test.mts`).
    for (const autre of ["recoit", "lecture_refusee", "reception_fermee", "reception_a_reprendre"]) assert.ok(issues.delete(autre), autre);
    // Et deux pour la boîte outlook.com, qui ne ramènent que sur les réglages de la messagerie, avec leurs phrases (`tests/boite-microsoft.test.mts`).
    for (const autre of ["deja_pro", "compte_professionnel"]) assert.ok(issues.delete(autre), autre);
    for (const issue of issues) {
      const phrase = RETOURS_CONTACTS[issue];
      assert.ok(phrase, `aucune phrase pour « ${issue} »`);
      assert.ok(phrase.texte.length > 20, issue);
    }
    // Aucune alerte ne part d'un refus : aucune phrase ne dit que nous sommes déjà au courant.
    assert.equal(/nous sommes prévenus|avons été prévenus|sommes au courant/i.test(JSON.stringify(RETOURS_CONTACTS)), false);
    assert.equal(RETOURS_CONTACTS.pret.ton, "ok");
    for (const [issue, phrase] of Object.entries(RETOURS_CONTACTS)) if (issue !== "pret") assert.equal(phrase.ton, "erreur", issue);
    // Aucune phrase orpheline : une issue qui n'arrive plus ne doit pas rester à traduire.
    assert.deepEqual(Object.keys(RETOURS_CONTACTS).filter((cle) => !issues.has(cle)), []);
  });

  test("chez Microsoft, un retour sans accord dit où trouver le lien à transmettre à l'administrateur", () => {
    for (const issue of ["annule", "accord_requis"]) {
      assert.match(retourDesContacts("microsoft", issue)!.texte, /lien .* sur l'écran des connecteurs, sous « Vos contacts »/, issue);
      assert.equal(/Microsoft|lien/.test(retourDesContacts("google", issue)!.texte), false, `${issue} : Google n'a pas de lien d'approbation`);
    }
    // Le reste se dit pareil chez les deux.
    for (const issue of Object.keys(RETOURS_CONTACTS).filter((i) => i !== "annule" && i !== "accord_requis")) {
      assert.deepEqual(retourDesContacts("microsoft", issue), retourDesContacts("google", issue), issue);
      assert.deepEqual(retourDesContacts("google", issue), RETOURS_CONTACTS[issue], issue);
    }
  });

  test("⚠️  l'issue vient d'une adresse : un mot qui n'est pas de notre liste n'affiche rien", () => {
    for (const mot of ["", "inconnu", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
      assert.equal(retourDesContacts("google", mot), undefined, mot);
      assert.equal(retourDesContacts("microsoft", mot), undefined, mot);
    }
    assert.match(lire("src/components/ia/contacts-import.tsx"), /retourDesContacts\(retour\.fournisseur, retour\.issue\)/);
  });

  test("⚠️  …et c'est vrai des trois écrans qui lisent une issue dans leur adresse", () => {
    const table = { relie: { ton: "ok", texte: "Relié." } };
    assert.deepEqual(phraseDIssue(table, "relie"), { ton: "ok", texte: "Relié." });
    for (const mot of [undefined, null, "", "inconnu", "constructor", "toString", "valueOf", "__proto__", "hasOwnProperty"]) {
      assert.equal(phraseDIssue(table, mot), undefined, String(mot));
    }
    // Aucun des trois ne lit plus sa table de phrases par un mot venu de l'adresse sans ce garde-fou.
    assert.match(lire("src/components/ia/compte-agenda.tsx"), /phraseDIssue\(textes\.retours, issueDuRetour\)/);
    assert.match(lire("src/components/settings/boite-microsoft.tsx"), /phraseDIssue\(RETOURS_BOITE_MICROSOFT, retour\)/);
    for (const fichier of ["src/components/ia/compte-agenda.tsx", "src/components/settings/boite-microsoft.tsx", "src/components/ia/contacts-import.tsx"]) {
      assert.equal(/(retours|RETOURS_[A-Z_]+)\[[a-zA-Z.]+\]/.test(lire(fichier)), false, fichier);
    }
  });

  test("ce que l'écran promet avant le clic", () => {
    // Les phrases exactes sont sous « En savoir plus » : repliées, pas retirées.
    const dit = `${TEXTES_CONTACTS.garanties.map((g) => g.detail).join(" ")} ${TEXTES_CONTACTS.copie} ${TEXTES_CONTACTS.partage}`;
    for (const promesse of ["une seule fois", "lecture seule", "n'en garde aucun accès", "n'écrit rien dans votre compte", "sans que vous l'ayez coché", "visible que de vous", "vingt-quatre heures", "ne revient pas ici", "accès au CRM la voient"]) {
      assert.ok(dit.includes(promesse), promesse);
    }
    // On ne nomme pas un carnet qu'on ne peut pas relire.
    assert.match(resumeDesContacts(["google"]), /carnet Google qui devient/);
    assert.match(resumeDesContacts(["microsoft", "google"]), /carnet Outlook ou Google qui devient/);
    // Quatre garanties, un mot chacune à l'écran — et aucune sans sa phrase.
    assert.deepEqual(TEXTES_CONTACTS.garanties.map((g) => g.cle), ["lecture", "unique", "accord", "efface"]);
    for (const g of TEXTES_CONTACTS.garanties) {
      assert.ok(g.libelle.length <= 18, `${g.libelle} : un mot ou deux, pas une phrase`);
      assert.ok(g.detail.length > 40, g.cle);
    }
    assert.equal(TEXTES_CONTACTS.etapes.length, 3);
    // Et l'écran les montre bien toutes : les étapes, les garanties, leur détail.
    const ecran = lire("src/components/ia/contacts-import.tsx");
    assert.match(ecran, /t\.etapes\.map\(/);
    assert.equal((ecran.match(/t\.garanties\.map\(/g) ?? []).length, 2, "une fois en mots, une fois en phrases");
    assert.match(ecran, /<dd className="[^"]*">\{g\.detail\}<\/dd>/);
    assert.match(ecran, /<li>\{TEXTES_CONTACTS\.partage\}<\/li>/);
    assert.equal(/Google|Outlook/.test(resumeDesContacts([])), false);
    // Jamais « synchronisation » : c'est une copie à un instant donné.
    assert.equal(/synchronis/i.test(JSON.stringify({ TEXTES_CONTACTS, TEXTES_PAR_FOURNISSEUR, RETOURS_CONTACTS })), false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("fermé par défaut, et vingt-quatre heures tenues par un mécanisme", () => {
  test("deux réglages, un par fournisseur, vides dans tous les modèles", () => {
    for (const fichier of ["../docker-compose.yml", "../docker-compose.prod.yml"]) {
      const compose = lire(fichier);
      assert.match(compose, /GOOGLE_CONTACTS_ESPACES: \$\{GOOGLE_CONTACTS_ESPACES:-\}/, fichier);
      assert.match(compose, /MICROSOFT365_CONTACTS_ESPACES: \$\{MICROSOFT365_CONTACTS_ESPACES:-\}/, fichier);
    }
    const modele = lire("../.env.example");
    assert.match(modele, /^GOOGLE_CONTACTS_ESPACES=$/m);
    assert.match(modele, /^MICROSOFT365_CONTACTS_ESPACES=$/m);
    const cles = lire("../ops/set-vps-keys.sh");
    assert.match(cles, /\|GOOGLE_CONTACTS_ESPACES"/);
    assert.match(cles, /\|MICROSOFT365_CONTACTS_ESPACES"/);
    // Leur forme est vérifiée comme celle des autres : une faute de frappe fermerait en silence.
    assert.match(cles, /MICROSOFT365_ESPACES\|GOOGLE_AGENDA_ESPACES\|MICROSOFT365_COURRIER_ESPACES\|GOOGLE_CONTACTS_ESPACES\|MICROSOFT365_CONTACTS_ESPACES[|)]/);
  });

  test("ouvrir l'agenda n'ouvre pas le carnet, et un carnet n'ouvre pas l'autre", async () => {
    const { usageOuvert } = await import("@/lib/microsoft365/ouvertures");
    const { espaceOuvert } = await import("@/lib/comptes-relies/ouverture");
    const A = "11111111-2222-4333-8444-555555555555";
    const avant = { ...process.env };
    try {
      process.env.MICROSOFT365_ESPACES = "*";
      process.env.MICROSOFT365_COURRIER_ESPACES = "*";
      process.env.GOOGLE_AGENDA_ESPACES = "*";
      delete process.env.MICROSOFT365_CONTACTS_ESPACES;
      delete process.env.GOOGLE_CONTACTS_ESPACES;
      assert.equal(usageOuvert("contacts", A), false, "tout le reste ouvert à tous : le carnet reste fermé");
      assert.equal(espaceOuvert(A, process.env.GOOGLE_CONTACTS_ESPACES), false);
      process.env.MICROSOFT365_CONTACTS_ESPACES = A;
      assert.equal(usageOuvert("contacts", A), true);
      assert.equal(usageOuvert("contacts", "99999999-2222-4333-8444-555555555555"), false);
      assert.equal(espaceOuvert(A, process.env.GOOGLE_CONTACTS_ESPACES), false, "Outlook ouvert n'ouvre pas Google");
      process.env.MICROSOFT365_CONTACTS_ESPACES = "ferme";
      assert.equal(usageOuvert("contacts", A), false);
    } finally {
      for (const cle of ["MICROSOFT365_ESPACES", "MICROSOFT365_COURRIER_ESPACES", "GOOGLE_AGENDA_ESPACES", "MICROSOFT365_CONTACTS_ESPACES", "GOOGLE_CONTACTS_ESPACES"]) {
        if (avant[cle] === undefined) delete process.env[cle];
        else process.env[cle] = avant[cle];
      }
    }
    // Chez Google, le réglage est lu là où l'ouverture se décide.
    assert.match(lire("src/lib/contacts/ouverture.ts"), /espaceOuvert\(tenantId, process\.env\.GOOGLE_CONTACTS_ESPACES\)/);
  });

  test("sans CRM au forfait ou sans l'écran des pistes, rien n'est proposé", () => {
    const ouverture = lire("src/lib/contacts/ouverture.ts");
    assert.match(ouverture, /if \(!planAllows\(personne\.plan, "crm"\)\) return false;/);
    assert.match(ouverture, /pageAutorisee\(await pagesRefusees\(personne\.tenantId, personne\.userId\), "crm", "pistes"\)/);
    // L'écran des pistes existe bien sous ce nom : le retirer à quelqu'un retire l'import.
    assert.match(lire("src/config/crm.ts"), /slug: "pistes",/);
  });

  test("⚠️  vingt-quatre heures : dit sur les pages, tenu par la base et par une purge qui tourne", () => {
    const sql = lire("migrations/063_contacts_imports.up.sql");
    assert.match(sql, /expire_le\s+timestamptz NOT NULL DEFAULT now\(\) \+ interval '24 hours'/);
    const depot = lire("src/lib/contacts/depot.ts");
    assert.match(depot, /expire_le = now\(\) \+ interval '24 hours'/, "relire son carnet repart pour vingt-quatre heures, pas davantage");
    // La purge est appelée par la route que l'ordonnanceur frappe toutes les cinq minutes.
    assert.match(lire("src/app/api/internal/agendas/route.ts"), /purgerCarnetsExpires\(\)/);
    assert.match(lire("../ops/scheduler.sh"), /api\/internal\/agendas/);
    // Et les pages le disent dans les mêmes termes.
    const confidentialite = lire("src/app/(legal)/politique-confidentialite/page.tsx");
    assert.match(confidentialite, /carnet de contacts Google ou Outlook/);
    assert.match(confidentialite, /24 heures au plus/);
    assert.match(confidentialite, /Aucun jeton d'accès n'est conservé/);
    assert.match(lire("src/config/legal.ts"), /import de vos contacts/);
  });

  test("⚠️  le rôle d'exploitation ne lit du carnet que de quoi le purger", () => {
    const sql = lire("migrations/063_contacts_imports.up.sql");
    assert.ok(sql.indexOf("REVOKE ALL ON contacts_imports FROM nodeos_admin;") > 0);
    assert.ok(sql.indexOf("REVOKE ALL ON contacts_imports FROM nodeos_admin;") < sql.indexOf("GRANT SELECT (tenant_id, expire_le) ON contacts_imports TO nodeos_admin;"));
    assert.equal(/GRANT[^;]*\b(contacts|compte)\b[^;]*TO nodeos_admin/.test(sql.replace(/--.*$/gm, "").replace(/ON contacts_imports/g, "")), false);
    assert.match(sql, /ALTER TABLE contacts_imports FORCE ROW LEVEL SECURITY;/);
    assert.match(sql, /UNIQUE \(user_id, fournisseur\)/);
  });
});
