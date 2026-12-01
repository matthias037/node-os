import { test, describe, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

import { lireAnnonce } from "@/lib/marches/annonce";
import { BoampIndisponible, annonceEntiere, annoncesDuProfil, annoncesNommees, oublierLesAnnonces } from "@/lib/marches/boamp";
import { chercherAuRegistre, nomDiffusible, profilDepuisSiren } from "@/lib/marches/deduction";
import type { ProfilMarches } from "@/lib/marches/profil";
import { AVIS_COUPE, ResumeImpossible, resumerAvis } from "@/lib/marches/resume";
import { LONGUEUR_MAX, MARQUE_DE_COUPE } from "@/lib/marches/texte-annonce";

/**
 * La lecture du BOAMP et du registre des entreprises, contre des DOUBLES.
 *
 * `fetch` est remplacé : chaque appel est compté, et les réponses sont écrites
 * ici dans la forme relevée sur les vrais services le 12/10/2026. Aucun réseau.
 *
 * Ce que ces essais tiennent : on n'appelle pas deux fois pour la même
 * question, on ne lit pas plus de trois pages, et une panne se dit au lieu de
 * passer pour « aucun marché ».
 */

const MENUISIER: ProfilMarches = { descripteurs: [222], departements: ["14"], types: [], siege: "14" };
const fetchDOrigine = globalThis.fetch;
let appels: URL[] = [];
/** Ce qui est parti dans le corps des demandes — pour lire ce que le fournisseur de modèles reçoit. */
let envoyes: unknown[] = [];
let repondre: (url: URL) => Response | Promise<Response> = () => json({ total_count: 0, results: [] });

const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "Content-Type": "application/json" } });
const ligne = (n: number, suite: Record<string, unknown> = {}) => ({
  idweb: `26-${n}`,
  objet: `Marché d'essai n° ${n}`,
  nomacheteur: "Commune d'Essai",
  dateparution: "2026-10-10",
  datelimitereponse: "2026-11-20T12:00:00+00:00",
  code_departement: ["14"],
  descripteur_code: ["222"],
  type_marche: ["TRAVAUX"],
  etat: "INITIAL",
  url_avis: `https://www.boamp.fr/pages/avis/?q=idweb:26-${n}`,
  ...suite,
});
const lignes = (de: number, combien: number) => Array.from({ length: combien }, (_, i) => ligne(de + i));

globalThis.fetch = (async (adresse: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(adresse));
  appels.push(url);
  if (typeof init?.body === "string") envoyes.push(JSON.parse(init.body));
  return repondre(url);
}) as typeof fetch;

beforeEach(() => {
  appels = [];
  envoyes = [];
  oublierLesAnnonces();
  repondre = () => json({ total_count: 0, results: [] });
});
after(() => {
  globalThis.fetch = fetchDOrigine;
});

describe("la lecture du BOAMP", () => {
  test("une question, un appel — au bon endroit, sans le corps des annonces", async () => {
    repondre = () => json({ total_count: 2, results: lignes(1, 2) });
    const lot = await annoncesDuProfil(MENUISIER);
    assert.equal(appels.length, 1);
    assert.equal(appels[0].hostname, "boamp-datadila.opendatasoft.com");
    assert.equal(appels[0].searchParams.get("where"), 'datelimitereponse > now() and descripteur_code in ("222") and code_departement in ("14")');
    assert.ok(!appels[0].searchParams.get("select")!.includes("donnees"));
    assert.deepEqual(lot.annonces.map((a) => a.id), ["26-1", "26-2"]);
    assert.equal(lot.total, 2);
    assert.equal(lot.tronque, false);
  });

  test("la même question n'est pas reposée : vingt minutes de mémoire", async () => {
    repondre = () => json({ total_count: 1, results: lignes(1, 1) });
    await annoncesDuProfil(MENUISIER);
    await annoncesDuProfil({ ...MENUISIER });
    // Cochés dans un autre ordre, les mêmes métiers posent la même question.
    await annoncesDuProfil({ descripteurs: [222], departements: ["14"], types: ["TRAVAUX", "SERVICES", "FOURNITURES"], siege: null });
    assert.equal(appels.length, 1);
    await annoncesDuProfil({ ...MENUISIER, departements: ["50"] });
    assert.equal(appels.length, 2);
  });

  test("deux écrans qui ouvrent en même temps ne font qu'un appel", async () => {
    let liberer: (r: Response) => void = () => {};
    repondre = () => new Promise<Response>((resolve) => (liberer = resolve));
    const [a, b] = [annoncesDuProfil(MENUISIER), annoncesDuProfil(MENUISIER)];
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(appels.length, 1);
    liberer(json({ total_count: 1, results: lignes(1, 1) }));
    assert.deepEqual((await a).annonces, (await b).annonces);
  });

  test("les pages se suivent tant qu'elles sont pleines — trois au plus", async () => {
    repondre = (url) => json({ total_count: 450, results: lignes(Number(url.searchParams.get("offset")) + 1, 100) });
    const lot = await annoncesDuProfil(MENUISIER);
    assert.deepEqual(appels.map((u) => u.searchParams.get("offset")), ["0", "100", "200"]);
    assert.equal(lot.annonces.length, 300);
    assert.equal(lot.total, 450);
    assert.equal(lot.tronque, true);
  });

  test("une page incomplète arrête la lecture", async () => {
    repondre = (url) => json({ total_count: 130, results: lignes(Number(url.searchParams.get("offset")) + 1, url.searchParams.get("offset") === "0" ? 100 : 30) });
    const lot = await annoncesDuProfil(MENUISIER);
    assert.equal(appels.length, 2);
    assert.equal(lot.annonces.length, 130);
    assert.equal(lot.tronque, false);
  });

  test("une annonce annulée, illisible ou rendue deux fois ne s'affiche pas deux fois — ni une", async () => {
    repondre = () => json({ total_count: 5, results: [ligne(1), ligne(2, { etat: "ANNULATION" }), { objet: "sans identifiant" }, ligne(1), ligne(3, { etat: "RECTIFICATIF" })] });
    const lot = await annoncesDuProfil(MENUISIER);
    assert.deepEqual(lot.annonces.map((a) => a.id), ["26-1", "26-3"]);
    assert.equal(lot.annonces[1].rectificatif, true);
  });

  test("une panne se dit, et n'est pas gardée en mémoire", async () => {
    repondre = () => json({ error: "boom" }, 500);
    await assert.rejects(() => annoncesDuProfil(MENUISIER), (e: Error) => e instanceof BoampIndisponible && !e.sature);
    repondre = () => json({}, 429);
    await assert.rejects(() => annoncesDuProfil(MENUISIER), (e: Error) => e instanceof BoampIndisponible && e.sature);
    // Une erreur qui porte quand même une liste dans son corps reste une erreur.
    repondre = () => json({ total_count: 1, results: lignes(1, 1) }, 502);
    await assert.rejects(() => annoncesDuProfil(MENUISIER), BoampIndisponible);
    repondre = () => new Response("<html>maintenance</html>", { status: 200 });
    await assert.rejects(() => annoncesDuProfil(MENUISIER), BoampIndisponible);
    repondre = () => {
      throw new TypeError("fetch failed");
    };
    await assert.rejects(() => annoncesDuProfil(MENUISIER), BoampIndisponible);
    // Le service revenu, la question est reposée : rien de la panne n'a été gardé.
    repondre = () => json({ total_count: 1, results: lignes(1, 1) });
    assert.equal((await annoncesDuProfil(MENUISIER)).annonces.length, 1);
    assert.equal(appels.length, 6);
  });

  test("les annonces nommées : seuls de vrais identifiants partent", async () => {
    repondre = () => json({ total_count: 1, results: [ligne(7)] });
    assert.deepEqual((await annoncesNommees(["26-7", 'x") or 1=1', "26-7"])).map((a) => a.id), ["26-7"]);
    assert.equal(appels[0].searchParams.get("where"), 'idweb in ("26-7")');
    appels = [];
    assert.deepEqual(await annoncesNommees([]), []);
    assert.deepEqual(await annoncesNommees(["pas-un-avis"]), []);
    assert.equal(appels.length, 0);
  });

  test("une annonce entière : son corps est lu, et rien n'en est gardé", async () => {
    repondre = () => json({ total_count: 1, results: [ligne(9, { donnees: JSON.stringify({ FNSimple: { objet: "Travaux" } }) })] });
    const a = await annonceEntiere("26-9");
    assert.deepEqual(a?.corps, { FNSimple: { objet: "Travaux" } });
    assert.ok(appels[0].searchParams.get("select")!.endsWith(",donnees"));
    await annonceEntiere("26-9");
    assert.equal(appels.length, 2, "le corps d'un avis n'est jamais gardé en mémoire");
    assert.equal(await annonceEntiere("pas-un-avis"), null);
    assert.equal(appels.length, 2);
  });

  test("un corps illisible ne fait pas échouer : l'annonce revient sans lui", async () => {
    repondre = () => json({ total_count: 1, results: [ligne(9, { donnees: "{pas du json" })] });
    const a = await annonceEntiere("26-9");
    assert.equal(a?.annonce.id, "26-9");
    assert.equal(a?.corps, null);
    repondre = () => json({ total_count: 0, results: [] });
    assert.equal(await annonceEntiere("26-10"), null);
  });
});

describe("le registre des entreprises", () => {
  // Un SIREN de forme valide (clé de Luhn). Aucun appel ne part : le double répond à la place du registre.
  const SIREN = "732829320";
  const fiche = (suite: Record<string, unknown> = {}) => ({ siren: SIREN, nom_complet: "MENUISERIE D'ESSAI", activite_principale: "43.32A", siege: { departement: "14", code_postal: "14400" }, ...suite });

  test("un SIREN : le code d'activité et le département du siège", async () => {
    repondre = () => json({ total_results: 1, results: [fiche()] });
    assert.deepEqual(await chercherAuRegistre("732 829 320"), { naf: "43.32A", departement: "14", nom: "MENUISERIE D'ESSAI" });
    assert.equal(appels[0].hostname, "recherche-entreprises.api.gouv.fr");
    assert.equal(appels[0].searchParams.get("q"), SIREN);
  });

  test("le registre cherche aussi par nom : seule la fiche du SIREN demandé compte", async () => {
    repondre = () => json({ total_results: 1, results: [fiche({ siren: "999999999" })] });
    assert.equal(await chercherAuRegistre(SIREN), null);
  });

  test("ce qui n'est pas un SIREN ne part pas", async () => {
    for (const faux of ["", "12345", "abcdefghi", "123456789"]) assert.equal(await chercherAuRegistre(faux), null);
    assert.equal(appels.length, 0);
  });

  test("un registre muet n'empêche rien : pas de fiche, pas d'erreur", async () => {
    repondre = () => json({}, 503);
    assert.equal(await chercherAuRegistre(SIREN), null);
    repondre = () => {
      throw new TypeError("fetch failed");
    };
    assert.equal(await chercherAuRegistre(SIREN), null);
  });

  test("une entreprise qui s'oppose à la diffusion de son nom n'a pas de nom ici", async () => {
    // Ce que le registre rend pour un entrepreneur individuel qui a fait ce choix.
    repondre = () => json({ total_results: 1, results: [fiche({ nom_complet: "[NON-DIFFUSIBLE]" })] });
    assert.deepEqual(await chercherAuRegistre(SIREN), { naf: "43.32A", departement: "14", nom: "" });
    assert.equal(nomDiffusible("[NON-DIFFUSIBLE]"), "");
    assert.equal(nomDiffusible("  Non diffusible "), "");
    assert.equal(nomDiffusible(" MENUISERIE D'ESSAI "), "MENUISERIE D'ESSAI");
    // … et son code d'activité sert quand même.
    assert.deepEqual((await profilDepuisSiren(SIREN, "Atelier Dupont"))?.deduit.profil.descripteurs, [222, 363, 414]);
  });

  test("le tri proposé d'après un SIREN : ses métiers, sa région", async () => {
    repondre = () => json({ total_results: 1, results: [fiche({ siege: { departement: "01" } })] });
    const trouve = await profilDepuisSiren(SIREN, "Atelier Dupont");
    assert.deepEqual(trouve?.deduit.profil.descripteurs, [222, 363, 414]);
    assert.equal(trouve?.deduit.profil.siege, "1");
    assert.ok(trouve?.deduit.profil.departements.includes("69"));
    assert.equal(trouve?.deduit.metiersDApres, "naf");
  });
});

describe("le résumé d'un avis, contre un faux fournisseur de modèles", () => {
  const cleDOrigine = process.env.MISTRAL_API_KEY;
  const completion = (contenu: unknown) => json({ choices: [{ message: { content: typeof contenu === "string" ? contenu : JSON.stringify(contenu) } }], usage: { prompt_tokens: 1800, completion_tokens: 300 } });
  const RENDU = { enBref: "Remplacement de menuiseries pour une mairie.", lots: ["Lot 1 : bois"], criteres: ["Prix : 60 %"], aRemettre: ["DC1"], dates: ["13 novembre 2026 à 12:00 : remise des offres"], montant: "", duree: "9 mois", aSurveiller: ["Visite obligatoire"] };
  // La forme d'un avis adapté réel ; la personne et ses coordonnées sont inventées.
  const CORPS = {
    MAPA: {
      organisme: { acheteurPublic: "Commune d'Essai", coord: { mel: "mairie@agent.example", poste: "Cheffe de bureau" }, correspondantPRM: { nom: "Exemple", pren: "Camille" } },
      initial: {
        description: { objet: "Remplacement de menuiseries extérieures en bois par des menuiseries à double vitrage" },
        criteres: { criterePondere: [{ criterePCT: "60", critere: "Prix" }, { criterePCT: "40", critere: "Valeur technique" }] },
        justifications: { DC1: "" },
        renseignements: { rensgComplt: "Questions à poser par courriel à marches@agent.example avant le 2 novembre." },
      },
    },
  };
  const annonce = lireAnnonce(ligne(7, { famille: "MAPA", datelimitereponse: "2026-11-13T12:00:00+00:00" }))!;
  const demander = (corps: unknown) => resumerAvis({ annonce, corps, tenantId: "banc", userId: "banc" });
  const versLeModele = () => appels.filter((u) => u.hostname === "api.mistral.ai").length;
  const messages = () => (envoyes[0] as { messages: { role: string; content: string }[] }).messages;

  beforeEach(() => {
    process.env.MISTRAL_API_KEY = "cle-de-test";
  });
  after(() => {
    if (cleDOrigine === undefined) delete process.env.MISTRAL_API_KEY;
    else process.env.MISTRAL_API_KEY = cleDOrigine;
  });

  test("ce qui part : la consigne, l'heure de Paris, le texte préparé — sans l'agent public, les adresses masquées", async () => {
    repondre = () => completion(RENDU);
    assert.deepEqual(await demander(CORPS), RENDU);
    assert.equal(versLeModele(), 1, "un avis, un appel");
    const [consigne, avis] = messages();
    assert.equal(consigne.role, "system");
    assert.ok(consigne.content.includes("Comment lire l'avis") && consigne.content.includes("Tu n'utilises QUE ce qui est écrit dans l'avis"));
    // Relevé sur le vrai modèle : sans ces deux phrases il rend des objets, et juge le délai « court » de son propre chef.
    assert.ok(consigne.content.includes("jamais un objet") && consigne.content.includes("Tu ne dis pas si le délai de réponse est court ou long"));
    assert.ok(avis.content.includes("Date limite de réponse : 13 novembre 2026 à 12:00 (heure écrite dans l'avis)"), avis.content);
    assert.ok(avis.content.includes("Critère d'attribution : Prix — pondération : 60 %") && avis.content.includes("À produire avec la candidature : Formulaire DC1"));
    for (const interdit of ["Camille", "Exemple", "Cheffe", "agent.example"]) assert.ok(!avis.content.includes(interdit), `« ${interdit} » ne doit pas partir`);
    // L'adresse écrite dans une phrase libre n'est pas retirée par l'étiquette : c'est le bouclier qui la masque.
    assert.match(avis.content, /courriel à __PII_EMAIL_\d+__ avant le 2 novembre/);
    // Le rappel vient APRÈS le texte de l'avis : c'est la fin du message que le modèle retient le mieux.
    assert.ok(avis.content.indexOf("--- Rappel ---") > avis.content.indexOf("--- Texte de l'avis ---") && avis.content.trimEnd().endsWith("seulement ce qu'il demande, impose ou interdit."));
    // Le rappel ne souffle aucun des mots qu'on ne veut pas lire : cités en exemple, le vrai modèle les reprenait.
    assert.ok(!/visite|groupement|justificatif/i.test(avis.content.slice(avis.content.indexOf("--- Rappel ---"))));
    assert.ok(consigne.content.includes("entre parenthèses"));
    const demande = envoyes[0] as { response_format?: unknown; temperature?: number };
    assert.deepEqual(demande.response_format, { type: "json_object" });
    assert.equal(demande.temperature, 0);
  });

  test("⚠️  l'heure limite annoncée au modèle est celle que le corps de l'avis écrit, pas celle de la liste", async () => {
    repondre = () => completion(RENDU);
    // Un avis européen : la liste n'en sait que le jour. Le corps écrit « 12:00:00+02:00 » en novembre — midi.
    const europeen = lireAnnonce(ligne(8, { famille: "JOUE", datelimitereponse: "2026-11-19T10:00:00+00:00" }))!;
    const corps = { EFORMS: { ContractNotice: { "cac:ProcurementProject": { "cbc:Description": "Location de sonorisation, de scénographie et d'éclairage pour les manifestations de la ville, sur quatre ans." }, "cac:TenderingProcess": { "cac:TenderSubmissionDeadlinePeriod": { "cbc:EndDate": "2026-11-19+01:00", "cbc:EndTime": "12:00:00+02:00" } } } } };
    await resumerAvis({ annonce: europeen, corps, tenantId: "banc", userId: "banc" });
    const envoye = messages()[1].content;
    assert.ok(envoye.includes("Date limite de réponse : 19 novembre 2026 à 12:00 (heure écrite dans l'avis)"), envoye);
    // … et dans le texte, l'heure part sans son décalage : rien n'invite le modèle à convertir.
    assert.ok(envoye.includes("TenderSubmissionDeadlinePeriod › EndTime : 12:00\n") && !envoye.includes("+02:00") && !envoye.includes("10:00"), envoye);
  });

  test("⚠️  un avis trop long pour être lu en entier : le résumé le dit, en premier, quoi qu'ait écrit le modèle", async () => {
    repondre = () => completion(RENDU);
    const long = { EFORMS: { ContractNotice: { lignes: Array.from({ length: 4000 }, (_, i) => ({ texte: `Phrase numéro ${i} de l'avis, assez longue pour compter.` })) } } };
    const r = await demander(long);
    assert.deepEqual(r.aSurveiller, [AVIS_COUPE, "Visite obligatoire"]);
    const envoye = messages()[1].content;
    assert.ok(envoye.includes(`${MARQUE_DE_COUPE}\n\n--- Rappel ---`) && envoye.length < LONGUEUR_MAX + 1_200, String(envoye.length));
    // Un avis ordinaire ne porte pas cette mise en garde.
    assert.deepEqual((await demander(CORPS)).aSurveiller, ["Visite obligatoire"]);
  });

  test("⚠️  un critère ou un montant que l'avis n'écrit pas ne sortent pas, même si le modèle les rend", async () => {
    repondre = () => completion({ ...RENDU, criteres: ["Prix : 60 %", "Délai : 12345 jours"], lots: ["Lot 1 : bois — 987 654 €"], montant: "55 000 €" });
    const r = await demander(CORPS);
    // L'avis parle de critères : celui qu'il écrit reste ; le nombre inventé emporte sa ligne, le lot et le montant aussi.
    assert.deepEqual([r.criteres, r.lots, r.montant], [["Prix : 60 %"], [], ""]);
    // Le même rendu, pour un avis qui n'écrit aucun critère : la rubrique est vide.
    const sansCritere = { MAPA: { initial: { description: { objet: "Remplacement de menuiseries extérieures en bois par des menuiseries à double vitrage, pour un montant de 55 000 euros" } } } };
    const s = await demander(sansCritere);
    assert.deepEqual([s.criteres, s.montant], [[], "55 000 €"]);
  });

  test("un avis sans texte ne coûte pas un appel", async () => {
    for (const vide of [null, {}, { MAPA: { organisme: { acheteurPublic: "Mairie" } } }]) {
      await assert.rejects(() => demander(vide), (e: Error) => e instanceof ResumeImpossible && !e.transitoire && /pas de texte/.test(e.message));
    }
    assert.equal(versLeModele(), 0);
  });

  test("une réponse illisible, ou sans phrase d'ensemble : on le dit, et un nouvel essai peut réussir", async () => {
    for (const rendu of ["Désolé, je ne peux pas.", { lots: ["Lot 1"] }, "{ pas du json"]) {
      repondre = () => completion(rendu);
      await assert.rejects(() => demander(CORPS), (e: Error) => e instanceof ResumeImpossible && e.transitoire);
    }
  });

  test("le fournisseur en panne : une erreur qu'on peut réessayer, jamais un résumé vide", async () => {
    repondre = () => new Response("panne", { status: 503 });
    await assert.rejects(() => demander(CORPS), (e: Error) => e instanceof ResumeImpossible && e.transitoire && /n'a pas répondu/.test(e.message));
  });
});
