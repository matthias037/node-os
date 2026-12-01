import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { EtatAgenda } from "@/lib/agenda/etat";
import type { EtatCompteAgenda, EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import type { Canal } from "@/lib/connecteurs/depot";
import type { EtatDesContacts } from "@/lib/contacts/etat";

const { branchements, etatDeLAgenda, etatDesCanaux, etatDesContactsBranches, panneauInitial } = await import("@/lib/connecteurs/vue-densemble");

/**
 * L'écran des connecteurs, depuis sa refonte du 07/10/2026 : des tuiles qui
 * disent l'état de chaque branchement, puis un panneau à la fois.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CES TESTS TIENNENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'écran d'origine affichait « Branché » sur des cartes qui n'envoyaient rien.
 * Les tuiles ne doivent pas y ramener : leur mot est calculé, et il n'est VERT
 * que si quelque chose a été constaté — un agenda qui a lu le lien, une passe
 * qui a abouti, un canal en service sans refus. Ce qui demande un geste passe
 * devant ce qui va bien.
 *
 * Et ce que la refonte n'a pas le droit d'avoir cassé : « Pas encore » reste
 * sans bouton, les panneaux gardent ce qu'on y a commencé, et plus aucune boîte
 * de dialogue du navigateur ne masque ce qu'on confirme.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (chemin: string) => readFileSync(path.join(RACINE, chemin), "utf8");

const ferme = (fournisseur: "microsoft" | "google"): EtatCompteAgenda => ({
  fournisseur,
  ouvert: false,
  compte: null,
  agendaAccorde: false,
  miroir: null,
  enEssai: false,
  approuveLe: null,
  lienDApprobation: null,
});

const AUCUN: EtatsDesComptes = { microsoft: ferme("microsoft"), google: ferme("google") };

const relie = (fournisseur: "microsoft" | "google", o: Partial<EtatCompteAgenda> = {}): EtatCompteAgenda => ({
  fournisseur,
  ouvert: true,
  compte: { id: "c", compte: "paul@exemple.fr", nom: "Paul", relieLe: "2026-10-07T08:00:00.000Z", portees: [], rompue: false, erreur: null, personnel: false },
  agendaAccorde: true,
  miroir: {
    compteId: "c",
    actif: true,
    sources: ["relances"],
    arretMotif: null,
    dernierePasseLe: "2026-10-07T08:05:00.000Z",
    dernierSuccesLe: "2026-10-07T08:05:00.000Z",
    dernierDetail: "3 échéances à jour.",
    echecsDeSuite: 0,
    aJour: 3,
  },
  enEssai: false,
  approuveLe: null,
  lienDApprobation: null,
  ...o,
});

const SANS_LIEN: EtatAgenda = { abonnement: null, liens: null, ouvertes: [] };
const LIENS = { https: "https://x", webcal: "webcal://x", google: "https://g", outlookPersonnel: "https://o", outlookProfessionnel: "https://p" };
const lien = (lu: string | null): EtatAgenda => ({
  abonnement: { version: 1, actif: true, sources: ["relances"], derniereLectureLe: lu, dernierLecteur: lu ? "Google Agenda" : null, lectures: lu ? 4 : 0 },
  liens: LIENS,
  ouvertes: [],
});

let numero = 0;
const canal = (genre: Canal["genre"], o: Partial<Canal> = {}): Canal => ({
  id: `canal-${++numero}`,
  genre,
  libelle: "#ventes",
  apercu: "hooks…",
  evenements: ["piste_creee"],
  actif: true,
  coupeMotif: null,
  creeLe: "2026-10-01T08:00:00.000Z",
  dernierEnvoiLe: "2026-10-06T12:00:00.000Z",
  dernierSuccesLe: "2026-10-06T12:00:00.000Z",
  dernierDetail: "Reçu.",
  echecsDeSuite: 0,
  ...o,
});

const contacts = (o: Partial<EtatDesContacts> = {}): EtatDesContacts => ({ fournisseurs: [], enAttente: [], approuveLe: null, lienDApprobation: null, ...o });
const carnet = (fournisseur: "google" | "microsoft", nombre: number) => ({
  fournisseur,
  compte: "paul@exemple.fr",
  nombre,
  tronque: false,
  creeLe: "2026-10-07T08:00:00.000Z",
  expireLe: "2026-10-08T08:00:00.000Z",
});

// ═════════════════════════════════════════════════════════════════════════════
describe("la tuile « Votre agenda »", () => {
  test("rien n'est branché : elle le dit, sans couleur", () => {
    assert.deepEqual(etatDeLAgenda(SANS_LIEN, AUCUN), { ton: "neutre", libelle: "À brancher" });
    // Un abonnement coupé n'est pas un agenda branché.
    assert.equal(etatDeLAgenda({ ...lien("2026-10-06T10:00:00.000Z"), abonnement: { ...lien(null).abonnement!, actif: false } }, AUCUN).ton, "neutre");
    assert.equal(etatDeLAgenda({ ...lien(null), liens: null }, AUCUN).ton, "neutre");
  });

  test("⚠️  un lien créé que personne n'a lu n'est PAS « Branché »", () => {
    assert.deepEqual(etatDeLAgenda(lien(null), AUCUN), { ton: "info", libelle: "Lien à ajouter" });
    assert.deepEqual(etatDeLAgenda(lien("2026-10-06T10:00:00.000Z"), AUCUN), { ton: "ok", libelle: "Branché" });
  });

  test("un compte relié dont la dernière passe a abouti : vert", () => {
    assert.deepEqual(etatDeLAgenda(SANS_LIEN, { ...AUCUN, google: relie("google") }), { ton: "ok", libelle: "Branché" });
  });

  test("⚠️  ce qui demande un geste passe devant ce qui va bien", () => {
    const pannes: Array<[string, EtatCompteAgenda]> = [
      ["liaison rompue", relie("microsoft", { compte: { ...relie("microsoft").compte!, rompue: true } })],
      ["autorisation de l'agenda non donnée", relie("google", { agendaAccorde: false })],
      ["dernière passe refusée", relie("google", { miroir: { ...relie("google").miroir!, echecsDeSuite: 3 } })],
      ["arrêté d'office", relie("microsoft", { miroir: { ...relie("microsoft").miroir!, actif: false, arretMotif: "Calendrier supprimé." } })],
    ];
    for (const [nom, compte] of pannes) {
      const comptes = { ...AUCUN, [compte.fournisseur]: compte } as EtatsDesComptes;
      assert.deepEqual(etatDeLAgenda(SANS_LIEN, comptes), { ton: "attention", libelle: "À vérifier" }, nom);
      // …même quand l'autre chemin, lui, fonctionne.
      assert.equal(etatDeLAgenda(lien("2026-10-06T10:00:00.000Z"), comptes).ton, "attention", `${nom}, avec un lien lu`);
    }
    // Un compte en défaut chez l'un, à jour chez l'autre : à vérifier.
    assert.equal(etatDeLAgenda(SANS_LIEN, { microsoft: pannes[0][1], google: relie("google") }).ton, "attention");
  });

  test("une mise à jour arrêtée par la personne elle-même n'est pas une alerte", () => {
    const arrete = relie("google", { miroir: { ...relie("google").miroir!, actif: false, arretMotif: null } });
    assert.deepEqual(etatDeLAgenda(SANS_LIEN, { ...AUCUN, google: arrete }), { ton: "neutre", libelle: "À brancher" });
    assert.equal(etatDeLAgenda(lien("2026-10-06T10:00:00.000Z"), { ...AUCUN, google: arrete }).ton, "ok", "le lien, lui, est lu");
  });

  test("un compte relié sans miroir encore, ou une liaison fermée à l'espace, ne colore rien", () => {
    assert.equal(etatDeLAgenda(SANS_LIEN, { ...AUCUN, google: relie("google", { miroir: null }) }).ton, "neutre");
    // La liaison a été refermée à l'espace : ce qui en reste ne doit ni rassurer ni alerter.
    const referme = relie("microsoft", { ouvert: false, compte: { ...relie("microsoft").compte!, rompue: true } });
    assert.equal(etatDeLAgenda(SANS_LIEN, { ...AUCUN, microsoft: referme }).ton, "neutre");
  });
});

describe("les tuiles des canaux", () => {
  test("ce n'est pas au salarié de les régler : un cadenas, quel que soit leur état", () => {
    assert.deepEqual(etatDesCanaux([canal("slack")], "discussion", false), { ton: "verrou", libelle: "Dirigeant" });
    assert.deepEqual(etatDesCanaux([], "automatisation", false), { ton: "verrou", libelle: "Dirigeant" });
  });

  test("rien, un, plusieurs — et chaque famille ne compte que les siens", () => {
    assert.deepEqual(etatDesCanaux([], "discussion", true), { ton: "neutre", libelle: "À brancher" });
    assert.deepEqual(etatDesCanaux([canal("slack")], "discussion", true), { ton: "ok", libelle: "1 branché" });
    const tous = [canal("slack"), canal("teams"), canal("discord"), canal("webhook")];
    assert.deepEqual(etatDesCanaux(tous, "discussion", true), { ton: "ok", libelle: "3 branchés" });
    assert.deepEqual(etatDesCanaux(tous, "automatisation", true), { ton: "ok", libelle: "1 branché" });
    assert.deepEqual(etatDesCanaux([canal("webhook")], "discussion", true), { ton: "neutre", libelle: "À brancher" }, "une automatisation n'est pas un salon");
  });

  test("⚠️  un envoi refusé ou un canal coupé d'office passent devant ceux qui marchent", () => {
    const refuse = canal("slack", { echecsDeSuite: 2 });
    const coupeDOffice = canal("discord", { actif: false, coupeMotif: "Webhook supprimé." });
    assert.deepEqual(etatDesCanaux([canal("teams"), refuse], "discussion", true), { ton: "attention", libelle: "1 à vérifier" });
    assert.deepEqual(etatDesCanaux([canal("teams"), refuse, coupeDOffice], "discussion", true), { ton: "attention", libelle: "2 à vérifier" });
    // Les refus d'une famille ne colorent pas l'autre.
    assert.equal(etatDesCanaux([refuse, canal("webhook")], "automatisation", true).ton, "ok");
  });

  test("coupé par le Dirigeant lui-même : ni vert, ni alerte", () => {
    const coupe = canal("slack", { actif: false, coupeMotif: null, echecsDeSuite: 0 });
    assert.deepEqual(etatDesCanaux([coupe], "discussion", true), { ton: "neutre", libelle: "Coupé" });
    assert.deepEqual(etatDesCanaux([coupe, canal("teams", { actif: false })], "discussion", true), { ton: "neutre", libelle: "Coupés" });
    assert.deepEqual(etatDesCanaux([coupe, canal("teams")], "discussion", true), { ton: "ok", libelle: "1 branché" }, "on compte ceux qui sont en service");
    // Un canal coupé dont le dernier envoi avait été refusé n'est plus une alerte : plus rien ne lui part.
    assert.equal(etatDesCanaux([canal("slack", { actif: false, coupeMotif: null, echecsDeSuite: 4 })], "discussion", true).ton, "neutre");
  });
});

describe("la tuile « Vos contacts », et ce qu'on montre à l'arrivée", () => {
  test("un carnet qui attend se voit ; sinon rien ne presse", () => {
    assert.deepEqual(etatDesContactsBranches(contacts({ fournisseurs: ["google"] })), { ton: "neutre", libelle: "Disponible" });
    assert.deepEqual(etatDesContactsBranches(contacts({ enAttente: [carnet("google", 12)] })), { ton: "info", libelle: "12 à trier" });
    assert.deepEqual(etatDesContactsBranches(contacts({ enAttente: [carnet("google", 12), carnet("microsoft", 30)] })), { ton: "info", libelle: "42 à trier" });
  });

  test("⚠️  pas de tuile là où l'import est fermé — sauf si un carnet déjà lu attend encore", () => {
    const base = { agenda: SANS_LIEN, comptes: AUCUN, canaux: [], estDirigeant: true };
    const cles = (c?: EtatDesContacts) => branchements({ ...base, contacts: c }).map((t) => t.cle);
    assert.deepEqual(cles(undefined), ["agenda", "salons", "automatisations"]);
    assert.deepEqual(cles(contacts()), ["agenda", "salons", "automatisations"]);
    assert.deepEqual(cles(contacts({ fournisseurs: ["google"] })), ["agenda", "contacts", "salons", "automatisations"]);
    assert.deepEqual(cles(contacts({ enAttente: [carnet("google", 3)] })), ["agenda", "contacts", "salons", "automatisations"]);
  });

  test("chaque tuile porte l'état calculé pour elle — celui de la personne d'abord, celui de l'entreprise ensuite", () => {
    const tuiles = branchements({
      agenda: lien("2026-10-06T10:00:00.000Z"),
      comptes: AUCUN,
      canaux: [canal("slack", { echecsDeSuite: 1 }), canal("webhook")],
      contacts: contacts({ fournisseurs: ["google"], enAttente: [carnet("google", 5)] }),
      estDirigeant: true,
    });
    assert.deepEqual(tuiles, [
      { cle: "agenda", etat: { ton: "ok", libelle: "Branché" } },
      { cle: "contacts", etat: { ton: "info", libelle: "5 à trier" } },
      { cle: "salons", etat: { ton: "attention", libelle: "1 à vérifier" } },
      { cle: "automatisations", etat: { ton: "ok", libelle: "1 branché" } },
    ]);
  });

  test("un mot d'état tient dans une tuile de téléphone", () => {
    const mots = [
      etatDeLAgenda(SANS_LIEN, AUCUN),
      etatDeLAgenda(lien(null), AUCUN),
      etatDeLAgenda(lien("2026-10-06T10:00:00.000Z"), AUCUN),
      etatDeLAgenda(SANS_LIEN, { ...AUCUN, google: relie("google", { agendaAccorde: false }) }),
      etatDesCanaux([], "discussion", false),
      etatDesCanaux([], "discussion", true),
      etatDesCanaux(Array.from({ length: 12 }, () => canal("slack")), "discussion", true),
      etatDesCanaux(Array.from({ length: 12 }, () => canal("slack", { echecsDeSuite: 1 })), "discussion", true),
      etatDesCanaux([canal("slack", { actif: false }), canal("teams", { actif: false })], "discussion", true),
      etatDesContactsBranches(contacts()),
      etatDesContactsBranches(contacts({ enAttente: [carnet("google", 5000)] })),
    ];
    for (const m of mots) assert.ok(m.libelle.length <= 15, `« ${m.libelle} » serait coupé`);
  });

  test("à l'arrivée : la phrase du retour d'abord, puis ce qui expire, puis l'agenda", () => {
    const enAttente = contacts({ enAttente: [carnet("google", 3)] });
    assert.equal(panneauInitial({ retours: {} }), "agenda");
    assert.equal(panneauInitial({ retours: {}, contacts: contacts({ fournisseurs: ["google"] }) }), "agenda");
    assert.equal(panneauInitial({ retours: {}, contacts: enAttente }), "contacts");
    // Qui revient de chez Google revient pour son agenda : la phrase qui lui répond est sur ce panneau.
    assert.equal(panneauInitial({ retours: { google: "relie" }, contacts: enAttente }), "agenda");
    assert.equal(panneauInitial({ retours: { microsoft: "accord_requis" } }), "agenda");
    assert.equal(panneauInitial({ retours: { google: undefined, microsoft: "" }, contacts: enAttente }), "contacts", "un paramètre vide n'est pas un retour");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("ce que la refonte de l'écran n'a pas le droit d'avoir cassé", () => {
  const FICHIERS = [
    "src/components/ia/connecteurs.tsx",
    "src/components/ia/connecteurs-agenda.tsx",
    "src/components/ia/connecteurs-canaux.tsx",
    "src/components/ia/compte-agenda.tsx",
    "src/components/ia/contacts-import.tsx",
    "src/components/ia/connecteurs-rangement.tsx",
    "src/components/ia/connecteurs-kit.tsx",
  ];
  const ecran = lire("src/components/ia/connecteurs.tsx");

  test("⚠️  « Pas encore » reste sans bouton ni lien : un bouton qui mène à un refus est pire qu'une absence", () => {
    // Depuis le 23/10/2026 : « Bientôt », replié en bas d'écran.
    assert.match(ecran, /const bientot = pasEncorePour\(\[/);
    const debut = ecran.indexOf('<Repli titre="Bientôt"');
    assert.ok(debut > 0);
    const liste = ecran.slice(debut, ecran.indexOf("</Repli>", debut));
    assert.equal(/<Button|<a |<Link|href=|onClick=/.test(liste), false);
    // La raison est toujours là — à un clic, sous le nom.
    assert.match(liste, /\{p\.pourquoi\}/);
    assert.match(liste, /\{p\.enAttendant\}/);
  });

  test("les tuiles sont calculées, jamais écrites à la main — et il n'y en a que pour ce qui fonctionne", () => {
    // Depuis le 23/10/2026, une tuile par LOGICIEL (`lib/connecteurs/logiciels.ts`), calculée.
    assert.match(ecran, /const tuiles = tuilesLogiciels\(\{ agenda, comptes, canaux, contacts, rangement, rendezvous, dossiers, estDirigeant, whatsappOuvert \}\);/);
    assert.match(ecran, /<Pastille ton=\{etat\.ton\}>\{etat\.libelle\}<\/Pastille>/);
    // Aucun mot d'état en dur dans l'écran : « Branché » ne s'écrit que dans le calcul.
    assert.equal(/Branché|À vérifier|Relié/.test(ecran.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), false);
  });

  test("l'état vit dans l'écran : la tuile change au moment où son panneau change", () => {
    // ⚠️  `surComptes`, pas `setComptes` : délier un compte depuis l'agenda emporte la lecture de ses rendez-vous, et la tuile d'à côté doit le dire.
    assert.match(ecran, /<BlocAgenda etat=\{agenda\} surEtat=\{setAgenda\} comptes=\{comptes\} surComptes=\{surComptes\} retours=\{retoursDeLAgenda\} \/>/);
    assert.match(ecran, /setRendezVous\(\(avant\) => \(avant \? sansLesComptesDelies\(avant, apres\) : avant\)\);/);
    assert.match(ecran, /<BlocRendezVous etat=\{rendezvous\} surEtat=\{setRendezVous\} surComptes=\{setComptes\} retours=\{retoursDesRendezVous\} \/>/);
    assert.match(ecran, /<BlocRangement etat=\{rangement\} surEtat=\{setRangement\} retours=\{retoursDuRangement\} \/>/);
    // ⚠️  L'issue d'un parcours n'est dite que par le panneau pour lequel la personne est partie.
    assert.match(ecran, /const retoursDeLAgenda = pour \? \{\} : retours;/);
    assert.match(ecran, /const retoursDuRangement = pour === "documents" \? retours : \{\};/);
    assert.match(ecran, /const retoursDesRendezVous = pour === "rendezvous" \? retours : \{\};/);
    const agenda = lire("src/components/ia/connecteurs-agenda.tsx");
    assert.match(agenda, /surEtat\(corps\.agenda\);/);
    assert.match(agenda, /if \(corps\.comptes\) surComptes\(corps\.comptes\);/);
    // Le panneau ne garde pas une copie de l'état à côté.
    assert.equal(/useState\((initial|etat|comptes)/.test(agenda), false);
  });

  test("⚠️  un panneau qu'on quitte reste monté : on ne perd pas une adresse à moitié collée", () => {
    // Depuis le 23/10/2026, un seul panneau est monté : celui du logiciel touché. Ce qu'on y
    // tape vit dans l'écran (canaux, agenda…), pas dans un panneau caché.
    assert.match(ecran, /aria-expanded=\{actif\}/);
    assert.match(ecran, /aria-controls="panneau-logiciel"/);
    // Une tuile qui n'existe pas pour cette personne ne peut pas rester « ouverte ».
    assert.match(ecran, /const tuile = tuiles\.find\(\(t\) => t\.id === choisi\) \?\? null;/);
  });

  test("le salarié ne reçoit pas les canaux, même cachés — et on lui dit ce qui est à lui", () => {
    // Depuis le 23/10/2026 : pas de tuile de salon ni d'automatisation pour lui, ni le rangement.
    const logiciels = lire("src/lib/connecteurs/logiciels.ts");
    assert.match(logiciels, /if \(!o\.estDirigeant\) return tuiles;/);
    assert.match(logiciels, /if \(o\.estDirigeant && o\.rangement\?\.fournisseurs\.includes\(f\)\) fonctions\.push\("documents"\);/);
    assert.match(ecran, /Teams, Slack et les automatisations sont branchés par le Dirigeant/);
    // Et la page ne lui envoie même pas la liste.
    assert.match(lire("src/app/(shell)/ia/connecteurs/page.tsx"), /session\.isManager \? canauxDe\(session\.tenantId\) : Promise\.resolve\(\[\]\)/);
  });

  test("plus aucune boîte de dialogue du navigateur : ce qu'on confirme reste sous les yeux", () => {
    for (const fichier of FICHIERS) {
      const code = lire(fichier).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      assert.equal(/window\.(confirm|alert|prompt)\(/.test(code), false, fichier);
    }
    // Les cinq gestes qui ne se défont pas passent par la question posée en place.
    const agenda = lire("src/components/ia/connecteurs-agenda.tsx");
    const compte = lire("src/components/ia/compte-agenda.tsx");
    assert.equal((agenda.match(/<QuestionEnPlace/g) ?? []).length, 2, "renouveler, couper");
    assert.equal((compte.match(/<QuestionEnPlace/g) ?? []).length, 2, "arrêter, délier");
    assert.equal((lire("src/components/ia/connecteurs-canaux.tsx").match(/<QuestionEnPlace/g) ?? []).length, 1, "supprimer un canal");
    // ⚠️  La question n'est pas un décor : le bouton l'OUVRE, et l'appel ne part que de son « oui ».
    for (const [fichier, bouton] of [
      [agenda, 'onClick={() => setQuestion("renouveler")}'],
      [agenda, 'onClick={() => setQuestion("couper")}'],
      [compte, 'onClick={() => setQuestion("couper")}'],
      [compte, 'onClick={() => setQuestion("delier")}'],
    ] as const) {
      assert.ok(fichier.includes(bouton), bouton);
    }
    const appels = (source: string, appel: string) => source.split(appel).length - 1;
    assert.equal(appels(agenda, 'agir("renouveler"'), 1);
    assert.equal(appels(agenda, 'agir("couper"'), 1);
    assert.equal(appels(compte, 'agir("couper"'), 1);
    // Délier : une fois sous la question ; une fois pour retirer une liaison déjà rompue, qui ne sert plus à rien.
    assert.equal(appels(compte, 'agir("delier", "delier")'), 2);
    for (const [fichier, appel] of [
      [agenda, 'surOui={() => void agir("renouveler"'],
      [agenda, 'surOui={() => void agir("couper"'],
      [compte, 'surOui={() => void agir("couper"'],
      [compte, 'surOui={() => void agir("delier", "delier")}'],
    ] as const) {
      assert.ok(fichier.includes(appel), appel);
    }
  });

  test("⚠️  les règles des canaux tiennent toujours : l'essai d'abord, la preuve pour Teams, l'adresse figée", () => {
    const canaux = lire("src/components/ia/connecteurs-canaux.tsx");
    // Créer, c'est envoyer un essai ; et la confirmation renvoie la preuve reçue.
    assert.match(canaux, /body: JSON\.stringify\(\{ genre, libelle, adresse, evenements: \[\.\.\.choisis\], \.\.\.\(preuve \? \{ preuve \} : \{\}\) \}\),/);
    assert.match(canaux, /surOui=\{\(\) => void creer\(aConfirmer\.preuve\)\}/);
    // L'adresse ne bouge plus pendant qu'on confirme : la preuve vaut pour CETTE adresse.
    assert.match(canaux, /readOnly=\{aConfirmer !== null\}/);
    // Rallumer passe aussi par la preuve.
    assert.match(canaux, /json\(\{ actif: true, preuve: aConfirmer\.preuve \}\)/);
    // Supprimer n'appelle la route qu'après le « oui ».
    const question = canaux.slice(canaux.indexOf("<QuestionEnPlace"), canaux.indexOf("/>", canaux.indexOf("<QuestionEnPlace")));
    assert.match(question, /surOui=\{async \(\) => \{\s*const r = await appeler\("supprimer", base, \{ method: "DELETE" \}\);/);
    assert.equal((canaux.match(/base, \{ method: "DELETE" \}/g) ?? []).length, 1);
    // Le seul autre retrait de ce fichier ne touche pas un canal : il annule une invitation WhatsApp qui n'a pas servi.
    assert.deepEqual(
      [...canaux.matchAll(/fetch\(`([^`]+)`, \{ method: "DELETE" \}\)/g)].map((m) => m[1]),
      ["/api/connecteurs/whatsapp/invitations/${invitation.id}"],
    );
    assert.equal((canaux.match(/method: "DELETE"/g) ?? []).length, 2);
  });

  test("le mouvement respecte qui n'en veut pas, et rien ne tourne en boucle hors d'un travail en cours", () => {
    const css = lire("src/app/globals.css");
    for (const classe of ["animate-rebond", "animate-trace", "animate-onde", "barre-avance"]) assert.ok(css.includes(`.${classe} {`), classe);
    // La neutralisation globale les couvre toutes.
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation-duration: 0\.01ms !important;[\s\S]*animation-iteration-count: 1 !important;/);
    // Une seule boucle parmi elles : la barre d'avancement — qui n'existe que pendant l'ajout.
    const boucles = [...css.matchAll(/^\.([\w-]+) \{[^}]*infinite[^}]*\}/gm)].map((m) => m[1]);
    assert.ok(boucles.includes("barre-avance"));
    for (const uneFois of ["animate-rebond", "animate-trace", "animate-onde"]) assert.equal(boucles.includes(uneFois), false, `${uneFois} se joue une fois`);
    const relecture = lire("src/components/ia/contacts-import.tsx");
    assert.equal((relecture.match(/barre-avance/g) ?? []).length, 1);
    assert.ok(relecture.indexOf("{enCours ? (") < relecture.indexOf("barre-avance"), "elle n'est rendue que pendant l'ajout");
    // Le défilement vers le panneau n'est doux que si la personne l'accepte.
    assert.match(ecran, /behavior: mouvementReduit\(\) \? "auto" : "smooth"/);
  });
});
