import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { lireAnnonce, urlDeLAvis, type Annonce } from "@/lib/marches/annonce";
import { appliquerLesSuites, bilanDesSuites, CHAMPS_D_UNE_SUITE, corrigerLaListe, lireEcheanceEcrite, lireSuite, rattacher, type Suite } from "@/lib/marches/suites";

/**
 * Ce qui arrive à un avis APRÈS sa parution : le lire, le rattacher, en conclure.
 *
 * Tous les textes sont INVENTÉS, dans les formes relevées sur le BOAMP le
 * 12/10/2026 (600 rectificatifs lus) : aucun n'est recopié d'un vrai avis.
 *
 * Ce que ces essais tiennent : une date lue dans un texte libre DÉPLACE DES
 * RAPPELS. Elle n'est retenue que si la phrase parle de la remise des offres et
 * dit laquelle des dates est la nouvelle. Dans le doute : rien.
 */

const PARU = "2026-10-09";
const lue = (texte: string, parution = PARU) => lireEcheanceEcrite(texte, parution);
const le = (jour: string, heure: string | null = null) => ({ jour, heure });

describe("une date limite écrite en toutes lettres", () => {
  test("« reportée au » : la date et l'heure qui la suit", () => {
    assert.deepEqual(lue("La date limite de remise des offres est reportée au vendredi 30 octobre 2026 à 17 h 00."), le("2026-10-30", "17:00"));
    assert.deepEqual(lue("Report de la date limite de réception des offres au 30/10/2026 - 16:00"), le("2026-10-30", "16:00"));
    assert.deepEqual(lue("La date limite de dépôt des plis est prolongée jusqu'au 1er décembre 2026"), le("2026-12-01"));
  });

  test("⚠️  chaque indice compte SEUL : sans lui, deux dates resteraient en lice — et l'on ne choisirait pas", () => {
    // « au lieu de » sans « lire » : seule l'ancienne date est annoncée. (Avec « du », la date qui suit serait écartée
    // de toute façon, comme le début d'un « du… au… » : c'est « au lieu DE » qui éprouve l'indice.)
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 à 12h au lieu de 23/10/2026"), le("2026-10-30", "12:00"));
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 à 12h au lieu du 23/10/2026"), le("2026-10-30", "12:00"));
    // « lire » sans « au lieu de ».
    assert.deepEqual(lue("Date limite de remise des offres : 16/10/2026. Lire : 30/10/2026"), le("2026-10-30"));
    // « reportée », « avancée » : l'ancienne date est dite d'abord, sans indice.
    assert.deepEqual(lue("La date limite de remise des offres, fixée au 23/10/2026, est reportée au 30/10/2026"), le("2026-10-30"));
    assert.deepEqual(lue("La date limite de remise des offres, fixée au 02/11/2026, est avancée au 20/10/2026"), le("2026-10-20"));
    // « et non », sans article ; « initialement », entre parenthèses.
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 et non 23/10/2026"), le("2026-10-30"));
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 (initialement le 23/10/2026)"), le("2026-10-30"));
    // « du… au… » après une date dite sans indice : sans cette lecture, le 16 et le 23 resteraient en lice.
    assert.deepEqual(lue("Date limite de remise des offres : 16/10/2026, repoussée du 16/10/2026 au 23/10/2026"), le("2026-10-23"));
    assert.deepEqual(lue("Date limite de remise des offres fixée au 16/10/2026 : elle est repoussée du 16/10/2026 au 23/10/2026 à 16h"), le("2026-10-23", "16:00"));
  });

  test("⚠️  deux indices avant UNE date : c'est le dernier qui parle", () => {
    assert.deepEqual(lue("Date limite de remise des offres : au lieu de la date initiale, lire le 29/10/2026"), le("2026-10-29"));
    assert.equal(lue("Date limite de remise des offres : lire, au lieu du 29/10/2026, la date du règlement"), null);
  });

  test("« au lieu de… lire… » : la seconde date est la nouvelle", () => {
    assert.deepEqual(lue("Date limite de réception des offres : au lieu du 15/10/2026 à 12 h 00, lire le 29/10/2026 à 12 h 00."), le("2026-10-29", "12:00"));
    // L'ordre inverse se lit aussi : « lire » d'abord, « au lieu de » ensuite.
    assert.deepEqual(lue("Date limite de remise des offres : lire 23.10.26 à 16h au lieu de 16.10.26 à 16h"), le("2026-10-23", "16:00"));
  });

  test("⚠️  « au lieu de lire » annonce l'ANCIENNE date, malgré le mot « lire »", () => {
    assert.deepEqual(lue("Date limite de remise des offres : il convient de lire 23 octobre 2026 à 16h au lieu de lire 16 octobre 2026 à 16h."), le("2026-10-23", "16:00"));
  });

  test("⚠️  les retours à la ligne tombent n'importe où — jusque dans une date", () => {
    const texte = "Rubrique : date limite de remise des offres.\nAu lieu de : 16 octobre 2026 à 12h00\nLire : 30\noctobre 2026 à 12h00";
    assert.deepEqual(lue(texte), le("2026-10-30", "12:00"));
  });

  test("⚠️  un retour à la ligne au milieu d'un indice (« au↵lieu du »), des guillemets autour d'une date", () => {
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 à 12h00 au\nlieu de 23/10/2026"), le("2026-10-30", "12:00"));
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 à 12h00 en lieu\net place du 23/10/2026"), le("2026-10-30", "12:00"));
    assert.deepEqual(lue('Date limite de remise des offres : lire "30/10/2026" à 12h00 au lieu de "23/10/2026" à 12h00'), le("2026-10-30", "12:00"));
  });

  test("les espaces insécables et les guillemets ne gênent pas", () => {
    const insecable = String.fromCharCode(0xa0);
    const fine = String.fromCharCode(0x202f);
    assert.deepEqual(lue(`La date limite de remise des offres est reportée au 30${insecable}octobre 2026 à 12${fine}h 00`), le("2026-10-30", "12:00"));
    assert.deepEqual(lue("Après la mention « date limite de remise des offres : 16/10/2026 », ajouter « nouvelle date : 30/10/2026 »"), le("2026-10-30"));
  });

  test("« du… au… » : la seconde est la nouvelle", () => {
    assert.deepEqual(lue("La date limite de remise des offres est repoussée du 16/10/2026 au 23/10/2026 à 16h00."), le("2026-10-23", "16:00"));
    assert.deepEqual(lue("La remise des offres est décalée du vendredi 16 octobre 2026 au vendredi 23 octobre 2026"), le("2026-10-23"));
  });

  test("une date AVANCÉE se lit comme une date repoussée", () => {
    assert.deepEqual(lue("La date limite de réception des offres est avancée au 20/10/2026 à 12h00 au lieu du 02/11/2026."), le("2026-10-20", "12:00"));
  });

  test("l'ancienne date dite d'abord, sans indice, puis la « nouvelle date »", () => {
    assert.deepEqual(lue("Date limite de remise des offres : 23/10/2026. Nouvelle date limite de remise des offres : 30/10/2026 à 12h"), le("2026-10-30", "12:00"));
    assert.deepEqual(lue("La date limite de remise des offres initialement fixée au 23/10/2026 à 12h est reportée au 30/10/2026 à 12h"), le("2026-10-30", "12:00"));
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 à 12h00 et non le 23/10/2026"), le("2026-10-30", "12:00"));
  });

  test("une seule date, sans indice : c'est elle", () => {
    assert.deepEqual(lue("Date limite de remise des offres : 30/10/2026 à 12h00"), le("2026-10-30", "12:00"));
    assert.deepEqual(lue("DLRO : 30/10/2026"), le("2026-10-30"));
  });

  describe("⚠️  ce qui n'est PAS la remise des offres", () => {
    test("la date des questions, écrite après celle des offres, ne la remplace pas", () => {
      assert.deepEqual(lue("La date limite de remise des offres est reportée au 30 octobre 2026 à 12h00. La date limite pour poser des questions est fixée au 22 octobre 2026."), le("2026-10-30", "12:00"));
    });

    test("une visite, l'ouverture des plis, la réponse de l'acheteur, la validité des offres : rien", () => {
      assert.equal(lue("Visite obligatoire : au lieu du 12/10/2026, lire 19/10/2026."), null);
      assert.equal(lue("Ouverture des plis : au lieu du 16/10/2026 lire 23/10/2026"), null);
      assert.equal(lue("Date limite de réponse aux questions par l'acheteur : 20/10/2026"), null);
      assert.equal(lue("Durée de validité des offres : jusqu'au 28/02/2027"), null);
      assert.equal(lue("Date prévisionnelle de démarrage des prestations : 04/01/2027"), null);
    });

    test("⚠️  le libellé « date limite » ne suffit pas : c'est ce qui le suit qui dit de quoi l'on parle", () => {
      assert.equal(lue("La date limite pour poser des questions est reportée au 22/10/2026"), null);
      assert.equal(lue("La date limite pour la visite du site est reportée au 20/10/2026"), null);
      assert.equal(lue("Date et heure limites d'ouverture des plis : 23/10/2026"), null);
      assert.equal(lue("Date limite de réponse de l'acheteur : 20/10/2026"), null);
      assert.equal(lue("Date limite de validité des offres : 28/02/2027"), null);
    });

    test("⚠️  une date citée sans qu'on dise de quoi : rien — le rectificatif cite souvent la date de l'avis qu'il corrige", () => {
      assert.equal(lue("Le présent rectificatif porte sur l'avis paru le 20/10/2026."), null);
      assert.equal(lue("La date limite de remise des offres reste inchangée. Les candidats seront informés le 20/10/2026."), null);
    });

    test("un texte qui ne parle d'aucune date limite", () => {
      assert.equal(lue("Le lot 2 est supprimé de la consultation."), null);
      assert.equal(lue("Dans la rubrique « critères », lire 60 % au lieu de 40 %."), null);
      assert.equal(lue(""), null);
    });

    test("une rubrique ne prête pas son sujet à la phrase suivante", () => {
      assert.equal(lue("Date limite de remise des offres inchangée. La visite est reportée au 20/10/2026."), null);
    });
  });

  describe("⚠️  dans le doute, rien", () => {
    test("deux nouvelles dates différentes (une par lot) : on ne choisit pas", () => {
      assert.equal(lue("Lot 1 : date limite de remise des offres reportée au 30/10/2026. Lot 2 : date limite de remise des offres reportée au 06/11/2026."), null);
    });

    test("⚠️  l'heure d'une AUTRE date n'est pas prêtée à la date retenue", () => {
      assert.deepEqual(lue("Date limite de remise des offres : 23/10/2026 à 12h00. Nouvelle date limite de remise des offres : 30/10/2026"), le("2026-10-30"));
    });

    test("la même date dite deux fois n'est pas un doute", () => {
      assert.deepEqual(lue("Date limite de remise des offres reportée au 30/10/2026. Nouvelle date limite de réception des offres : 30/10/2026 à 12h00"), le("2026-10-30", "12:00"));
    });

    test("une faute de frappe de l'acheteur — une « nouvelle » date déjà passée, ou à deux ans — est écartée", () => {
      // Vu : « lire 13/10/2025 » dans un rectificatif d'octobre 2026.
      assert.equal(lue("Date limite de remise des offres : au lieu du 13/10/2026, lire 27/10/2025"), null);
      assert.equal(lue("Date limite de remise des offres : au lieu du 13/10/2026, lire 27/10/2028"), null);
      // La veille de la parution n'est pas une nouvelle date ; le jour même, si.
      assert.equal(lue("La date limite de remise des offres est reportée au 08/10/2026"), null);
      assert.deepEqual(lue("La date limite de remise des offres est reportée au 09/10/2026 à 18h"), le("2026-10-09", "18:00"));
    });

    test("un jour qui n'existe pas", () => {
      assert.equal(lue("La date limite de remise des offres est reportée au 31/11/2026"), null);
      assert.equal(lue("La date limite de remise des offres est reportée au 30/13/2026"), null);
    });

    test("ce qui n'est pas un texte, ou un jour de parution illisible", () => {
      assert.equal(lireEcheanceEcrite(42 as unknown as string, PARU), null);
      assert.equal(lireEcheanceEcrite("La date limite de remise des offres est reportée au 30/10/2026", "octobre"), null);
      assert.equal(lireEcheanceEcrite("La date limite de remise des offres est reportée au 30/10/2026", ""), null);
    });
  });

  describe("une date sans année", () => {
    test("elle est située d'après le jour de parution — dans l'année, ou la suivante", () => {
      assert.deepEqual(lue("La date limite de remise des offres est reportée au 12 novembre à 12h."), le("2026-11-12", "12:00"));
      assert.deepEqual(lue("La date limite de remise des offres est reportée au 5 janvier", "2026-12-20"), le("2027-01-05"));
    });

    test("⚠️  trop loin (plus de quatre mois), elle n'est pas devinée", () => {
      assert.equal(lue("La date limite de remise des offres est reportée au 3 mars"), null);
    });
  });

  describe("l'heure", () => {
    const apres = (suite: string) => lue(`La date limite de remise des offres est reportée au 30/10/2026${suite}`)?.heure;

    test("toutes ses écritures", () => {
      assert.equal(apres(" à 14 heures"), "14:00");
      assert.equal(apres(" - 16:00"), "16:00");
      assert.equal(apres(", heure locale : 12h00"), "12:00");
      assert.equal(apres(" avant 16h"), "16:00");
      assert.equal(apres(" 17 :00"), "17:00");
      assert.equal(apres(" à 9h30"), "09:30");
    });

    test("⚠️  une heure impossible n'est pas gardée, et un nombre qui suit n'est pas une heure", () => {
      assert.equal(apres(" à 25h00"), null);
      assert.equal(apres(" à 12h75"), null);
      assert.equal(apres(". 3 lots sont concernés"), null);
      assert.equal(apres(""), null);
    });
  });
});

/* ────────────────────────── Une ligne du BOAMP ────────────────────────── */

const ligne = (suite: Record<string, unknown>) => ({ idweb: "26-200", annonce_lie: ["26-100"], dateparution: PARU, url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-200", ...suite });
const national = (formulaire: "FNSimple" | "MAPA", infosRectif: unknown, suite: Record<string, unknown> = {}) =>
  ligne({ nature: "RECTIFICATIF", etat: "RECTIFICATIF", famille: formulaire === "MAPA" ? "MAPA" : "FNS", donnees: JSON.stringify({ [formulaire]: { rectificatif: { infosRectif } } }), ...suite });

describe("lire une suite", () => {
  test("un avis EUROPÉEN republié : la date est dans la colonne, lue à Paris, sans heure", () => {
    const s = lireSuite(ligne({ nature: "APPEL_OFFRE", etat: "RECTIFICATIF", famille: "JOUE", datelimitereponse: "2026-11-13T11:00:00+00:00" }));
    assert.deepEqual(s, {
      id: "26-200",
      genre: "rectificatif",
      parution: PARU,
      cibles: ["26-100"],
      echeance: { jour: "2026-11-13", heure: null },
      instant: "2026-11-13T11:00:00.000Z",
      republie: true,
      url: "https://www.boamp.fr/pages/avis/?q=idweb:26-200",
    });
    // 23 h 30 en temps universel, c'est déjà le lendemain à Paris.
    assert.equal(lireSuite(ligne({ nature: "APPEL_OFFRE", etat: "RECTIFICATIF", famille: "JOUE", datelimitereponse: "2026-11-13T23:30:00+00:00" }))?.echeance?.jour, "2026-11-14");
  });

  test("⚠️  le BOAMP l'étiquette « INITIAL » une fois sur deux : c'est la même chose", () => {
    // Mesuré le 12/10/2026 : 191 appels d'offres « INITIAL » désignent un autre appel d'offres — même acheteur, même objet.
    const initial = lireSuite(ligne({ nature: "APPEL_OFFRE", etat: "INITIAL", famille: "JOUE", datelimitereponse: "2026-11-13T11:00:00+00:00" }));
    assert.equal(initial?.genre, "rectificatif");
    assert.equal(initial?.republie, true);
    assert.deepEqual(initial?.echeance, { jour: "2026-11-13", heure: null });
  });

  test("un avis republié sans date limite : un rectificatif, sans date", () => {
    const s = lireSuite(ligne({ nature: "APPEL_OFFRE", etat: "RECTIFICATIF", famille: "JOUE", datelimitereponse: null }));
    assert.equal(s?.republie, true);
    assert.equal(s?.echeance, null);
    assert.equal(s?.instant, null);
  });

  test("un avis ADAPTÉ : le bloc rangé, lu tel qu'écrit", () => {
    const s = lireSuite(national("MAPA", { rubDelais: "ReceptionOffres", auLieuDeDate: "2026-10-16T12:00:00", lireDate: "2026-10-30T12:00:00" }));
    assert.equal(s?.genre, "rectificatif");
    assert.equal(s?.republie, false);
    assert.deepEqual(s?.echeance, { jour: "2026-10-30", heure: "12:00" });
    // L'heure d'un avis national est étiquetée telle qu'écrite : c'est ainsi que le BOAMP range ses dates limites.
    assert.equal(s?.instant, "2026-10-30T12:00:00.000Z");
    assert.deepEqual(lireSuite(national("MAPA", [{ rubDelais: "ReceptCandidatures", lireDate: "2026-11-02" }]))?.echeance, { jour: "2026-11-02", heure: null });
    assert.equal(lireSuite(national("MAPA", [{ rubDelais: "ReceptCandidatures", lireDate: "2026-11-02" }]))?.instant, "2026-11-02T23:59:00.000Z");
  });

  test("⚠️  un bloc rangé qui ne concerne pas les offres, ou dont la date est passée, n'est pas retenu", () => {
    assert.equal(lireSuite(national("MAPA", { rubDelais: "ValiditeOffres", lireDate: "2026-12-30T12:00:00" }))?.echeance, null);
    assert.equal(lireSuite(national("MAPA", { rubDelais: "ReceptionOffres", lireDate: "2026-10-01T12:00:00" }))?.echeance, null);
    assert.equal(lireSuite(national("MAPA", { rubDelais: "ReceptionOffres", lireDate: "bientôt" }))?.echeance, null);
  });

  test("un avis adapté en texte libre : la rubrique dit de quelle date on parle", () => {
    assert.deepEqual(lireSuite(national("MAPA", [{ rubrique: "Date limite de réception des offres", auLieuDe: "16/10/2026 à 12h", lire: "30/10/2026 à 12h" }]))?.echeance, { jour: "2026-10-30", heure: "12:00" });
    assert.deepEqual(lireSuite(national("MAPA", { ajouter: "La date limite de remise des offres est reportée au 30/10/2026 à 12h00" }))?.echeance, { jour: "2026-10-30", heure: "12:00" });
    assert.deepEqual(lireSuite(national("MAPA", { rubrique: "Date limite de remise des offres", apresLaMention: "16/10/2026", ajouter: "reportée au 30/10/2026" }))?.echeance, { jour: "2026-10-30", heure: null });
  });

  test("⚠️  chaque bloc est une phrase à lui : la rubrique « Visite » ne prête pas sa date, ni ne prend celle des offres", () => {
    const visite = { rubrique: "Visite du site", auLieuDe: "12/10/2026", lire: "19/10/2026" };
    const offres = { rubrique: "Date limite de remise des offres", auLieuDe: "16/10/2026 12h", lire: "30/10/2026 12h" };
    assert.deepEqual(lireSuite(national("MAPA", [visite, offres]))?.echeance, { jour: "2026-10-30", heure: "12:00" });
    assert.deepEqual(lireSuite(national("MAPA", [offres, visite]))?.echeance, { jour: "2026-10-30", heure: "12:00" });
    assert.equal(lireSuite(national("MAPA", [visite]))?.echeance, null);
    // Un bloc sans rubrique après celui des offres : sa date n'est pas « une seconde date limite ».
    assert.deepEqual(lireSuite(national("MAPA", [offres, { ajouter: "Réunion d'information reportée au 05/11/2026" }]))?.echeance, { jour: "2026-10-30", heure: "12:00" });
  });

  test("un avis NATIONAL : un texte libre, seul ou en liste", () => {
    assert.deepEqual(lireSuite(national("FNSimple", "La date limite de remise des offres est reportée au 30 octobre 2026 à 17 h."))?.echeance, { jour: "2026-10-30", heure: "17:00" });
    assert.deepEqual(lireSuite(national("FNSimple", ["Le lot 3 est modifié.", "Date limite de remise des offres : au lieu du 16/10/2026, lire 30/10/2026"]))?.echeance, { jour: "2026-10-30", heure: null });
    assert.equal(lireSuite(national("FNSimple", "Le lot 3 est modifié."))?.echeance, null);
  });

  test("le corps arrive aussi déjà décodé ; illisible, il laisse un rectificatif sans date", () => {
    const decode = ligne({ nature: "RECTIFICATIF", etat: "RECTIFICATIF", donnees: { FNSimple: { rectificatif: { infosRectif: "Date limite de remise des offres reportée au 30/10/2026" } } } });
    assert.deepEqual(lireSuite(decode)?.echeance, { jour: "2026-10-30", heure: null });
    const casse = lireSuite(ligne({ nature: "RECTIFICATIF", etat: "RECTIFICATIF", donnees: "{pas du json" }));
    assert.equal(casse?.genre, "rectificatif");
    assert.equal(casse?.echeance, null);
    // Sans corps du tout (premier appel, qui ne le demande pas) : pareil.
    assert.equal(lireSuite(ligne({ nature: "RECTIFICATIF", etat: "RECTIFICATIF" }))?.echeance, null);
  });

  test("une annulation, un résultat", () => {
    assert.equal(lireSuite(ligne({ nature: "ANNULATION", etat: "INITIAL" }))?.genre, "annulation");
    // Vu trois fois en soixante jours : un appel d'offres dont l'ÉTAT dit l'annulation.
    assert.equal(lireSuite(ligne({ nature: "APPEL_OFFRE", etat: "ANNULATION", famille: "JOUE", datelimitereponse: "2026-11-13T11:00:00+00:00" }))?.genre, "annulation");
    assert.equal(lireSuite(ligne({ nature: "ATTRIBUTION", etat: "INITIAL" }))?.genre, "resultat");
    // Le rectificatif d'un avis d'attribution reste un résultat : la NATURE passe avant l'état.
    assert.equal(lireSuite(ligne({ nature: "ATTRIBUTION", etat: "RECTIFICATIF" }))?.genre, "resultat");
    // …et son corps peut parler d'une date limite : ce n'est pas celle d'une réponse à remettre.
    assert.equal(lireSuite(national("FNSimple", "La date limite de remise des offres est reportée au 30/10/2026", { nature: "ATTRIBUTION" }))?.echeance, null);
    assert.equal(lireSuite(national("FNSimple", "La date limite de remise des offres est reportée au 30/10/2026", { nature: "ANNULATION", etat: "INITIAL" }))?.echeance, null);
    for (const genre of ["annulation", "resultat"]) {
      const s = lireSuite(ligne({ nature: genre === "annulation" ? "ANNULATION" : "ATTRIBUTION", etat: "INITIAL", datelimitereponse: "2026-11-13T11:00:00+00:00" }));
      assert.equal(s?.echeance, null, genre);
      assert.equal(s?.republie, false, genre);
    }
  });

  test("⚠️  les autres natures ne sont pas suivies : elles ne changent rien à une réponse", () => {
    assert.equal(lireSuite(ligne({ nature: "MODIFICATION", etat: "MODIFICATION" })), null);
    assert.equal(lireSuite(ligne({ nature: "EX_ANTE_VOLONTAIRE", etat: "INITIAL" })), null);
    assert.equal(lireSuite(ligne({ nature: "PRE-INFORMATION", etat: "INITIAL" })), null);
    assert.equal(lireSuite(ligne({ nature: "", etat: "RECTIFICATIF" })), null);
  });

  test("ce qui ne désigne rien, ou se désigne mal, n'est pas une suite", () => {
    assert.equal(lireSuite(ligne({ nature: "RECTIFICATIF", annonce_lie: null })), null);
    assert.equal(lireSuite(ligne({ nature: "RECTIFICATIF", annonce_lie: [] })), null);
    // Elle ne se désigne pas elle-même, et un numéro mal formé n'en est pas un.
    assert.equal(lireSuite(ligne({ nature: "RECTIFICATIF", annonce_lie: ["26-200"] })), null);
    assert.deepEqual(lireSuite(ligne({ nature: "RECTIFICATIF", annonce_lie: ["26-100", "26-100", "x' or 1=1", "26-200", "25-9"] }))?.cibles, ["26-100", "25-9"]);
    assert.deepEqual(lireSuite(ligne({ nature: "RECTIFICATIF", annonce_lie: "26-100" }))?.cibles, ["26-100"]);
    assert.equal(lireSuite(ligne({ nature: "RECTIFICATIF", idweb: "rectificatif" })), null);
    assert.equal(lireSuite(ligne({ nature: "RECTIFICATIF", dateparution: "hier" })), null);
    assert.equal(lireSuite(null), null);
    assert.equal(lireSuite("26-200"), null);
  });

  test("⚠️  seul le site du BOAMP est accepté comme destination", () => {
    assert.equal(lireSuite(ligne({ nature: "ANNULATION", url_avis: "https://exemple.test/avis" }))?.url, urlDeLAvis("26-200"));
    assert.equal(lireSuite(ligne({ nature: "ANNULATION", url_avis: "javascript:alert(1)" }))?.url, urlDeLAvis("26-200"));
    assert.equal(lireSuite(ligne({ nature: "ANNULATION", url_avis: undefined }))?.url, urlDeLAvis("26-200"));
  });

  test("le corps n'est demandé que pour y lire une date : c'est le seul champ lourd", () => {
    assert.deepEqual([...CHAMPS_D_UNE_SUITE], ["idweb", "etat", "nature", "famille", "annonce_lie", "dateparution", "datelimitereponse", "url_avis", "donnees"]);
  });

  test("⚠️  rien du texte de l'acheteur ne sort de la lecture : un jour, une heure", () => {
    const bavard = lireSuite(national("FNSimple", "Contact : Mme Inventée, inventee@mairie.example. La date limite de remise des offres est reportée au 30/10/2026 à 12h."));
    assert.deepEqual(bavard?.echeance, { jour: "2026-10-30", heure: "12:00" });
    assert.ok(!JSON.stringify(bavard).includes("Inventée") && !JSON.stringify(bavard).includes("example"));
    assert.deepEqual(Object.keys(bavard!).sort(), ["cibles", "echeance", "genre", "id", "instant", "parution", "republie", "url"]);
  });
});

/* ─────────────────────── Rattacher, puis conclure ─────────────────────── */

const suite = (id: string, s: Partial<Suite> = {}): Suite => ({ id, genre: "rectificatif", parution: PARU, cibles: ["26-100"], echeance: null, instant: null, republie: false, url: urlDeLAvis(id), ...s });
const datee = (id: string, jour: string, s: Partial<Suite> = {}): Suite => suite(id, { echeance: { jour, heure: "12:00" }, instant: `${jour}T12:00:00.000Z`, ...s });
const republiee = (id: string, parution: string, jour: string | null, s: Partial<Suite> = {}): Suite =>
  suite(id, { parution, republie: true, ...(jour ? { echeance: { jour, heure: null }, instant: `${jour}T10:00:00.000Z` } : {}), ...s });

describe("rattacher les suites à leur avis", () => {
  test("de proche en proche : le rectificatif d'un rectificatif est une suite de l'avis d'origine", () => {
    const r1 = suite("26-201", { parution: "2026-10-05" });
    const r2 = suite("26-202", { parution: "2026-10-09", cibles: ["26-201"] });
    const r3 = suite("26-203", { parution: "2026-10-11", cibles: ["26-202"] });
    const ailleurs = suite("26-900", { cibles: ["26-555"] });
    const parAvis = rattacher(["26-100", "26-555", "26-777"], [r3, ailleurs, r1, r2]);
    assert.deepEqual(parAvis.get("26-100")?.map((s) => s.id), ["26-201", "26-202", "26-203"]);
    assert.deepEqual(parAvis.get("26-555")?.map((s) => s.id), ["26-900"]);
    // Un avis sans suite n'a pas de ligne : « rien » ne se confond pas avec « une liste vide à relire ».
    assert.equal(parAvis.has("26-777"), false);
  });

  test("dans l'ordre des parutions, et du numéro le même jour ; chaque suite une fois", () => {
    const parAvis = rattacher(["26-100", "26-100"], [suite("26-210"), suite("26-99", { parution: "2026-10-09" }), suite("26-205", { parution: "2026-10-01" }), suite("26-210")]);
    assert.deepEqual(parAvis.get("26-100")?.map((s) => s.id), ["26-205", "26-99", "26-210"]);
  });

  test("⚠️  un avis ne devient pas sa propre suite, même si une suite le désigne en retour", () => {
    const boucle = suite("26-201", { cibles: ["26-100"] });
    const retour = suite("26-100", { cibles: ["26-201"] });
    assert.deepEqual(rattacher(["26-100"], [boucle, retour]).get("26-100")?.map((s) => s.id), ["26-201"]);
  });
});

describe("où en est un avis, d'après ses suites", () => {
  test("sans suite : rien", () => {
    assert.deepEqual(bilanDesSuites([], "2026-10-30"), { rectificatif: null, echeance: null, instant: null, source: null, annulation: null, resultat: null, relance: null, relances: [] });
  });

  test("la dernière date DITE fait foi : un rectificatif plus récent qui parle d'autre chose ne la défait pas", () => {
    const dit = datee("26-201", "2026-11-13", { parution: "2026-10-05" });
    const autre = suite("26-202", { parution: "2026-10-09" });
    const b = bilanDesSuites([autre, dit], "2026-10-30");
    assert.deepEqual(b.echeance, { jour: "2026-11-13", heure: "12:00" });
    assert.equal(b.instant, "2026-11-13T12:00:00.000Z");
    assert.equal(b.source?.id, "26-201");
    // Le dernier rectificatif PARU, lui, est le plus récent : c'est vers lui que l'écran renvoie.
    assert.equal(b.rectificatif?.id, "26-202");
  });

  test("deux rectificatifs datés : le plus récent l'emporte, quel que soit l'ordre d'arrivée", () => {
    const premier = datee("26-201", "2026-11-06", { parution: "2026-10-05" });
    const second = datee("26-202", "2026-11-20", { parution: "2026-10-09" });
    assert.equal(bilanDesSuites([second, premier], "2026-10-30").echeance?.jour, "2026-11-20");
    assert.equal(bilanDesSuites([premier, second], "2026-10-30").source?.id, "26-202");
  });

  test("un avis republié PENDANT que la consultation est ouverte la remplace, et sa date fait foi", () => {
    const b = bilanDesSuites([republiee("26-201", "2026-10-20", "2026-11-13")], "2026-10-30");
    assert.equal(b.rectificatif?.id, "26-201");
    assert.equal(b.echeance?.jour, "2026-11-13");
    assert.equal(b.relance, null);
    // Paru le jour même de la date limite : elle court encore.
    assert.equal(bilanDesSuites([republiee("26-201", "2026-10-30", "2026-11-13")], "2026-10-30").relance, null);
  });

  test("⚠️  republié APRÈS la date limite : une réouverture ou une relance — signalée, sa date n'est pas tenue pour la nouvelle", () => {
    const b = bilanDesSuites([republiee("26-201", "2026-10-31", "2026-11-20")], "2026-10-30");
    assert.equal(b.relance?.id, "26-201");
    assert.deepEqual(b.relances.map((s) => s.id), ["26-201"]);
    assert.equal(b.echeance, null);
    assert.equal(b.source, null);
    assert.equal(b.rectificatif, null);
  });

  test("une chaîne de reports : chaque avis est jugé d'après la date en vigueur À SA PARUTION", () => {
    // Relevé le 12/10/2026 : limite au 1er octobre, repoussée au 15 (avis du 26 septembre), puis au 26 (avis du 11 octobre).
    const n1 = republiee("26-201", "2026-09-26", "2026-10-15");
    const n2 = republiee("26-202", "2026-10-11", "2026-10-26", { cibles: ["26-100", "26-201"] });
    const b = bilanDesSuites([n2, n1], "2026-10-01");
    assert.equal(b.echeance?.jour, "2026-10-26");
    assert.equal(b.rectificatif?.id, "26-202");
    assert.equal(b.relance, null);
    // Sans le premier report, le second arrive « après la clôture » : c'est bien une réouverture, vue de l'avis d'origine.
    assert.equal(bilanDesSuites([n2], "2026-10-01").relance?.id, "26-202");
  });

  test("un rectificatif NATIONAL qui dit une date la change, même paru après l'ancienne échéance", () => {
    const tardif = datee("26-201", "2026-11-13", { parution: "2026-11-02" });
    const b = bilanDesSuites([tardif], "2026-10-30");
    assert.equal(b.echeance?.jour, "2026-11-13");
    assert.equal(b.relance, null);
    // Et l'avis republié qui le suit est jugé d'après CETTE date : il la prolonge.
    const suivant = republiee("26-202", "2026-11-10", "2026-11-27");
    assert.equal(bilanDesSuites([tardif, suivant], "2026-10-30").echeance?.jour, "2026-11-27");
  });

  test("un avis sans date limite : l'avis republié la lui donne", () => {
    assert.equal(bilanDesSuites([republiee("26-201", "2026-10-20", "2026-11-13")], null).echeance?.jour, "2026-11-13");
    assert.equal(bilanDesSuites([republiee("26-201", "2026-10-20", "2026-11-13")], "pas un jour").echeance?.jour, "2026-11-13");
  });

  test("un avis republié sans date remplace sans rien dire de la date", () => {
    const b = bilanDesSuites([datee("26-201", "2026-11-13", { parution: "2026-10-05" }), republiee("26-202", "2026-10-09", null)], "2026-10-30");
    assert.equal(b.rectificatif?.id, "26-202");
    assert.equal(b.echeance?.jour, "2026-11-13");
    assert.equal(b.source?.id, "26-201");
  });

  test("l'annulation et le résultat : le dernier de chaque", () => {
    const b = bilanDesSuites([suite("26-301", { genre: "resultat", parution: "2026-12-01" }), suite("26-302", { genre: "resultat", parution: "2026-12-15" }), suite("26-250", { genre: "annulation" })], "2026-10-30");
    assert.equal(b.resultat?.id, "26-302");
    assert.equal(b.annulation?.id, "26-250");
    assert.equal(b.rectificatif, null);
  });

  test("la liste reçue n'est pas réordonnée", () => {
    const recues = [datee("26-202", "2026-11-20"), datee("26-201", "2026-11-06", { parution: "2026-10-05" })];
    bilanDesSuites(recues, "2026-10-30");
    assert.deepEqual(recues.map((s) => s.id), ["26-202", "26-201"]);
  });
});

/* ──────────────────── Ce que cela change à une annonce ──────────────────── */

const annonce = (n: number, suite: Record<string, unknown> = {}): Annonce =>
  lireAnnonce({
    idweb: `26-${n}`,
    objet: `Marché d'essai n° ${n}`,
    nomacheteur: "Commune d'Essai",
    dateparution: "2026-10-01",
    datelimitereponse: "2026-10-30T12:00:00+00:00",
    code_departement: ["14"],
    descripteur_code: ["222"],
    type_marche: ["TRAVAUX"],
    famille: "FNS",
    etat: "INITIAL",
    url_avis: `https://www.boamp.fr/pages/avis/?q=idweb:26-${n}`,
    ...suite,
  })!;

describe("une annonce telle que ses suites la laissent", () => {
  test("sans suite ni version précédente : rendue telle quelle, le même objet", () => {
    const a = annonce(100);
    assert.equal(appliquerLesSuites(a, []), a);
    assert.equal(a.evolution, undefined);
  });

  test("une date repoussée : la date en vigueur, et le jour d'avant", () => {
    const a = appliquerLesSuites(annonce(100), [datee("26-201", "2026-11-13")]);
    assert.equal(a.jourLimite, "2026-11-13");
    assert.equal(a.heureLimite, "12:00");
    assert.equal(a.limite, "2026-11-13T12:00:00.000Z");
    assert.deepEqual(a.evolution, { rectifie: { id: "26-201", le: PARU, url: urlDeLAvis("26-201"), complet: false }, ancienJour: "2026-10-30", annule: null, resultat: null, relance: null, remplace: [] });
    // L'étiquette de l'avis d'origine ne change pas : c'est l'évolution qui parle.
    assert.equal(a.rectificatif, false);
  });

  test("⚠️  un rectificatif qui ne donne que le JOUR ne garde pas l'heure d'avant", () => {
    const a = appliquerLesSuites(annonce(100), [suite("26-201", { echeance: { jour: "2026-11-13", heure: null }, instant: "2026-11-13T23:59:00.000Z" })]);
    assert.equal(a.jourLimite, "2026-11-13");
    assert.equal(a.heureLimite, null);
  });

  test("le même jour, sans heure : rien ne change — l'heure de l'avis tient", () => {
    const a = appliquerLesSuites(annonce(100), [suite("26-201", { echeance: { jour: "2026-10-30", heure: null }, instant: "2026-10-30T23:59:00.000Z" })]);
    assert.equal(a.jourLimite, "2026-10-30");
    assert.equal(a.heureLimite, "12:00");
    assert.equal(a.limite, "2026-10-30T12:00:00.000Z");
    assert.equal(a.evolution?.ancienJour, null);
    assert.equal(a.evolution?.rectifie?.id, "26-201");
  });

  test("le même jour, une autre heure : l'heure change, sans « jour d'avant »", () => {
    const a = appliquerLesSuites(annonce(100), [suite("26-201", { echeance: { jour: "2026-10-30", heure: "17:00" }, instant: "2026-10-30T17:00:00.000Z" })]);
    assert.equal(a.heureLimite, "17:00");
    assert.equal(a.limite, "2026-10-30T17:00:00.000Z");
    assert.equal(a.evolution?.ancienJour, null);
  });

  test("un rectificatif sans date lisible : la date d'origine reste, l'écran saura qu'un rectificatif est paru", () => {
    const a = appliquerLesSuites(annonce(100), [suite("26-201")]);
    assert.equal(a.jourLimite, "2026-10-30");
    assert.equal(a.evolution?.rectifie?.id, "26-201");
    assert.equal(a.evolution?.ancienJour, null);
  });

  test("annulé, attribué, rouvert : chacun son renvoi", () => {
    const a = appliquerLesSuites(annonce(100), [suite("26-250", { genre: "annulation" }), suite("26-300", { genre: "resultat", parution: "2026-12-01" }), republiee("26-260", "2026-11-05", "2026-11-27")]);
    assert.equal(a.evolution?.annule?.id, "26-250");
    assert.equal(a.evolution?.resultat?.id, "26-300");
    assert.deepEqual(a.evolution?.relance, { id: "26-260", le: "2026-11-05", url: urlDeLAvis("26-260"), complet: true });
    // Rouverte après la clôture : la date de l'avis d'origine n'est pas touchée.
    assert.equal(a.jourLimite, "2026-10-30");
    assert.equal(a.evolution?.rectifie, null);
  });

  test("un avis remplacé pendant qu'il est ouvert renvoie à un avis COMPLET : il a son propre dossier", () => {
    const a = appliquerLesSuites(annonce(100, { famille: "JOUE" }), [republiee("26-201", "2026-10-20", "2026-11-13")]);
    assert.equal(a.jourLimite, "2026-11-13");
    assert.equal(a.evolution?.rectifie?.complet, true);
    assert.equal(a.evolution?.ancienJour, "2026-10-30");
  });

  test("une NOUVELLE version porte les numéros de celles qu'elle remplace — et se dit rectifiée, même étiquetée « INITIAL »", () => {
    const nouvelle = annonce(201, { annonce_lie: ["26-100", "26-150"] });
    assert.deepEqual(nouvelle.precedents, ["26-100", "26-150"]);
    assert.equal(nouvelle.rectificatif, false);
    const a = appliquerLesSuites(nouvelle, []);
    assert.equal(a.rectificatif, true);
    assert.deepEqual(a.evolution, { rectifie: null, ancienJour: null, annule: null, resultat: null, relance: null, remplace: ["26-100", "26-150"] });
    assert.equal(a.jourLimite, nouvelle.jourLimite);
  });

  test("l'annonce reçue n'est pas modifiée", () => {
    const a = annonce(100);
    const avant = JSON.stringify(a);
    appliquerLesSuites(a, [datee("26-201", "2026-11-13")]);
    assert.equal(JSON.stringify(a), avant);
  });
});

describe("les numéros qu'un avis désigne", () => {
  test("lus avec la liste, relus un à un, sans lui-même ni doublon", () => {
    assert.deepEqual(annonce(100).precedents, []);
    assert.deepEqual(annonce(100, { annonce_lie: null }).precedents, []);
    assert.deepEqual(annonce(201, { annonce_lie: ["26-100", "26-100", "26-201", "n'importe quoi", "25-77"] }).precedents, ["26-100", "25-77"]);
    assert.deepEqual(annonce(201, { annonce_lie: "26-100" }).precedents, ["26-100"]);
  });
});

describe("la liste, une fois les suites connues", () => {
  const LE_12 = new Date("2026-10-12T08:00:00Z");
  const ids = (liste: Annonce[]) => liste.map((a) => a.id);

  test("sans suite : la liste telle quelle", () => {
    const liste = [annonce(100), annonce(101)];
    assert.deepEqual(corrigerLaListe(liste, new Map(), LE_12), liste);
  });

  test("un avis annulé n'est plus proposé", () => {
    const parAvis = new Map([["26-100", [suite("26-250", { genre: "annulation" })]]]);
    assert.deepEqual(ids(corrigerLaListe([annonce(100), annonce(101)], parAvis, LE_12)), ["26-101"]);
  });

  test("la date en vigueur : repoussée, elle se lit ; avancée dans le passé, le marché sort", () => {
    const parAvis = new Map([
      ["26-100", [datee("26-201", "2026-11-13")]],
      ["26-101", [datee("26-202", "2026-10-10", { cibles: ["26-101"] })]],
    ]);
    const liste = corrigerLaListe([annonce(100), annonce(101), annonce(102)], parAvis, LE_12);
    assert.deepEqual(ids(liste), ["26-100", "26-102"]);
    assert.equal(liste[0].jourLimite, "2026-11-13");
    assert.equal(liste[0].evolution?.ancienJour, "2026-10-30");
  });

  test("⚠️  un marché REPÊCHÉ — clos d'après sa propre ligne, mais repoussé — reste ; clos sans report, il sort", () => {
    const clos = { datelimitereponse: "2026-10-08T12:00:00+00:00" };
    const parAvis = new Map([["26-100", [datee("26-201", "2026-10-22", { parution: "2026-10-09" })]]]);
    const liste = corrigerLaListe([annonce(100, clos), annonce(101, clos)], parAvis, LE_12);
    assert.deepEqual(ids(liste), ["26-100"]);
    assert.equal(liste[0].jourLimite, "2026-10-22");
  });

  test("le jour même de la date limite, le marché est encore là ; un avis sans date aussi", () => {
    const liste = corrigerLaListe([annonce(100, { datelimitereponse: "2026-10-12T12:00:00+00:00" }), annonce(101, { datelimitereponse: null })], new Map(), LE_12);
    assert.deepEqual(ids(liste), ["26-100", "26-101"]);
  });

  test("d'une consultation republiée, seule la dernière version reste — avec le jour d'avant et les numéros qu'elle remplace", () => {
    const ancienne = annonce(100, { famille: "JOUE" });
    const nouvelle = annonce(201, { famille: "JOUE", dateparution: "2026-10-09", datelimitereponse: "2026-11-13T11:00:00+00:00" });
    const parAvis = new Map([["26-100", [republiee("26-201", "2026-10-09", "2026-11-13")]]]);
    const liste = corrigerLaListe([nouvelle, ancienne, annonce(102)], parAvis, LE_12);
    assert.deepEqual(ids(liste), ["26-201", "26-102"]);
    assert.deepEqual(liste[0].evolution, { rectifie: { id: "26-201", le: "2026-10-09", url: urlDeLAvis("26-201"), complet: true }, ancienJour: "2026-10-30", annule: null, resultat: null, relance: null, remplace: ["26-100"] });
    assert.equal(liste[0].rectificatif, true);
    assert.equal(liste[0].jourLimite, "2026-11-13");
  });

  test("⚠️  sans les suites (le BOAMP ne les a pas rendues), les numéros de la nouvelle version suffisent à écarter l'ancienne", () => {
    const ancienne = annonce(100, { famille: "JOUE" });
    const nouvelle = annonce(201, { famille: "JOUE", dateparution: "2026-10-09", datelimitereponse: "2026-11-13T11:00:00+00:00", annonce_lie: ["26-100", "26-50"] });
    const liste = corrigerLaListe([ancienne, nouvelle], new Map(), LE_12);
    assert.deepEqual(ids(liste), ["26-201"]);
    // Elle porte TOUS les numéros qu'elle désigne — y compris une version qui n'est plus dans la liste : ce que l'équipe en avait décidé la suit.
    assert.deepEqual(liste[0].evolution?.remplace, ["26-100", "26-50"]);
    assert.equal(liste[0].evolution?.ancienJour, "2026-10-30");
  });

  test("trois versions : la dernière seule, et le jour d'avant est celui de la précédente", () => {
    const v1 = annonce(100, { famille: "JOUE", datelimitereponse: "2026-10-20T10:00:00+00:00" });
    const v2 = annonce(150, { famille: "JOUE", dateparution: "2026-10-05", datelimitereponse: "2026-10-30T10:00:00+00:00", annonce_lie: ["26-100"] });
    const v3 = annonce(201, { famille: "JOUE", dateparution: "2026-10-09", datelimitereponse: "2026-11-13T11:00:00+00:00", annonce_lie: ["26-100", "26-150"] });
    const liste = corrigerLaListe([v1, v2, v3], new Map(), LE_12);
    assert.deepEqual(ids(liste), ["26-201"]);
    assert.equal(liste[0].evolution?.ancienJour, "2026-10-30");
    assert.deepEqual(liste[0].evolution?.remplace, ["26-100", "26-150"]);
  });

  test("une nouvelle version à la MÊME date : elle remplace, sans « jour d'avant »", () => {
    const ancienne = annonce(100, { famille: "JOUE" });
    const nouvelle = annonce(201, { famille: "JOUE", dateparution: "2026-10-09", annonce_lie: ["26-100"] });
    const liste = corrigerLaListe([ancienne, nouvelle], new Map(), LE_12);
    assert.deepEqual(ids(liste), ["26-201"]);
    assert.equal(liste[0].evolution?.ancienJour, null);
    assert.equal(liste[0].evolution?.rectifie?.id, "26-201");
  });

  test("une version précédente absente de la liste : la nouvelle la désigne quand même", () => {
    const nouvelle = annonce(201, { annonce_lie: ["26-100"] });
    const liste = corrigerLaListe([nouvelle], new Map(), LE_12);
    assert.deepEqual(liste[0].evolution?.remplace, ["26-100"]);
    assert.equal(liste[0].rectificatif, true);
    // On ne connaît pas sa date : on n'en invente pas.
    assert.equal(liste[0].evolution?.ancienJour, null);
    assert.equal(liste[0].evolution?.rectifie, null);
  });

  test("une annonce rendue deux fois par le portail n'est gardée qu'une fois", () => {
    assert.deepEqual(ids(corrigerLaListe([annonce(100), annonce(100), annonce(101)], new Map(), LE_12)), ["26-100", "26-101"]);
  });

  test("« aujourd'hui » se compte à Paris", () => {
    // Le 12 à 23 h 30 en temps universel, c'est déjà le 13 à Paris : un marché clos le 12 n'y est plus.
    const tard = new Date("2026-10-12T23:30:00Z");
    assert.deepEqual(ids(corrigerLaListe([annonce(100, { datelimitereponse: "2026-10-12T12:00:00+00:00" })], new Map(), tard)), []);
  });
});
