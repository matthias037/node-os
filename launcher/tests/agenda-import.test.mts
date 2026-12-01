import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { lireFichierIcs, phraseDesEcartes } from "@/lib/agenda/import-ics";
import { enregistreEnElement, origineMail, saisieValide } from "@/lib/agenda/enregistres";
import { versEcheance } from "@/lib/agenda/echeances";
import { disposer } from "@/lib/agenda/disposition";
import { congeEnElement, relanceEnElement } from "@/lib/agenda/lecture";

/**
 * « Mets ça directement dans mon emploi du temps, de mon espace ; fais en sorte
 *  que cette app soit plus visuelle et fonctionne comme il faut avec les autres
 *  logiciels » — le propriétaire, 18/10/2026.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS PROTÈGENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   1. ⚠️  L'HEURE DE PARIS. Un événement en temps universel, dans un autre
 *      fuseau ou « flottant » arrive à la bonne heure murale — changement
 *      d'heure compris (le 25 octobre 2026).
 *
 *   2. ⚠️  LA FIN D'UNE JOURNÉE ENTIÈRE EST EXCLUE dans le format : un salon
 *      « du 12 au 14 » s'écrit DTEND 14 → il couvre le 12 et le 13.
 *
 *   3. ⚠️  RIEN DE FAUX N'ENTRE : les répétés et les annulés sont comptés et
 *      dits, jamais importés à moitié ; chaque saisie passe `saisieValide`.
 *
 *   4. ⚠️  RÉIMPORTER NE DOUBLE PAS : l'origine d'un événement est stable.
 *
 *   5. ⚠️  UN RENDEZ-VOUS IMPORTÉ N'A PAS D'E-MAIL : aucun lien vers
 *      `/mail?message=ics-…`.
 *
 *   6. Les échéances des autres logiciels arrivent en heure de Paris, et deux
 *      rendez-vous qui se chevauchent se mettent côte à côte.
 */

const CRLF = "\r\n";
const fichier = (...evenements: string[][]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Essai//FR", ...evenements.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR"].join(CRLF);

describe("lire un fichier d'agenda", () => {
  test("le fichier de la semaine : fuseau de Paris, description repliée, alarme ignorée", () => {
    const texte = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VTIMEZONE",
      "TZID:Europe/Paris",
      "BEGIN:STANDARD",
      "DTSTART:19701025T030000",
      "END:STANDARD",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:premier-client-2026-01@node-os.fr",
      "DTSTART;TZID=Europe/Paris:20261019T074500",
      "DTEND;TZID=Europe/Paris:20261019T090000",
      "SUMMARY:Appels — 11 entreprises A (lundi)",
      "DESCRIPTION:Le but de chaque appel : une démo de 10 minutes\\, pas une ven",
      " te.\\n\\n[A] SOCIETE PRECISION GENERALE INDUSTRIELLE — Bayeux",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT10M",
      "DESCRIPTION:Rappel",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join(CRLF);
    const { rendezVous, ecartes } = lireFichierIcs(texte);
    assert.equal(rendezVous.length, 1);
    const r = rendezVous[0];
    assert.equal(r.titre, "Appels — 11 entreprises A (lundi)");
    assert.equal(r.jour, "2026-10-19");
    assert.equal(r.debut, "07:45");
    assert.equal(r.fin, "09:00");
    assert.equal(r.note, "Le but de chaque appel : une démo de 10 minutes, pas une vente.\n\n[A] SOCIETE PRECISION GENERALE INDUSTRIELLE — Bayeux".replace(/\s+/g, " ").trim());
    assert.match(r.origine!, /^ics-[0-9a-f]{16}$/);
    assert.deepEqual(ecartes, { repetes: 0, annules: 0, illisibles: 0, tropLongs: 0, auDela: 0 });
  });

  test("temps universel → heure de Paris, de part et d'autre du changement d'heure", () => {
    const { rendezVous } = lireFichierIcs(
      fichier(
        ["UID:a", "DTSTART:20261023T064500Z", "DTEND:20261023T080000Z", "SUMMARY:Avant le 25 octobre"],
        ["UID:b", "DTSTART:20261026T074500Z", "DTEND:20261026T090000Z", "SUMMARY:Après le 25 octobre"],
      ),
    );
    assert.deepEqual(
      rendezVous.map((r) => [r.jour, r.debut, r.fin]),
      [
        ["2026-10-23", "08:45", "10:00"],
        ["2026-10-26", "08:45", "10:00"],
      ],
    );
  });

  test("un autre fuseau est ramené à Paris ; un fuseau inconnu est lu tel quel", () => {
    const { rendezVous } = lireFichierIcs(
      fichier(
        ["UID:ny", "DTSTART;TZID=America/New_York:20261020T090000", "DTEND;TZID=America/New_York:20261020T100000", "SUMMARY:New York"],
        ["UID:ol", "DTSTART;TZID=Romance Standard Time:20261021T140000", "DTEND;TZID=Romance Standard Time:20261021T150000", "SUMMARY:Outlook"],
        ["UID:fl", "DTSTART:20261022T110000", "SUMMARY:Flottant"],
      ),
    );
    const parTitre = Object.fromEntries(rendezVous.map((r) => [r.titre, [r.jour, r.debut, r.fin]]));
    assert.deepEqual(parTitre["New York"], ["2026-10-20", "15:00", "16:00"]);
    assert.deepEqual(parTitre.Outlook, ["2026-10-21", "14:00", "15:00"]);
    // Sans fin : l'agenda lui donnera une heure, la saisie garde « fin » vide.
    assert.deepEqual(parTitre.Flottant, ["2026-10-22", "11:00", null]);
  });

  test("journée entière : la fin est exclue ; au-delà de deux semaines, écarté", () => {
    const { rendezVous, ecartes } = lireFichierIcs(
      fichier(
        ["UID:j1", "DTSTART;VALUE=DATE:20261023", "DTEND;VALUE=DATE:20261024", "SUMMARY:Une journée"],
        ["UID:j3", "DTSTART;VALUE=DATE:20261112", "DTEND;VALUE=DATE:20261114", "SUMMARY:Salon"],
        ["UID:long", "DTSTART;VALUE=DATE:20261201", "DTEND;VALUE=DATE:20270105", "SUMMARY:Fermeture"],
      ),
    );
    assert.deepEqual(
      rendezVous.map((r) => [r.titre, r.jour, r.dernierJour, r.debut]),
      [
        ["Une journée", "2026-10-23", null, null],
        ["Salon", "2026-11-12", "2026-11-13", null],
      ],
    );
    assert.equal(ecartes.tropLongs, 1);
  });

  test("répétés et annulés ne sont pas importés, et la phrase le dit", () => {
    const { rendezVous, ecartes } = lireFichierIcs(
      fichier(
        ["UID:r", "DTSTART:20261019T080000", "RRULE:FREQ=WEEKLY", "SUMMARY:Réunion du lundi"],
        ["UID:c", "DTSTART:20261020T080000", "STATUS:CANCELLED", "SUMMARY:Annulé"],
        ["UID:s", "DTSTART:20261021T080000"],
        ["UID:ok", "DTSTART:20261022T080000", "SUMMARY:Gardé"],
      ),
    );
    assert.deepEqual(rendezVous.map((r) => r.titre), ["Gardé"]);
    assert.deepEqual(ecartes, { repetes: 1, annules: 1, illisibles: 1, tropLongs: 0, auDela: 0 });
    assert.equal(phraseDesEcartes(ecartes), "1 événement répété, 1 annulé et 1 illisible ne sont pas proposés.");
    assert.equal(phraseDesEcartes({ repetes: 0, annules: 0, illisibles: 0, tropLongs: 0, auDela: 0 }), null);
  });

  test("réimporter : la même origine ; deux UID différents : deux origines", () => {
    const evenement = ["UID:stable@google.com", "DTSTART:20261019T080000Z", "SUMMARY:Démo"];
    const a = lireFichierIcs(fichier(evenement)).rendezVous[0];
    const b = lireFichierIcs(fichier(evenement)).rendezVous[0];
    const c = lireFichierIcs(fichier(["UID:autre@google.com", "DTSTART:20261019T080000Z", "SUMMARY:Démo"])).rendezVous[0];
    assert.equal(a.origine, b.origine);
    assert.notEqual(a.origine, c.origine);
  });

  test("chaque saisie produite passe la relecture de la route, et les textes trop longs sont coupés", () => {
    const { rendezVous } = lireFichierIcs(
      fichier(["UID:x", "DTSTART:20261019T080000", `SUMMARY:${"T".repeat(250)}`, `DESCRIPTION:${"d".repeat(900)}`, `LOCATION:${"L".repeat(250)}`]),
    );
    const r = rendezVous[0];
    assert.equal(r.titre.length, 200);
    assert.equal(r.note.length, 600);
    assert.equal(r.lieu.length, 200);
    assert.deepEqual(saisieValide(r), r);
  });

  test("un fichier qui n'est pas un agenda ne propose rien", () => {
    assert.deepEqual(lireFichierIcs("bonjour").rendezVous, []);
  });
});

describe("un rendez-vous importé n'a pas d'e-mail", () => {
  test("le lien de retour mène à l'emploi du temps, pas à /mail", () => {
    const contexte = { domaine: "node-tech.node-os.fr", lienDe: (c: string) => `https://node-tech.node-os.fr${c}` };
    const base = { id: "1", titre: "Démo", jour: "2026-10-20", dernierJour: null, debut: "14:00", fin: "15:00", lieu: "", visio: null, note: "", modifieLe: new Date(0) };
    assert.equal(enregistreEnElement({ ...base, origine: "ics-0123456789abcdef" }, contexte).lien, "https://node-tech.node-os.fr/gantt?vue=semaine");
    assert.equal(enregistreEnElement({ ...base, origine: null }, contexte).lien, "https://node-tech.node-os.fr/gantt?vue=semaine");
    assert.equal(enregistreEnElement({ ...base, origine: "a1b2c3" }, contexte).lien, "https://node-tech.node-os.fr/mail?message=a1b2c3");
    assert.equal(origineMail("ics-0123"), false);
    assert.equal(origineMail(null), false);
    assert.equal(origineMail("a1b2c3"), true);
  });
});

describe("les échéances des autres logiciels, dans le calendrier", () => {
  const contexte = { domaine: "node-os", lienDe: (c: string) => c };

  test("une relance à heure dite arrive en heure de Paris, avec le lien vers sa fiche", () => {
    const element = relanceEnElement({ name: 12, title: "Rappeler SPGI", due_date: "2026-10-20 08:30:00", modified: "2026-10-18 10:00:00" }, contexte)!;
    assert.deepEqual(versEcheance(element), {
      uid: "relance-12@node-os",
      genre: "relance",
      titre: "Relance : Rappeler SPGI",
      lien: "/crm/relances/12",
      jour: "2026-10-20",
      dernierJour: "2026-10-20",
      debut: "08:30",
      fin: "09:00",
    });
  });

  test("une relance sans heure et un congé prennent la journée", () => {
    const relance = versEcheance(relanceEnElement({ name: 3, title: "Devis", due_date: "2026-10-21 00:00:00", modified: "2026-10-18 10:00:00" }, contexte)!);
    assert.equal(relance?.debut, null);
    assert.equal(relance?.jour, "2026-10-21");
    const conge = versEcheance(congeEnElement({ name: "HR-LAP-1", from_date: "2026-10-26", to_date: "2026-10-30", modified: "2026-10-18 10:00:00" }, contexte, true)!);
    assert.deepEqual([conge?.genre, conge?.jour, conge?.dernierJour, conge?.lien], ["conge", "2026-10-26", "2026-10-30", "/rh/conges/HR-LAP-1"]);
  });
});

describe("placer la journée", () => {
  const bloc = (cle: string, debut: number, fin: number) => ({ cle, genre: "rendezvous", titre: cle, debut, fin, onClick: () => undefined });

  test("deux rendez-vous qui se chevauchent se partagent la largeur ; un troisième, plus tard, la reprend entière", () => {
    const places = disposer([bloc("a", 9 * 60, 10 * 60), bloc("b", 9 * 60 + 30, 11 * 60), bloc("c", 14 * 60, 15 * 60)]);
    const p = Object.fromEntries(places.map((x) => [x.cle, [x.colonne, x.colonnes]]));
    assert.deepEqual(p, { a: [0, 2], b: [1, 2], c: [0, 1] });
  });

  test("une colonne libérée est reprise", () => {
    const places = disposer([bloc("a", 480, 600), bloc("b", 500, 540), bloc("c", 550, 620)]);
    const p = Object.fromEntries(places.map((x) => [x.cle, [x.colonne, x.colonnes]]));
    assert.deepEqual(p, { a: [0, 2], b: [1, 2], c: [1, 2] });
  });
});
