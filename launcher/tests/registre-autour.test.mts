import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { cleDEntreprise, dansLEffectif, dejaDansLeCrm, entreprisesDeLaReponse, sirensDesNotes } from "@/lib/registre/autour";
import { entreprisesPresDe } from "@/lib/registre/registre";
import { ENTREPRISES_AUTOUR, entreprisesDuRegistre, type LigneDuFil } from "@/lib/atelier/provenance";
import { candidatsDePistes, contactsRetenus, pisteDuContact } from "@/lib/atelier/outils/pistes";
import { consigneSysteme } from "@/lib/atelier/consigne";
import { refusVersLesPistes, resultatDesEntreprises, veutDeNouvellesEntreprises } from "@/lib/atelier/outils/registre-autour";
import { outilsPour } from "@/lib/atelier/registre";
import "@/lib/atelier/outils";

/**
 * Les entreprises du registre autour d'un lieu — sa demande du 14/10/2026 :
 * « tu peux chercher les mails de toutes les entreprises autour de Bayeux qui ne
 * sont pas encore rentrées dans le CRM ». Aucun réseau : le registre est simulé,
 * dans la forme VRAIE de sa réponse (relevée le même jour sur `near_point`).
 */

// Deux entreprises du bâtiment près de Bayeux, telles que le registre les rend (réduites).
const REPONSE = [
  {
    siren: "301234567",
    nom_complet: "SOCIETE PRECISION GENERALE INDUSTRIELLE (SPGI)",
    nom_raison_sociale: "SOCIETE PRECISION GENERALE INDUSTRIELLE",
    sigle: "SPGI",
    activite_principale: "25.62B",
    tranche_effectif_salarie: "11",
    matching_etablissements: [
      { adresse: "ZI ROUTE DE CAEN 14400 BAYEUX", code_postal: "14400", libelle_commune: "BAYEUX", latitude: "49.2700", longitude: "-0.6900", liste_enseignes: ["SPGI USINAGE"] },
    ],
  },
  {
    siren: "812345678",
    nom_complet: "HUIS CLOS",
    activite_principale: "43.32A",
    tranche_effectif_salarie: "NN",
    matching_etablissements: [{ adresse: "97 RUE DE LA BRETAGNE 14400 BAYEUX", code_postal: "14400", libelle_commune: "BAYEUX", latitude: 49.280199097, longitude: -0.705538033 }],
  },
  // Une entreprise qui a refusé la diffusion de son nom : jamais rendue.
  { siren: "999999999", nom_complet: "[NON-DIFFUSIBLE]", activite_principale: "43.22A", tranche_effectif_salarie: "02", matching_etablissements: [] },
];

describe("ce que rend le registre, lu", () => {
  test("le nom sans le sigle, la rue sans la commune, l'activité et l'effectif en clair, la position", () => {
    const [spgi, huis, ...rien] = entreprisesDeLaReponse(REPONSE);
    assert.equal(rien.length, 0, "le nom non diffusible n'est pas rendu");
    assert.equal(spgi.nom, "SOCIETE PRECISION GENERALE INDUSTRIELLE");
    assert.equal(spgi.adresse, "ZI ROUTE DE CAEN");
    assert.equal(spgi.ville, "BAYEUX");
    assert.equal(spgi.code_postal, "14400");
    assert.equal(spgi.activite, "Mécanique industrielle", "le libellé officiel du code 25.62B");
    assert.equal(spgi.effectif, "10 à 19 salariés");
    assert.deepEqual(spgi.enseignes, ["SPGI USINAGE"]);
    assert.equal(spgi.latitude, 49.27);
    assert.equal(huis.effectif, "", "une unité non employeuse n'a pas de nombre de salariés");
  });

  test("⚠️  « de 3 à 30 salariés » — le tri que le registre ne fait pas par position", () => {
    for (const t of ["02", "03", "11", "12"]) assert.equal(dansLEffectif(t, 3, 30), true, t);
    for (const t of ["00", "01", "NN", "21", ""]) assert.equal(dansLEffectif(t, 3, 30), false, t);
    assert.equal(dansLEffectif("NN"), true, "sans minimum, toutes");
  });
});

describe("⚠️  « qui ne sont pas encore dans le CRM » : reconnues par leur nom, ou par le SIREN de leurs notes", () => {
  const [spgi, huis] = entreprisesDeLaReponse(REPONSE);

  test("la clé d'un nom : sans forme juridique, sigle, accents ni ponctuation", () => {
    assert.equal(cleDEntreprise("SOCIETE PRECISION GENERALE INDUSTRIELLE (SPGI)"), "precision generale industrielle");
    assert.equal(cleDEntreprise("SARL Bessin Étanchéité"), "bessin etancheite");
  });

  test("par le nom de la piste, par une enseigne, ou par le SIREN de sa note", () => {
    assert.equal(dejaDansLeCrm(spgi, new Set([cleDEntreprise("SOCIETE PRECISION GENERALE INDUSTRIELLE")]), new Set()), true);
    assert.equal(dejaDansLeCrm(spgi, new Set([cleDEntreprise("SPGI Usinage")]), new Set()), true);
    assert.equal(dejaDansLeCrm(huis, new Set(), new Set(["812345678"])), true);
    assert.equal(dejaDansLeCrm(huis, new Set([cleDEntreprise("Hydrotec")]), new Set()), false);
  });

  test("les SIREN des notes de ses pistes importées — écrits, ou dans le lien de la fiche officielle", () => {
    const notes = [
      "Usinage, mécanique (NAF 25.62B)\nSIREN : 301 234 567\nFiche officielle : https://annuaire-entreprises.data.gouv.fr/entreprise/301234567",
      "Fiche officielle : https://annuaire-entreprises.data.gouv.fr/entreprise/402345678",
      "Rien ici : 0231228515",
    ];
    assert.deepEqual([...sirensDesNotes(notes)].sort(), ["301234567", "402345678"]);
  });
});

describe("l'appel au registre par position", () => {
  const fetchDOrigine = globalThis.fetch;
  let demande = "";
  beforeEach(() => {
    globalThis.fetch = (async (adresse: string | URL | Request) => {
      demande = String(adresse);
      return new Response(JSON.stringify({ results: REPONSE, total_results: 412, total_pages: 17 }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  test("la position, le rayon, les secteurs — et rien d'autre : ni dirigeants, ni élus", async () => {
    const r = await entreprisesPresDe({ lat: 49.2765, lon: -0.7024 }, 5, { sections: ["F", "C"] }, 2);
    assert.equal(r?.total, 412);
    assert.equal(r?.pages, 17);
    const u = new URL(demande);
    assert.equal(u.pathname, "/near_point");
    assert.equal(u.searchParams.get("lat"), "49.2765");
    assert.equal(u.searchParams.get("long"), "-0.7024");
    assert.equal(u.searchParams.get("radius"), "5");
    assert.equal(u.searchParams.get("section_activite_principale"), "F,C");
    assert.equal(u.searchParams.get("minimal"), "true");
    assert.equal(u.searchParams.get("include"), "matching_etablissements,siege");
    assert.equal(u.searchParams.get("page"), "2");
  });

  test("le registre ne répond pas : « null », jamais « aucune entreprise »", async () => {
    globalThis.fetch = (async () => new Response("trop de demandes", { status: 429 })) as typeof fetch;
    assert.equal(await entreprisesPresDe({ lat: 49.2765, lon: -0.7024 }, 5, {}, 1), null);
  });
});

describe("⚠️  du registre au CRM : une piste avec son adresse, et son e-mail s'il a été trouvé", () => {
  const fil: LigneDuFil[] = [
    {
      role: "outil",
      outilNom: ENTREPRISES_AUTOUR,
      outilStatut: "execute",
      outilParams: {},
      outilResultat: {
        entreprises: [
          { nom: "SOCIETE PRECISION GENERALE INDUSTRIELLE", siren: "301234567", adresse: "ZI ROUTE DE CAEN", code_postal: "14400", ville: "BAYEUX" },
          { nom: "HUIS CLOS", siren: "812345678", adresse: "97 RUE DE LA BRETAGNE", code_postal: "14400", ville: "BAYEUX" },
        ],
      },
    } as unknown as LigneDuFil,
  ];

  test("les entreprises lues au registre sont relues dans le fil, une fois chacune", () => {
    assert.deepEqual(entreprisesDuRegistre([...fil, ...fil]).map((e) => e.siren), ["301234567", "812345678"]);
  });

  test("le registre seul : la piste porte le nom et l'adresse — rien d'inventé", () => {
    const [spgi] = contactsRetenus(["SOCIETE PRECISION GENERALE INDUSTRIELLE"], candidatsDePistes([], entreprisesDuRegistre(fil)));
    assert.deepEqual(pisteDuContact(spgi), {
      first_name: "SOCIETE PRECISION GENERALE INDUSTRIELLE",
      organization: "SOCIETE PRECISION GENERALE INDUSTRIELLE",
      nodeos_adresse: "ZI ROUTE DE CAEN",
      nodeos_code_postal: "14400",
      nodeos_ville: "BAYEUX",
    });
  });

  test("le registre ET le web, sous le même nom : une seule piste, l'adresse de l'un, l'e-mail de l'autre", () => {
    const web = [{ nom: "Huis Clos", site: "https://www.huisclos.example/", adresse: "contact@huisclos.example", telephone: "02 31 00 00 00", horsDuLieu: false }];
    const candidats = candidatsDePistes(web, entreprisesDuRegistre(fil));
    assert.equal(candidats.length, 2, "une piste pour Huis Clos, une pour la SPGI");
    const [huis] = contactsRetenus(["HUIS CLOS"], candidats);
    assert.deepEqual(pisteDuContact(huis), {
      first_name: "Huis Clos",
      organization: "Huis Clos",
      email: "contact@huisclos.example",
      mobile_no: "02 31 00 00 00",
      website: "https://www.huisclos.example/",
      nodeos_adresse: "97 RUE DE LA BRETAGNE",
      nodeos_code_postal: "14400",
      nodeos_ville: "BAYEUX",
    });
  });
});

describe("qui dispose de l'outil, et ce que la consigne en dit", () => {
  test("ceux qui parlent aux pistes — pas la gestion", () => {
    for (const origine of ["atelier", "crm", "mail", "growth"]) assert.ok(outilsPour(origine).some((o) => o.nom === ENTREPRISES_AUTOUR), origine);
    for (const origine of ["erp", "rh", "gantt", "sessions"]) assert.equal(outilsPour(origine).some((o) => o.nom === ENTREPRISES_AUTOUR), false, origine);
  });

  test("⚠️  « pas encore dans le CRM » mène au registre ; les pistes déjà là, à la carte", () => {
    for (const origine of ["crm", "mail", "atelier"]) {
      const c = consigneSysteme({ nomComplet: "Matthias Vandewalle", tenantNom: "Node-tech", origine });
      assert.match(c, /« entreprises_autour_de » les lit au registre officiel des entreprises, SANS celles du CRM/, origine);
    }
  });
});

describe("⚠️  ce que l'outil rend : hors du CRM, dans l'effectif, des plus proches aux plus lointaines", () => {
  const BAYEUX = { lat: 49.2765, lon: -0.7024 };
  const [spgi, huis] = entreprisesDeLaReponse(REPONSE);
  const loin = { ...huis, nom: "COUVERTURE LOINTAINE", siren: "700000001", tranche: "02", latitude: 49.31, longitude: -0.75 };
  const pres = { ...huis, nom: "ELECTRICITE PROCHE", siren: "700000002", tranche: "03", latitude: 49.277, longitude: -0.703 };
  const lecture = (extra: Partial<Parameters<typeof resultatDesEntreprises>[0]> = {}) =>
    resultatDesEntreprises({
      lieu: "14400 Bayeux",
      rayonKm: 5,
      centre: BAYEUX,
      sections: ["F"],
      activites: [],
      min: 3,
      max: 30,
      combien: 30,
      lues: [spgi, huis, loin, pres],
      total: 4,
      crm: { cles: new Set([cleDEntreprise("SOCIETE PRECISION GENERALE INDUSTRIELLE")]), sirens: new Set(), relu: true },
      disponibles: ["trouver_des_contacts", "creer_des_pistes"],
      ...extra,
    }).donnee as Record<string, unknown>;

  test("la SPGI (déjà une piste) et Huis Clos (sans salarié) sont écartées ; les autres viennent par distance", () => {
    const d = lecture();
    assert.equal(d.deja_dans_le_crm, 1);
    assert.equal(d.hors_effectif, 1);
    assert.deepEqual((d.entreprises as { nom: string }[]).map((e) => e.nom), ["ELECTRICITE PROCHE", "COUVERTURE LOINTAINE"]);
    assert.equal(d.effectif, "3 à 30 salariés");
    assert.deepEqual(d.secteurs, ["F : construction (bâtiment, travaux publics, artisans du bâtiment)"]);
    const ligne = (d.entreprises as Record<string, unknown>[])[0];
    assert.equal("latitude" in ligne || "tranche" in ligne, false, "ni coordonnées, ni code de tranche");
  });

  test("au-delà du nombre demandé, les autres sont comptées ; un rayon lu en partie le dit", () => {
    const d = lecture({ combien: 1, total: 500 });
    assert.equal(d.nombre, 1);
    assert.match(String(d.autres_hors_du_crm), /^1 autre, plus loin/);
    assert.match(String(d.reste), /4 lues sur 500/);
  });

  test("le conseil ne nomme que les outils de CET assistant ; un CRM non relu se dit", () => {
    assert.match(String(lecture().conseil), /« trouver_des_contacts » avec « entreprise »[\s\S]*« creer_des_pistes »/);
    const sansWeb = String(lecture({ disponibles: [] }).conseil);
    assert.doesNotMatch(sansWeb, /trouver_des_contacts|creer_des_pistes/);
    assert.match(String(lecture({ crm: { cles: new Set(), sirens: new Set(), relu: false } }).crm_non_relu), /n'a pas pu être relu/);
  });
});

describe("⚠️  le registre, demandé pour SES pistes : renvoyé vers la carte (banc du 14/10/2026)", () => {
  const QUATRE_ETAPES =
    "cherche les entreprises à bayeux et 5 km alentours trouve leurs mail met les à jour sur le CRM et prépare un mail de présentation de Node OS et des services de node-tech et ensuite quand le mail est envoyé tu les met en orange sur la carte du crm";

  test("sa demande en quatre étapes parle de SES pistes : des entreprises du rayon en sont déjà → la carte", () => {
    const refus = refusVersLesPistes(24, QUATRE_ETAPES);
    assert.match(refus ?? "", /24 entreprises de ce rayon sont déjà des pistes du CRM[\s\S]*Appelle « pistes_autour_de », même lieu, même rayon/);
  });

  test("…aucune n'y est encore : rien à confondre, le registre répond", () => {
    assert.equal(refusVersLesPistes(0, QUATRE_ETAPES), null);
  });

  test("« nouvelles », « pas encore dans le CRM », un « oui » à la question du registre : le registre répond", () => {
    for (const c of [
      "cherche les mails de toutes les entreprises autour de Bayeux qui ne sont pas encore rentrées dans le CRM",
      "trouve-moi de nouveaux prospects du bâtiment autour de Caen",
      "les entreprises de Bayeux qui n'y sont pas",
      "Oui — Voulez-vous que je cherche au registre celles qui ne sont pas encore dans le CRM ?",
      "des ateliers de 3 à 30 salariés à 10 km de Caen que je n'ai pas",
    ]) {
      assert.equal(veutDeNouvellesEntreprises(c), true, c);
      assert.equal(refusVersLesPistes(3, c), null, c);
    }
  });

  test("ses pistes, dites autrement : pas de registre", () => {
    for (const c of [QUATRE_ETAPES, "Quelles entreprises du bâtiment sont à Bayeux ?", "relance mes prospects de Bayeux"]) {
      assert.equal(veutDeNouvellesEntreprises(c), false, c);
    }
  });
});
