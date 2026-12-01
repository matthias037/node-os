import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { CONNECTEURS } from "@/config/confiance";
import { PAS_ENCORE, pasEncorePour } from "@/config/connecteurs";
import { SERVICES_CONNECTES } from "@/config/legal";
import { CAPACITES, capaciteAccordee, lectureDesRendezVousPermise, porteesDApprobation, porteesPour as porteesMicrosoft } from "@/config/microsoft365";
import {
  GARANTIES_DE_LECTURE,
  RETOURS_RENDEZVOUS,
  TEXTES_DE_LAGENDA_LU,
  compteDeRendezVous,
  phraseDArret,
  phraseDeMiseEnPlace,
  phraseDuRefus,
} from "@/config/rendezvous";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import {
  CHAMPS_GRAPH,
  DELAI_DE_LECTURE_MS,
  LectureImpossible,
  MAX_PAR_AGENDA,
  REFUS_A_REGLER,
  REFUS_DE_LECTURE,
  cheminGoogle,
  cheminGraph,
  fenetreDesRendezVous,
  lienDAgenda,
  lireGoogle,
  lireGraph,
  lireLesRendezVous,
  nombreDansLaFenetre,
  rangerLesRendezVous,
  refusDe,
  texteDAgenda,
  type Brut,
  type MoyensDeLecture,
  type RefusDeLecture,
} from "@/lib/agenda/rendezvous";
import type { CompteDeRendezVous, EtatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { fournisseursDeRendezVous, lecturePermise, porteQueLaLecture, rendezVousEnEssai, rendezVousOuvertsA } from "@/lib/agenda/rendezvous-ouverture";
import { ErreurDeFournisseur, RefusDeJeton } from "@/lib/comptes-relies/erreurs";
import { USAGES, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import {
  PASTILLES_DE_LECTURE,
  branchements,
  etatDesRendezVousBranches,
  momentDeLecture,
  panneauInitial,
  sansLesComptesDelies,
} from "@/lib/connecteurs/vue-densemble";
import { BASE as BASE_GOOGLE, adresseSure as adresseGoogleSure } from "@/lib/google-agenda/api";
import {
  PORTEE_AGENDA,
  PORTEE_FICHIERS,
  PORTEE_RENDEZVOUS,
  REFUS_PAR_USAGE,
  echangerCode,
  porteesPour as porteesGoogle,
  rendezVousAccordes,
  usageDurable,
} from "@/lib/google-agenda/oauth";
import { BASE as BASE_GRAPH, adresseSure as adresseGraphSure } from "@/lib/microsoft365/graph";
import { usageOuvert } from "@/lib/microsoft365/ouvertures";
import { RATE_LIMITS } from "@/lib/rate-limit";

/**
 * L'affichage des rendez-vous : ceux d'aujourd'hui et de demain, LUS dans
 * l'agenda de la personne (Google Agenda, Outlook) et montrés sur son accueil.
 *
 * ⚠️  Les agendas sont des DOUBLES : ces tests éprouvent notre logique contre
 *     la forme que Google et Microsoft DOCUMENTENT, pas contre ce qu'ils
 *     répondent réellement — c'est l'essai sur un vrai compte qui le dira
 *     (`ops/RENDEZ-VOUS.md`). Ce qui tient à la base (la demande, le
 *     cloisonnement par personne, ce qui part quand on délie) est éprouvé
 *     contre un vrai PostgreSQL par `./ops/essai-connecteurs.sh`.
 *
 * ── Ce que ces tests gardent, et pourquoi ───────────────────────────────────
 *
 * C'est le premier connecteur qui lit chez la personne des textes écrits par
 * des TIERS. Trois fautes y seraient graves, et aucune ne se verrait :
 *
 *   • montrer une heure fausse — un rendez-vous manqué ;
 *   • écrire « Rien de prévu » au-dessus d'un agenda qu'on n'a pas pu lire ;
 *   • garder, journaliser ou transmettre un rendez-vous qu'on a promis de ne
 *     faire que montrer.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const SOURCES = path.join(RACINE, "src");
const DEPOT = path.resolve(RACINE, "..");
const source = (chemin: string) => readFileSync(path.join(SOURCES, chemin), "utf8");
const lire = (chemin: string) => readFileSync(path.join(DEPOT, chemin), "utf8");
/** Le code sans ses commentaires : une règle écrite dans un commentaire n'est pas une règle tenue. */
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

/** Tous les fichiers de code sous un dossier de `src/`. */
function fichiers(dossier: string): string[] {
  const racine = path.join(SOURCES, dossier);
  const trouves: string[] = [];
  const visiter = (d: string) => {
    for (const nom of readdirSync(d)) {
      const chemin = path.join(d, nom);
      if (statSync(chemin).isDirectory()) visiter(chemin);
      else if (/\.(ts|tsx)$/.test(nom)) trouves.push(path.relative(SOURCES, chemin));
    }
  };
  visiter(racine);
  return trouves;
}

// Un mercredi d'octobre, 22 h 30 à Paris (heure d'été : +2).
const SOIR = new Date("2026-10-07T20:30:00Z");
const F = fenetreDesRendezVous(SOIR);
const Z = (iso: string) => Date.parse(iso);

const brut = (o: Partial<Brut> & ({ journee: true; du: string; au: string } | { journee: false; debut: number; fin: number })): Brut =>
  ({ titre: "Rendez-vous", lieu: null, prive: false, lien: null, ...o }) as Brut;

describe("la fenêtre : aujourd'hui et demain, à l'heure du site", () => {
  test("les jours sont ceux de Paris, et les bornes ses minuits", () => {
    assert.deepEqual(F.jours, ["2026-10-07", "2026-10-08"]);
    assert.deepEqual(
      F.bornes.map((b) => new Date(b).toISOString()),
      ["2026-10-06T22:00:00.000Z", "2026-10-07T22:00:00.000Z", "2026-10-08T22:00:00.000Z"],
    );
  });

  test("⚠️  à 0 h 30 à Paris, le serveur est encore la veille : « aujourd'hui » est le jour de Paris", () => {
    const f = fenetreDesRendezVous(new Date("2026-10-07T22:30:00Z"));
    assert.deepEqual(f.jours, ["2026-10-08", "2026-10-09"]);
    assert.equal(new Date(f.bornes[0]).toISOString(), "2026-10-07T22:00:00.000Z");
  });

  test("en hiver, minuit à Paris est 23 h en temps universel", () => {
    const f = fenetreDesRendezVous(new Date("2027-01-15T10:00:00Z"));
    assert.deepEqual(f.jours, ["2027-01-15", "2027-01-16"]);
    assert.deepEqual(
      f.bornes.map((b) => new Date(b).toISOString()),
      ["2027-01-14T23:00:00.000Z", "2027-01-15T23:00:00.000Z", "2027-01-16T23:00:00.000Z"],
    );
  });

  test("⚠️  le jour du passage à l'heure d'hiver dure 25 heures, celui du passage à l'heure d'été 23", () => {
    // Dimanche 25 octobre 2026 : à 3 h, il est 2 h.
    const automne = fenetreDesRendezVous(new Date("2026-10-24T12:00:00Z"));
    assert.deepEqual(automne.jours, ["2026-10-24", "2026-10-25"]);
    assert.equal((automne.bornes[1] - automne.bornes[0]) / 3_600_000, 24);
    assert.equal((automne.bornes[2] - automne.bornes[1]) / 3_600_000, 25);
    assert.equal(new Date(automne.bornes[2]).toISOString(), "2026-10-25T23:00:00.000Z");
    // Dimanche 28 mars 2027 : à 2 h, il est 3 h.
    const printemps = fenetreDesRendezVous(new Date("2027-03-27T12:00:00Z"));
    assert.deepEqual(printemps.jours, ["2027-03-27", "2027-03-28"]);
    assert.equal((printemps.bornes[2] - printemps.bornes[1]) / 3_600_000, 23);
  });

  test("la fin du mois et de l'année se franchissent", () => {
    assert.deepEqual(fenetreDesRendezVous(new Date("2026-12-31T12:00:00Z")).jours, ["2026-12-31", "2027-01-01"]);
    assert.deepEqual(fenetreDesRendezVous(new Date("2028-02-28T12:00:00Z")).jours, ["2028-02-28", "2028-02-29"]);
  });
});

describe("ce qui est demandé à l'agenda : ce qu'on affiche, et rien d'autre", () => {
  test("Google : l'agenda principal, entre les deux bornes, répétitions dépliées", () => {
    const chemin = cheminGoogle(F);
    assert.ok(chemin.startsWith("/calendars/primary/events?"));
    const q = new URLSearchParams(chemin.slice(chemin.indexOf("?") + 1));
    assert.equal(q.get("timeMin"), "2026-10-06T22:00:00.000Z");
    assert.equal(q.get("timeMax"), "2026-10-08T22:00:00.000Z");
    assert.equal(q.get("singleEvents"), "true");
    assert.equal(q.get("orderBy"), "startTime");
    assert.equal(q.get("maxResults"), String(MAX_PAR_AGENDA));
    assert.equal(q.get("timeZone"), "Europe/Paris");
    // Le jeton ne part que vers l'API d'agenda de Google.
    assert.equal(adresseGoogleSure(`${BASE_GOOGLE}${chemin}`), true);
  });

  test("⚠️  Google : ni le texte, ni les adresses des participants, ni les pièces jointes ne sont demandés", () => {
    const q = new URLSearchParams(cheminGoogle(F).split("?")[1]);
    const champs = q.get("fields") ?? "";
    assert.equal(champs, "nextPageToken,items(status,summary,location,start,end,htmlLink,eventType,visibility,attendees(self,responseStatus))");
    for (const interdit of ["description", "email", "displayName", "attachments", "creator", "organizer", "conferenceData", "hangoutLink"]) {
      assert.equal(champs.includes(interdit), false, interdit);
    }
    // D'une réunion à trente, Google ne rend que la personne elle-même.
    assert.equal(q.get("maxAttendees"), "1");
  });

  test("Microsoft : la vue du calendrier par défaut, entre les deux bornes", () => {
    const chemin = cheminGraph(F);
    assert.ok(chemin.startsWith("/me/calendarView?"));
    assert.match(chemin, /startDateTime=2026-10-06T22%3A00%3A00\.000Z&endDateTime=2026-10-08T22%3A00%3A00\.000Z/);
    assert.match(chemin, new RegExp(`&\\$top=${MAX_PAR_AGENDA}$`));
    assert.match(chemin, /&\$orderby=start\/dateTime&/);
    assert.equal(adresseGraphSure(`${BASE_GRAPH}${chemin}`), true);
  });

  test("⚠️  Microsoft : ni `body`, ni `attendees`, ni `attachments`", () => {
    assert.equal(CHAMPS_GRAPH, "subject,start,end,isAllDay,isCancelled,location,sensitivity,responseStatus,webLink");
    assert.match(cheminGraph(F), new RegExp(`&\\$select=${CHAMPS_GRAPH}&`));
    for (const interdit of ["body", "attendees", "attachments", "organizer", "onlineMeeting", "extensions"]) {
      assert.equal(CHAMPS_GRAPH.includes(interdit), false, interdit);
    }
  });

  test("cinquante rendez-vous au plus par agenda, huit secondes au plus par lecture", () => {
    assert.equal(MAX_PAR_AGENDA, 50);
    assert.equal(DELAI_DE_LECTURE_MS, 8_000);
  });
});

describe("la réponse de Google Agenda", () => {
  const evenement = (o: Record<string, unknown> = {}) => ({
    status: "confirmed",
    summary: "Réunion de chantier",
    location: "12 rue des Lilas, Lille",
    start: { dateTime: "2026-10-08T09:30:00+02:00", timeZone: "Europe/Paris" },
    end: { dateTime: "2026-10-08T10:15:00+02:00", timeZone: "Europe/Paris" },
    htmlLink: "https://www.google.com/calendar/event?eid=abc123",
    eventType: "default",
    ...o,
  });

  test("un rendez-vous à heure dite : ses deux instants, son intitulé, son lieu, son lien", () => {
    const { bruts, illisibles, tronque } = lireGoogle({ items: [evenement()] });
    assert.deepEqual(bruts, [
      {
        titre: "Réunion de chantier",
        lieu: "12 rue des Lilas, Lille",
        prive: false,
        lien: "https://www.google.com/calendar/event?eid=abc123",
        journee: false,
        debut: Z("2026-10-08T07:30:00Z"),
        fin: Z("2026-10-08T08:15:00Z"),
      },
    ]);
    assert.equal(illisibles, 0);
    assert.equal(tronque, false);
  });

  test("une journée entière : son premier jour, et le dernier EXCLU", () => {
    const { bruts } = lireGoogle({ items: [evenement({ start: { date: "2026-10-08" }, end: { date: "2026-10-10" } })] });
    assert.deepEqual([bruts[0].journee, bruts[0].journee && bruts[0].du, bruts[0].journee && bruts[0].au], [true, "2026-10-08", "2026-10-10"]);
    // Sans fin lisible, elle dure un jour.
    for (const fin of [{}, { date: "pas une date" }, { date: "2026-10-08" }, { date: "2026-10-01" }]) {
      const b = lireGoogle({ items: [evenement({ start: { date: "2026-10-08" }, end: fin })] }).bruts[0];
      assert.equal(b.journee && b.au, "2026-10-09", JSON.stringify(fin));
    }
  });

  test("ce qui n'est pas un rendez-vous à montrer est écarté, sans être compté « illisible »", () => {
    const ecartes = [
      evenement({ status: "cancelled" }),
      evenement({ eventType: "workingLocation" }),
      evenement({ eventType: "birthday" }),
      // L'invitation que la personne a REFUSÉE.
      evenement({ attendees: [{ self: true, responseStatus: "declined" }] }),
    ];
    assert.deepEqual(lireGoogle({ items: ecartes }), { bruts: [], illisibles: 0, tronque: false });
  });

  test("⚠️  le refus d'un AUTRE participant n'écarte rien, ni une réponse en attente", () => {
    for (const attendees of [
      [{ responseStatus: "declined" }, { self: true, responseStatus: "accepted" }],
      [{ self: true, responseStatus: "needsAction" }],
      [{ self: true, responseStatus: "tentative" }],
      [{ self: false, responseStatus: "declined" }],
    ]) {
      assert.equal(lireGoogle({ items: [evenement({ attendees })] }).bruts.length, 1, JSON.stringify(attendees));
    }
    // Une absence, un temps réservé, un billet lu dans Gmail restent des rendez-vous.
    for (const eventType of ["outOfOffice", "focusTime", "fromGmail", undefined]) {
      assert.equal(lireGoogle({ items: [evenement({ eventType })] }).bruts.length, 1, String(eventType));
    }
  });

  test("⚠️  un rendez-vous PRIVÉ ne laisse sortir ni son intitulé ni son lieu", () => {
    for (const visibility of ["private", "confidential"]) {
      const [b] = lireGoogle({ items: [evenement({ visibility, summary: "Médecin", location: "Cabinet du Dr Martin" })] }).bruts;
      assert.deepEqual([b.titre, b.lieu, b.prive], [null, null, true], visibility);
      assert.equal(JSON.stringify(b).includes("Médecin") || JSON.stringify(b).includes("Martin"), false);
    }
    for (const visibility of ["default", "public", undefined]) {
      assert.equal(lireGoogle({ items: [evenement({ visibility })] }).bruts[0].prive, false);
    }
  });

  test("⚠️  une heure sans décalage ne s'affiche pas : elle est comptée « illisible », jamais devinée", () => {
    const sans = lireGoogle({
      items: [
        evenement({ start: { dateTime: "2026-10-08T09:30:00" } }),
        evenement({ start: {} }),
        evenement({ start: { dateTime: "demain matin" } }),
        null,
        "texte",
      ],
    });
    assert.equal(sans.bruts.length, 0);
    assert.equal(sans.illisibles, 5);
    // Le temps universel est un décalage comme un autre.
    assert.equal(lireGoogle({ items: [evenement({ start: { dateTime: "2026-10-08T07:30:00Z" } })] }).bruts.length, 1);
  });

  test("une fin absente ou antérieure au début : le rendez-vous n'a pas de durée, il n'est pas perdu", () => {
    for (const end of [{}, { dateTime: "2026-10-08T08:00:00+02:00" }, { dateTime: "illisible" }]) {
      const [b] = lireGoogle({ items: [evenement({ end })] }).bruts;
      assert.equal(!b.journee && b.fin === b.debut, true, JSON.stringify(end));
    }
  });

  test("au-delà de cinquante, la liste est dite coupée — et rien de plus n'est lu", () => {
    const beaucoup = Array.from({ length: 80 }, (_, i) => evenement({ summary: `Rendez-vous ${i}` }));
    const lu = lireGoogle({ items: beaucoup, nextPageToken: "suite" });
    assert.equal(lu.bruts.length, MAX_PAR_AGENDA);
    assert.equal(lu.tronque, true);
    assert.equal(lireGoogle({ items: [], nextPageToken: "" }).tronque, false);
  });

  test("une réponse qui n'a pas la forme attendue ne casse rien", () => {
    for (const corps of [null, undefined, "", 42, [], {}, { items: "non" }, { items: null }]) {
      assert.deepEqual(lireGoogle(corps), { bruts: [], illisibles: 0, tronque: false });
    }
  });
});

describe("la réponse de Microsoft Graph", () => {
  const evenement = (o: Record<string, unknown> = {}) => ({
    subject: "Point hebdomadaire",
    isAllDay: false,
    isCancelled: false,
    start: { dateTime: "2026-10-08T07:30:00.0000000", timeZone: "UTC" },
    end: { dateTime: "2026-10-08T08:15:00.0000000", timeZone: "UTC" },
    location: { displayName: "Salle Vauban" },
    sensitivity: "normal",
    responseStatus: { response: "accepted" },
    webLink: "https://outlook.office365.com/owa/?itemid=AAMk&exvsurl=1&path=/calendar/item",
    ...o,
  });

  test("un rendez-vous à heure dite, rendu en temps universel — sept décimales comprises", () => {
    const { bruts, illisibles } = lireGraph({ value: [evenement()] });
    assert.deepEqual(bruts, [
      {
        titre: "Point hebdomadaire",
        lieu: "Salle Vauban",
        prive: false,
        lien: "https://outlook.office365.com/owa/?itemid=AAMk&exvsurl=1&path=/calendar/item",
        journee: false,
        debut: Z("2026-10-08T07:30:00Z"),
        fin: Z("2026-10-08T08:15:00Z"),
      },
    ]);
    assert.equal(illisibles, 0);
  });

  test("une journée entière rendue à minuit « tout court » : sa date est le jour lui-même", () => {
    const [b] = lireGraph({
      value: [evenement({ isAllDay: true, start: { dateTime: "2026-10-08T00:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-10-09T00:00:00.0000000", timeZone: "UTC" } })],
    }).bruts;
    assert.deepEqual([b.journee, b.journee && b.du, b.journee && b.au], [true, "2026-10-08", "2026-10-09"]);
  });

  test("⚠️  une journée entière rendue à l'heure universelle du minuit de Paris donne le MÊME jour", () => {
    // Été : minuit à Paris = 22 h la veille. Hiver : 23 h la veille.
    const ete = lireGraph({
      value: [evenement({ isAllDay: true, start: { dateTime: "2026-10-07T22:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2026-10-08T22:00:00.0000000", timeZone: "UTC" } })],
    }).bruts[0];
    assert.deepEqual([ete.journee && ete.du, ete.journee && ete.au], ["2026-10-08", "2026-10-09"]);
    const hiver = lireGraph({
      value: [evenement({ isAllDay: true, start: { dateTime: "2027-01-14T23:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2027-01-15T23:00:00.0000000", timeZone: "UTC" } })],
    }).bruts[0];
    assert.deepEqual([hiver.journee && hiver.du, hiver.journee && hiver.au], ["2027-01-15", "2027-01-16"]);
    // Sans fin lisible, elle dure un jour.
    const sansFin = lireGraph({ value: [evenement({ isAllDay: true, start: { dateTime: "2026-10-08T00:00:00.0000000", timeZone: "UTC" }, end: {} })] }).bruts[0];
    assert.equal(sansFin.journee && sansFin.au, "2026-10-09");
  });

  test("l'annulé et le refusé sont écartés ; le privé s'affiche sans intitulé ni lieu", () => {
    assert.equal(lireGraph({ value: [evenement({ isCancelled: true }), evenement({ responseStatus: { response: "declined" } })] }).bruts.length, 0);
    for (const response of ["accepted", "tentativelyAccepted", "notResponded", "organizer", "none"]) {
      assert.equal(lireGraph({ value: [evenement({ responseStatus: { response } })] }).bruts.length, 1, response);
    }
    for (const sensitivity of ["private", "confidential"]) {
      const [b] = lireGraph({ value: [evenement({ sensitivity, subject: "Entretien préalable", location: { displayName: "Bureau RH" } })] }).bruts;
      assert.deepEqual([b.titre, b.lieu, b.prive], [null, null, true], sensitivity);
    }
    for (const sensitivity of ["normal", "personal", undefined]) {
      assert.equal(lireGraph({ value: [evenement({ sensitivity })] }).bruts[0].prive, false);
    }
  });

  test("⚠️  une heure dont le fuseau n'est pas dit « UTC » ne s'affiche pas : mieux vaut illisible que décalée", () => {
    const lu = lireGraph({
      value: [
        evenement({ start: { dateTime: "2026-10-08T09:30:00.0000000", timeZone: "Romance Standard Time" } }),
        evenement({ start: { dateTime: "2026-10-08T09:30:00.0000000" } }),
        evenement({ start: { dateTime: "demain", timeZone: "UTC" } }),
        evenement({ start: null }),
        null,
      ],
    });
    assert.equal(lu.bruts.length, 0);
    assert.equal(lu.illisibles, 5);
    // La casse ne compte pas.
    assert.equal(lireGraph({ value: [evenement({ start: { dateTime: "2026-10-08T07:30:00", timeZone: "utc" } })] }).bruts.length, 1);
  });

  test("la liste coupée est dite ; une réponse sans forme ne casse rien", () => {
    assert.equal(lireGraph({ value: [evenement()], "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView?$skip=50" }).tronque, true);
    assert.equal(lireGraph({ value: Array.from({ length: 70 }, () => evenement()) }).bruts.length, MAX_PAR_AGENDA);
    for (const corps of [null, undefined, "", 42, [], {}, { value: "non" }]) {
      assert.deepEqual(lireGraph(corps), { bruts: [], illisibles: 0, tronque: false });
    }
  });
});

describe("⚠️  les textes et les liens d'un agenda viennent de TIERS", () => {
  test("un intitulé est ramené à UNE ligne, sans caractère de commande", () => {
    assert.equal(texteDAgenda("  Réunion\n\tde   chantier \r\n", 140), "Réunion de chantier");
    assert.equal(texteDAgenda(`Devis${String.fromCharCode(0)}${String.fromCharCode(7)} Dupont${String.fromCharCode(0x7f)}`, 140), "Devis Dupont");
    assert.equal(texteDAgenda("", 140), null);
    assert.equal(texteDAgenda("   \n ", 140), null);
    for (const pasUnTexte of [null, undefined, 12, {}, ["a"]]) assert.equal(texteDAgenda(pasUnTexte, 140), null);
  });

  test("les caractères qui renversent le sens d'écriture sont retirés : on ne fait pas lire un texte pour un autre", () => {
    const pieges = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f, 0x2028, 0x2029];
    for (const code of pieges) {
      const net = texteDAgenda(`Virement${String.fromCharCode(code)}exe.pdf`, 140) ?? "";
      assert.equal(net.includes(String.fromCharCode(code)), false, code.toString(16));
      assert.equal(net, "Virement exe.pdf");
    }
  });

  test("un texte trop long est coupé — au caractère, pas au milieu d'un émoji", () => {
    assert.equal(texteDAgenda("a".repeat(500), 140)?.length, 140);
    const emojis = texteDAgenda("🏗️".repeat(100), 5) ?? "";
    assert.equal([...emojis].length, 5);
    assert.equal(emojis.includes(String.fromCharCode(0xfffd)), false);
  });

  test("un lien n'est gardé que s'il mène, en https, à l'agenda du fournisseur", () => {
    const hotes = ["www.google.com", "calendar.google.com"];
    assert.equal(lienDAgenda("https://www.google.com/calendar/event?eid=abc", hotes, ["/calendar/"]), "https://www.google.com/calendar/event?eid=abc");
    assert.equal(lienDAgenda("https://calendar.google.com/calendar/u/0/r/eventedit/abc", hotes, ["/calendar/"]), "https://calendar.google.com/calendar/u/0/r/eventedit/abc");
    for (const refuse of [
      "http://www.google.com/calendar/event?eid=abc",
      "https://www.google.com/url?q=https://pirate.example",
      "https://www.google.com.pirate.example/calendar/event",
      "https://pirate.example/calendar/event",
      "https://moi@www.google.com/calendar/event",
      "https://moi:secret@www.google.com/calendar/event",
      "https://www.google.com:8443/calendar/event",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "//www.google.com/calendar/event",
      "",
      `https://www.google.com/calendar/${"a".repeat(900)}`,
    ]) {
      assert.equal(lienDAgenda(refuse, hotes, ["/calendar/"]), null, refuse.slice(0, 60));
    }
    for (const pasUnLien of [null, undefined, 3, {}]) assert.equal(lienDAgenda(pasUnLien, hotes, ["/calendar/"]), null);
  });

  test("les liens rendus par les agendas passent par cette garde, chez les deux", () => {
    const g = (htmlLink: unknown) =>
      lireGoogle({ items: [{ summary: "x", start: { date: "2026-10-08" }, end: { date: "2026-10-09" }, htmlLink }] }).bruts[0].lien;
    assert.equal(g("https://www.google.com/calendar/event?eid=1"), "https://www.google.com/calendar/event?eid=1");
    assert.equal(g("https://pirate.example/calendar/event?eid=1"), null);
    assert.equal(g("javascript:alert(1)"), null);
    const m = (webLink: unknown) =>
      lireGraph({ value: [{ subject: "x", start: { dateTime: "2026-10-08T07:00:00", timeZone: "UTC" }, end: { dateTime: "2026-10-08T08:00:00", timeZone: "UTC" }, webLink }] }).bruts[0].lien;
    for (const bon of ["https://outlook.office365.com/owa/?itemid=1", "https://outlook.office.com/calendar/item/1", "https://outlook.live.com/owa/?itemid=1", "https://outlook.cloud.microsoft/calendar/item/1"]) {
      assert.equal(m(bon), bon);
    }
    assert.equal(m("https://outlook.office365.com.pirate.example/owa/?itemid=1"), null);
    assert.equal(m("https://outlook.office365.com/redirect?to=pirate"), null);
  });
});

describe("ce que l'accueil affiche", () => {
  const ranger = (bruts: Brut[], maintenant = SOIR.getTime(), fournisseur: Fournisseur = "google") => rangerLesRendezVous([{ fournisseur, bruts }], F, maintenant);

  test("les heures sont celles de Paris — été comme hiver", () => {
    const [ete] = ranger([brut({ journee: false, debut: Z("2026-10-08T07:30:00Z"), fin: Z("2026-10-08T08:15:00Z") })]);
    assert.deepEqual([ete.jour, ete.de, ete.a, ete.journee], [1, "09:30", "10:15", false]);
    const janvier = fenetreDesRendezVous(new Date("2027-01-15T10:00:00Z"));
    const [hiver] = rangerLesRendezVous(
      [{ fournisseur: "microsoft", bruts: [brut({ journee: false, debut: Z("2027-01-15T07:30:00Z"), fin: Z("2027-01-15T08:15:00Z") })] }],
      janvier,
      0,
    );
    assert.deepEqual([hiver.jour, hiver.de, hiver.a], [0, "08:30", "09:15"]);
  });

  test("⚠️  la journée entière d'HIER ne s'affiche pas, quoi qu'ait répondu l'agenda", () => {
    const lignes = ranger([
      brut({ titre: "Hier", journee: true, du: "2026-10-06", au: "2026-10-07" }),
      brut({ titre: "Aujourd'hui", journee: true, du: "2026-10-07", au: "2026-10-08" }),
      brut({ titre: "Après-demain", journee: true, du: "2026-10-09", au: "2026-10-10" }),
    ]);
    assert.deepEqual(lignes.map((l) => [l.jour, l.titre]), [[0, "Aujourd'hui"]]);
  });

  test("⚠️  un rendez-vous d'hier soir ou d'après-demain matin ne s'affiche pas non plus", () => {
    const lignes = ranger([
      brut({ titre: "Hier 21 h", journee: false, debut: Z("2026-10-06T19:00:00Z"), fin: Z("2026-10-06T20:00:00Z") }),
      brut({ titre: "Après-demain 8 h", journee: false, debut: Z("2026-10-09T06:00:00Z"), fin: Z("2026-10-09T07:00:00Z") }),
    ]);
    assert.deepEqual(lignes, []);
  });

  test("une journée entière de plusieurs jours donne une ligne par jour affiché", () => {
    const lignes = ranger([brut({ titre: "Salon Batimat", journee: true, du: "2026-10-05", au: "2026-10-12" })]);
    assert.deepEqual(lignes.map((l) => [l.jour, l.journee, l.de, l.a]), [[0, true, null, null], [1, true, null, null]]);
  });

  test("un rendez-vous à cheval sur minuit : « dès » le premier jour, « jusqu'à » le second", () => {
    const lignes = ranger([brut({ journee: false, debut: Z("2026-10-07T21:00:00Z"), fin: Z("2026-10-07T23:00:00Z") })]);
    assert.deepEqual(lignes.map((l) => [l.jour, l.de, l.a, l.journee]), [[0, "23:00", null, false], [1, null, "01:00", false]]);
  });

  test("⚠️  un rendez-vous qui finit à minuit pile n'apparaît PAS le lendemain", () => {
    const lignes = ranger([brut({ journee: false, debut: Z("2026-10-07T20:00:00Z"), fin: Z("2026-10-07T22:00:00Z") })]);
    assert.deepEqual(lignes.map((l) => [l.jour, l.de, l.a]), [[0, "22:00", "00:00"]]);
  });

  test("un rendez-vous qui déborde le jour des deux côtés l'occupe en entier", () => {
    const lignes = ranger([brut({ journee: false, debut: Z("2026-10-05T08:00:00Z"), fin: Z("2026-10-12T16:00:00Z") })]);
    assert.deepEqual(lignes.map((l) => [l.jour, l.journee, l.de, l.a]), [[0, true, null, null], [1, true, null, null]]);
  });

  test("un rappel sans durée appartient au jour où il tombe, et à lui seul", () => {
    const lignes = ranger([
      brut({ titre: "Rappel", journee: false, debut: Z("2026-10-08T07:00:00Z"), fin: Z("2026-10-08T07:00:00Z") }),
      // Minuit pile : le début de demain, pas la fin d'aujourd'hui.
      brut({ titre: "Minuit", journee: false, debut: Z("2026-10-07T22:00:00Z"), fin: Z("2026-10-07T22:00:00Z") }),
    ]);
    assert.deepEqual(lignes.map((l) => [l.jour, l.titre, l.de, l.a]), [[1, "Minuit", "00:00", "00:00"], [1, "Rappel", "09:00", "09:00"]]);
  });

  test("l'ordre : le jour, les journées entières d'abord, puis l'heure — deux agendas mêlés", () => {
    const lignes = rangerLesRendezVous(
      [
        {
          fournisseur: "google",
          bruts: [
            brut({ titre: "G 14 h", journee: false, debut: Z("2026-10-08T12:00:00Z"), fin: Z("2026-10-08T13:00:00Z") }),
            brut({ titre: "G journée", journee: true, du: "2026-10-08", au: "2026-10-09" }),
            brut({ titre: "G ce soir", journee: false, debut: Z("2026-10-07T21:00:00Z"), fin: Z("2026-10-07T21:30:00Z") }),
          ],
        },
        {
          fournisseur: "microsoft",
          bruts: [
            brut({ titre: "M 9 h", journee: false, debut: Z("2026-10-08T07:00:00Z"), fin: Z("2026-10-08T08:00:00Z") }),
            brut({ titre: "M 14 h court", journee: false, debut: Z("2026-10-08T12:00:00Z"), fin: Z("2026-10-08T12:30:00Z") }),
          ],
        },
      ],
      F,
      SOIR.getTime(),
    );
    assert.deepEqual(
      lignes.map((l) => `${l.jour} ${l.titre}`),
      ["0 G ce soir", "1 G journée", "1 M 9 h", "1 M 14 h court", "1 G 14 h"],
    );
    assert.deepEqual(lignes.map((l) => l.fournisseur), ["google", "google", "microsoft", "microsoft", "google"]);
  });

  test("⚠️  le jour passe avant tout : ce qui est d'aujourd'hui ne descend jamais sous ce qui est de demain", () => {
    // Un déplacement qui commence à la dernière milliseconde d'aujourd'hui et dure trois jours, et une
    // journée entière demain : par l'heure et la durée seules, la journée de demain passerait devant.
    const lignes = ranger([
      brut({ titre: "Journée de demain", journee: true, du: "2026-10-08", au: "2026-10-09" }),
      brut({ titre: "Déplacement", journee: false, debut: F.bornes[1] - 1, fin: Z("2026-10-10T16:00:00Z") }),
    ]);
    assert.deepEqual(lignes.map((l) => `${l.jour} ${l.titre}`), ["0 Déplacement", "1 Journée de demain", "1 Déplacement"]);
  });

  test("ce qui est terminé est marqué « passé » ; une journée entière ne l'est jamais", () => {
    const maintenant = Z("2026-10-07T12:00:00Z"); // 14 h à Paris
    const lignes = ranger(
      [
        brut({ titre: "Ce matin", journee: false, debut: Z("2026-10-07T07:00:00Z"), fin: Z("2026-10-07T08:00:00Z") }),
        brut({ titre: "En cours", journee: false, debut: Z("2026-10-07T11:30:00Z"), fin: Z("2026-10-07T12:30:00Z") }),
        brut({ titre: "Finit à l'instant", journee: false, debut: Z("2026-10-07T11:00:00Z"), fin: Z("2026-10-07T12:00:00Z") }),
        brut({ titre: "Rappel passé", journee: false, debut: Z("2026-10-07T09:00:00Z"), fin: Z("2026-10-07T09:00:00Z") }),
        brut({ titre: "Toute la journée", journee: true, du: "2026-10-07", au: "2026-10-08" }),
        brut({ titre: "Demain", journee: false, debut: Z("2026-10-08T07:00:00Z"), fin: Z("2026-10-08T08:00:00Z") }),
      ],
      maintenant,
    );
    assert.deepEqual(
      Object.fromEntries(lignes.map((l) => [l.titre, l.passe])),
      { "Toute la journée": false, "Ce matin": true, "Rappel passé": true, "Finit à l'instant": true, "En cours": false, Demain: false },
    );
  });

  test("une ligne ne porte que ce qui s'affiche — pas d'instant, pas d'identifiant", () => {
    const [l] = ranger([brut({ journee: false, debut: Z("2026-10-08T07:30:00Z"), fin: Z("2026-10-08T08:15:00Z") })]);
    assert.deepEqual(Object.keys(l).sort(), ["a", "de", "fournisseur", "jour", "journee", "lien", "lieu", "passe", "prive", "titre"]);
  });

  test("le nombre de rendez-vous compte chacun UNE fois, même s'il couvre les deux jours", () => {
    assert.equal(
      nombreDansLaFenetre(
        [
          brut({ journee: true, du: "2026-10-05", au: "2026-10-12" }),
          brut({ journee: false, debut: Z("2026-10-08T07:30:00Z"), fin: Z("2026-10-08T08:15:00Z") }),
          brut({ journee: true, du: "2026-10-06", au: "2026-10-07" }),
        ],
        F,
      ),
      2,
    );
  });
});

describe("la lecture, agenda par agenda", () => {
  const GOOGLE_UN = {
    items: [
      {
        summary: "Visite de chantier",
        description: "TEXTE-QUI-NE-DOIT-PAS-SORTIR",
        attendees: [{ email: "tiers@client.example", self: false }, { self: true, responseStatus: "accepted" }],
        start: { dateTime: "2026-10-08T09:30:00+02:00" },
        end: { dateTime: "2026-10-08T10:15:00+02:00" },
      },
    ],
  };
  const GRAPH_UN = {
    value: [{ subject: "Point devis", start: { dateTime: "2026-10-07T21:00:00", timeZone: "UTC" }, end: { dateTime: "2026-10-07T21:30:00", timeZone: "UTC" }, body: { content: "TEXTE-QUI-NE-DOIT-PAS-SORTIR" } }],
  };

  const moyens = (o: Partial<MoyensDeLecture> & { appels?: Array<{ f: Fournisseur; jeton: string; chemin: string }>; jetons?: Array<{ f: Fournisseur; forcer: boolean }> } = {}): MoyensDeLecture => ({
    jeton: async (f, forcer) => {
      o.jetons?.push({ f, forcer });
      return { jeton: forcer ? `neuf-${f}` : `jeton-${f}`, portees: ["ok"] };
    },
    permise: () => true,
    lire: async (f, jeton, chemin) => {
      o.appels?.push({ f, jeton, chemin });
      return f === "google" ? GOOGLE_UN : GRAPH_UN;
    },
    ...o,
  });

  test("les deux agendas lus : leurs rendez-vous mêlés, une issue par agenda", async () => {
    const appels: Array<{ f: Fournisseur; jeton: string; chemin: string }> = [];
    const lu = await lireLesRendezVous(["microsoft", "google"], moyens({ appels }), SOIR);
    assert.deepEqual(lu.jours, ["2026-10-07", "2026-10-08"]);
    assert.deepEqual(lu.rendezVous.map((r) => [r.jour, r.fournisseur, r.titre, r.de]), [[0, "microsoft", "Point devis", "23:00"], [1, "google", "Visite de chantier", "09:30"]]);
    assert.deepEqual(lu.agendas, [
      { fournisseur: "microsoft", refus: null, nombre: 1, illisibles: 0, tronque: false },
      { fournisseur: "google", refus: null, nombre: 1, illisibles: 0, tronque: false },
    ]);
    // UN appel par agenda, avec SON jeton, vers SA demande.
    assert.deepEqual(appels.map((a) => [a.f, a.jeton]).sort(), [["google", "jeton-google"], ["microsoft", "jeton-microsoft"]]);
    assert.equal(appels.find((a) => a.f === "google")?.chemin, cheminGoogle(F));
    assert.equal(appels.find((a) => a.f === "microsoft")?.chemin, cheminGraph(F));
  });

  test("⚠️  rien de ce que l'agenda rend en plus ne sort : ni texte, ni adresse d'un tiers", async () => {
    const lu = await lireLesRendezVous(["google", "microsoft"], moyens(), SOIR);
    const tout = JSON.stringify(lu);
    assert.equal(tout.includes("TEXTE-QUI-NE-DOIT-PAS-SORTIR"), false);
    assert.equal(tout.includes("tiers@client.example"), false);
  });

  test("⚠️  un compte qui n'a pas de quoi lire n'est JAMAIS présenté à l'agenda", async () => {
    const appels: Array<{ f: Fournisseur; jeton: string; chemin: string }> = [];
    const lu = await lireLesRendezVous(["google"], moyens({ appels, permise: () => false }), SOIR);
    assert.deepEqual(lu.agendas, [{ fournisseur: "google", refus: "autorisation", nombre: 0, illisibles: 0, tronque: false }]);
    assert.equal(appels.length, 0, "aucun appel ne part avec un jeton qu'on sait insuffisant");
    assert.deepEqual(lu.rendezVous, []);
  });

  test("la vérification porte sur ce que le jeton PORTE, pour CE fournisseur", async () => {
    const vus: Array<[Fournisseur, readonly string[]]> = [];
    await lireLesRendezVous(
      ["google"],
      moyens({
        jeton: async () => ({ jeton: "j", portees: ["calendar.events.readonly"] }),
        permise: (f, portees) => {
          vus.push([f, portees]);
          return true;
        },
      }),
      SOIR,
    );
    assert.deepEqual(vus, [["google", ["calendar.events.readonly"]]]);
  });

  test("un jeton refusé : UN nouvel essai avec un jeton neuf, et pas davantage", async () => {
    const appels: Array<{ f: Fournisseur; jeton: string; chemin: string }> = [];
    const jetons: Array<{ f: Fournisseur; forcer: boolean }> = [];
    let n = 0;
    const lu = await lireLesRendezVous(
      ["google"],
      moyens({
        appels,
        jetons,
        lire: async (f, jeton, chemin) => {
          appels.push({ f, jeton, chemin });
          if (n++ === 0) throw new ErreurDeFournisseur("jeton", 401, "authError");
          return GOOGLE_UN;
        },
      }),
      SOIR,
    );
    assert.equal(lu.agendas[0].refus, null);
    assert.deepEqual(jetons.map((j) => j.forcer), [false, true]);
    assert.deepEqual(appels.map((a) => a.jeton), ["jeton-google", "neuf-google"]);

    // Refusé deux fois : on s'arrête là, et on dit que l'agenda n'a pas répondu.
    const encore: string[] = [];
    const rate = await lireLesRendezVous(
      ["google"],
      moyens({
        lire: async (_f, jeton) => {
          encore.push(jeton);
          throw new ErreurDeFournisseur("jeton", 401, "authError");
        },
      }),
      SOIR,
    );
    assert.equal(rate.agendas[0].refus, "indisponible");
    assert.deepEqual(encore, ["jeton-google", "neuf-google"]);
  });

  test("seul un jeton refusé se retente : un refus d'autorisation ne frappe pas l'agenda deux fois", async () => {
    for (const nature of ["droit", "trop", "panne", "requete", "boite", "absent", "conflit"] as const) {
      let n = 0;
      await lireLesRendezVous(
        ["microsoft"],
        moyens({
          lire: async () => {
            n++;
            throw new ErreurDeFournisseur(nature, 403, "x");
          },
        }),
        SOIR,
      );
      assert.equal(n, 1, nature);
    }
  });

  test("chaque refus est rangé dans nos mots — jamais le texte d'un fournisseur", async () => {
    const cas: Array<[unknown, RefusDeLecture | null]> = [
      [new ErreurDeFournisseur("droit", 403, "insufficientPermissions"), "autorisation"],
      [new ErreurDeFournisseur("boite", 404, "MailboxNotEnabledForRESTAPI"), "sans_agenda"],
      [new ErreurDeFournisseur("absent", 404, "notFound"), "sans_agenda"],
      [new ErreurDeFournisseur("requete", 403, "accessNotConfigured"), "reglage"],
      [new ErreurDeFournisseur("trop", 429, "rateLimitExceeded"), "indisponible"],
      [new ErreurDeFournisseur("panne", 503, ""), "indisponible"],
      [new ErreurDeFournisseur("conflit", 409, ""), "indisponible"],
      [new ErreurDeFournisseur("jeton", 401, ""), "indisponible"],
      [new RefusDeJeton("application", "invalid_client"), "reglage"],
      [new RefusDeJeton("passager", "http_503"), "indisponible"],
      [new LectureImpossible("a_relier"), "a_relier"],
      [new LectureImpossible("autorisation"), "autorisation"],
      [new LectureImpossible("absente"), null],
      [new Error("n'importe quoi"), "indisponible"],
      ["pas une erreur", "indisponible"],
    ];
    for (const [err, attendu] of cas) assert.equal(refusDe(err), attendu, String(err));
    // Tout mot rendu est un mot de la liste que la base accepte.
    for (const [, mot] of cas) if (mot) assert.ok(REFUS_DE_LECTURE.includes(mot));
    assert.deepEqual([...REFUS_A_REGLER].sort(), ["a_relier", "autorisation", "sans_agenda"]);
  });

  test("la liaison ne vaut plus : dit « à relier » ; le compte n'est plus là : l'agenda disparaît de la réponse", async () => {
    const rompue = await lireLesRendezVous(
      ["google"],
      moyens({
        jeton: async () => {
          throw new LectureImpossible("a_relier");
        },
      }),
      SOIR,
    );
    assert.deepEqual(rompue.agendas.map((a) => a.refus), ["a_relier"]);
    const partie = await lireLesRendezVous(
      ["google", "microsoft"],
      moyens({
        jeton: async (f) => {
          if (f === "google") throw new LectureImpossible("absente");
          return { jeton: "j", portees: [] };
        },
      }),
      SOIR,
    );
    assert.deepEqual(partie.agendas.map((a) => a.fournisseur), ["microsoft"]);
  });

  test("⚠️  un agenda en panne n'empêche pas l'autre : chacun rend son issue", async () => {
    const lu = await lireLesRendezVous(
      ["google", "microsoft"],
      moyens({
        lire: async (f) => {
          if (f === "google") throw new ErreurDeFournisseur("panne", 503, "");
          return GRAPH_UN;
        },
      }),
      SOIR,
    );
    assert.deepEqual(lu.agendas.map((a) => [a.fournisseur, a.refus, a.nombre]), [["google", "indisponible", 0], ["microsoft", null, 1]]);
    assert.deepEqual(lu.rendezVous.map((r) => r.titre), ["Point devis"]);
  });

  test("⚠️  un agenda qui ne répond pas est abandonné au bout du délai : l'accueil ne reste pas en suspens", async () => {
    const debut = Date.now();
    const lu = await lireLesRendezVous(
      ["google", "microsoft"],
      moyens({
        delaiMs: 30,
        lire: (f) => (f === "google" ? new Promise(() => undefined) : Promise.resolve(GRAPH_UN)),
      }),
      SOIR,
    );
    assert.ok(Date.now() - debut < 2_000);
    assert.deepEqual(lu.agendas.map((a) => [a.fournisseur, a.refus]), [["google", "indisponible"], ["microsoft", null]]);
  });

  test("les rendez-vous illisibles et la liste coupée sont DITS, pas tus", async () => {
    const lu = await lireLesRendezVous(
      ["google"],
      moyens({
        lire: async () => ({
          items: [{ summary: "Sans heure", start: { dateTime: "2026-10-08T09:30:00" } }, { summary: "Lu", start: { date: "2026-10-08" }, end: { date: "2026-10-09" } }],
          nextPageToken: "suite",
        }),
      }),
      SOIR,
    );
    assert.deepEqual(lu.agendas, [{ fournisseur: "google", refus: null, nombre: 1, illisibles: 1, tronque: true }]);
  });

  test("personne n'a rien demandé : rien n'est lu, et la réponse le dit par une liste vide", async () => {
    const appels: Array<{ f: Fournisseur; jeton: string; chemin: string }> = [];
    const lu = await lireLesRendezVous([], moyens({ appels }), SOIR);
    assert.deepEqual(lu, { jours: ["2026-10-07", "2026-10-08"], rendezVous: [], agendas: [] });
    assert.equal(appels.length, 0);
  });
});

describe("ce qui est demandé à Google et à Microsoft pour lire", () => {
  test("« rendezvous » est un usage de liaison, et un usage DURABLE chez Google", () => {
    assert.ok(USAGES.includes("rendezvous"));
    assert.equal(usageDurable("rendezvous"), "rendezvous");
    assert.equal(REFUS_PAR_USAGE.rendezvous, "rendezvous_refuses");
  });

  test("Google : la lecture des événements, en lecture seule — et rien d'autre", () => {
    assert.equal(PORTEE_RENDEZVOUS, "https://www.googleapis.com/auth/calendar.events.readonly");
    assert.deepEqual(porteesGoogle("rendezvous"), ["openid", "email", "profile", PORTEE_RENDEZVOUS]);
    assert.equal(rendezVousAccordes([PORTEE_RENDEZVOUS]), true);
    // ⚠️  L'autorisation du miroir (les agendas que NOUS créons) ne permet pas de lire ceux de la personne.
    assert.equal(rendezVousAccordes([PORTEE_AGENDA]), false);
    assert.equal(rendezVousAccordes(["https://www.googleapis.com/auth/calendar.events"]), false);
  });

  test("⚠️  Google : ce qui était déjà accordé est redemandé avec — dans les deux sens", () => {
    // Demander ses rendez-vous ne fait pas perdre son agenda ni son rangement…
    assert.deepEqual(porteesGoogle("rendezvous", [PORTEE_AGENDA, PORTEE_FICHIERS]), ["openid", "email", "profile", PORTEE_AGENDA, PORTEE_FICHIERS, PORTEE_RENDEZVOUS]);
    // …et relier son agenda ou son Drive ne fait pas perdre la lecture de ses rendez-vous.
    assert.ok(porteesGoogle("agenda", [PORTEE_RENDEZVOUS]).includes(PORTEE_RENDEZVOUS));
    assert.ok(porteesGoogle("fichiers", [PORTEE_RENDEZVOUS]).includes(PORTEE_RENDEZVOUS));
    // Rien n'est demandé qui n'ait été ni voulu ni déjà donné.
    assert.equal(porteesGoogle("agenda").includes(PORTEE_RENDEZVOUS), false);
    assert.equal(porteesGoogle("fichiers", [PORTEE_AGENDA]).includes(PORTEE_RENDEZVOUS), false);
    assert.deepEqual(LIAISONS.google.portees({ usage: "rendezvous", dejaAccordees: [PORTEE_AGENDA] }), ["openid", "email", "profile", PORTEE_AGENDA, PORTEE_RENDEZVOUS]);
  });

  test("⚠️  Google : la ligne des agendas décochée → la liaison est refusée, sous son propre mot", async () => {
    const jetonIdentite = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString("base64url")}.signature`;
    const reponse = (scope: string) => ({
      statut: 200,
      corps: { access_token: "ACCES", refresh_token: "RENOUVELLEMENT", expires_in: 3599, scope, id_token: jetonIdentite({ sub: "42", email: "paul@gmail.com" }) },
    });
    const demande = { clientId: "c", clientSecret: "s", code: "code", retour: "https://node-os.fr/api/auth/google/callback", verificateur: "v" };
    await assert.rejects(
      echangerCode(demande, async () => reponse(`openid ${PORTEE_AGENDA}`), "durable", "rendezvous"),
      (err: unknown) => err instanceof RefusDeJeton && err.nature === "accord" && err.code === "rendezvous_refuses",
    );
    const { jetons } = await echangerCode(demande, async () => reponse(`openid ${PORTEE_RENDEZVOUS}`), "durable", "rendezvous");
    assert.deepEqual(jetons.portees, ["openid", PORTEE_RENDEZVOUS]);
    // Et c'est bien CET usage que la liaison présente à l'échange (`tests/rangement.test.mts` garde le code).
    assert.match(source("lib/comptes-relies/liaisons.ts"), /google\.porteesPour\(google\.usageDurable\(o\?\.usage\), o\?\.dejaAccordees \?\? \[\]\)/);
  });

  test("Microsoft : la plus petite autorisation de lecture d'agenda", () => {
    const capacite = CAPACITES.find((c) => c.id === "rendezvous")!;
    assert.deepEqual(capacite.portees, ["Calendars.ReadBasic"]);
    assert.equal(capacite.enService, true);
    assert.equal(capacite.reglage, "MICROSOFT365_RENDEZVOUS_ESPACES");
    assert.equal(capacite.ponctuelle, undefined, "la lecture se répète : il faut pouvoir renouveler le jeton");
    assert.deepEqual(porteesMicrosoft("rendezvous"), ["openid", "profile", "email", "offline_access", "https://graph.microsoft.com/Calendars.ReadBasic"]);
    // L'administrateur l'approuve avec le reste, là où elle est ouverte.
    assert.ok(porteesDApprobation(["agenda", "rendezvous"]).includes("https://graph.microsoft.com/Calendars.ReadBasic"));
    assert.equal(porteesDApprobation(["agenda"]).includes("https://graph.microsoft.com/Calendars.ReadBasic"), false);
  });

  test("Microsoft : qui a relié son agenda porte déjà de quoi lire — sous toutes les écritures de Microsoft", () => {
    for (const accordees of [
      ["Calendars.ReadBasic"],
      ["Calendars.Read"],
      ["Calendars.ReadWrite"],
      ["https://graph.microsoft.com/Calendars.ReadWrite"],
      ["openid", "profile", "calendars.readwrite"],
      ["HTTPS://GRAPH.MICROSOFT.COM/calendars.readbasic"],
    ]) {
      assert.equal(lectureDesRendezVousPermise(accordees), true, accordees.join(" "));
    }
    for (const accordees of [[], ["openid", "profile", "email", "offline_access"], ["Mail.Send", "User.Read"], ["Files.ReadWrite.AppFolder"], ["Contacts.Read"], ["Calendars.ReadWrite.Shared"]]) {
      assert.equal(lectureDesRendezVousPermise(accordees), false, accordees.join(" "));
    }
  });

  test("⚠️  Microsoft : pouvoir lire grâce à l'agenda ne fait PAS redemander une autorisation de plus", () => {
    const rendezvous = CAPACITES.find((c) => c.id === "rendezvous")!;
    // « Accordée » veut dire nommément accordée : `Calendars.ReadWrite` ne vaut pas `Calendars.ReadBasic`.
    assert.equal(capaciteAccordee(["Calendars.ReadWrite"], rendezvous), false);
    // Relier sa boîte d'envoi avec un agenda déjà relié : l'agenda est redemandé, la lecture de base NON.
    const demande = porteesMicrosoft("courrier", ["Calendars.ReadWrite"]);
    assert.ok(demande.includes("https://graph.microsoft.com/Calendars.ReadWrite"));
    assert.equal(demande.includes("https://graph.microsoft.com/Calendars.ReadBasic"), false, "une autorisation de plus = un nouvel accord de l'administrateur, pour rien");
    // Qui n'a demandé QUE la lecture la garde en reliant son agenda.
    assert.ok(porteesMicrosoft("agenda", ["Calendars.ReadBasic"]).includes("https://graph.microsoft.com/Calendars.ReadBasic"));
  });

  test("ce que le compte porte décide de ce qu'on peut lire — et de son sort quand on cesse", () => {
    assert.equal(lecturePermise("google", [PORTEE_RENDEZVOUS]), true);
    assert.equal(lecturePermise("google", [PORTEE_AGENDA, PORTEE_FICHIERS]), false);
    assert.equal(lecturePermise("microsoft", ["Calendars.ReadWrite"]), true);
    assert.equal(lecturePermise("microsoft", ["Mail.Send", "User.Read"]), false);
    // ⚠️  Les règles ne se croisent pas : l'autorisation de l'un ne vaut rien chez l'autre.
    assert.equal(lecturePermise("google", ["Calendars.ReadWrite"]), false);
    assert.equal(lecturePermise("microsoft", [PORTEE_RENDEZVOUS]), false);

    // Un compte qui ne porte QUE la lecture : cesser de lire le délie.
    assert.equal(porteQueLaLecture("google", ["openid", PORTEE_RENDEZVOUS]), true);
    assert.equal(porteQueLaLecture("google", [PORTEE_RENDEZVOUS, PORTEE_AGENDA]), false);
    assert.equal(porteQueLaLecture("google", [PORTEE_RENDEZVOUS, PORTEE_FICHIERS]), false);
    assert.equal(porteQueLaLecture("microsoft", ["openid", "offline_access", "Calendars.ReadBasic"]), true);
    assert.equal(porteQueLaLecture("microsoft", ["Calendars.ReadWrite"]), false, "ce compte tient l'agenda à jour");
    assert.equal(porteQueLaLecture("microsoft", ["Calendars.ReadBasic", "User.Read", "Mail.Send"]), false, "ce compte envoie des e-mails");
    assert.equal(porteQueLaLecture("microsoft", ["Calendars.ReadBasic", "Files.ReadWrite.AppFolder"]), false, "ce compte range des documents");
    // Une autorisation ponctuelle (le carnet de contacts) n'est jamais gardée : elle ne retient pas le compte.
    assert.equal(porteQueLaLecture("microsoft", ["Calendars.ReadBasic", "Contacts.Read"]), true);
  });
});

describe("⚠️  fermé par défaut, à part de tout le reste", () => {
  const E = "11111111-2222-3333-4444-555555555555";
  const AUTRE = "99999999-8888-7777-6666-555555555555";
  const VARIABLES = [
    "GOOGLE_RENDEZVOUS_ESPACES",
    "MICROSOFT365_RENDEZVOUS_ESPACES",
    "GOOGLE_AGENDA_ESPACES",
    "MICROSOFT365_ESPACES",
    "GOOGLE_DRIVE_ESPACES",
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "MICROSOFT_OAUTH_CLIENT_ID",
    "MICROSOFT_OAUTH_CLIENT_SECRET",
  ] as const;

  /** Joue avec l'environnement, et le remet tel qu'il était — quoi qu'il arrive. */
  async function avec(env: Partial<Record<(typeof VARIABLES)[number], string>>, essai: () => Promise<void>) {
    const avant = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
    for (const v of VARIABLES) delete process.env[v];
    Object.assign(process.env, env);
    try {
      await essai();
    } finally {
      for (const v of VARIABLES) {
        if (avant[v] === undefined) delete process.env[v];
        else process.env[v] = avant[v];
      }
    }
  }
  const IDENTIFIANTS = { GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret", MICROSOFT_OAUTH_CLIENT_ID: "id", MICROSOFT_OAUTH_CLIENT_SECRET: "secret" };

  test("sans réglage, personne — même avec nos identifiants posés", async () => {
    await avec(IDENTIFIANTS, async () => {
      assert.equal(await rendezVousOuvertsA("google", E), false);
      assert.equal(await rendezVousOuvertsA("microsoft", E), false);
      assert.deepEqual(await fournisseursDeRendezVous(E), []);
    });
  });

  test("⚠️  l'agenda ouvert n'ouvre PAS la lecture, et le rangement non plus", async () => {
    await avec({ ...IDENTIFIANTS, GOOGLE_AGENDA_ESPACES: "*", MICROSOFT365_ESPACES: "*", GOOGLE_DRIVE_ESPACES: "*" }, async () => {
      assert.deepEqual(await fournisseursDeRendezVous(E), []);
    });
  });

  test("un réglage par fournisseur : l'un n'ouvre pas l'autre, et un espace nommé n'ouvre que lui", async () => {
    await avec({ ...IDENTIFIANTS, GOOGLE_RENDEZVOUS_ESPACES: E }, async () => {
      assert.deepEqual(await fournisseursDeRendezVous(E), ["google"]);
      assert.deepEqual(await fournisseursDeRendezVous(AUTRE), []);
      assert.equal(rendezVousEnEssai("google", E), true);
      assert.equal(rendezVousEnEssai("microsoft", E), false);
    });
    await avec({ ...IDENTIFIANTS, MICROSOFT365_RENDEZVOUS_ESPACES: `${AUTRE},${E}` }, async () => {
      assert.deepEqual(await fournisseursDeRendezVous(E), ["microsoft"]);
      assert.equal(usageOuvert("rendezvous", E), true);
      assert.equal(usageOuvert("agenda", E), false);
    });
  });

  test("l'étoile ouvre à tous, sans mettre personne « à l'essai »", async () => {
    await avec({ ...IDENTIFIANTS, GOOGLE_RENDEZVOUS_ESPACES: "*", MICROSOFT365_RENDEZVOUS_ESPACES: "*" }, async () => {
      assert.deepEqual(await fournisseursDeRendezVous(E), ["microsoft", "google"]);
      assert.equal(rendezVousEnEssai("google", E), false);
      assert.equal(rendezVousEnEssai("microsoft", E), false);
    });
  });

  test("sans nos identifiants chez le fournisseur, le réglage ne suffit pas : pas de bouton qui mène à un refus", async () => {
    await avec({ GOOGLE_RENDEZVOUS_ESPACES: "*", MICROSOFT365_RENDEZVOUS_ESPACES: "*" }, async () => {
      assert.deepEqual(await fournisseursDeRendezVous(E), []);
    });
  });

  test("les deux réglages existent, vides, dans tous les modèles — et se posent par l'outil", () => {
    const modele = lire(".env.example");
    assert.match(modele, /^GOOGLE_RENDEZVOUS_ESPACES=$/m);
    assert.match(modele, /^MICROSOFT365_RENDEZVOUS_ESPACES=$/m);
    for (const compose of ["docker-compose.yml", "docker-compose.prod.yml"]) {
      const c = lire(compose);
      assert.match(c, /GOOGLE_RENDEZVOUS_ESPACES: \$\{GOOGLE_RENDEZVOUS_ESPACES:-\}/, compose);
      assert.match(c, /MICROSOFT365_RENDEZVOUS_ESPACES: \$\{MICROSOFT365_RENDEZVOUS_ESPACES:-\}/, compose);
    }
    const cles = lire("ops/set-vps-keys.sh");
    assert.match(cles, /\|GOOGLE_RENDEZVOUS_ESPACES"/);
    assert.match(cles, /\|MICROSOFT365_RENDEZVOUS_ESPACES"/);
    // Une faute de frappe dans le réglage est refusée à la saisie, comme pour les autres.
    assert.match(cles, /MICROSOFT365_FICHIERS_ESPACES\|GOOGLE_RENDEZVOUS_ESPACES\|MICROSOFT365_RENDEZVOUS_ESPACES[|)]/);
  });

  test("le code ne lit ces réglages qu'à un endroit chacun", () => {
    const lecteurs = fichiers("").filter((f) => /GOOGLE_RENDEZVOUS_ESPACES/.test(sansCommentaires(source(f))));
    assert.deepEqual(lecteurs, ["lib/agenda/rendezvous-ouverture.ts"]);
  });
});

describe("l'écran : un mot par agenda, et le même pour la tuile", () => {
  const compte = (o: Partial<CompteDeRendezVous> = {}): CompteDeRendezVous => ({
    compte: "paul@atelier.fr",
    rompue: false,
    permise: true,
    seul: false,
    demandeLe: "2026-10-07T18:00:00.000Z",
    luLe: "2026-10-07T20:14:00.000Z",
    nombre: 3,
    refus: null,
    ...o,
  });
  const etat = (comptes: EtatDesRendezVous["comptes"], fournisseurs: Fournisseur[] = ["microsoft", "google"]): EtatDesRendezVous => ({
    fournisseurs,
    comptes,
    enEssai: [],
    lienDApprobation: null,
  });

  test("le moment d'une carte, cas par cas", () => {
    assert.equal(momentDeLecture(undefined), "a_demander");
    assert.equal(momentDeLecture(compte({ demandeLe: null, permise: false })), "a_demander");
    assert.equal(momentDeLecture(compte({ demandeLe: null, rompue: true })), "a_demander");
    // Le compte porte déjà de quoi lire (agenda Outlook relié) : un clic, sans repasser chez le fournisseur.
    assert.equal(momentDeLecture(compte({ demandeLe: null })), "un_clic");
    assert.equal(momentDeLecture(compte({ luLe: null, nombre: null })), "attente");
    assert.equal(momentDeLecture(compte()), "lu");
    assert.equal(momentDeLecture(compte({ rompue: true })), "a_regler");
    assert.equal(momentDeLecture(compte({ permise: false })), "a_regler");
    for (const refus of ["a_relier", "autorisation", "sans_agenda"] as const) assert.equal(momentDeLecture(compte({ refus })), "a_regler", refus);
  });

  test("⚠️  un agenda qui n'a pas répondu ce matin n'est PAS « à vérifier » : il n'y a rien à y faire", () => {
    for (const refus of ["indisponible", "reglage"] as const) {
      assert.equal(momentDeLecture(compte({ refus })), "lu", refus);
      assert.equal(momentDeLecture(compte({ refus, luLe: null })), "attente", refus);
    }
  });

  test("⚠️  vert seulement si une lecture a ABOUTI", () => {
    assert.deepEqual(PASTILLES_DE_LECTURE.lu, { ton: "ok", libelle: "Affichés" });
    const verts = Object.entries(PASTILLES_DE_LECTURE).filter(([, p]) => p.ton === "ok").map(([m]) => m);
    assert.deepEqual(verts, ["lu"]);
    assert.deepEqual(etatDesRendezVousBranches(etat({ google: compte({ luLe: null }) })), { ton: "info", libelle: "En attente" });
    assert.deepEqual(etatDesRendezVousBranches(etat({ google: compte() })), { ton: "ok", libelle: "Affichés" });
  });

  test("la tuile : ce qui demande un geste passe DEVANT ce qui va bien", () => {
    assert.deepEqual(etatDesRendezVousBranches(etat({})), { ton: "neutre", libelle: "À brancher" });
    assert.deepEqual(etatDesRendezVousBranches(etat({ microsoft: compte({ demandeLe: null }) })), { ton: "neutre", libelle: "À brancher" });
    assert.deepEqual(etatDesRendezVousBranches(etat({ google: compte(), microsoft: compte({ rompue: true }) })), { ton: "attention", libelle: "À vérifier" });
    assert.deepEqual(etatDesRendezVousBranches(etat({ google: compte(), microsoft: compte({ luLe: null }) })), { ton: "ok", libelle: "Affichés" });
    // Un compte chez un fournisseur qui n'est PAS ouvert à l'espace ne compte pas.
    assert.deepEqual(etatDesRendezVousBranches(etat({ microsoft: compte({ rompue: true }) }, ["google"])), { ton: "neutre", libelle: "À brancher" });
  });

  test("la carte et la tuile sortent du même calcul — le panneau ne le refait pas", () => {
    const panneau = source("components/ia/connecteurs-rendezvous.tsx");
    assert.match(panneau, /const moment = momentDeLecture\(compte\);\n\s*const pastille = PASTILLES_DE_LECTURE\[moment\];/);
    assert.match(panneau, /const pastille = etatDesRendezVousBranches\(etat\);/);
    // Aucun mot d'état en dur dans le panneau.
    assert.equal(/"(Affichés|À vérifier|En attente|Non affichés|À brancher)"/.test(sansCommentaires(panneau)), false);
  });

  test("⚠️  le mot lu dans l'adresse au retour n'est suivi que s'il est de notre liste ; Google n'est pas proposé dans l'application de bureau", () => {
    const panneau = source("components/ia/connecteurs-rendezvous.tsx");
    // « ?google=constructor » ne doit pas aller chercher une propriété que tout objet possède.
    assert.match(panneau, /const issue = phraseDIssue\(RETOURS_RENDEZVOUS, retours\[f\]\);/);
    // Google refuse son écran de connexion dans une fenêtre d'application : pas de bouton qui mène à un refus.
    assert.match(panneau, /horsNavigateur=\{TEXTES_DE_LAGENDA_LU\[f\]\.navigateurSeulement && dansLeBureau\}/);
    assert.match(panneau, /estApplicationBureau\(navigator\.userAgent\)/);
  });

  test("fermée à l'espace : ni panneau dans l'écran, ni contenu dans le panneau", () => {
    // Depuis le 23/10/2026, la fonction n'entre dans le panneau d'un logiciel que s'il la propose.
    assert.match(source("lib/connecteurs/logiciels.ts"), /if \(o\.rendezvous\?\.fournisseurs\.includes\(f\)\) fonctions\.push\("rendezvous"\);/);
    assert.match(source("components/ia/connecteurs-rendezvous.tsx"), /if \(etat\.fournisseurs\.length === 0\) return null;/);
  });

  test("la tuile n'existe que là où la lecture est ouverte, juste après celle de l'agenda", () => {
    const agenda = { abonnement: null, liens: null, ouvertes: [] } as unknown as Parameters<typeof branchements>[0]["agenda"];
    const ferme = (fournisseur: Fournisseur) => ({ fournisseur, ouvert: false, compte: null, agendaAccorde: false, miroir: null, enEssai: false, approuveLe: null, lienDApprobation: null });
    const comptes = { microsoft: ferme("microsoft"), google: ferme("google") } as EtatsDesComptes;
    const cles = (rendezvous?: EtatDesRendezVous) => branchements({ agenda, comptes, canaux: [], rendezvous, estDirigeant: false }).map((t) => t.cle);
    assert.deepEqual(cles(), ["agenda", "salons", "automatisations"]);
    assert.deepEqual(cles(etat({}, [])), ["agenda", "salons", "automatisations"]);
    assert.deepEqual(cles(etat({}, ["google"])), ["agenda", "rendezvous", "salons", "automatisations"]);
    // ⚠️  Elle est à CHACUN : un salarié la voit, et elle ne dit jamais « Dirigeant ».
    const tuile = branchements({ agenda, comptes, canaux: [], rendezvous: etat({ google: compte() }, ["google"]), estDirigeant: false }).find((t) => t.cle === "rendezvous");
    assert.deepEqual(tuile?.etat, { ton: "ok", libelle: "Affichés" });
  });

  test("qui revient d'avoir demandé ses rendez-vous revient sur LEUR panneau", () => {
    assert.equal(panneauInitial({ retours: { google: "relie" }, pour: "rendezvous" }), "rendezvous");
    assert.equal(panneauInitial({ retours: {}, pour: "rendezvous" }), "rendezvous");
    assert.equal(panneauInitial({ retours: { google: "relie" } }), "agenda");
    const ecran = source("components/ia/connecteurs.tsx");
    assert.match(ecran, /const retoursDesRendezVous = pour === "rendezvous" \? retours : \{\};/);
    // ⚠️  L'agenda ne dit pas « la première mise à jour est en cours » à qui revient pour autre chose.
    assert.match(ecran, /const retoursDeLAgenda = pour \? \{\} : retours;/);
    assert.match(source("app/(shell)/ia/connecteurs/page.tsx"), /pour=\{pour === "documents" \|\| pour === "rendezvous" \|\| pour === "dossiers" \? pour : undefined\}/);
    assert.match(source("lib/comptes-relies/retour.ts"), /usage === "rendezvous"\s*\?[\s\S]{0,200}?tenantUrl\(site, `\/ia\/connecteurs\?\$\{fournisseur\}=\$\{issue\}&pour=rendezvous`\)/);
  });

  test("⚠️  délier son compte depuis l'agenda emporte la lecture — mais seulement si l'état des comptes le DIT", () => {
    const compteRelie = { id: "c", compte: "paul@atelier.fr", nom: null, relieLe: "2026-10-01T00:00:00.000Z", portees: [], rompue: false, erreur: null };
    const etatCompte = (fournisseur: Fournisseur, ouvert: boolean, relie: boolean) => ({
      fournisseur,
      ouvert,
      compte: relie ? compteRelie : null,
      agendaAccorde: relie,
      miroir: null,
      enEssai: false,
      approuveLe: null,
      lienDApprobation: null,
    });
    const avant = etat({ google: compte(), microsoft: compte() });

    // Google délié depuis le panneau de l'agenda : sa lecture part, celle de Microsoft reste.
    const apres = sansLesComptesDelies(avant, { google: etatCompte("google", true, false), microsoft: etatCompte("microsoft", true, true) } as EtatsDesComptes);
    assert.deepEqual(Object.keys(apres.comptes), ["microsoft"]);
    assert.deepEqual(avant.comptes.google?.compte, "paul@atelier.fr", "l'état d'avant n'est pas modifié en place");

    // ⚠️  La liaison de l'agenda FERMÉE à l'espace ne dit rien du compte : la lecture reste.
    const ferme = sansLesComptesDelies(avant, { google: etatCompte("google", false, false), microsoft: etatCompte("microsoft", false, false) } as EtatsDesComptes);
    assert.equal(ferme, avant);

    // Rien à retirer : le même objet, pour ne pas redessiner l'écran pour rien.
    assert.equal(sansLesComptesDelies(avant, { google: etatCompte("google", true, true), microsoft: etatCompte("microsoft", true, true) } as EtatsDesComptes), avant);
  });
});

describe("ce que l'écran et les routes disent à la personne", () => {
  test("chaque refus a sa phrase, chez chacun des deux — et aucune ne prétend que nous sommes prévenus", () => {
    for (const f of ["google", "microsoft"] as const) {
      for (const refus of REFUS_DE_LECTURE) {
        const phrase = phraseDuRefus(f, refus);
        assert.ok(phrase.length > 40, `${f} ${refus}`);
        assert.equal(/nous sommes prévenus|avons été prévenus|sommes au courant|nous le voyons/i.test(phrase), false, `${f} ${refus}`);
      }
      // Ce que la personne peut régler lui dit QUOI faire.
      assert.match(phraseDuRefus(f, "a_relier"), /demandez de nouveau/);
      assert.match(phraseDuRefus(f, "autorisation"), /Demandez-la de nouveau/);
      // Ce qu'elle ne peut pas régler ne lui demande rien.
      assert.match(phraseDuRefus(f, "indisponible"), /Rien à faire de votre côté/);
      assert.match(phraseDuRefus(f, "reglage"), /cela ne vient pas de vous/);
    }
    // Seul Microsoft renvoie vers un administrateur.
    assert.match(phraseDuRefus("microsoft", "autorisation"), /administrateur de votre Microsoft 365/);
    assert.equal(/administrateur/.test(phraseDuRefus("google", "autorisation")), false);
    assert.match(phraseDuRefus("microsoft", "sans_agenda"), /Exchange Online/);
  });

  test("après la demande, la phrase est une PREUVE — ou dit ce qui l'a empêchée", () => {
    const lu = (nombre: number) => ({ fournisseur: "google" as const, refus: null, nombre, illisibles: 0, tronque: false });
    assert.deepEqual(phraseDeMiseEnPlace("google", lu(3)), {
      ton: "ok",
      texte: "C'est en place : 3 rendez-vous lus dans votre Google Agenda pour aujourd'hui et demain. Vous les retrouvez sur votre accueil.",
    });
    assert.match(phraseDeMiseEnPlace("microsoft", { ...lu(1), fournisseur: "microsoft" }).texte, /1 rendez-vous lu dans votre agenda Outlook/);
    // Un agenda vide a RÉPONDU : c'est une preuve aussi, et elle le dit.
    const vide = phraseDeMiseEnPlace("google", lu(0));
    assert.equal(vide.ton, "ok");
    assert.match(vide.texte, /a répondu, et vous n'avez aucun rendez-vous aujourd'hui ni demain/);
    // ⚠️  Un refus n'est jamais annoncé « en place ».
    const refuse = phraseDeMiseEnPlace("google", { fournisseur: "google", refus: "reglage", nombre: 0, illisibles: 0, tronque: false });
    assert.equal(refuse.ton, "erreur");
    assert.equal(/C'est en place/.test(refuse.texte), false);
    assert.equal(phraseDeMiseEnPlace("google", undefined).ton, "erreur");
  });

  test("« rendez-vous » ne prend pas de s — et zéro se dit « aucun »", () => {
    assert.equal(compteDeRendezVous(0), "aucun rendez-vous");
    assert.equal(compteDeRendezVous(1), "1 rendez-vous");
    assert.equal(compteDeRendezVous(12), "12 rendez-vous");
  });

  test("cesser dit ce qu'il advient du compte", () => {
    assert.match(phraseDArret("google", true), /votre compte Google n'est plus relié : il ne servait qu'à cela/);
    assert.match(phraseDArret("microsoft", false), /Votre compte Microsoft 365 reste relié pour le reste/);
    assert.equal(/n'est plus relié/.test(phraseDArret("microsoft", false)), false);
  });

  test("chaque issue d'un retour a sa phrase, chez chacun des deux — aucun retour ne laisse l'écran muet", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    const issues = new Set([...[...retour.matchAll(/\bvers\("([a-z_]+)"\)/g)].map((m) => m[1]), "navigateur", "annule", "accord_requis", "indisponible", "refuse"]);
    assert.ok(issues.has("rendezvous_refuses") && issues.has("relie") && issues.has("ferme"));
    // Ce qui ne se produit que pour d'autres usages.
    for (const autre of ["agenda_refuse", "fichiers_refuses", "dossiers_refuses"]) issues.delete(autre);
    // Dont la réception des messages d'une boîte Microsoft 365 (`tests/reception-microsoft.test.mts`).
    for (const autre of ["recoit", "lecture_refusee", "reception_fermee", "reception_a_reprendre"]) assert.ok(issues.delete(autre), autre);
    // Et deux pour la boîte outlook.com, qui ne ramènent que sur les réglages de la messagerie, avec leurs phrases (`tests/boite-microsoft.test.mts`).
    for (const autre of ["deja_pro", "compte_professionnel"]) assert.ok(issues.delete(autre), autre);
    // « relie » n'a PAS de phrase, exprès : au retour, c'est la preuve de la première lecture que la carte montre.
    assert.ok(issues.delete("relie"));
    assert.equal(RETOURS_RENDEZVOUS.relie, undefined);
    for (const f of ["google", "microsoft"] as const) {
      for (const issue of issues) {
        assert.ok(RETOURS_RENDEZVOUS[issue], `aucune phrase pour « ${issue} »`);
        assert.ok(RETOURS_RENDEZVOUS[issue].texte(f).length > 30, `${f} : ${issue}`);
        assert.equal(RETOURS_RENDEZVOUS[issue].ton, "erreur", issue);
      }
    }
    assert.deepEqual(Object.keys(RETOURS_RENDEZVOUS).filter((cle) => !issues.has(cle)), [], "aucune phrase orpheline");
    assert.equal(/nous sommes prévenus|avons été prévenus|sommes au courant/i.test(Object.values(RETOURS_RENDEZVOUS).map((p) => p.texte("google") + p.texte("microsoft")).join(" ")), false);
  });

  test("les quatre garanties sont à l'écran AVANT la demande, et restent à un clic ensuite", () => {
    assert.deepEqual(GARANTIES_DE_LECTURE.map((g) => g.cle), ["demande", "garde", "prive", "assistant"]);
    const panneau = source("components/ia/connecteurs-rendezvous.tsx");
    assert.match(panneau, /\{rienDeDemande \? garanties : null\}/);
    assert.match(panneau, /\{rienDeDemande \? null : <Repli titre="Ce que NØDE OS lit, et ce qu'il n'en fait pas">\{garanties\}<\/Repli>\}/);
    // Aucune ne promet ce que le code ne tient pas (« ni nous » : les rendez-vous traversent notre serveur).
    assert.equal(/ni nous\b/.test(JSON.stringify(GARANTIES_DE_LECTURE)), false);
  });

  test("ce qui se dit avant de partir chez le fournisseur est ce qu'il demandera", () => {
    assert.match(TEXTES_DE_LAGENDA_LU.google.avantDePartir, /afficher les événements de vos agendas/);
    assert.match(TEXTES_DE_LAGENDA_LU.microsoft.avantDePartir, /sans le texte des rendez-vous ni leurs pièces jointes/);
    // Google refuse son écran dans une fenêtre d'application, Microsoft non ; seul Microsoft passe par un administrateur.
    assert.deepEqual([TEXTES_DE_LAGENDA_LU.google.navigateurSeulement, TEXTES_DE_LAGENDA_LU.microsoft.navigateurSeulement], [true, false]);
    assert.deepEqual([TEXTES_DE_LAGENDA_LU.google.avecApprobation, TEXTES_DE_LAGENDA_LU.microsoft.avecApprobation], [false, true]);
  });
});

describe("⚠️  les garanties sont tenues par le code, pas par la phrase", () => {
  const route = source("app/api/rendezvous/route.ts");
  const GET = route.slice(route.indexOf("export async function GET"), route.indexOf("/**\n * POST /api/rendezvous"));
  const POST = route.slice(route.indexOf("export async function POST"));

  test("« rien n'est enregistré » : la table ne porte aucun rendez-vous", () => {
    const migration = lire("launcher/migrations/066_rendezvous_lus.up.sql");
    const table = migration.slice(migration.indexOf("CREATE TABLE IF NOT EXISTS rendezvous_lectures ("), migration.indexOf("CREATE INDEX"));
    const colonnes = [...sansCommentairesSql(table).matchAll(/^\s{2}([a-z_]+)\s+(uuid|timestamptz|integer|varchar)/gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ["compte_id", "tenant_id", "user_id", "demande_le", "lu_le", "nombre", "refus", "refus_le"]);
    // Rien qui puisse porter un intitulé : ni texte libre, ni JSON.
    assert.equal(/\b(text|jsonb?|bytea)\b/i.test(sansCommentairesSql(table)), false);
    // Le mot du refus est court : c'est un mot de notre liste, pas le message d'un fournisseur.
    assert.match(table, /refus\s+varchar\(24\)/);
    for (const mot of REFUS_DE_LECTURE) assert.ok(mot.length <= 24, mot);
  });

  test("« rien n'est enregistré » : la trace notée est une date, un nombre, un mot", () => {
    const depot = sansCommentaires(source("lib/agenda/rendezvous-depot.ts"));
    const ecritures = [...depot.matchAll(/SET ([^\n]+)/g)].map((m) => m[1].trim());
    assert.deepEqual(ecritures, ["compte_id = EXCLUDED.compte_id", "lu_le = now(), nombre = $3, refus = NULL, refus_le = NULL", "refus = $3, refus_le = now()"]);
    // Aucune fonction du dépôt ne reçoit un rendez-vous.
    assert.equal(/RendezVous\b|rendezVous|titre|lieu/.test(depot), false);
  });

  test("« rien n'est enregistré » : la réponse n'est gardée par personne, et le journal ne reçoit que le NOM d'une erreur", () => {
    assert.match(route, /const SANS_GARDE = \{ "Cache-Control": "no-store, private" \};/);
    assert.equal((GET.match(/headers: SANS_GARDE/g) ?? []).length, 3, "les trois réponses de la lecture sont marquées");
    for (const f of ["app/api/rendezvous/route.ts", "lib/agenda/rendezvous-lecture.ts", "lib/agenda/rendezvous.ts", "lib/agenda/rendezvous-depot.ts", "lib/agenda/rendezvous-etat.ts", "components/apps/vos-rendez-vous.tsx"]) {
      const code = sansCommentaires(source(f));
      for (const [appel] of code.matchAll(/console\.\w+\([^;]*;/g)) {
        assert.match(appel, /err instanceof Error \? err\.name : "erreur"\)/, `${f} : ${appel.slice(0, 80)}`);
        assert.equal(/,\s*err\s*\)/.test(appel), false, `${f} : une erreur entière part au journal`);
      }
    }
    // Le navigateur non plus ne la garde pas.
    assert.match(source("components/apps/vos-rendez-vous.tsx"), /fetch\("\/api\/rendezvous", \{ cache: "no-store" \}\)/);
    assert.equal(/localStorage|sessionStorage|indexedDB/.test(source("components/apps/vos-rendez-vous.tsx")), false);
  });

  test("« à votre demande » : sans demande, rien n'est lu — et la question est reposée à chaque lecture", () => {
    const lecture = source("lib/agenda/rendezvous-lecture.ts");
    assert.match(lecture, /const demandes = await lecturesDemandees\(session\.tenantId, session\.userId\);\n\s*return ouverts\.filter\(\(f\) => demandes\.includes\(f\)\);/);
    assert.match(lecture, /const aLire = await agendasALire\(session\);\n\s*if \(aLire\.length === 0\) return \{ jours: fenetreDesRendezVous\(maintenant\)\.jours, rendezVous: \[\], agendas: \[\] \};/);
    // Fermée à l'espace : la base n'est même pas interrogée.
    assert.match(lecture, /if \(ouverts\.length === 0\) return \[\];/);
    // Aucun cache entre deux lectures.
    assert.equal(/new Map\(|cache|memo/i.test(sansCommentaires(lecture)), false);
  });

  test("« à vous seul » : la lecture répond à la session, et aucun paramètre ne choisit la personne", () => {
    assert.match(GET, /^export async function GET\(\) \{/);
    assert.match(GET, /return NextResponse\.json\(await vosRendezVous\(session\), \{ headers: SANS_GARDE \}\);/);
    assert.equal(/searchParams|nextUrl|request\b|params\b/.test(sansCommentaires(GET)), false);
    // Chaque requête du dépôt porte la personne.
    const depot = source("lib/agenda/rendezvous-depot.ts");
    const requetes = [...depot.matchAll(/tx\.query(?:<[\s\S]*?>)?\(\s*`([\s\S]*?)`/g)].map((m) => m[1]);
    assert.equal(requetes.length, 6);
    for (const sql of requetes) assert.match(sql, /user_id = \$1/, sql.slice(0, 60));
  });

  test("« aucun assistant » : seuls l'accueil, sa route et le retour de liaison touchent à la lecture", () => {
    const tous = fichiers("");
    const lecteurs = tous.filter((f) => /from "@\/lib\/agenda\/rendezvous-lecture"/.test(source(f))).sort();
    assert.deepEqual(lecteurs, ["app/(shell)/apps/page.tsx", "app/api/rendezvous/route.ts", "lib/comptes-relies/retour.ts"]);
    // Et l'accueil n'y prend que la QUESTION (« a-t-elle demandé ? »), pas la lecture.
    assert.match(source("app/(shell)/apps/page.tsx"), /import \{ agendasALire \} from "@\/lib\/agenda\/rendezvous-lecture";/);
    // Rien de ce qui parle à un modèle ne connaît les rendez-vous lus.
    const chezLesAssistants = tous.filter((f) =>
      /^(lib\/(agents|ai|atelier|autopilot|growth|ia|llm|marketseek|orchestrator|sessions|veille|web)|app\/api\/(atelier|autopilot|conversation|growth|ia|marketseek|sessions))\//.test(f),
    );
    assert.ok(chezLesAssistants.length > 60, `le filet doit couvrir le code des assistants (${chezLesAssistants.length} fichiers)`);
    for (const f of chezLesAssistants) assert.equal(/agenda\/rendezvous|api\/rendezvous/.test(source(f)), false, f);
    // La route n'est appelée que par le bloc de l'accueil.
    const appelants = tous.filter((f) => /["'`]\/api\/rendezvous["'`]/.test(sansCommentaires(source(f)))).sort();
    assert.deepEqual(appelants, ["components/apps/vos-rendez-vous.tsx", "components/ia/connecteurs-rendezvous.tsx"]);
  });

  test("⚠️  la route de lecture ne répond JAMAIS 429 : vingt en cinq minutes font bannir l'adresse du client", () => {
    assert.deepEqual(RATE_LIMITS.rendezvous, { limit: 30, windowSeconds: 60 });
    assert.match(GET, /const frein = await consumeRateLimit\("rendezvous", session\.userId\);\n\s*if \(!frein\.allowed\) return NextResponse\.json\(\{ patientez: frein\.retryAfter \}, \{ headers: SANS_GARDE \}\);/);
    assert.equal(/429|tooManyRequests|enforceRateLimit/.test(sansCommentaires(GET)), false);
    // Le frein vient AVANT toute lecture : passé la borne, aucun agenda n'est interrogé.
    assert.ok(GET.indexOf("consumeRateLimit") < GET.indexOf("vosRendezVous(session)"));
    // Et le bloc de l'accueil sait lire cette réponse.
    assert.match(source("components/apps/vos-rendez-vous.tsx"), /setVue\("patientez" in lu \? \{ phase: "patientez" \} : \{ phase: "lu", lu \}\);/);
  });

  test("demander : ouvert à l'espace, compte relié, liaison valide, de quoi lire — DANS CET ORDRE, puis la preuve", () => {
    const lire_ = POST.slice(POST.indexOf('case "lire": {'), POST.indexOf('case "ne_plus_lire": {'));
    const ordre = ["rendezVousOuvertsA(fournisseur, session.tenantId)", "compteDe(session.tenantId, session.userId, fournisseur)", "compte.rompue", "lecturePermise(fournisseur, compte.portees)", "demanderLaLecture(", "vosRendezVous(session)"];
    const positions = ordre.map((m) => lire_.indexOf(m));
    assert.ok(positions.every((p) => p >= 0), JSON.stringify(positions));
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
    // La phrase rendue est celle de CE fournisseur.
    assert.match(lire_, /phraseDeMiseEnPlace\(fournisseur, lu\?\.agendas\.find\(\(a\) => a\.fournisseur === fournisseur\)\)/);
  });

  test("⚠️  cesser reste possible quand la fonction est refermée à l'espace, et rend tout ce qui ne sert plus", () => {
    const cesser = POST.slice(POST.indexOf('case "ne_plus_lire": {'), POST.indexOf("default:"));
    assert.equal(/rendezVousOuvertsA/.test(cesser), false, "chacun doit pouvoir retirer sa demande");
    assert.match(cesser, /await cesserLaLecture\(session\.tenantId, session\.userId, fournisseur\);/);
    // Le compte n'est délié que s'il ne sert à RIEN d'autre : ni par ce qu'il porte, ni par ce qui s'appuie sur lui.
    assert.match(cesser, /const delie = Boolean\(avant && !avant\.employe && porteQueLaLecture\(fournisseur, avant\.portees\)\);/);
    assert.match(cesser, /if \(delie\) \{\n\s*const retire = await delierCompte\(session\.tenantId, session\.userId, fournisseur\);/);
    assert.match(cesser, /if \(revoquer && retire\?\.rafraichissement\) await revoquer\(retire\.rafraichissement\)\.catch\(\(\) => false\);/);
    // L'état d'avant est relevé AVANT de retirer la demande.
    assert.ok(cesser.indexOf("comptesEtDemandes(") < cesser.indexOf("cesserLaLecture("));
    // Et la réponse porte les DEUX états : le panneau de l'agenda doit savoir que le compte est parti.
    assert.match(POST, /const \[rendezvous, comptes\] = await Promise\.all\(\[etatDesRendezVous\(session\), etatsDesComptes\(session\)\]\);/);
  });

  test("le départ chez le fournisseur : à chacun, refusé avant de partir si c'est fermé, et avec le bon usage", () => {
    const relier = source("app/api/rendezvous/[fournisseur]/relier/route.ts");
    assert.match(relier, /const garde = await requireSession\(\);/);
    assert.equal(/requireManager/.test(relier), false, "l'agenda est à chacun");
    assert.match(relier, /if \(!identifiants \|\| !\(await rendezVousOuvertsA\(fournisseur, session\.tenantId\)\)\) \{\n\s*return NextResponse\.json\(\n\s*\{ error: "lecture_fermee"/);
    const garde = relier.indexOf("rendezVousOuvertsA(fournisseur, session.tenantId)");
    assert.ok(garde >= 0 && garde < relier.indexOf("ouvrirLiaison("), "le refus arrive AVANT de poser un état et de partir");
    assert.equal((relier.match(/usage: "rendezvous"/g) ?? []).length, 3, "les autorisations demandées, l'état gardé, et l'adresse");
    assert.match(relier, /liaison\.portees\(\{ usage: "rendezvous", dejaAccordees: deja\?\.portees \?\? \[\] \}\)/);
    // ⚠️  Le compte DÉJÀ relié est suggéré : en choisir un autre déplacerait aussi l'agenda.
    assert.match(relier, /indice: deja\?\.compte \?\? session\.email,/);
  });

  test("le retour : la lecture est demandée et PROUVÉE, et rien d'autre n'est mis en service", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    const bloc = retour.slice(retour.indexOf('if (usage === "rendezvous") {\n      if (!lecturePermise'), retour.indexOf("// ── Relier, c'est demander ses échéances"));
    assert.match(bloc, /if \(!lecturePermise\(fournisseur, jetons\.portees\)\) return vers\("accord_requis"\);/);
    assert.match(bloc, /if \(!\(await demanderLaLecture\(tenantId, userId, fournisseur\)\)\) return vers\("indisponible"\);/);
    assert.match(bloc, /await vosRendezVous\(\{ tenantId, userId \}, maintenant\)\.catch\(/);
    assert.ok(bloc.indexOf("lecturePermise") < bloc.indexOf("demanderLaLecture") && bloc.indexOf("demanderLaLecture") < bloc.indexOf("vosRendezVous"));
    // ⚠️  Demander à VOIR ses rendez-vous ne remplit pas son agenda de nos échéances.
    assert.doesNotMatch(bloc, /activerMiroir|passeDuMiroir/);
    assert.ok(retour.indexOf('if (usage === "rendezvous") {\n      if (!lecturePermise') < retour.indexOf("await activerMiroir("));
    // L'ouverture est relue AU RETOUR, sous son propre réglage.
    assert.match(retour, /if \(usage === "rendezvous"\) return rendezVousOuvertsA\(fournisseur, tenantId\);/);
    assert.match(retour, /if \(err\.code === "rendezvous_refuses"\) return vers\("rendezvous_refuses"\);/);
  });

  test("⚠️  décocher la lecture chez Google, ou relier un AUTRE compte, retire la demande", () => {
    const retour = source("lib/comptes-relies/retour.ts");
    // Après toute liaison pour AUTRE chose : si le compte ne porte plus de quoi lire, la demande tombe.
    assert.match(retour, /if \(usage !== "rendezvous" && !lecturePermise\(fournisseur, jetons\.portees\)\) \{\n\s*await cesserLaLecture\(tenantId, userId, fournisseur\)/);
    assert.ok(retour.indexOf("await enregistrerCompte(") < retour.indexOf("await cesserLaLecture(tenantId, userId, fournisseur)"));
    // Un autre compte est un autre agenda : personne n'a demandé à le lire.
    const depot = source("lib/comptes-relies/depot.ts");
    const autreCompte = depot.slice(depot.indexOf("if (ancien && (ancien.identifiant !== identite.identifiant"), depot.indexOf("const { rows } = await tx.query<Ligne>(\n      `INSERT INTO comptes_relies"));
    assert.match(autreCompte, /await tx\.query\("DELETE FROM rendezvous_lectures WHERE compte_id = \$1", \[ancien\.id\]\);/);
  });

  test("aucune passe de fond : l'ordonnanceur ne lit pas de rendez-vous", () => {
    assert.equal(/rendezvous|rendez-vous/i.test(lire("ops/scheduler.sh")), false);
    assert.equal(fichiers("app/api/internal").some((f) => /rendezvous/.test(source(f))), false);
  });
});

/** Le SQL sans ses commentaires. */
function sansCommentairesSql(sql: string): string {
  return sql.replace(/--.*$/gm, "");
}

describe("la migration 066", () => {
  const monte = lire("launcher/migrations/066_rendezvous_lus.up.sql");
  const descend = lire("launcher/migrations/066_rendezvous_lus.down.sql");

  test("la table est cloisonnée par entreprise, rattachée à SA personne, et part avec le compte relié", () => {
    assert.match(monte, /compte_id\s+uuid PRIMARY KEY REFERENCES comptes_relies\(id\) ON DELETE CASCADE/);
    assert.match(monte, /FOREIGN KEY \(user_id, tenant_id\) REFERENCES users\(id, tenant_id\) ON DELETE CASCADE/);
    assert.match(monte, /ALTER TABLE rendezvous_lectures ENABLE ROW LEVEL SECURITY;\nALTER TABLE rendezvous_lectures FORCE ROW LEVEL SECURITY;/);
    assert.match(monte, /CREATE POLICY tenant_isolation ON rendezvous_lectures\n\s+USING \(tenant_id = app_current_tenant\(\)\)\n\s+WITH CHECK \(tenant_id = app_current_tenant\(\)\);/);
  });

  test("⚠️  le rôle d'exploitation n'y lit RIEN : aucune passe de fond n'en a besoin", () => {
    const sql = sansCommentairesSql(monte);
    assert.match(sql, /REVOKE ALL ON rendezvous_lectures FROM nodeos_admin;/);
    assert.equal(/GRANT[^;]*rendezvous_lectures[^;]*nodeos_admin/.test(sql), false);
    assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON rendezvous_lectures TO nodeos_app;/);
  });

  test("le cinquième usage est accepté par la base, et retiré au retour arrière", () => {
    assert.match(monte, /CHECK \(usage IN \('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous'\)\);/);
    assert.match(descend, /DROP TABLE IF EXISTS rendezvous_lectures;/);
    assert.match(descend, /DELETE FROM comptes_relies_etats WHERE usage = 'rendezvous';/);
    assert.match(descend, /CHECK \(usage IN \('agenda', 'courrier', 'contacts', 'fichiers'\)\);/);
    // Les usages du code d'ALORS et ceux de la base sont les mêmes. Le sixième
    // est venu avec la migration 067, le septième avec la 070 : chacun a sa
    // propre épingle (`tests/reception-microsoft.test.mts`, `tests/dossiers.test.mts`).
    assert.deepEqual(USAGES.filter((u) => u !== "reception" && u !== "dossiers"), ["agenda", "courrier", "contacts", "fichiers", "rendezvous"]);
  });
});

describe("l'accueil", () => {
  const page = source("app/(shell)/apps/page.tsx");
  const bloc = source("components/apps/vos-rendez-vous.tsx");

  test("le bloc n'est monté que pour qui a demandé la lecture — et l'accueil ne tombe jamais à cause de lui", () => {
    assert.match(page, /const avecRendezVous = session \? \(await agendasALire\(session\)\.catch\(\(\) => \[\]\)\)\.length > 0 : false;/);
    assert.match(page, /\{avecRendezVous \? <VosRendezVousBloc \/> : null\}/);
    // La page ne lit AUCUN agenda : un agenda lent ne retarde pas l'accueil.
    assert.equal(/vosRendezVous\(/.test(page), false);
  });

  test("⚠️  « Rien de prévu » ne s'écrit que si un agenda a RÉPONDU", () => {
    assert.match(bloc, /const repondu = lu \? lu\.agendas\.filter\(\(a\) => a\.refus === null\) : \[\];/);
    assert.match(bloc, /\{repondu\.length > 0 \? \(\n\s*<div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">/);
    // Et le bloc disparaît si la personne a cessé la lecture depuis un autre onglet.
    assert.match(bloc, /if \(vue\.phase === "lu" && vue\.lu\.agendas\.length === 0\) return null;/);
  });

  test("ce qui manque est dit : agenda muet, rendez-vous illisibles, liste coupée", () => {
    assert.match(bloc, /phraseDuRefus\(a\.fournisseur, a\.refus\)/);
    assert.match(bloc, /REFUS_A_REGLER\.has\(a\.refus\) \? \(\n\s*<Link href="\/ia\/connecteurs\?pour=rendezvous"/);
    assert.match(bloc, /a\.illisibles > 0 \?/);
    assert.match(bloc, /a\.tronque \? `Seuls les \$\{MAX_PAR_AGENDA\} premiers rendez-vous/);
  });

  test("un rendez-vous privé s'affiche comme tel ; un lien s'ouvre ailleurs, sans rien dire d'où l'on vient", () => {
    assert.match(bloc, /\{r\.prive \? TEXTES_RENDEZVOUS\.prive : \(r\.titre \?\? TEXTES_RENDEZVOUS\.sansTitre\)\}/);
    assert.match(bloc, /target="_blank"\n\s*rel="noreferrer noopener"/);
    // Les textes d'un agenda ne passent jamais par du HTML brut.
    assert.equal(/dangerouslySetInnerHTML/.test(bloc), false);
  });

  test("le jour s'écrit depuis une DATE de calendrier : il ne glisse pas selon le fuseau du poste", () => {
    assert.match(bloc, /new Intl\.DateTimeFormat\("fr-FR", \{ timeZone: "UTC", weekday: "long", day: "numeric", month: "long" \}\)/);
    assert.match(bloc, /new Date\(`\$\{jour\}T00:00:00Z`\)/);
  });
});

describe("ce que les pages publiques et légales en disent", () => {
  test("« Pas encore » : une ligne par agenda, retirée là où la lecture est ouverte — et elle ne ment plus", () => {
    const lignes = PAS_ENCORE.filter((p) => /^rendezvous-/.test(p.saufSiOuvert ?? ""));
    assert.deepEqual(lignes.map((p) => p.saufSiOuvert), ["rendezvous-microsoft", "rendezvous-google"]);
    for (const p of lignes) {
      assert.match(p.pourquoi, /à votre demande seulement/);
      assert.match(p.pourquoi, /jamais enregistrés/);
      assert.match(p.pourquoi, /pas encore éprouvé sur de vrais agendas/);
      assert.equal(/ne demandons pas/.test(p.pourquoi), false);
    }
    assert.equal(pasEncorePour(["rendezvous-google", "rendezvous-microsoft"]).some((p) => /rendez-vous/i.test(p.nom)), false);
    assert.equal(pasEncorePour([]).filter((p) => /rendez-vous/i.test(p.nom)).length, 2);
  });

  test("la page de confiance le dit « en préparation », avec ce qu'il ne fait pas", () => {
    const c = CONNECTEURS.find((x) => x.nom === "Vos rendez-vous, affichés dans NØDE OS");
    assert.equal(c?.etat, "bientot");
    assert.match(c?.texte ?? "", /à votre demande seulement/);
    assert.match(c?.texte ?? "", /Rien n'en est enregistré/);
    assert.match(c?.texte ?? "", /aucun assistant n'y a accès/);
    assert.match(c?.texte ?? "", /ce n'est donc pas ouvert/);
  });

  test("la page opposable nomme la lecture à part de l'agenda — avant que le premier client s'en serve", () => {
    const s = SERVICES_CONNECTES.find((x) => /affichage de vos rendez-vous/.test(x.nom));
    assert.ok(s);
    assert.match(s.usage, /^Si vous le demandez/);
    assert.match(s.usage, /Il n'en enregistre aucun, n'en transmet aucun à un assistant/);
    assert.match(s.usage, /ni leur texte, ni leurs participants, ni leurs pièces jointes/);
    const confidentialite = source("app/(legal)/politique-confidentialite/page.tsx");
    assert.match(confidentialite, /Vos rendez-vous eux-mêmes ne sont pas conservés/);
    assert.match(confidentialite, /`rendezvous_lectures`\n \*\s+\(migration 066\)/);
  });

  test("⚠️  plus aucune phrase ne promet, sans réserve, que NØDE OS ne lit pas les rendez-vous", () => {
    for (const f of fichiers("")) {
      const code = source(f);
      assert.equal(/Il ne lit pas vos rendez-vous\b/.test(code), false, f);
      assert.equal(/aucune autorisation qui permette de lire vos rendez-vous/.test(code), false, f);
    }
    // Ce que la liaison de l'agenda dit d'elle-même reste vrai pour qui a AUSSI demandé la lecture.
    assert.match(CAPACITES.find((c) => c.id === "agenda")!.acces, /Pour tenir vos échéances à jour, il ne lit aucun de vos rendez-vous/);
    assert.match(source("components/ia/compte-agenda.tsx"), /Cette mise à jour ne lit pas vos rendez-vous\./);
    assert.match(source("config/comptes-agenda.ts"), /L'autorisation demandée ici ne couvre que les agendas qu'il crée lui-même/);
  });

  test("la vitrine et son brief ne le vendent pas : écrit, fermé, et jamais « votre agenda dans NØDE OS »", () => {
    const vitrine = source("config/vitrine.ts");
    assert.match(vitrine, /l'affichage sur votre accueil de vos rendez-vous Google Agenda ou Outlook \(écrit, pas encore éprouvé sur de vrais agendas\)/);
    const brief = lire("docs/brief-vitrine.md");
    assert.match(brief, /\*\*l'affichage des rendez-vous\*\*/);
    assert.match(brief, /`GOOGLE_RENDEZVOUS_ESPACES`, `MICROSOFT365_RENDEZVOUS_ESPACES`/);
    assert.match(brief, /On ne vend\n\s+jamais « votre agenda dans NØDE OS »/);
    assert.equal(/Ce qui ne se vend PAS : lire l'agenda de la personne/.test(brief), false);
  });

  test("la procédure existe, et dit ce que seul un vrai compte dira", () => {
    const procedure = lire("ops/RENDEZ-VOUS.md");
    assert.match(procedure, /Rien ici n'a encore tourné sur un vrai agenda/);
    assert.match(procedure, /GOOGLE_RENDEZVOUS_ESPACES=\nMICROSOFT365_RENDEZVOUS_ESPACES=/);
    assert.match(lire("ops/AGENDAS-RELIES.md"), /\[`RENDEZ-VOUS\.md`\]\(RENDEZ-VOUS\.md\)/);
    assert.match(lire("README.md"), /\[`ops\/RENDEZ-VOUS\.md`\]\(ops\/RENDEZ-VOUS\.md\)/);
  });
});
