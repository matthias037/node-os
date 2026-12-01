import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  activitesDeNote,
  ditLeMot,
  indicesDeNote,
  motsCherches,
  plat,
  poidsDeLigne,
  MOTS_MAX,
} from "@/lib/atelier/activite";
import { chercherParActivite, CIBLES_ACTIVITE, type Lire } from "@/lib/atelier/outils/activite";
import { champRefuse, refusDeChamps, structureDepuis } from "@/lib/atelier/outils/champs";
import { filtreParActivite } from "@/lib/atelier/outils/documents";
import { OutilRefuseError, outilParNom, outilsPour, type ContexteOutil } from "@/lib/atelier/registre";
import { consigneSysteme } from "@/lib/atelier/consigne";
import { ressourceDe } from "@/lib/atelier/comme-l-ecran";
import { FrappeWriteError } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import "@/lib/atelier/outils";
import { comme, siteEnMemoire, type Ligne, type SiteEnMemoire } from "./donnees/site-en-memoire";

/**
 * « Liste-moi toutes les entreprises qui font de l'usinage. »
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le 12/10/2026, cette demande a coûté quatre crédits à l'assistant du CRM —
 * un champ deviné et refusé, la structure relue, un filtre sur le secteur des
 * entreprises du carnet — pour une réponse fausse : « aucune ». Sept pistes en
 * faisaient, et leur métier était écrit dans leur note.
 *
 * Deux choses sont éprouvées ici : la recherche par activité, qui lit en un
 * appel le secteur, le nom et les notes ; et le refus d'un champ deviné, qui
 * rend désormais les vrais noms au lieu de coûter deux tours.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Une petite entreprise, sur un site en mémoire (`donnees/site-en-memoire.ts`)
// ═══════════════════════════════════════════════════════════════════════════

const site = siteEnMemoire;
type Double = SiteEnMemoire;

const NOTE = (name: string, piste: string, content: string, title = "Fiche entreprise — liste Bayeux 100 km"): Ligne => ({
  name,
  title,
  content,
  reference_doctype: "CRM Lead",
  reference_docname: piste,
});

/** Une petite entreprise : huit pistes, leurs notes, un carnet, un client, un fournisseur. */
function entreprise(): Record<string, Ligne[]> {
  return {
    "CRM Lead": [
      { name: "CRM-LEAD-2026-00101", lead_name: "Atelier Dulac", organization: "Atelier Dulac", status: "New" },
      { name: "CRM-LEAD-2026-00102", lead_name: "Bessin Rectification", organization: "Bessin Rectification", status: "Contacted" },
      { name: "CRM-LEAD-2026-00103", lead_name: "Marc Hubert", organization: "ABC Normandusinage", status: "New" },
      { name: "CRM-LEAD-2026-00104", lead_name: "Toitures Renard", organization: "Toitures Renard", status: "New" },
      { name: "CRM-LEAD-2026-00105", lead_name: "Boissons du Bessin", organization: "Boissons du Bessin", status: "New" },
      { name: "CRM-LEAD-2026-00106", lead_name: "Menuiserie Aubert", organization: "Menuiserie Aubert", status: "Converted" },
      { name: "CRM-LEAD-2026-00107", lead_name: "Garage Morel", organization: "Garage Morel", status: "New" },
      { name: "CRM-LEAD-2026-00108", lead_name: "Julie Fabre", organization: "", status: "New", industry: "Plomberie" },
      { name: "CRM-LEAD-2026-00109", lead_name: "La Framboisine", organization: "La Framboisine", status: "New" },
    ],
    // La même entreprise, écrite en capitales sur son affaire.
    "CRM Deal": [{ name: "CRM-DEAL-2026-00011", organization: "MENUISERIE AUBERT", status: "Negotiation" }],
    "CRM Organization": [
      { name: "Menuiserie Aubert", organization_name: "Menuiserie Aubert", industry: "Menuiserie" },
      { name: "Fonderie Leroy", organization_name: "Fonderie Leroy", industry: "Fonderie" },
    ],
    Customer: [{ name: "Chaudronnerie Blin", customer_name: "Chaudronnerie Blin", customer_group: "Métallurgie" }],
    Supplier: [{ name: "Acier Havard", supplier_name: "Acier Havard", supplier_group: "Quincaillerie" }],
    "FCRM Note": [
      NOTE("NOTE-1", "CRM-LEAD-2026-00101", "Métier : Usinage, mécanique — 6 à 9 salariés\nDirigeant : Luc DULAC (Gérant)\nAdresse : 4 RUE DES FORGES 14400 BAYEUX\nSIREN : 123 456 789"),
      NOTE("NOTE-2", "CRM-LEAD-2026-00102", "Métier : Usinage, mécanique — 10 à 19 salariés\nDirigeant : Anne MARTIN (Présidente de SAS)\nAdresse : ZI NORD 14400 BAYEUX"),
      NOTE("NOTE-3", "CRM-LEAD-2026-00104", "Métier : Couverture — 3 à 5 salariés\nDirigeant : Paul CHARPENTIER (Gérant)\nAdresse : 2 CHEMIN DU MOULIN 14400 BAYEUX"),
      // Une note d'import, en HTML — et son TITRE porte le nom du fichier.
      NOTE(
        "NOTE-4",
        "CRM-LEAD-2026-00106",
        "<p><strong>Adresse :</strong> Route de Caen, Bayeux 14400</p><p><strong>Secteur :</strong> Menuiserie bois et PVC</p>",
        "Fiche importée — prospects-usinage.xlsx",
      ),
      NOTE("NOTE-5", "CRM-LEAD-2026-00107", "Veut proposer une offre d'entretien à ses clients.\nAdresse : 12 rue du Bois 14400 BAYEUX", "Appel du 3"),
      NOTE("NOTE-6", "CRM-LEAD-2026-00105", "Grossiste en boissons.\nAdresse : 5 allée du Bois 14400 BAYEUX", "Appel du 5"),
    ],
  };
}

interface Rendu {
  recherche: string[];
  nombre: number;
  entreprises: { entreprise: string; fiches: Record<string, unknown>[]; lu_dans: string[] }[];
  tronque?: string;
  incomplet?: string;
  ecartees?: string;
  mots_non_cherches?: string[];
  portee?: string;
  sans_acces?: string[];
  non_cherches?: string[];
  activites_enregistrees?: { activite: string; fiches: number }[];
  conseil?: string;
}

async function chercher(mots: unknown, d: Double, options?: { notes?: boolean }) {
  const r = await chercherParActivite(mots, CIBLES_ACTIVITE, d.lire, options);
  return { donnee: r.donnee as Rendu, resume: r.resume };
}

const nomsDe = (r: Rendu) => r.entreprises.map((e) => e.entreprise);

describe("le site en mémoire lit comme le vrai", () => {
  test("ni casse ni accents — et un motif reste ORDONNÉ, comme sur le site", () => {
    assert.ok(comme("Mécanique générale", "%mecanique%"));
    assert.ok(comme("MECANIQUE DE PRECISION", "%mécanique%précision%"));
    assert.equal(comme("Précision Mécanique", "%mécanique%précision%"), false);
    assert.equal(comme("Menuiserie", "%usinage%"), false);
    // Un caractère de motif d'expression n'est pas un joker.
    assert.equal(comme("Usinage", "%u.inage%"), false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Les mots
// ═══════════════════════════════════════════════════════════════════════════

describe("les mots d'un métier", () => {
  test("au singulier, sans mots vides, et le motif garde ses accents", () => {
    const { mots, ecartes } = motsCherches(["Menuisiers", "mécanique de précision", "  l'usinage "]);
    assert.deepEqual(mots.map((m) => m.jetons), [["menuisier"], ["mecanique", "precision"], ["usinage"]]);
    assert.deepEqual(mots.map((m) => m.motifs), [["%menuisier%"], ["%mécanique%précision%", "%précision%mécanique%"], ["%usinage%"]]);
    assert.deepEqual(ecartes, []);
  });

  test("⚠️  une expression se cherche dans TOUS les ordres de ses mots : un motif du site est ordonné", () => {
    const motifs = (t: string) => motsCherches([t]).mots[0].motifs;
    assert.deepEqual(motifs("gros œuvre maçonnerie").length, 6);
    assert.ok(motifs("gros œuvre maçonnerie").includes("%maçonnerie%œuvre%gros%"));
    // Deux fois le même mot : pas deux fois le même motif.
    assert.deepEqual(motifs("bois bois"), ["%bois%bois%"]);
    // Au-delà de trois mots, l'ordre donné seul.
    assert.deepEqual(motifs("pose de menuiseries bois et aluminium"), ["%pose%menuiserie%bois%aluminium%"]);
  });

  test("une chaîne à virgules est une liste ; un même mot dit deux fois n'est cherché qu'une fois", () => {
    const { mots } = motsCherches("couvreur, Couvreurs ; toiture");
    assert.deepEqual(mots.map((m) => m.jetons.join(" ")), ["couvreur", "toiture"]);
  });

  test("⚠️  un mot vague, seul, n'est PAS cherché — et c'est dit ; dans une expression, il reste", () => {
    const { mots, ecartes } = motsCherches(["entreprise", "Sociétés", "TP", "travaux", "travaux publics", "de la"]);
    // « travaux » perd son x comme un pluriel : « travau » se lit dans « travaux ».
    assert.deepEqual(mots.map((m) => m.jetons), [["travau", "public"]]);
    assert.ok(ditLeMot("Entreprise de Travaux Publics", mots[0]));
    assert.deepEqual(ecartes, ["entreprise", "Sociétés", "TP", "travaux", "de la"]);
  });

  test("un mot court garde sa fin : « bois » n'est pas « boi »", () => {
    assert.deepEqual(motsCherches(["bois", "gros œuvre"]).mots.map((m) => m.jetons), [["bois"], ["gros", "oeuvre"]]);
  });

  test("huit façons de le dire au plus : la neuvième est rendue comme non cherchée", () => {
    const neuf = ["usinage", "tournage", "fraisage", "décolletage", "rectification", "alésage", "mécanique", "outillage", "chaudronnerie"];
    const { mots, ecartes } = motsCherches(neuf);
    assert.equal(mots.length, MOTS_MAX);
    assert.deepEqual(ecartes, ["chaudronnerie"]);
  });

  test("rien d'exploitable : aucune liste, des nombres, du vide", () => {
    assert.deepEqual(motsCherches(undefined).mots, []);
    assert.deepEqual(motsCherches([null, "", "  "]).mots, []);
    assert.deepEqual(motsCherches({ mot: "usinage" }).mots, []);
  });
});

describe("un texte dit-il ce mot ?", () => {
  const mot = (t: string) => motsCherches([t]).mots[0];

  test("ni casse, ni accents", () => {
    assert.ok(ditLeMot("MECANIQUE INDUSTRIELLE", mot("mécanique")));
    assert.ok(ditLeMot("Électricité générale", mot("electricite")));
  });

  test("un mot LONG se lit n'importe où : les noms d'entreprise collent les mots", () => {
    assert.ok(ditLeMot("NORMANDUSINAGE", mot("usinage")));
    assert.ok(ditLeMot("Menuiseries Aubert", mot("menuiserie")));
  });

  test("⚠️  cinq lettres : au DÉBUT d'un mot — « porte » n'est pas dans « transporteur »", () => {
    assert.ok(ditLeMot("Portes et fenêtres en métal", mot("porte")));
    assert.ok(ditLeMot("Fabrication de porte-fenêtres", mot("porte")));
    assert.ok(ditLeMot("Maçonnerie générale", mot("maçon")), "le début d'un mot plus long");
    assert.equal(ditLeMot("Transporteur routier", mot("porte")), false);
  });

  test("⚠️  quatre lettres et moins : le mot ENTIER — « bois » n'est pas « boisson », « pose » n'est pas « proposer »", () => {
    assert.ok(ditLeMot("Menuiserie bois et PVC", mot("bois")));
    assert.ok(ditLeMot("Pose de toits en zinc", mot("toit")), "le pluriel est admis");
    assert.equal(ditLeMot("Boissons du Bessin", mot("bois")), false);
    assert.equal(ditLeMot("Veut proposer une offre", mot("pose")), false);
    assert.equal(ditLeMot("Fermetures industrielles", mot("fer")), false);
  });

  test("une expression : tous ses mots, dans le même texte", () => {
    assert.ok(ditLeMot("Mécanique générale de précision", mot("mécanique de précision")));
    assert.equal(ditLeMot("Mécanique industrielle", mot("mécanique de précision")), false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Ce que dit une ligne de note
// ═══════════════════════════════════════════════════════════════════════════

describe("de quoi parle une ligne de note", () => {
  test("un libellé de métier : elle DIT l'activité", () => {
    for (const ligne of [
      "Secteur : Fabrication industrielle",
      "Métier : Usinage, mécanique — 6 à 9 salariés",
      "Activité (NAF) : Mécanique industrielle",
      "Code NAF : 25.62B",
      "Corps de métier : couverture",
    ]) {
      assert.equal(poidsDeLigne(ligne), "activite", ligne);
    }
  });

  test("⚠️  une ligne SANS libellé qui cite un code d'activité dit le métier : la forme réelle de la liste importée", () => {
    // Relevé sur le vrai CRM le 12/10/2026 : 439 notes commencent ainsi.
    assert.equal(poidsDeLigne("Menuiserie bois et PVC (NAF 43.32A) · 6 à 9 salariés (INSEE 2023) · RGE"), "activite");
    assert.equal(poidsDeLigne("Usinage, mécanique (NAF 25.62B) · 10 à 19 salariés (INSEE 2023)"), "activite");
    assert.equal(poidsDeLigne("Mécanique industrielle — APE 2562B"), "activite");
    // « ape » dans un mot, ou un code qui n'en est pas un, ne suffit pas.
    assert.equal(poidsDeLigne("Prochaine étape 2026a : relancer"), "texte");
    assert.equal(poidsDeLigne("12 km de Bayeux · créée en 2005 · CA non publié"), "texte");
  });

  test("⚠️  une adresse, un dirigeant, un lien : PAS l'activité, libellés ou non", () => {
    for (const ligne of [
      "Adresse : 12 rue du Bois 14400 BAYEUX",
      "Dirigeant : Paul CHARPENTIER (Gérant)",
      "Dirigeant(s) : Pierre MAÇON",
      "Fiche officielle : https://annuaire-entreprises.data.gouv.fr/entreprise/123456789",
      "Site web : www.menuiserie-aubert.fr",
      // Le lien de recherche porte le NOM de l'entreprise : ce n'est pas une activité de plus.
      "Trouver le téléphone : https://www.google.com/maps/search/?api=1&query=ATELIER+MECANIQUE+D%27USINAGE+BAYEUX",
      // Sans libellé : la forme suffit.
      "ZI RUE DE LA RESISTANCE 14400 BAYEUX",
      "Paul CHARPENTIER (Président de SAS)",
      "https://www.google.com/maps/search/?api=1&query=Menuiserie+Aubert",
    ]) {
      assert.equal(poidsDeLigne(ligne), "hors", ligne);
    }
  });

  test("une phrase libre reste à lire : ni l'un ni l'autre", () => {
    assert.equal(poidsDeLigne("A demandé un devis pour 40 m² de bardage."), "texte");
    assert.equal(poidsDeLigne("Rappel : il sous-traite son usinage à Caen"), "texte");
    assert.equal(poidsDeLigne("Raison sociale : MENUISERIE AUBERT"), "texte");
    // Un libellé qui COMMENCE comme un autre n'est pas cet autre : « Sitelle » n'est pas « Site ».
    assert.equal(poidsDeLigne("Sitelle Menuiserie : pose de fenêtres"), "texte");
    // Un nombre à cinq chiffres n'est pas une adresse sans nom de voie — ni un nom de voie sans code postal.
    assert.equal(poidsDeLigne("Usinage de 12000 pièces par mois"), "texte");
    assert.equal(poidsDeLigne("Portails et clôtures côté rue"), "texte");
  });

  test("les lignes d'une note qui disent le mot, texte brut ou HTML — et celles-là seulement", () => {
    const mots = motsCherches(["menuiserie", "bois"]).mots;
    assert.deepEqual(
      indicesDeNote("<p><strong>Adresse :</strong> 3 allée du Bois, Bayeux 14400</p><p><strong>Secteur :</strong> Menuiserie bois &amp; PVC</p><p>Rappeler lundi.</p>", mots),
      [
        { poids: "hors", texte: "note : Adresse : 3 allée du Bois, Bayeux 14400" },
        { poids: "activite", texte: "note : Secteur : Menuiserie bois & PVC" },
      ],
    );
    assert.deepEqual(indicesDeNote("Rappeler lundi.\nRien d'autre.", mots), []);
  });

  test("une ligne trop longue est coupée : le modèle lit une phrase, pas la note", () => {
    const [indice] = indicesDeNote(`Métier : usinage ${"de pièces ".repeat(40)}`, motsCherches(["usinage"]).mots);
    assert.ok(indice.texte.length <= 170 && indice.texte.endsWith("…"));
  });

  test("les activités qu'une note DÉCLARE : la valeur, sans l'effectif ni un code seul", () => {
    assert.deepEqual(
      activitesDeNote("Métier : Usinage, mécanique — 6 à 9 salariés — RGE\nCode NAF : 25.62B\nDirigeant : Luc DULAC\nSecteur : BTP ; second œuvre"),
      ["Usinage, mécanique", "BTP"],
    );
    assert.deepEqual(activitesDeNote("<p><strong>Secteur :</strong> Fabrication industrielle</p>"), ["Fabrication industrielle"]);
    // La liste importée : pas de libellé, le code entre parenthèses — qui n'est pas le métier.
    assert.deepEqual(
      activitesDeNote("Maçonnerie, gros œuvre (NAF 43.99C) · 6 à 9 salariés (INSEE 2023)\nDirigeant : Luc DULAC (Gérant)\n12 km de Bayeux · créée en 2005"),
      ["Maçonnerie, gros œuvre"],
    );
    assert.deepEqual(activitesDeNote("Activité : Usinage (NAF 25.62B) — atelier de 12 personnes"), ["Usinage"]);
    assert.deepEqual(activitesDeNote("A parlé de son secteur : rien de précis"), []);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// La recherche
// ═══════════════════════════════════════════════════════════════════════════

describe("⚠️  « les entreprises qui font de l'usinage » : la demande du 12/10/2026", () => {
  test("les pistes sont trouvées par leur NOTE et par leur nom — une ligne par entreprise", async () => {
    const d = site(entreprise());
    const { donnee, resume } = await chercher(["usinage", "mécanique de précision", "tournage"], d);

    assert.equal(donnee.nombre, 3);
    // Celles dont une ligne DIT l'activité d'abord, puis celle que seul son nom désigne —
    // bien qu'elle soit la première dans l'alphabet.
    assert.deepEqual(nomsDe(donnee), ["Atelier Dulac", "Bessin Rectification", "ABC Normandusinage"]);
    assert.deepEqual(donnee.entreprises[0], {
      entreprise: "Atelier Dulac",
      fiches: [{ type_document: "CRM Lead", fiche: "piste", name: "CRM-LEAD-2026-00101", etat: "New" }],
      lu_dans: ["note : Métier : Usinage, mécanique — 6 à 9 salariés"],
    });
    // La personne de la piste n'est pas l'entreprise : elle est dite à part.
    assert.deepEqual(donnee.entreprises[2], {
      entreprise: "ABC Normandusinage",
      fiches: [{ type_document: "CRM Lead", fiche: "piste", name: "CRM-LEAD-2026-00103", etat: "New", contact: "Marc Hubert" }],
      lu_dans: ["son nom"],
    });
    assert.equal(resume, "3 entreprises pour « usinage, mécanique de précision, tournage ».");
    assert.match(donnee.portee ?? "", /^Cherché dans le secteur, le nom et les notes : pistes, affaires, entreprises, clients, fournisseurs\./);
    assert.match(donnee.portee ?? "", /Inutile de chercher ailleurs\.$/);
    assert.equal(donnee.conseil, undefined);
  });

  test("⚠️  le TITRE d'une note n'est pas lu : celui d'un import porte le nom du fichier", async () => {
    const { donnee } = await chercher(["usinage"], site(entreprise()));
    assert.ok(!nomsDe(donnee).includes("Menuiserie Aubert"), "sa note s'appelle « prospects-usinage.xlsx », elle fait de la menuiserie");
  });

  test("ce que la recherche demande au site : les notes rattachées aux pistes et aux affaires, par leur CONTENU", async () => {
    const d = site(entreprise());
    await chercher(["usinage"], d);
    const notes = d.appels.filter((a) => a.doctype === "FCRM Note");
    assert.equal(notes.length, 1);
    assert.deepEqual(notes[0].filters, [["reference_doctype", "in", ["CRM Lead", "CRM Deal"]]]);
    assert.deepEqual(notes[0].orFilters, [["content", "like", "%usinage%"]]);
    // Les deux pistes que seule leur note désigne sont lues ENSUITE, par leur identifiant, en un appel.
    const parNom = d.appels.filter((a) => a.doctype === "CRM Lead" && a.filters?.length);
    assert.deepEqual(parNom.map((a) => a.filters), [[["name", "in", ["CRM-LEAD-2026-00101", "CRM-LEAD-2026-00102"]]]]);
  });

  test("⚠️  un champ que le site ne connaît pas fait refuser tout un type : seuls ceux que nos écrans lisent sont demandés", () => {
    for (const c of CIBLES_ACTIVITE) {
      const r = ressourceDe(c.doctype);
      assert.ok(r, `${c.doctype} a un écran`);
      const connus = new Set(["name", ...r.colonnes.map((x) => x.nom), ...r.champs.map((x) => x.nom), ...(r.champsOptionnels ?? []).map((x) => x.nom)]);
      for (const champ of [c.nom, ...c.classe.map((x) => x.champ), ...c.rendre]) {
        assert.ok(connus.has(champ), `${c.doctype}.${champ} n'est lu par aucun écran`);
      }
      // Et jamais un champ que NØDE OS ajoute lui-même : un site peut ne pas l'avoir.
      for (const champ of c.rendre) assert.ok(!champ.startsWith("nodeos_"), champ);
    }
  });
});

describe("⚠️  la forme RÉELLE des notes de la liste importée (relevée en production le 12/10/2026)", () => {
  /** Une note telle que l'import l'a écrite : le métier en première ligne, sans libellé. */
  const fiche = (metier: string, naf: string, entreprise: string) =>
    `${metier} (NAF ${naf}) · 6 à 9 salariés (INSEE 2023) · RGE\n` +
    "Dirigeant : Luc MARTIN (Gérant)\n" +
    "Adresse : 4 RUE DES FORGES 14400 BAYEUX\n" +
    "12 km de Bayeux · créée en 2005 · CA non publié\n" +
    "SIREN : 123 456 789\n" +
    "Fiche officielle : https://annuaire-entreprises.data.gouv.fr/entreprise/123456789\n" +
    `Trouver le téléphone : https://www.google.com/maps/search/?api=1&query=${entreprise.replace(/ /g, "+")}+BAYEUX`;
  const liste = () => {
    const pistes = [
      ["P-1", "BESSIN RECTIFICATION", "Usinage, mécanique", "25.62B"],
      ["P-2", "DUJARDIN", "Usinage, mécanique", "25.62B"],
      ["P-3", "ATELIER MECANIQUE D'USINAGE", "Usinage, mécanique", "25.62B"],
      ["P-4", "MAISONS VIVRE ICI", "Construction de maisons", "41.20A"],
      ["P-5", "TOITURES DU BESSIN", "Couverture", "43.91B"],
    ];
    return {
      "CRM Lead": pistes.map(([name, nom]) => ({ name, lead_name: nom, organization: nom, status: "New" })),
      "FCRM Note": pistes.map(([name, nom, metier, naf], i) => NOTE(`N-${i}`, name, fiche(metier, naf, nom))),
    };
  };

  test("les trois entreprises d'usinage, chacune par la ligne de son métier", async () => {
    const { donnee } = await chercher(["usinage"], site(liste()));
    assert.deepEqual(nomsDe(donnee), ["ATELIER MECANIQUE D'USINAGE", "BESSIN RECTIFICATION", "DUJARDIN"]);
    // La ligne du métier d'abord ; le lien de recherche, qui redit le nom, n'est jamais rendu.
    assert.deepEqual(donnee.entreprises[0].lu_dans, ["note : Usinage, mécanique (NAF 25.62B) · 6 à 9 salariés (INSEE 2023) · RGE", "son nom"]);
    assert.deepEqual(donnee.entreprises[2].lu_dans, ["note : Usinage, mécanique (NAF 25.62B) · 6 à 9 salariés (INSEE 2023) · RGE"]);
    assert.equal(donnee.ecartees, undefined);
  });

  test("un mot que le fichier n'emploie pas : SES métiers sont rendus, sans leur code", async () => {
    const { donnee } = await chercher(["tôlerie"], site(liste()));
    assert.deepEqual(donnee.activites_enregistrees, [
      { activite: "Usinage, mécanique", fiches: 3 },
      { activite: "Construction de maisons", fiches: 1 },
      { activite: "Couverture", fiches: 1 },
    ]);
  });

  test("⚠️  le secteur rempli depuis la note : une piste qui dit son métier deux fois compte pour UNE fiche", async () => {
    // L'état du vrai CRM depuis le 12/10/2026 : chaque piste porte en secteur ce que sa note déclare.
    const donnees = liste();
    const metiers = ["Usinage, mécanique", "Usinage, mécanique", "Usinage, mécanique", "Construction de maisons", "Couverture"];
    donnees["CRM Lead"].forEach((p, i) => Object.assign(p, { industry: metiers[i] }));
    const rien = (await chercher(["tôlerie"], site(donnees))).donnee;
    assert.deepEqual(rien.activites_enregistrees, [
      { activite: "Usinage, mécanique", fiches: 3 },
      { activite: "Construction de maisons", fiches: 1 },
      { activite: "Couverture", fiches: 1 },
    ]);
    // Et la recherche elle-même : trois entreprises, le secteur de la fiche cité d'abord ou avec la note.
    const trouve = (await chercher(["usinage"], site(donnees))).donnee;
    assert.equal(trouve.nombre, 3);
    assert.deepEqual(trouve.entreprises[1].lu_dans, ["secteur : Usinage, mécanique", "note : Usinage, mécanique (NAF 25.62B) · 6 à 9 salariés (INSEE 2023) · RGE"]);
  });
});

describe("ce que la recherche écarte, et ce qu'elle regroupe", () => {
  test("⚠️  le mot lu dans le nom d'un dirigeant n'est PAS une activité : la fiche est comptée, pas rendue", async () => {
    const { donnee } = await chercher(["charpentier"], site(entreprise()));
    assert.equal(donnee.nombre, 0);
    assert.deepEqual(donnee.entreprises, []);
    assert.equal(donnee.ecartees, "1 fiche ne cite ces mots que dans une adresse ou un nom de personne, pas comme une activité : non retenue.");
  });

  test("une fiche écartée pour sa seule note n'est pas lue : comptée, sans une lecture de plus", async () => {
    const d = site(entreprise());
    await chercher(["charpentier"], d);
    assert.equal(d.appels.some((a) => a.doctype === "CRM Lead" && JSON.stringify(a.filters ?? []).includes('"in"')), false);
  });

  test("⚠️  « bois » : la menuiserie bois, pas le grossiste en boissons ni la rue du Bois", async () => {
    const d = site(entreprise());
    const { donnee } = await chercher(["bois"], d);
    assert.deepEqual(nomsDe(donnee), ["Menuiserie Aubert"]);
    assert.deepEqual(donnee.entreprises[0].lu_dans, ["note : Secteur : Menuiserie bois et PVC"]);
    // Le garage et le grossiste n'ont « bois » que dans leur adresse — le second a
    // pourtant été rendu par le site, pour « Boissons ». « La Framboisine », rendue elle
    // aussi par le site, ne dit « bois » nulle part : elle n'est même pas comptée.
    assert.equal(donnee.ecartees, "2 fiches ne citent ces mots que dans une adresse ou un nom de personne, pas comme une activité : non retenues.");
    // …alors que le site, lui, avait bien rendu le grossiste : c'est le tri qui l'écarte.
    assert.ok(d.appels.some((a) => a.doctype === "CRM Lead" && JSON.stringify(a.orFilters).includes("%bois%")));
  });

  test("« pose » n'est pas dans « proposer » : rien n'est trouvé, et rien n'est compté comme écarté", async () => {
    const { donnee } = await chercher(["pose"], site(entreprise()));
    assert.equal(donnee.nombre, 0);
    assert.equal(donnee.ecartees, undefined);
  });

  test("⚠️  une piste convertie, son affaire et sa fiche du carnet : UNE entreprise, trois fiches", async () => {
    const { donnee } = await chercher(["menuiserie", "menuisier"], site(entreprise()));
    assert.equal(donnee.nombre, 1);
    const e = donnee.entreprises[0];
    // Le nom rendu est celui de la PISTE, et les fiches suivent l'ordre du registre —
    // quel que soit le type que le site a rendu le premier.
    assert.equal(e.entreprise, "Menuiserie Aubert");
    assert.deepEqual(
      e.fiches.map((f) => [f.fiche, f.name, f.etat]),
      [
        ["piste", "CRM-LEAD-2026-00106", "Converted"],
        ["affaire", "CRM-DEAL-2026-00011", "Negotiation"],
        ["entreprise", "Menuiserie Aubert", undefined],
      ],
    );
    // La casse ne sépare pas : l'affaire écrite « MENUISERIE AUBERT » est la même entreprise.
    // Ce qui DIT l'activité passe avant « son nom » ; deux phrases au plus.
    assert.equal(e.lu_dans.length, 2);
    assert.ok(e.lu_dans.every((l) => l === "secteur : Menuiserie" || l === "note : Secteur : Menuiserie bois et PVC"), JSON.stringify(e.lu_dans));
  });

  test("deux notes d'une même piste : ce que dit chacune est gardé", async () => {
    const donnees = entreprise();
    donnees["FCRM Note"].push(NOTE("NOTE-7", "CRM-LEAD-2026-00104", "A refait la couverture du gymnase de Bayeux.", "Appel du 9"));
    const { donnee } = await chercher(["couverture"], site(donnees));
    assert.deepEqual(donnee.entreprises[0].lu_dans, ["note : Métier : Couverture — 3 à 5 salariés", "note : A refait la couverture du gymnase de Bayeux."]);
  });

  test("⚠️  une entreprise retenue ne montre PAS la ligne d'adresse où un autre mot a été lu", async () => {
    const { donnee } = await chercher(["usinage", "forge"], site(entreprise()));
    const dulac = donnee.entreprises.find((e) => e.entreprise === "Atelier Dulac")!;
    assert.deepEqual(dulac.lu_dans, ["note : Métier : Usinage, mécanique — 6 à 9 salariés"], "« 4 RUE DES FORGES » n'est pas une activité");
  });

  test("trois fiches que seul leur nom désigne : « son nom » n'est dit qu'une fois", async () => {
    const { donnee } = await chercher(["aubert"], site(entreprise()));
    assert.equal(donnee.entreprises[0].fiches.length, 3);
    assert.deepEqual(donnee.entreprises[0].lu_dans, ["son nom"]);
  });

  test("⚠️  « mécanique de précision » lit « Précision Mécanique » : l'ordre des mots ne compte pas", async () => {
    const d = site({ "CRM Lead": [{ name: "P-1", lead_name: "Précision Mécanique du Bessin", organization: "Précision Mécanique du Bessin", status: "New" }] });
    const { donnee } = await chercher(["mécanique de précision"], d);
    assert.deepEqual(nomsDe(donnee), ["Précision Mécanique du Bessin"]);
  });

  test("le secteur choisi sur la fiche, le groupe d'un client, celui d'un fournisseur", async () => {
    const d = site(entreprise());
    const plomberie = (await chercher(["plombier", "plomberie"], d)).donnee;
    // Une piste sans entreprise porte le nom de sa personne.
    assert.deepEqual(plomberie.entreprises, [
      { entreprise: "Julie Fabre", fiches: [{ type_document: "CRM Lead", fiche: "piste", name: "CRM-LEAD-2026-00108", etat: "New" }], lu_dans: ["secteur : Plomberie"] },
    ]);
    const metal = (await chercher(["métallurgie", "chaudronnerie", "quincaillerie"], d)).donnee;
    // Dans l'ordre de l'alphabet — pas dans celui où le site les a rendus (les clients d'abord).
    assert.deepEqual(nomsDe(metal), ["Acier Havard", "Chaudronnerie Blin"]);
    assert.deepEqual(metal.entreprises[0].fiches, [{ type_document: "Supplier", fiche: "fournisseur", name: "Acier Havard" }]);
    assert.deepEqual(metal.entreprises[0].lu_dans, ["groupe : Quincaillerie"]);
    assert.deepEqual(metal.entreprises[1].fiches, [{ type_document: "Customer", fiche: "client", name: "Chaudronnerie Blin" }]);
    assert.deepEqual(metal.entreprises[1].lu_dans, ["groupe : Métallurgie", "son nom"]);
  });

  test("au-delà de quarante entreprises : le compte est entier, la liste est coupée, et c'est dit", async () => {
    const pistes = Array.from({ length: 200 }, (_, i) => ({
      name: `CRM-LEAD-2026-${String(i + 1).padStart(5, "0")}`,
      lead_name: `Plomberie ${String(i + 1).padStart(3, "0")}`,
      organization: `Plomberie ${String(i + 1).padStart(3, "0")}`,
      status: "New",
    }));
    const { donnee } = await chercher(["plomberie"], site({ "CRM Lead": pistes }));
    assert.equal(donnee.nombre, 200);
    assert.equal(donnee.entreprises.length, 40);
    assert.equal(donnee.tronque, "200 entreprises au total ; seules les 40 premières sont listées ici.");
    // Le site a rendu son maximum : il y en a peut-être d'autres.
    assert.match(donnee.incomplet ?? "", /au moins/);
    assert.equal((await chercher(["plomberie"], site({ "CRM Lead": pistes.slice(0, 50) }))).donnee.incomplet, undefined);
  });

  test("plus de fiches désignées par leur note qu'un appel n'en porte : elles sont lues par lots, toutes", async () => {
    const pistes = Array.from({ length: 130 }, (_, i) => ({ name: `P-${i}`, lead_name: `Société ${i}`, organization: `Société ${i}`, status: "New" }));
    const notes = pistes.map((p, i) => NOTE(`N-${i}`, p.name, "Métier : Couverture"));
    const d = site({ "CRM Lead": pistes, "FCRM Note": notes });
    const { donnee } = await chercher(["couverture"], d);
    assert.equal(donnee.nombre, 130);
    const lots = d.appels.filter((a) => a.doctype === "CRM Lead" && a.filters?.length).map((a) => (a.filters as [string, string, string[]][])[0][2].length);
    assert.deepEqual(lots, [80, 50]);
    assert.equal(donnee.incomplet, undefined);
  });

  test("le site a rendu son maximum de NOTES : il y en a peut-être d'autres, et c'est dit", async () => {
    const pistes = Array.from({ length: 400 }, (_, i) => ({ name: `P-${i}`, lead_name: `Société ${i}`, organization: `Société ${i}`, status: "New" }));
    const { donnee } = await chercher(["couverture"], site({ "CRM Lead": pistes, "FCRM Note": pistes.map((p, i) => NOTE(`N-${i}`, p.name, "Métier : Couverture")) }));
    assert.equal(donnee.nombre, 400);
    assert.match(donnee.incomplet ?? "", /au moins/);
  });
});

describe("quand rien n'est trouvé", () => {
  test("⚠️  les mots du FICHIER sont rendus, avec leur nombre : le modèle reconnaît celui qui convient", async () => {
    const { donnee, resume } = await chercher(["tôlerie", "tôlier"], site(entreprise()));
    assert.equal(donnee.nombre, 0);
    assert.equal(resume, "Aucune entreprise ne correspond à « tôlerie, tôlier ».");
    assert.deepEqual(donnee.activites_enregistrees, [
      // Deux notes le déclarent ; puis l'ordre de l'alphabet.
      { activite: "Usinage, mécanique", fiches: 2 },
      { activite: "Couverture", fiches: 1 },
      { activite: "Fonderie", fiches: 1 },
      { activite: "Menuiserie", fiches: 1 },
      { activite: "Menuiserie bois et PVC", fiches: 1 },
      { activite: "Métallurgie", fiches: 1 },
      { activite: "Plomberie", fiches: 1 },
      { activite: "Quincaillerie", fiches: 1 },
    ]);
    assert.match(donnee.conseil ?? "", /rappelle « chercher_par_activite » UNE fois/);
  });

  test("aucune activité écrite nulle part : il le dit, et ne cherche pas autrement", async () => {
    const { donnee } = await chercher(["usinage"], site({ "CRM Lead": [{ name: "P-1", lead_name: "Jean Petit", organization: "Petit SARL", status: "New" }] }));
    assert.equal(donnee.activites_enregistrees, undefined);
    assert.match(donnee.conseil ?? "", /^L'activité des entreprises n'est écrite nulle part/);
  });

  test("⚠️  une PANNE sur un type : il est nommé, et rien n'est conclu à sa place", async () => {
    const { donnee } = await chercher(["tôlerie"], site(entreprise(), { panne: ["Customer"] }));
    assert.deepEqual(donnee.non_cherches, ["clients"]);
    assert.equal(donnee.portee, undefined, "« inutile de chercher ailleurs » serait faux");
    assert.equal(donnee.conseil, undefined, "« aucune entreprise n'a cette activité » aussi");
    assert.equal(donnee.activites_enregistrees, undefined);
  });

  test("⚠️  un type REFUSÉ à cette personne n'est pas un trou : un commercial sans la Gestion reçoit une réponse entière", async () => {
    const d = site(entreprise(), { refuse: ["Customer", "Supplier"] });
    const trouve = (await chercher(["usinage"], d)).donnee;
    assert.equal(trouve.nombre, 3);
    assert.deepEqual(trouve.sans_acces, ["clients", "fournisseurs"]);
    assert.match(trouve.portee ?? "", /^Cherché dans le secteur, le nom et les notes : pistes, affaires, entreprises\. /);
    assert.equal(trouve.non_cherches, undefined);
    // Et quand rien n'est trouvé, les mots du fichier lui sont rendus comme à tout le monde.
    const rien = (await chercher(["tôlerie"], d)).donnee;
    assert.ok((rien.activites_enregistrees ?? []).some((a) => a.activite === "Usinage, mécanique"));
    assert.ok(!(rien.activites_enregistrees ?? []).some((a) => a.activite === "Métallurgie"), "le groupe d'un client qu'il ne voit pas");
  });

  test("les notes refusées : les fiches restent cherchées, et la portée ne promet pas les notes", async () => {
    const { donnee } = await chercher(["usinage"], site(entreprise(), { refuse: ["FCRM Note"] }));
    assert.deepEqual(nomsDe(donnee), ["ABC Normandusinage"]);
    assert.deepEqual(donnee.sans_acces, ["notes"]);
    assert.match(donnee.portee ?? "", /^Cherché dans le secteur, le nom : /);
  });

  test("aucun type lisible par cette personne : un refus définitif, qui le dit", async () => {
    const tout = ["CRM Lead", "CRM Deal", "CRM Organization", "Customer", "Supplier", "FCRM Note"];
    await assert.rejects(
      () => chercher(["usinage"], site(entreprise(), { refuse: tout })),
      (err) => err instanceof OutilRefuseError && err.definitif && /n'a accès à aucune fiche d'entreprise/.test(err.message),
    );
  });
});

describe("les gardes", () => {
  test("aucun mot de métier : refusé, avec ce qu'il faut donner", async () => {
    await assert.rejects(
      () => chercher(["entreprise", "société"], site(entreprise())),
      (err) => err instanceof OutilRefuseError && /« entreprise », « société » ne désigne aucune activité/.test(err.message) && /couvreur/.test(err.message),
    );
    await assert.rejects(() => chercher(undefined, site(entreprise())), OutilRefuseError);
  });

  test("un mot écarté n'empêche pas les autres, et il est rendu", async () => {
    const { donnee } = await chercher(["usinage", "entreprise"], site(entreprise()));
    assert.equal(donnee.nombre, 3);
    assert.deepEqual(donnee.mots_non_cherches, ["entreprise"]);
    assert.deepEqual(donnee.recherche, ["usinage"]);
  });

  test("⚠️  sans l'écran des notes, les notes ne sont PAS lues — ni pour chercher, ni pour le vocabulaire", async () => {
    const d = site(entreprise());
    const { donnee } = await chercher(["usinage"], d, { notes: false });
    assert.deepEqual(nomsDe(donnee), ["ABC Normandusinage"]);
    assert.match(donnee.portee ?? "", /^Cherché dans le secteur, le nom : /);
    const vide = site(entreprise());
    await chercher(["tôlerie"], vide, { notes: false });
    assert.equal([...d.appels, ...vide.appels].some((a) => a.doctype === "FCRM Note"), false);
  });

  test("aucun type d'entreprise ouvert (forfait, écrans retirés) : un refus définitif, sans une lecture", async () => {
    const d = site(entreprise());
    await assert.rejects(
      () => chercherParActivite(["usinage"], [], d.lire),
      (err) => err instanceof OutilRefuseError && err.definitif,
    );
    assert.equal(d.appels.length, 0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// L'outil, tel qu'il est déclaré
// ═══════════════════════════════════════════════════════════════════════════

describe("l'outil déclaré au modèle", () => {
  const outil = outilParNom("chercher_par_activite")!;

  test("il lit, ne demande aucun accord, et n'a qu'UN paramètre", () => {
    assert.equal(outil.lecture, true);
    assert.equal(outil.portee({ mots: ["usinage"] }), "reversible");
    const p = outil.parametres as { properties: Record<string, unknown>; required: string[] };
    assert.deepEqual(Object.keys(p.properties), ["mots"]);
    assert.deepEqual(p.required, ["mots"]);
    assert.match(outil.description, /NOTES/);
    assert.equal(outil.apercu({ mots: ["usinage", "tournage"] }), "Chercher les entreprises : « usinage, tournage »");
  });

  test("là où l'on parle d'entreprises — et pas ailleurs : un catalogue plus long se lit moins bien", () => {
    for (const origine of ["atelier", "crm", "erp", "growth"]) {
      assert.ok(outilsPour(origine).some((o) => o.nom === "chercher_par_activite"), origine);
    }
    for (const origine of ["rh", "gantt", "mail", "sessions"]) {
      assert.equal(outilsPour(origine).some((o) => o.nom === "chercher_par_activite"), false, origine);
    }
  });

  test("la consigne du CRM dit les deux FAITS : les entreprises sont d'abord des pistes, et où le métier est écrit", () => {
    const consigne = consigneSysteme({ nomComplet: "Claire Durand", tenantNom: "Atelier Durand", origine: "crm" });
    assert.match(consigne, /« Les entreprises » que suit un CRM sont d'abord ses PISTES/);
    assert.match(consigne, /« chercher_par_activite » lit les trois, pour toutes les fiches, en UN appel/);
    // La Gestion a l'outil, mais pas ce savoir-faire de CRM.
    assert.doesNotMatch(consigneSysteme({ nomComplet: "Claire Durand", tenantNom: "Atelier Durand", origine: "rh" }), /chercher_par_activite/);
  });
});

describe("l'outil exécuté : ce qu'il demande au site, selon ce qui est ouvert à la personne", () => {
  const fetchDOrigine = globalThis.fetch;
  /** Les types demandés au faux site, et le filtre de rattachement des notes. */
  let demandes: Set<string>;
  let rattachements: string[];

  beforeEach(() => {
    demandes = new Set();
    rattachements = [];
    globalThis.fetch = (async (adresse: string | URL | Request) => {
      const url = new URL(String(adresse));
      const doctype = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      demandes.add(doctype);
      if (doctype === "FCRM Note") rattachements.push(url.searchParams.get("filters") ?? "");
      return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  const executer = (ctx: Partial<ContexteOutil>) =>
    outil.executer({ mots: ["usinage"] }, {
      tenantId: "t", tenantNom: "Atelier Durand", userId: "u", email: "claire@atelier-durand.fr", nomComplet: "Claire Durand",
      cible: { baseUrl: "http://frappe.essai:8000", site: "essai.node-os.fr", apiKey: "cle", apiSecret: "secret", dedicated: true },
      conversationId: "c", origine: "crm", dirigeant: false, ecransRetires: [], basesAutorisees: [], consigne: "",
      ...ctx,
    });
  const outil = outilParNom("chercher_par_activite")!;

  test("tout est ouvert : les cinq types d'entreprise, et les notes des pistes et des affaires", async () => {
    await executer({});
    assert.deepEqual([...demandes].sort(), ["CRM Deal", "CRM Lead", "CRM Organization", "Customer", "FCRM Note", "Supplier"]);
    assert.ok(rattachements.every((f) => f === '[["reference_doctype","in",["CRM Lead","CRM Deal"]]]'), rattachements[0]);
  });

  test("⚠️  l'écran des notes retiré à cette personne : aucune note n'est lue par ce chemin non plus", async () => {
    await executer({ ecransRetires: ["crm/notes"] });
    assert.equal(demandes.has("FCRM Note"), false);
    assert.ok(demandes.has("CRM Lead"));
  });

  test("un forfait sans la Gestion : ni clients, ni fournisseurs", async () => {
    await executer({ basesAutorisees: ["crm", "mail"] });
    assert.deepEqual([...demandes].sort(), ["CRM Deal", "CRM Lead", "CRM Organization", "FCRM Note"]);
  });

  test("l'écran des pistes retiré : ni les pistes, ni LEURS notes", async () => {
    await executer({ ecransRetires: ["crm/pistes"] });
    assert.equal(demandes.has("CRM Lead"), false);
    assert.ok(rattachements.length > 0 && rattachements.every((f) => f === '[["reference_doctype","in",["CRM Deal"]]]'), rattachements[0]);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Un champ deviné : les vrais noms dans le refus
// ═══════════════════════════════════════════════════════════════════════════

// La structure telle que le site la rend : ses libellés sont en anglais, et le
// secteur n'y est mis en avant par rien — c'est le cas réel d'une piste.
const CHAMPS_DU_CARNET = [
  { fieldname: "organization_name", label: "Organization Name", fieldtype: "Data", reqd: 1 },
  { fieldname: "section_details", label: "Details", fieldtype: "Section Break" },
  { fieldname: "website", label: "Website", fieldtype: "Data" },
  { fieldname: "industry", label: "Industry", fieldtype: "Link", options: "CRM Industry" },
  { fieldname: "territory", label: "Territory", fieldtype: "Link", options: "CRM Territory", in_standard_filter: 1 },
  { fieldname: "currency", label: "Currency", fieldtype: "Link", options: "Currency" },
];

describe("un champ que le type ne porte pas", () => {
  test("le champ refusé se lit dans le refus du site, en français comme en anglais", () => {
    assert.equal(champRefuse(new FrappeWriteError("Frappe a répondu 417 — frappe.exceptions.DataError: Champ non autorisé dans la requête: organization", 417, false)), "organization");
    assert.equal(champRefuse(new FrappeWriteError("Frappe a répondu 417 — frappe.exceptions.DataError: Field not permitted in query: nodeos_ville", 417, false)), "nodeos_ville");
    assert.equal(champRefuse(new FrappeWriteError("Frappe a répondu 417 — pymysql.err.OperationalError: (1054, \"Unknown column 'montant' in 'order clause'\")", 417, false)), "montant");
    assert.equal(champRefuse(new FrappeWriteError("Frappe a répondu 403", 403, false)), null);
    assert.equal(champRefuse("autre chose"), null);
  });

  test("la structure : tous les noms pour décider, les utiles pour le dire — sans la mise en page", () => {
    const s = structureDepuis(CHAMPS_DU_CARNET);
    assert.ok(s.tous.has("name") && s.tous.has("modified") && s.tous.has("currency"));
    assert.equal(s.tous.has("section_details"), false);
    assert.deepEqual(s.utiles.map((c) => c.champ), ["organization_name", "territory"]);
  });

  test("⚠️  le refus porte les VRAIS noms : la lecture suivante est la bonne, sans « champs_du_document »", () => {
    const refus = refusDeChamps("CRM Organization", ["organization"], structureDepuis(CHAMPS_DU_CARNET));
    assert.ok(refus instanceof OutilRefuseError);
    // Les champs de NOS écrans d'abord, sous leur nom français — le secteur en est,
    // alors que le site ne le met en avant par rien ; puis ce que le site ajoute.
    // « Effectif » et « Chiffre d'affaires », que ce site n'a pas, ne sont pas cités.
    assert.equal(
      refus.message,
      "« organization » n'est pas un champ de « CRM Organization ». Ses champs : name (identifiant), " +
        "organization_name (Raison sociale), website (Site web), industry (Secteur → CRM Industry), " +
        "territory (Territory → CRM Territory). " +
        "Reprends ta lecture avec CES noms — inutile d'appeler « champs_du_document ».",
    );
    assert.match(refusDeChamps("CRM Lead", ["a", "b"], structureDepuis([])).message, /^« a », « b » ne sont pas des champs de « CRM Lead »/);
  });

  test("un filtre sur le secteur ou le groupe parle de l'activité ; un filtre sur l'état, non", () => {
    assert.ok(filtreParActivite([["industry", "like", "%usinage%"]]));
    assert.ok(filtreParActivite([["status", "=", "New"], ["customer_group", "=", "Artisans"]]));
    assert.equal(filtreParActivite([["status", "=", "New"]]), false);
    assert.equal(filtreParActivite([]), false);
  });
});

describe("« lister_documents » et « totaliser_documents » face à un champ deviné", () => {
  const fetchDOrigine = globalThis.fetch;
  const cible: FrappeTarget = { baseUrl: "http://frappe.essai:8000", site: "essai.node-os.fr", apiKey: "cle", apiSecret: "secret", dedicated: true };
  const ctx: ContexteOutil = {
    tenantId: "t",
    tenantNom: "Atelier Durand",
    userId: "u",
    email: "claire@atelier-durand.fr",
    nomComplet: "Claire Durand",
    cible,
    conversationId: "c",
    origine: "crm",
    dirigeant: true,
    ecransRetires: [],
    basesAutorisees: [],
    consigne: "",
  };

  /** Les appels reçus par le faux site : « GET CRM Organization [champs] » ou « POST méthode ». */
  let journal: string[];
  /** Ce que le site refuse de lire : un champ demandé parmi ceux-ci rend 417. */
  let inconnus: string[];
  let lignes: Record<string, unknown>[];

  const json = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json" } });
  const refus417 = (champ: string) => json(417, { exception: `frappe.exceptions.DataError: Champ non autorisé dans la requête: ${champ}` });

  beforeEach(() => {
    journal = [];
    // « organization » est rendu à « organization_name » par la lecture (`champDuType`) ;
    // « raison_sociale », lui, ne se traduit pas : c'est le nom deviné de ces essais.
    inconnus = ["organization", "raison_sociale"];
    lignes = [{ name: "Fonderie Leroy", industry: "Fonderie" }];
    globalThis.fetch = (async (adresse: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(adresse));
      if (url.pathname === "/api/method/frappe.desk.form.load.getdoctype") {
        journal.push("POST getdoctype");
        return json(200, { docs: [{ name: "CRM Organization", fields: CHAMPS_DU_CARNET }] });
      }
      if (url.pathname === "/api/method/frappe.client.get_list") {
        const corps = JSON.parse(String(init?.body ?? "{}")) as { fields: string[]; filters: [string, string, unknown][]; group_by?: string };
        journal.push(`POST get_list ${corps.group_by ?? ""}`.trim());
        const fautif = [corps.group_by ?? "", ...corps.filters.map((f) => f[0])].find((c) => inconnus.includes(c));
        return fautif ? refus417(fautif) : json(200, { message: [{ nombre: 2 }] });
      }
      const champs = JSON.parse(url.searchParams.get("fields") ?? "[]") as string[];
      const filtres = JSON.parse(url.searchParams.get("filters") ?? "[]") as [string, string, unknown][];
      journal.push(`GET ${decodeURIComponent(url.pathname.split("/").pop() ?? "")} [${champs.join(",")}]`);
      const fautif = [...champs, ...filtres.map((f) => f[0])].find((c) => inconnus.includes(c));
      if (fautif) return refus417(fautif);
      return json(200, { data: filtres.length ? [] : lignes });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = fetchDOrigine;
  });

  const lister = (p: Record<string, unknown>) => outilParNom("lister_documents")!.executer({ type_document: "CRM Organization", ...p }, ctx);

  test("⚠️  un champ deviné parmi ceux à AFFICHER : la liste part quand même, sans lui — un tour au lieu de trois", async () => {
    const r = await lister({ champs: ["name", "raison_sociale", "industry"] });
    const d = r.donnee as { nombre: number; lignes: unknown[]; champs_inconnus?: string };
    assert.equal(d.nombre, 1);
    assert.deepEqual(d.lignes, lignes);
    assert.equal(d.champs_inconnus, "raison_sociale : ce champ n'existe pas sur ce type, la liste est rendue sans.");
    // La raison sociale s'ajoute d'elle-même : une liste dit QUI elle liste.
    assert.deepEqual(journal, [
      "GET CRM Organization [name,raison_sociale,industry,organization_name]",
      "POST getdoctype",
      "GET CRM Organization [name,industry,organization_name]",
    ]);
  });

  test("⚠️  un champ deviné dans un FILTRE : refusé — avec les vrais noms, et sans relire la liste", async () => {
    await assert.rejects(
      () => lister({ champs: ["name", "industry"], filtres: { raison_sociale: ["like", "%usinage%"] } }),
      (err) =>
        err instanceof OutilRefuseError &&
        /^« raison_sociale » n'est pas un champ de « CRM Organization »\. Ses champs : name \(identifiant\), organization_name \(Raison sociale\)/.test(err.message),
    );
    assert.deepEqual(journal, ["GET CRM Organization [name,industry,organization_name]", "POST getdoctype"]);
  });

  test("un tri sur un champ deviné, ou plus aucun champ valable à afficher : refusé de même", async () => {
    inconnus = ["raison_sociale", "montant"];
    await assert.rejects(() => lister({ champs: ["name", "raison_sociale"] }), /n'est pas un champ de « CRM Organization »/);
    // Le site ne lit pas le tri dans ce double : c'est l'outil qui le compte parmi les noms.
    inconnus = ["raison_sociale"];
    await assert.rejects(() => lister({ champs: ["raison_sociale", "industry"], tri: "montant desc" }), /« raison_sociale », « montant » ne sont pas des champs/);
  });

  test("⚠️  « organization » sur le carnet — le défaut du 12/10 — est rendu à « organization_name » : un seul appel", async () => {
    const r = await lister({ champs: ["organization", "industry"], filtres: {}, tri: "organization asc" });
    const d = r.donnee as { nombre: number; champs_traduits?: string };
    assert.equal(d.nombre, 1);
    assert.equal(d.champs_traduits, "organization → organization_name (leurs noms sur « CRM Organization »)");
    assert.deepEqual(journal, ["GET CRM Organization [name,organization_name,industry]"], "le titre déjà demandé n'est pas répété");
  });

  test("⚠️  un refus qui n'est PAS une affaire de nom suit son cours : aucun champ n'est retiré à tort", async () => {
    // Le site refuse « industry » — qui existe : un droit, pas une faute de nom.
    inconnus = ["industry"];
    await assert.rejects(
      () => lister({ champs: ["name", "industry"] }),
      (err) => err instanceof FrappeWriteError && err.status === 417,
    );
    assert.deepEqual(journal, ["GET CRM Organization [name,industry,organization_name]", "POST getdoctype"]);
  });

  test("une lecture sans faute ne lit pas la structure : pas un appel de plus", async () => {
    await lister({ champs: ["name", "industry"] });
    assert.deepEqual(journal, ["GET CRM Organization [name,industry,organization_name]"]);
  });

  test("un refus de DROIT ne fait pas lire la structure : il suit son cours, tel quel", async () => {
    globalThis.fetch = (async (adresse: string | URL | Request) => {
      journal.push(`GET ${new URL(String(adresse)).pathname}`);
      return json(403, { exception: "frappe.exceptions.PermissionError: No permission for CRM Organization" });
    }) as typeof fetch;
    await assert.rejects(() => lister({ champs: ["name", "industry"] }), (err) => err instanceof FrappeWriteError && err.status === 403);
    assert.equal(journal.length, 1);
  });

  test("⚠️  un secteur qui ne rend rien : il renvoie vers la recherche par activité, au lieu de laisser conclure", async () => {
    const r = await lister({ champs: ["name", "industry"], filtres: { industry: ["like", "%usinage%"] } });
    const d = r.donnee as { nombre: number; conseil?: string };
    assert.equal(d.nombre, 0);
    assert.match(d.conseil ?? "", /appelle « chercher_par_activite » : il lit aussi le nom et les notes/);
    // Un nom introuvable garde son propre conseil.
    const parNom = await lister({ champs: ["name"], filtres: { organization_name: ["like", "%Durand%"] } });
    assert.match((parNom.donnee as { conseil?: string }).conseil ?? "", /chercher_fiche/);
  });

  test("un compte ne se rend pas « sans » un champ : le regroupement deviné est refusé, avec les vrais noms", async () => {
    const totaliser = (p: Record<string, unknown>) => outilParNom("totaliser_documents")!.executer({ type_document: "CRM Organization", ...p }, ctx);
    await assert.rejects(
      () => totaliser({ grouper_par: "organization" }),
      (err) => err instanceof OutilRefuseError && /industry \(Secteur → CRM Industry\)/.test(err.message),
    );
    assert.deepEqual(journal, ["POST get_list organization", "POST getdoctype"]);
  });
});
