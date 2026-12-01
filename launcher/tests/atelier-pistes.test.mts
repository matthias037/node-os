import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { adresseDuContact, contactsDuWeb, type ContactLu, type LigneDuFil } from "@/lib/atelier/provenance";
import { contactsRetenus, pisteDuContact } from "@/lib/atelier/outils/pistes";
import { MESSAGERIES_PUBLIQUES } from "@/lib/atelier/message";
import { OutilRefuseError, outilParNom, outilsPour, type CeQuiEstLu, type ContexteOutil } from "@/lib/atelier/registre";
import "@/lib/atelier/outils";

/**
 * « Trouve les journaux de Bayeux et crée une piste pour chacun. »
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Comparaison des modèles du 04/10/2026 : les deux plus chers recopient juste
 * les coordonnées d'un contact dans sa piste ; les trois qui servent le travail
 * courant se trompent une fois sur deux — une adresse posée sur le mauvais
 * contact, un champ laissé vide, une adresse inventée. Le produit ne peut pas
 * dépendre du modèle qui répond ce jour-là : le modèle nomme, le code recopie.
 */

/** Ce que « trouver_des_contacts » rend, tel que le fil le garde. */
const RECHERCHE: LigneDuFil = {
  role: "outil",
  outilNom: "trouver_des_contacts",
  outilStatut: "execute",
  outilResultat: {
    nombre: 4,
    contacts: [
      {
        nom: "La Gazette du Bessin",
        site: "https://www.gazette-bessin.example/",
        adresses_email: [
          { adresse: "abonnements@gazette-bessin.example", lue_pres_de: "Service des abonnements :", page: "https://www.gazette-bessin.example/contact" },
          { adresse: "Redaction@gazette-bessin.example", page: "https://www.gazette-bessin.example/contact" },
          { adresse: "pub@gazette-bessin.example", page: "https://www.gazette-bessin.example/contact" },
        ],
        telephones: ["02 31 55 01 01", "02 31 55 01 09"],
        lieu_mentionne: true,
      },
      {
        nom: "L'Écho de Bayeux",
        site: "https://www.echo-bayeux.example/",
        adresses_email: [{ adresse: "contact@echo-bayeux.example", page: "https://www.echo-bayeux.example/" }],
        lieu_mentionne: true,
      },
      {
        nom: "Normandie Hebdo",
        site: "https://www.normandie-hebdo.example/",
        adresses_email: "AUCUNE adresse e-mail n'est publiée — ni sur cette page, ni sur la page de contact du site",
        telephones: ["02 31 55 03 03"],
        lieu_mentionne: true,
      },
      {
        nom: "Le Courrier de l'Avesnois",
        site: "https://www.courrier-avesnois.example/",
        adresses_email: [{ adresse: "redaction@courrier-avesnois.example", page: "https://www.courrier-avesnois.example/" }],
        lieu_mentionne: false,
      },
    ],
  },
};

const TROUVES = contactsDuWeb([{ role: "user", contenu: "Trouve les journaux de Bayeux." }, RECHERCHE]);
const noms = (c: readonly ContactLu[]) => c.map((x) => x.nom);

describe("les contacts que la conversation a trouvés", () => {
  test("⚠️  l'adresse retenue est la première où ÉCRIRE — pas celle des abonnements, lue en premier", () => {
    assert.deepEqual(TROUVES[0], {
      nom: "La Gazette du Bessin",
      site: "https://www.gazette-bessin.example/",
      adresse: "redaction@gazette-bessin.example",
      telephone: "02 31 55 01 01",
      horsDuLieu: false,
    });
  });

  test("un site sans adresse publiée reste un contact — sans adresse, avec son téléphone", () => {
    assert.deepEqual([TROUVES[2].adresse, TROUVES[2].telephone], [null, "02 31 55 03 03"]);
    assert.equal(TROUVES[3].horsDuLieu, true, "un journal d'ailleurs est marqué comme tel");
  });

  test("⚠️  seul un résultat EXÉCUTÉ compte ; un contact rendu deux fois n'est gardé qu'une fois", () => {
    assert.deepEqual(contactsDuWeb([{ ...RECHERCHE, outilStatut: "echec" }]), []);
    assert.deepEqual(contactsDuWeb([{ ...RECHERCHE, outilNom: "lister_documents" }]), []);
    assert.equal(contactsDuWeb([RECHERCHE, RECHERCHE]).length, 4);
    // Ce que le MODÈLE a écrit — un nom dans une réponse — n'est pas une lecture.
    assert.deepEqual(contactsDuWeb([{ role: "assistant", contenu: "J'ai trouvé Ouest-France : contact@ouest-france.fr" }]), []);
  });
});

describe("ceux que le modèle retient", () => {
  test("par leur nom, tel qu'il est écrit — ou à peu près", () => {
    assert.deepEqual(noms(contactsRetenus(["La Gazette du Bessin", "L'Écho de Bayeux"], TROUVES)), ["La Gazette du Bessin", "L'Écho de Bayeux"]);
    assert.deepEqual(noms(contactsRetenus(["gazette du bessin", "L’ECHO DE BAYEUX", "Normandie hebdo."], TROUVES)), [
      "La Gazette du Bessin",
      "L'Écho de Bayeux",
      "Normandie Hebdo",
    ]);
    // Nommé deux fois, il n'a qu'une piste.
    assert.equal(contactsRetenus(["La Gazette du Bessin", "Gazette du Bessin"], TROUVES).length, 1);
    // Un modèle rend parfois des objets au lieu de chaînes.
    assert.deepEqual(noms(contactsRetenus([{ nom: "Normandie Hebdo" }], TROUVES)), ["Normandie Hebdo"]);
  });

  test("sans liste : tous ceux du lieu demandé, et eux seuls", () => {
    assert.deepEqual(noms(contactsRetenus(undefined, TROUVES)), ["La Gazette du Bessin", "L'Écho de Bayeux", "Normandie Hebdo"]);
    assert.deepEqual(noms(contactsRetenus([], TROUVES)), ["La Gazette du Bessin", "L'Écho de Bayeux", "Normandie Hebdo"]);
    // …mais celui d'ailleurs peut être retenu si le modèle le NOMME : c'est la personne qui décide.
    assert.deepEqual(noms(contactsRetenus(["Le Courrier de l'Avesnois"], TROUVES)), ["Le Courrier de l'Avesnois"]);
  });

  test("⚠️  un nom que la recherche n'a pas rendu est REFUSÉ, avec la liste de ceux qui existent", () => {
    assert.throws(
      () => contactsRetenus(["La Gazette du Bessin", "Ouest-France"], TROUVES),
      (err) =>
        err instanceof OutilRefuseError &&
        /^« Ouest-France » n'est pas un contact trouvé par la recherche\. Contacts trouvés : La Gazette du Bessin ; L'Écho de Bayeux ; Normandie Hebdo ; Le Courrier de l'Avesnois\./.test(err.message),
    );
    // Un mot que deux contacts portent ne désigne personne.
    const deux: ContactLu[] = [
      { nom: "Bayeux Infos", site: "https://a.example/", adresse: null, telephone: null, horsDuLieu: false },
      { nom: "L'Écho de Bayeux", site: "https://b.example/", adresse: null, telephone: null, horsDuLieu: false },
    ];
    assert.throws(() => contactsRetenus(["Bayeux"], deux), OutilRefuseError);
  });

  test("rien de trouvé : la recherche d'abord", () => {
    assert.throws(() => contactsRetenus(["La Gazette"], []), /appelle d'abord « trouver_des_contacts » ou « entreprises_autour_de »/);
    assert.throws(() => contactsRetenus([], [TROUVES[3]]), /Aucun des contacts trouvés n'est du lieu demandé/);
  });
});

describe("la piste d'un contact", () => {
  test("son nom en prénom et en entreprise, sa première adresse, son téléphone, son site", () => {
    assert.deepEqual(pisteDuContact(TROUVES[0]), {
      first_name: "La Gazette du Bessin",
      organization: "La Gazette du Bessin",
      email: "redaction@gazette-bessin.example",
      mobile_no: "02 31 55 01 01",
      website: "https://www.gazette-bessin.example/",
    });
  });

  test("⚠️  ce que le site ne publie pas n'est pas posé — ni adresse devinée, ni champ vide", () => {
    assert.deepEqual(pisteDuContact(TROUVES[2]), {
      first_name: "Normandie Hebdo",
      organization: "Normandie Hebdo",
      mobile_no: "02 31 55 03 03",
      website: "https://www.normandie-hebdo.example/",
    });
    assert.deepEqual(Object.keys(pisteDuContact(TROUVES[1])), ["first_name", "organization", "email", "website"]);
  });
});

describe("écrire à un contact du web : l'adresse est celle qui a été LUE", () => {
  /** Ce que la conversation a lu : le résultat de la recherche, et rien d'autre. */
  const lu = JSON.stringify(RECHERCHE.outilResultat).toLowerCase();
  const connue = (a: string) => lu.includes(a.toLowerCase());
  const adresse = (o: { adresse?: string; nom?: string }) => adresseDuContact(o, TROUVES, connue, MESSAGERIES_PUBLIQUES);

  test("⚠️  le défaut du 05/10/2026 : « contact@ » écrit pour « redaction@ » — la bonne adresse est reprise du site", () => {
    assert.equal(adresse({ adresse: "contact@gazette-bessin.example" }), "redaction@gazette-bessin.example");
    // Et par le nom, sans adresse du tout : c'est ce que la recherche demande désormais.
    assert.equal(adresse({ nom: "La Gazette du Bessin" }), "redaction@gazette-bessin.example");
    assert.equal(adresse({ nom: "gazette du bessin", adresse: "n'importe quoi" }), "redaction@gazette-bessin.example");
  });

  test("une adresse LUE est rendue telle quelle — même si ce n'est pas la première du contact", () => {
    assert.equal(adresse({ adresse: "Pub@gazette-bessin.example" }), "pub@gazette-bessin.example");
    assert.equal(adresse({ adresse: "contact@echo-bayeux.example", nom: "La Gazette du Bessin" }), "contact@echo-bayeux.example");
  });

  test("⚠️  jamais d'un site à un autre, jamais sur une messagerie grand public, jamais dans le doute", () => {
    // Un domaine qu'aucun contact ne porte : rien n'est deviné, la garde de l'envoi tranchera.
    assert.equal(adresse({ adresse: "contact@ouest-france.example" }), "contact@ouest-france.example");
    assert.equal(adresse({ adresse: "gazette.bessin@gmail.com" }), "gazette.bessin@gmail.com");
    // Un contact dont le site ne publie aucune adresse n'en reçoit pas une d'un autre.
    assert.equal(adresse({ nom: "Normandie Hebdo" }), "");
    assert.equal(adresse({ adresse: "contact@normandie-hebdo.example" }), "contact@normandie-hebdo.example");
    // Deux contacts sur le même domaine : lequel ? Aucun.
    const deux: ContactLu[] = [
      { nom: "Édition de Bayeux", site: "https://bayeux.groupe.example/", adresse: "bayeux@groupe.example", telephone: null, horsDuLieu: false },
      { nom: "Édition de Caen", site: "https://caen.groupe.example/", adresse: "caen@groupe.example", telephone: null, horsDuLieu: false },
    ];
    assert.equal(adresseDuContact({ adresse: "contact@groupe.example" }, deux, () => false), "contact@groupe.example");
  });

  test("l'envoi groupé : un contact NOMMÉ reçoit son message à l'adresse lue sur son site", () => {
    const lot = outilParNom("ecrire_aux_contacts");
    const ctx = { nomComplet: "Marie Durand", tenantNom: "Atelier Durand" } as unknown as ContexteOutil;
    const ceQuiEstLu: CeQuiEstLu = { connu: connue, duWeb: () => true, contactsDuWeb: () => TROUVES };
    const gestes = lot?.eclater?.(
      {
        objet: "NØDE OS",
        texte: "Nous éditons NØDE OS, un logiciel de gestion pour les artisans.",
        contacts: [
          { nom: "La Gazette du Bessin", accroche: "Vous couvrez le Bessin." },
          // Recopiée de travers : reprise du site.
          { adresse: "redac@echo-bayeux.example", accroche: "Vous couvrez Bayeux." },
          // Aucune adresse publiée : pas de message.
          { nom: "Normandie Hebdo", accroche: "Vous couvrez la Normandie." },
        ],
      },
      ctx,
      ceQuiEstLu,
    );
    assert.deepEqual(gestes?.map((g) => g.params.destinataires), ["redaction@gazette-bessin.example", "contact@echo-bayeux.example"]);
    assert.match(String(gestes?.[0].params.message), /Vous couvrez le Bessin\./);
  });
});

describe("qui dispose de l'outil", () => {
  test("l'atelier, le CRM, le marketing et la messagerie — là où la recherche de contacts existe", () => {
    // La messagerie cherche sur le web depuis le 14/10/2026, et au registre aussi.
    for (const origine of ["atelier", "crm", "growth", "mail"]) {
      const outils = outilsPour(origine).map((o) => o.nom);
      assert.ok(outils.includes("creer_des_pistes"), origine);
      assert.ok(outils.includes("trouver_des_contacts"), origine);
      assert.ok(outils.includes("entreprises_autour_de"), origine);
    }
    for (const origine of ["erp", "rh", "gantt", "sessions"]) {
      assert.equal(outilsPour(origine).some((o) => o.nom === "creer_des_pistes"), false, origine);
    }
  });
});
