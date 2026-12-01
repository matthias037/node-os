import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { VISITES, VISITE_ACCUEIL, ciblesDe, visiteDuLogiciel, visiteParId, visitesDuLogiciel, type Visite } from "@/config/visites";
import {
  DOSSIER_DES_EXEMPLES,
  EXEMPLES_DE_VISITE,
  EXEMPLE_PISTES,
  EXEMPLE_TACHES,
  EXEMPLE_TARIF,
  LIGNES_D_APERCU,
  adresseDeLExemple,
  apercuDe,
} from "@/config/exemples-visite";
import { lirePieces } from "@/lib/atelier/pieces";
import {
  ECART,
  HALO,
  INVITATION,
  RAYON,
  cheminAVisite,
  decoupe,
  estLaConclusion,
  fenetreNette,
  placerBulle,
  progression,
  sansCible,
  visiteAProposer,
  type Rectangle,
} from "@/lib/visites/parcours";
import { estUnEtat, noterVisite, visitesOuvertesA } from "@/lib/visites/suivi";
import { RESSOURCES_ERP } from "@/config/erp";

/**
 * Les visites guidées des nouveaux venus.
 *
 * ── Ce que Matthias a demandé (11 et 12/10/2026) ────────────────────────────
 *
 * « Un système de guide étape par étape […] avec un flou tout autour de
 * l'action qu'ils doivent faire. » Puis : le tour de l'accueil à la première
 * connexion, et une visite POUR CHAQUE LOGICIEL — que chaque personne ait, une
 * seule fois, qu'on puisse passer et refaire, avec un peu plus de texte là où
 * la fonction est compliquée.
 *
 * Puis, le 12/10 encore : « il faudrait que la visite guidée montre comment
 * utiliser l'agent IA de chaque logiciel avec un Excel concret » — une seconde
 * visite dans les quatre logiciels de gestion, avec un vrai classeur d'exemple.
 *
 * ── Ce qui casse une visite guidée, et que ces tests tiennent ───────────────
 *
 *   1. une cible qui n'existe plus : l'écran a été retouché, la visite se tait ;
 *   2. une bulle posée SUR ce qu'elle désigne, ou hors de l'écran ;
 *   3. un voile qui couvre le bouton à cliquer ;
 *   4. une visite reproposée à quelqu'un qui l'a déjà vue — ou refusée.
 */

const SRC = path.resolve(import.meta.dirname, "..", "src");
const lire = (chemin: string) => readFileSync(path.join(SRC, chemin), "utf8");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return /\.tsx$/.test(nom) ? [chemin] : [];
  });
}

/** Les repères que les écrans posent : `data-visite="x"`, ou la propriété `visite="x"` du kit. */
const reperes = new Set<string>();
for (const f of fichiers(SRC)) {
  // Le décor de la planche de design pose les siens : ce ne sont pas des écrans.
  if (f.endsWith("temoin-visite.tsx")) continue;
  const source = readFileSync(f, "utf8");
  for (const m of source.matchAll(/(?:data-visite|\bvisite)="([a-z0-9-]+)"/g)) reperes.add(m[1]);
  // Un repère posé sous condition : `data-visite={pret ? "nom" : undefined}`.
  for (const m of source.matchAll(/data-visite=\{[^{}]*\? "([a-z0-9-]+)" : undefined\}/g)) reperes.add(m[1]);
}

const ECRAN = { largeur: 1280, hauteur: 800 };
const BULLE = { largeur: 360, hauteur: 180 };
const rect = (x: number, y: number, largeur: number, hauteur: number): Rectangle => ({ x, y, largeur, hauteur });
const chevauche = (a: Rectangle, b: Rectangle) => a.x < b.x + b.largeur && b.x < a.x + a.largeur && a.y < b.y + b.hauteur && b.y < a.y + a.hauteur;

describe("les visites, telles qu'elles sont écrites", () => {
  test("le tour de l'accueil, puis une visite pour CHAQUE logiciel ouvert du launcher", () => {
    assert.deepEqual(VISITES.map((v) => v.id), [
      VISITE_ACCUEIL,
      "crm-premiere-piste",
      "erp-premier-client",
      "rh-premier-salarie",
      "gantt-premier-projet",
      "crm-assistant",
      "erp-assistant",
      "gantt-assistant",
      "rh-assistant",
      "mail-courrier",
      "conversation-assistant",
      "sessions-enregistrer",
      "autopilot-collegue",
      "marketseek-etude",
      "growth-sequence",
      "discussions-equipe",
    ]);
    // Chaque logiciel ACTIF du launcher a la sienne — un logiciel ajouté sans visite fait échouer ce test.
    const actifs = [...lire("config/apps.config.ts").matchAll(/id: "([a-z]+)",[\s\S]*?href: "(\/[a-z]+)",[\s\S]*?status: "([a-z_]+)"/g)].filter((m) => m[3] === "active").map((m) => m[2]);
    assert.equal(actifs.length, 11);
    for (const href of actifs) assert.ok(visiteDuLogiciel(href), `aucune visite pour ${href}`);
    // Une par logiciel — deux dans les quatre logiciels de gestion : le geste, puis l'assistant.
    for (const href of actifs) {
      const attendu = ["/crm", "/erp", "/rh", "/gantt"].includes(href) ? 2 : 1;
      assert.equal(visitesDuLogiciel(href).length, attendu, href);
    }
    assert.equal(VISITES.filter((v) => !v.exact).length, actifs.length + 4);
  });

  test("⚠️  les noms gardés en base ne changent pas : les renommer reproposerait la visite à tous", () => {
    for (const id of ["accueil", "crm-premiere-piste", "erp-premier-client", "rh-premier-salarie", "gantt-premier-projet", "crm-assistant", "erp-assistant", "gantt-assistant", "rh-assistant"]) {
      assert.ok(visiteParId(id), id);
    }
  });

  test("chaque nom tient dans la contrainte de la base, et aucun ne se répète", () => {
    for (const v of VISITES) assert.match(v.id, /^[a-z][a-z0-9-]{1,39}$/, v.id);
    assert.equal(new Set(VISITES.map((v) => v.id)).size, VISITES.length);
    // Un titre neutre : la visite se propose aussi à qui a déjà quatre cents clients.
    assert.equal(visiteParId("erp-premier-client")?.titre, "Créer un client");
    for (const v of VISITES) assert.ok(!/premi[eè]re?\b/i.test(v.titre), `${v.id} : « ${v.titre} » suppose un débutant`);
    assert.equal(visiteParId("inconnue"), undefined);
  });

  test("peu de texte : un titre court, une ou deux phrases par bulle", () => {
    for (const v of VISITES) {
      assert.ok(v.titre.length <= 32, `${v.id} : titre trop long`);
      for (const [quoi, texte] of [["invitation", v.invitation], ["conclusion", v.conclusion]] as const) {
        assert.ok(texte.length >= 20 && texte.length <= 130, `${v.id} : ${quoi} de ${texte.length} caractères`);
      }
      assert.ok(v.etapes.length >= 2 && v.etapes.length <= 6, `${v.id} : ${v.etapes.length} étapes`);
      for (const e of v.etapes) {
        assert.ok(e.titre.length >= 3 && e.titre.length <= 30, `${v.id} : « ${e.titre} » fait ${e.titre.length} caractères`);
        assert.ok(e.texte.length >= 15 && e.texte.length <= 130, `${v.id} : « ${e.titre} » fait ${e.texte.length} caractères`);
      }
    }
  });

  test("une explication de plus, seulement là où la fonction est compliquée — et courte", () => {
    const expliquees = VISITES.flatMap((v) => v.etapes.filter((e) => e.explication).map((e) => [v.id, e] as const));
    for (const [id, e] of expliquees) {
      assert.ok(e.explication!.length >= 40 && e.explication!.length <= 190, `${id} : « ${e.titre} » explique en ${e.explication!.length} caractères`);
      assert.notEqual(e.explication, e.texte);
    }
    // Les outils d'IA et la messagerie en ont ; l'accueil et les gestes simples, non.
    const avec = new Set(expliquees.map(([id]) => id));
    assert.deepEqual([...avec].sort(), [
      "autopilot-collegue",
      "crm-assistant",
      "erp-assistant",
      "gantt-assistant",
      "growth-sequence",
      "mail-courrier",
      "marketseek-etude",
      "rh-assistant",
      "sessions-enregistrer",
    ]);
    // Jamais sur toutes les bulles d'une visite : ce serait redevenir bavard.
    for (const v of VISITES) assert.ok(v.etapes.some((e) => !e.explication) || v.etapes.length <= 3, v.id);
  });

  test("⚠️  toute cible nommée existe dans un écran", () => {
    for (const v of VISITES) {
      for (const e of v.etapes) {
        for (const cible of ciblesDe(e)) {
          if (cible.startsWith("champ-")) continue; // vérifié champ par champ, plus bas
          assert.ok(reperes.has(cible), `${v.id} : la cible « ${cible} » n'est posée par aucun écran`);
        }
      }
    }
  });

  test("la barre de l'accueil a deux cibles : celle de l'ordinateur, puis celle du téléphone", () => {
    const etape = visiteParId(VISITE_ACCUEIL)!.etapes.find((e) => Array.isArray(e.cible))!;
    assert.deepEqual(ciblesDe(etape), ["accueil-navigation", "accueil-barre"]);
    assert.deepEqual(ciblesDe({ titre: "x", texte: "y", avance: "suivant" }), []);
    assert.deepEqual(ciblesDe({ cible: "seule", titre: "x", texte: "y", avance: "suivant" }), ["seule"]);
  });

  test("le tour de l'accueil se regarde ; il ne fait rien cliquer", () => {
    const accueil = visiteParId(VISITE_ACCUEIL)!;
    assert.deepEqual([accueil.chemin, accueil.exact, accueil.ouvre], ["/apps", true, undefined]);
    assert.ok(accueil.etapes.every((e) => e.avance === "suivant"));
  });
});

describe("les quatre logiciels de gestion : « Nouveau », le nom, « Enregistrer »", () => {
  const gestes = ["crm-premiere-piste", "erp-premier-client", "rh-premier-salarie", "gantt-premier-projet"].map((id) => visiteParId(id)!);
  const CONFIGS: Record<string, string> = { crm: "config/crm.ts", erp: "config/erp.ts", rh: "config/rh.ts", gantt: "config/gantt.ts" };

  test("chacun se propose à l'entrée de son logiciel, et s'ouvre sur une liste qui existe", () => {
    for (const v of gestes) {
      const [, logiciel, liste] = v.ouvre!.split("/");
      assert.equal(v.chemin, `/${logiciel}`, v.id);
      assert.notEqual(v.exact, true, `${v.id} : il doit se proposer où qu'on entre dans le logiciel`);
      assert.match(lire(CONFIGS[logiciel]), new RegExp(`slug: "${liste}"`), `${v.id} : pas de liste « ${liste} »`);
    }
  });

  test("le geste commence par le VRAI bouton « Nouveau », puis fait écrire le nom", () => {
    for (const v of gestes) {
      assert.deepEqual([v.etapes[0].cible, v.etapes[0].avance], ["liste-nouveau", "clic"], v.id);
      assert.equal(v.etapes[1].avance, "saisie", v.id);
      assert.match(String(v.etapes[1].cible), /^champ-[a-z_]+$/, v.id);
    }
  });

  test("⚠️  le champ qu'on fait remplir existe dans le formulaire, et il y est obligatoire", () => {
    for (const v of gestes) {
      const logiciel = v.ouvre!.split("/")[1];
      const champ = String(v.etapes[1].cible).slice("champ-".length);
      assert.match(lire(CONFIGS[logiciel]), new RegExp(`nom: "${champ}"[^}]*requis: true`, "s"), `${v.id} : « ${champ} » introuvable ou facultatif`);
    }
    // Le repère est posé par le formulaire commun, d'après le nom du champ.
    assert.match(lire("components/erp/formulaire-view.tsx"), /visite=\{`champ-\$\{champ\.nom\}`\}/);
    assert.ok(RESSOURCES_ERP.find((r) => r.slug === "clients")?.champs.some((c) => c.nom === "customer_name" && c.requis));
  });

  test("⚠️  « c'est fait » n'est dit qu'après un vrai enregistrement", () => {
    for (const v of gestes.filter((g) => g.id !== "rh-premier-salarie")) {
      const derniere = v.etapes.at(-1)!;
      assert.deepEqual([derniere.cible, derniere.avance], ["formulaire-enregistrer", "depart"], v.id);
      assert.ok(v.etapes.slice(0, -1).every((e) => e.avance !== "depart"), `${v.id} : « depart » seulement à la fin`);
    }
  });

  test("le salarié a trois autres champs obligatoires : la visite s'arrête au prénom, et le dit", () => {
    const rh = visiteParId("rh-premier-salarie")!;
    assert.deepEqual(rh.etapes.map((e) => e.avance), ["clic", "saisie"]);
    assert.match(rh.conclusion, /genre, date de naissance, date d'entrée/);
    for (const champ of ["gender", "date_of_birth", "date_of_joining"]) {
      assert.match(lire("config/rh.ts"), new RegExp(`nom: "${champ}"[^}]*requis: true`, "s"), champ);
    }
  });

  test("les repères du geste sont ceux des listes et des formulaires partagés", () => {
    assert.equal((lire("components/erp/liste-view.tsx").match(/visite="liste-nouveau"/g) ?? []).length, 2, "le bouton du haut, et celui de la liste vide");
    assert.match(lire("components/erp/formulaire-view.tsx"), /disabled=\{envoi \|\| chargement\}\s+visite="formulaire-enregistrer"/);
    assert.match(lire("components/erp/button.tsx"), /data-visite=\{visite\}/);
    assert.match(lire("components/erp/field.tsx"), /<div className="space-y-1\.5" data-visite=\{visite\}>/);
  });
});

describe("la messagerie et les outils d'IA : un tour qui explique", () => {
  const tours = ["mail-courrier", "conversation-assistant", "sessions-enregistrer", "autopilot-collegue", "marketseek-etude", "growth-sequence"].map((id) => visiteParId(id)!);

  test("chacun se propose dans son logiciel, et commence sur son écran d'accueil", () => {
    for (const v of tours) {
      assert.equal(v.ouvre, v.chemin, v.id);
      assert.notEqual(v.exact, true, v.id);
      assert.match(lire("config/apps.config.ts"), new RegExp(`href: "${v.chemin}"`), v.id);
    }
  });

  test("⚠️  aucun ne fait dépenser ni envoyer : on regarde, et un clic n'ouvre qu'un formulaire", () => {
    for (const v of tours) {
      for (const e of v.etapes) assert.ok(e.avance === "suivant" || e.avance === "clic", `${v.id} : « ${e.titre} » fait ${e.avance}`);
      const clics = v.etapes.filter((e) => e.avance === "clic");
      assert.ok(clics.length <= 1, v.id);
      for (const e of clics) {
        // Le seul clic demandé mène au formulaire, et la bulle dit que rien ne part.
        assert.match(String(e.cible), /-(nouveau|nouvelle)$/, `${v.id} : clic sur ${String(e.cible)}`);
        assert.match(e.texte, /Rien (ne s'enregistre|n'est lancé|n'est envoyé)/, `${v.id} : « ${e.texte} »`);
      }
      // Jamais la cible d'un bouton qui lance, envoie ou enregistre.
      assert.ok(!v.etapes.some((e) => e.avance === "clic" && /lancer|envoyer|activer|enregistrer$/.test(String(e.cible))), v.id);
    }
    // Ces boutons-là sont de simples liens vers le formulaire.
    for (const [fichier, lien] of [["app/sessions/page.tsx", "/sessions/nouvelle"], ["app/marketseek/page.tsx", "/marketseek/nouvelle"], ["app/growth/page.tsx", "/growth/nouvelle"]] as const) {
      assert.match(lire(fichier), new RegExp(`href="${lien}"\\s+data-visite="[a-z-]+"`), fichier);
    }
  });

  test("⚠️  ce que la visite affirme, l'écran le dit aussi", () => {
    // Sessions : le consentement bloquant, la loi, le prestataire.
    const session = lire("components/sessions/nouvelle-session.tsx");
    assert.match(session, /est puni par\s+la loi/);
    assert.match(session, /Mistral,\s+en Europe/);
    assert.match(session, /desactive=\{!consentement\}/);
    assert.match(lire("components/sessions/enregistreur.tsx"), /Importer un fichier/);
    assert.match(lire("config/sessions.ts"), /libelle: "Réunions"[\s\S]*libelle: "Entretiens"[\s\S]*libelle: "Audits"/);
    // MarketSeek : la source de chaque chiffre, le prix connu avant, le remboursement, « dans l'heure ».
    const etudes = lire("app/marketseek/page.tsx");
    assert.match(etudes, /chaque chiffre avec sa source/);
    assert.match(etudes, /crédits, connus avant de cliquer — remboursés si elle\s+échoue/);
    assert.match(etudes, /prêtes dans l&apos;heure/);
    assert.match(lire("components/marketseek/sidebar.tsx"), /Toutes les études/);
    // Growth : vos données, jamais une liste achetée ; l'arrêt à la réponse ; le brouillon ; la désinscription.
    const relances = lire("app/growth/page.tsx");
    assert.match(relances, /jamais une liste achetée/);
    assert.match(relances, /Une réponse, un devis accepté, une désinscription : le destinataire sort/);
    const sequence = lire("components/growth/formulaire-sequence.tsx");
    assert.match(sequence, /Enregistrer le brouillon/);
    assert.match(sequence, /Chacun n'entre qu'une fois/);
    assert.match(sequence, /finit en indésirable/);
    assert.match(sequence, /Rédiger avec l&apos;IA \(\{COUT_REDACTION\} crédits\)/);
    // Autopilot : vos droits, l'accord avant d'agir, un crédit par étape, la pause.
    const atelier = lire("app/autopilot/page.tsx");
    assert.match(atelier, /Il agit <strong>avec vos droits<\/strong> : ce que vous ne voyez\s+pas, il ne le voit pas/);
    assert.match(atelier, /vous seront\s+toujours soumis avant d&apos;être faits/);
    assert.match(atelier, /Chaque étape de travail coûte\s+un crédit ; le total s&apos;affiche sous sa réponse/);
    assert.match(lire("app/autopilot/taches/page.tsx"), /Mettre en pause[\s\S]*Arrêter définitivement/);
    // Messagerie : un tri par règles, sans modèle ; les onglets ; les boîtes.
    const liste = lire("components/mail/liste-messages.tsx");
    assert.match(liste, /sans modèle de langage/);
    assert.match(liste, /Notifications, Promotions, Réseaux — ou dans « Tous »/);
    assert.match(lire("components/mail/rail-boites.tsx"), /Régler mes boîtes/);
  });

  test("les cibles de ces tours sont posées sur leurs écrans", () => {
    const poses: Record<string, string[]> = {
      "app/sessions/page.tsx": ["sessions-nouveau", "sessions-usages"],
      "components/sessions/nouvelle-session.tsx": ["sessions-consentement", "sessions-capture"],
      "app/marketseek/page.tsx": ["marketseek-nouvelle", "marketseek-principe", "marketseek-cout"],
      "components/marketseek/nouvelle-etude.tsx": ["marketseek-sujet", "marketseek-lancer"],
      "app/growth/page.tsx": ["growth-nouvelle", "growth-principe"],
      "components/growth/formulaire-sequence.tsx": ["growth-audience", "growth-messages", "growth-regles"],
      "app/autopilot/page.tsx": ["autopilot-consigne", "autopilot-accueil", "autopilot-automatique"],
      "components/conversation/node-workspace.tsx": ["conversation-saisie", "conversation-nouvelle"],
      "components/mail/liste-messages.tsx": ["mail-onglets"],
      "components/mail/nouveau-message.tsx": ["mail-nouveau"],
      "components/mail/rail-boites.tsx": ["mail-reglages"],
      "components/discussions/espace.tsx": ["discussions-liste", "discussions-nouvelle"],
    };
    for (const [fichier, noms] of Object.entries(poses)) {
      for (const nom of noms) assert.match(lire(fichier), new RegExp(`(data-visite|visite)="${nom}"`), `${fichier} : ${nom}`);
    }
    // Toutes les cibles nommées par ces tours figurent dans ce relevé : rien n'est posé « ailleurs ».
    const relevees = new Set(Object.values(poses).flat());
    for (const v of tours) for (const e of v.etapes) for (const c of ciblesDe(e)) assert.ok(relevees.has(c), `${v.id} : ${c}`);
    assert.match(lire("components/erp/section.tsx"), /<section\s+data-visite=\{visite\}/);
  });

  test("la première bulle de chaque tour montre un élément qui est toujours là", () => {
    // C'est elle qui décide si la visite se propose : un bloc d'accueil qui disparaît
    // dès la première conversation ne peut pas être celle-là.
    assert.equal(visiteParId("autopilot-collegue")!.etapes[0].cible, "autopilot-consigne");
    assert.equal(visiteParId("conversation-assistant")!.etapes[0].cible, "conversation-saisie");
    assert.equal((lire("components/conversation/node-workspace.tsx").match(/data-visite="conversation-saisie"/g) ?? []).length, 2, "avant et pendant une discussion");
  });
});

describe("l'assistant de chaque logiciel, avec un fichier concret", () => {
  const assistants = ["crm-assistant", "erp-assistant", "gantt-assistant", "rh-assistant"].map((id) => visiteParId(id)!);
  const avecFichier = assistants.filter((v) => v.id !== "rh-assistant");
  const panneau = lire("components/ia/copilote.tsx");
  const outil = lire("lib/atelier/outils/tableaux.ts");
  const PUBLIC = path.resolve(import.meta.dirname, "..", "public");

  test("une par logiciel de gestion, sur n'importe lequel de ses écrans", () => {
    assert.deepEqual(assistants.map((v) => v.chemin), ["/crm", "/erp", "/gantt", "/rh"]);
    for (const v of assistants) {
      // Pas d'écran de départ : le bouton de l'assistant est sur chacun.
      assert.equal(v.ouvre, undefined, v.id);
      assert.notEqual(v.exact, true, v.id);
      assert.match(lire(`app${v.chemin}/layout.tsx`), /<Copilote[A-Z][a-z]+ /, `${v.chemin} ne monte pas d'assistant`);
    }
  });

  test("⚠️  elle montre, elle ne fait rien faire : un seul clic, qui OUVRE le panneau", () => {
    for (const v of assistants) {
      assert.deepEqual(v.etapes.map((e) => e.avance), ["clic", ...v.etapes.slice(1).map(() => "suivant")], v.id);
      assert.equal(v.etapes[0].cible, "copilote-bouton", v.id);
      assert.match(v.etapes[0].texte, /rien ne part/, v.id);
      assert.match(v.invitation, /On regarde, rien n'est envoyé\./, v.id);
      // Jamais le bouton qui envoie : une demande à l'assistant coûte des crédits.
      for (const e of v.etapes) assert.ok(!/envoyer/.test(String(e.cible)), `${v.id} : ${String(e.cible)}`);
    }
    // Ce bouton n'ouvre que le panneau — il n'envoie rien, ne joint rien.
    assert.match(panneau, /<button\s+type="button"\s+onClick=\{\(\) => setOuvert\(true\)\}[^<]*data-visite="copilote-bouton"/);
    // Le bouton d'envoi n'est le repère d'aucune visite.
    assert.ok(!reperes.has("copilote-envoyer"));
    assert.doesNotMatch(panneau, /aria-label="Envoyer"\s+data-visite/);
  });

  test("⚠️  elle ne vante pas un assistant que le forfait n'a pas : il est compris dès que le logiciel l'est", () => {
    // La route de l'assistant contrôle le forfait du LOGICIEL d'où l'on parle…
    assert.match(lire("app/api/atelier/conversations/route.ts"), /if \(!planAllows\(session\.plan, featureDe\(origine\)\)\) \{\s+return NextResponse\.json\(\{ error: "plan_upgrade_required" \}, \{ status: 403 \}\);/);
    const logiciels = lire("lib/atelier/logiciels.ts");
    for (const v of assistants) {
      const base = v.chemin.slice(1);
      assert.match(logiciels, new RegExp(`${base}: \\{ nom: "[^"]+", feature: "${base}", bases: \\["${base}"\\] \\}`), base);
      // … et le gabarit de ce logiciel renvoie à l'accueil qui ne l'a pas : la visite ne peut pas s'y proposer.
      assert.match(lire(`app${v.chemin}/layout.tsx`), new RegExp(`if \\(!planAllows\\(plan, "${base}"\\)\\) (?:\\{[^}]*)?redirect\\("/apps"\\);`), base);
    }
    // Fermé, le panneau ne charge rien : il ne sait pas s'il est en panne avant d'être ouvert.
    assert.match(panneau, /const agent = useFilAgent\(origine, ouvert\);/);
  });

  test("elle ne se propose pas par-dessus un panneau déjà ouvert : son premier repère doit être à l'écran", () => {
    const ecran = lire("components/visite/visite-guidee.tsx");
    // Une visite sans écran de départ commence là où l'on est.
    assert.match(ecran, /const surPlace = aJouer\.ouvre === undefined \|\| chemin === aJouer\.ouvre;/);
    for (const v of assistants) assert.equal(v.ouvre, undefined, v.id);
    // Ouvert, le panneau n'a plus son bouton flottant.
    assert.match(panneau, /if \(!ouvert\) \{\s+return \(\s+<button/);
  });

  test("les repères sont ceux du panneau partagé : le bouton, le trombone, la saisie, le prix", () => {
    assert.match(panneau, /aria-label="Joindre un fichier"\s+title="[^"]+"\s+data-visite="copilote-joindre"/);
    assert.match(panneau, /aria-label="Message à l'assistant"\s+data-visite="copilote-saisie"/);
    assert.match(panneau, /data-visite="copilote-cout"/);
    for (const v of avecFichier) {
      assert.deepEqual(v.etapes.map((e) => e.cible), ["copilote-bouton", "copilote-joindre", "copilote-saisie", "copilote-cout"], v.id);
    }
    assert.deepEqual(visiteParId("rh-assistant")!.etapes.map((e) => e.cible), ["copilote-bouton", "copilote-saisie", "copilote-cout"]);
  });

  test("⚠️  ce que la visite affirme, le panneau et l'outil le disent aussi", () => {
    // Les formats, le poids, le nombre de fichiers.
    assert.match(panneau, /const TAILLE_MAX = 4 \* 1024 \* 1024;\s+const PIECES_MAX = 4;\s+const FORMATS = "\.xlsx,\.csv,\.pdf,\.txt";/);
    assert.match(panneau, /title="Joindre un tableau \(\.xlsx, \.csv\) ou un document \(\.pdf, \.txt\)"/);
    for (const v of avecFichier) {
      assert.equal(v.etapes[1].explication, "Un tableau Excel ou CSV, un document PDF ou texte : 4 Mo au plus, quatre fichiers à la fois.");
      assert.match(v.etapes[1].texte, /Glissez le fichier dans ce panneau, ou cliquez le trombone\.$/);
    }
    assert.match(panneau, /onDrop=\{\(e\) => \{\s+e\.preventDefault\(\);\s+setSurvolDepot\(false\);\s+ajouterFichiers\(e\.dataTransfer\.files\);/);
    // Le prix d'une étape, écrit à l'écran ; une étape sans résultat est rendue.
    assert.match(panneau, /crédit\{prixDuNiveau > 1 \? "s" : ""\} par étape de travail/);
    assert.match(panneau, /crédit\{n\.credits > 1 \? "s" : ""\} par étape/);
    assert.match(panneau, /data-visite="copilote-cout" title="Une étape est un appel au modèle\. Une étape qui n'a rien produit est rendue\."/);
    for (const v of assistants) assert.equal(v.etapes.at(-1)!.texte, "Le prix d'une étape de travail est écrit ici. Une étape qui n'a rien produit est rendue.");
    // « Rien n'est créé avant votre accord » : c'est la règle de l'outil d'import.
    assert.match(outil, /nom: "importer_tableau",[\s\S]*?portee: \(\) => "sensible",/);
    assert.match(outil, /UN IMPORT DEMANDE TOUJOURS UN ACCORD/);
    for (const v of avecFichier) assert.match(v.etapes[2].explication!, /attend votre accord : rien n'est créé avant\.$/);
    // Ce qu'il sait importer — et jusqu'à combien de lignes.
    assert.match(outil, /Types possibles : pistes, entreprises, ` \+\s+"interlocuteurs, clients, fournisseurs, articles, projets, tâches\."/);
    assert.match(outil, /const IMPORT_MAX = 2000;/);
    assert.match(visiteParId("crm-assistant")!.conclusion, /jusqu'à 2 000 lignes d'un coup/);
    assert.match(visiteParId("erp-assistant")!.conclusion, /Clients et fournisseurs s'importent de même\./);
    // Le panneau dit ce qu'il est : vos données, vos droits, chaque étape montrée.
    assert.match(panneau, /Je lis vos vraies données, j&apos;enchaîne le travail et je vous\s+montre chaque étape\. J&apos;agis avec vos droits\./);
  });

  test("la demande qu'on fait écrire est une demande que l'assistant sait tenir", () => {
    // CRM et RH : mot pour mot une des suggestions du panneau, éprouvées sur un vrai site.
    assert.match(visiteParId("crm-assistant")!.etapes[2].texte, /« Importe en pistes le tableau que je joins »/);
    assert.match(lire("components/crm/copilote.tsx"), /"Importe en pistes le tableau que je joins",/);
    assert.match(visiteParId("rh-assistant")!.etapes[1].texte, /« Qui est absent cette semaine \? »/);
    assert.match(lire("components/rh/copilote.tsx"), /"Qui est absent cette semaine \?",/);
    // Gestion et Projets : un type que l'outil d'import accepte.
    assert.match(visiteParId("erp-assistant")!.etapes[2].texte, /« Crée les articles du tableau que je joins »/);
    assert.match(visiteParId("gantt-assistant")!.etapes[2].texte, /« Crée les tâches du tableau que je joins »/);
  });

  test("⚠️  le RH n'a pas de fichier : l'assistant n'ajoute pas de salariés depuis un tableur", () => {
    assert.ok(visiteParId("rh-assistant")!.etapes.every((e) => e.exemple === undefined));
    assert.match(outil, /Un document qui porte un\s+\/\/\s+montant ou engage une personne — facture, écriture, salarié — ne\s+\/\/\s+s'importe pas en masse/);
    assert.doesNotMatch(outil, /Types possibles[^.]*salari/);
  });

  test("chaque visite à fichier montre SON exemple, à l'étape du trombone", () => {
    assert.deepEqual(avecFichier.map((v) => v.etapes[1].exemple), [EXEMPLE_PISTES, EXEMPLE_TARIF, EXEMPLE_TACHES]);
    for (const v of avecFichier) {
      assert.equal(v.etapes.filter((e) => e.exemple).length, 1, v.id);
      assert.match(v.conclusion, /^Essayez avec l'exemple, puis avec votre /, v.id);
    }
    assert.deepEqual([...EXEMPLES_DE_VISITE], [EXEMPLE_PISTES, EXEMPLE_TARIF, EXEMPLE_TACHES]);
  });

  test("⚠️  les classeurs servis sont ceux que la bulle montre — relus par le lecteur de l'assistant", async () => {
    for (const exemple of EXEMPLES_DE_VISITE) {
      assert.match(exemple.nom, /^exemple-[a-z]+\.xlsx$/);
      assert.equal(adresseDeLExemple(exemple), `${DOSSIER_DES_EXEMPLES}/${exemple.nom}`);
      const octets = readFileSync(path.join(PUBLIC, "exemples", exemple.nom));
      const pieces = await lirePieces([{ nom: exemple.nom, contenu: `data:application/octet-stream;base64,${octets.toString("base64")}` }]);
      assert.equal(pieces.length, 1, `${exemple.nom} : une seule feuille`);
      const tableau = pieces[0];
      assert.equal(tableau.genre, "tableau");
      if (tableau.genre !== "tableau") continue;
      assert.equal(tableau.feuille, exemple.feuille);
      assert.deepEqual(tableau.colonnes, [...exemple.colonnes], exemple.nom);
      assert.deepEqual(tableau.lignes, exemple.lignes.map((l) => l.map(String)), exemple.nom);
      assert.equal(tableau.total, exemple.lignes.length);
      assert.equal(tableau.tronque, false);
    }
  });

  test("le script qui les fabrique recopie ce module, et les dates y sont de vraies dates", () => {
    const script = readFileSync(path.resolve(import.meta.dirname, "..", "scripts", "fabriquer-exemples.mts"), "utf8");
    assert.match(script, /import \{ EXEMPLES_DE_VISITE, type ExempleDeFichier \} from "@\/config\/exemples-visite";/);
    assert.match(script, /for \(const exemple of EXEMPLES_DE_VISITE\) \{/);
    // En temps universel : relu ailleurs, le jour ne recule pas d'un cran.
    assert.match(script, /new Date\(Date\.UTC\(Number\(m\[1\]\), Number\(m\[2\]\) - 1, Number\(m\[3\]\)\)\)/);
    for (const exemple of EXEMPLES_DE_VISITE) {
      for (const colonne of exemple.dates ?? []) {
        for (const ligne of exemple.lignes) assert.match(String(ligne[colonne]), /^\d{4}-\d{2}-\d{2}$/, `${exemple.nom} : ${String(ligne[colonne])}`);
      }
    }
    // Un chantier se déroule dans l'ordre : chaque tâche finit après avoir commencé, et commence après la précédente.
    const debuts = EXEMPLE_TACHES.lignes.map((l) => String(l[1]));
    const fins = EXEMPLE_TACHES.lignes.map((l) => String(l[2]));
    debuts.forEach((d, i) => assert.ok(d <= fins[i] && (i === 0 || fins[i - 1] < d), `tâche ${i + 1}`));
  });

  test("⚠️  rien dans ces fichiers ne peut joindre quelqu'un", () => {
    const emails = EXEMPLE_PISTES.lignes.map((l) => String(l[EXEMPLE_PISTES.colonnes.indexOf("E-mail")]));
    assert.equal(emails.length, 8);
    // « .example » est un domaine réservé (RFC 2606) : aucune de ces adresses ne peut exister.
    for (const e of emails) assert.match(e, /^[a-z.]+@[a-z-]+\.example$/, e);
    assert.equal(new Set(emails).size, emails.length);
    for (const exemple of EXEMPLES_DE_VISITE) {
      // Aucun numéro de téléphone, aucun SIREN, aucune rue.
      assert.ok(!exemple.colonnes.some((c) => /t[ée]l|mobile|portable|siren|siret|adresse|rue/i.test(c)), exemple.nom);
      for (const cellule of exemple.lignes.flat()) {
        assert.doesNotMatch(String(cellule), /(?:\d[ .]?){9,}/, `${exemple.nom} : « ${String(cellule)} » ressemble à un numéro`);
      }
      assert.match(exemple.contenu, /invent/, exemple.nom);
      // Huit lignes : assez pour un vrai essai, pas assez pour encombrer un espace.
      assert.equal(exemple.lignes.length, 8, exemple.nom);
      for (const ligne of exemple.lignes) assert.equal(ligne.length, exemple.colonnes.length, exemple.nom);
    }
  });

  test("la bulle montre trois lignes du fichier, comme un tableur français les afficherait", () => {
    assert.equal(LIGNES_D_APERCU, 3);
    assert.deepEqual(apercuDe(EXEMPLE_PISTES), {
      colonnes: ["Entreprise", "Prénom", "Ville"],
      lignes: [
        ["Menuiserie des Quatre Vents", "Camille", "Bayeux"],
        ["Garage du Vieux Lavoir", "Hugo", "Caen"],
        ["Boulangerie La Mie Dorée", "Inès", "Isigny-sur-Mer"],
      ],
      autres: 5,
    });
    // Un prix s'affiche en euros, une date à la française.
    assert.deepEqual(apercuDe(EXEMPLE_TARIF).lignes[0], ["POSE-FEN", "Pose d'une fenêtre, hors fourniture", "180\u00a0€"]);
    assert.deepEqual(apercuDe(EXEMPLE_TARIF).lignes.map((l) => l[2]).slice(0, 3), ["180\u00a0€", "420\u00a0€", "390\u00a0€"]);
    assert.deepEqual(apercuDe(EXEMPLE_TACHES).lignes[1], ["Plans et validation du devis", "12/01/2027", "15/01/2027"]);
    for (const exemple of EXEMPLES_DE_VISITE) {
      // Trois colonnes au plus : la bulle fait 360 pixels.
      assert.ok(exemple.apercu.length >= 2 && exemple.apercu.length <= 3, exemple.nom);
      assert.equal(apercuDe(exemple).autres, exemple.lignes.length - 3);
    }
  });

  test("⚠️  le lien de la bulle TÉLÉCHARGE : il ne joint rien à l'assistant, et ne dépense rien", () => {
    const ecran = lire("components/visite/visite-guidee.tsx");
    assert.match(ecran, /\{etape\?\.exemple \? <ExempleDansLaBulle exemple=\{etape\.exemple\} \/> : null\}/);
    assert.match(ecran, /<a\s+href=\{adresseDeLExemple\(exemple\)\}\s+download=\{exemple\.nom\}/);
    assert.match(ecran, /Télécharger l&apos;exemple/);
    const bulle = ecran.slice(ecran.indexOf("function ExempleDansLaBulle"));
    // Ni appel au serveur, ni fichier glissé dans le panneau à la place de la personne.
    assert.doesNotMatch(bulle, /fetch\(|envoyer|setFichiers|dispatchEvent/);
  });

  test("un panneau déjà ouvert ne fait pas échouer la visite : l'étape du bouton est passée", () => {
    // Le bouton flottant n'existe plus quand le panneau est ouvert ; le trombone, lui, est là.
    assert.match(panneau, /if \(!ouvert\) \{\s+return \(\s+<button/);
    for (const v of assistants) assert.equal(sansCible(v.etapes[0], true), "suite", v.id);
  });
});

describe("refaire une visite", () => {
  test("chaque barre de logiciel porte « Visite guidée », sous « Tous mes logiciels »", () => {
    const retour = lire("components/ui/retour-hub.tsx");
    assert.match(retour, /Tous mes logiciels\s+<\/Link>[\s\S]*?<BoutonVisite onLance=\{onNavigue\} \/>/);
    // Neuf écrans partagent ce retour ; la messagerie a son propre bandeau.
    for (const fichier of ["components/crm/sidebar.tsx", "components/erp/sidebar.tsx", "components/rh/sidebar.tsx", "components/gantt/sidebar.tsx", "components/sessions/sidebar.tsx", "components/marketseek/sidebar.tsx", "components/growth/sidebar.tsx", "app/autopilot/page.tsx", "components/conversation/node-workspace.tsx"]) {
      assert.match(lire(fichier), /<RetourAuHub/, fichier);
    }
    assert.match(lire("app/mail/page.tsx"), /<BoutonVisite compact \/>/);
  });

  test("le bouton rejoue la visite du logiciel, et n'existe pas là où il ne ferait rien", () => {
    const bouton = lire("components/visite/bouton-visite.tsx");
    assert.match(bouton, /const visites = visitesDuLogiciel\(chemin\);\s+if \(!ouvert \|\| visites\.length === 0\) return null;/);
    assert.match(bouton, /onLance\?\.\(\);\s+demanderVisite\(id\);/);
    assert.match(bouton, /if \(!annule\) setOuvert\(recu !== null\);/);
  });

  test("un logiciel qui a deux visites laisse choisir laquelle revoir ; avec une seule, un clic suffit", () => {
    const bouton = lire("components/visite/bouton-visite.tsx");
    assert.match(bouton, /const seule = visites\.length === 1 \? visites\[0\] : null;/);
    assert.match(bouton, /onClick=\{\(\) => \(seule \? lancer\(seule\.id\) : setChoix\(\(c\) => !c\)\)\}/);
    assert.match(bouton, /\{visites\.map\(\(v\) => \(\s+<li key=\{v\.id\}>\s+<button\s+type="button"\s+onClick=\{\(\) => lancer\(v\.id\)\}/);
    assert.deepEqual(visitesDuLogiciel("/crm/pistes").map((v) => v.id), ["crm-premiere-piste", "crm-assistant"]);
    assert.deepEqual(visitesDuLogiciel("/mail").map((v) => v.id), ["mail-courrier"]);
    assert.deepEqual(visitesDuLogiciel("/apps"), []);
  });
});

describe("quelle visite proposer", () => {
  const rien = new Set<string>();

  test("sur l'accueil, la visite de l'accueil — et seulement sur l'accueil exactement", () => {
    assert.equal(visiteAProposer(VISITES, "/apps", rien)?.id, VISITE_ACCUEIL);
    assert.equal(visiteAProposer(VISITES, "/apps/autre", rien), null);
    assert.equal(visiteAProposer(VISITES, "/dashboard", rien), null);
  });

  test("dans un logiciel, son geste — où qu'on y entre", () => {
    assert.equal(visiteAProposer(VISITES, "/erp", rien)?.id, "erp-premier-client");
    assert.equal(visiteAProposer(VISITES, "/erp/factures-vente/FV-0001", rien)?.id, "erp-premier-client");
    assert.equal(visiteAProposer(VISITES, "/crm/pistes", rien)?.id, "crm-premiere-piste");
    // « /erpnext » n'est pas « /erp » : le début du chemin, pas le début du mot.
    assert.equal(visiteAProposer(VISITES, "/erpnext", rien), null);
    assert.equal(visiteAProposer(VISITES, "/mail", rien)?.id, "mail-courrier");
    assert.equal(visiteAProposer(VISITES, "/sessions/nouvelle", rien)?.id, "sessions-enregistrer");
    assert.equal(visiteAProposer(VISITES, "/settings", rien), null);
  });

  test("⚠️  une visite déjà vue — suivie ou passée — n'est pas reproposée", () => {
    assert.equal(visiteAProposer(VISITES, "/apps", new Set([VISITE_ACCUEIL])), null);
    assert.equal(visiteAProposer(VISITES, "/erp", new Set([VISITE_ACCUEIL])), VISITES.find((v) => v.id === "erp-premier-client"));
    assert.equal(visiteAProposer(VISITES, "/erp", new Set(["erp-premier-client", "erp-assistant"])), null);
    assert.equal(visiteAProposer(VISITES, "/mail", new Set(["mail-courrier"])), null);
  });

  test("dans un logiciel de gestion, le geste d'abord, l'assistant ensuite", () => {
    for (const [chemin, geste, assistant] of [
      ["/crm", "crm-premiere-piste", "crm-assistant"],
      ["/erp/clients", "erp-premier-client", "erp-assistant"],
      ["/rh", "rh-premier-salarie", "rh-assistant"],
      ["/gantt/projets", "gantt-premier-projet", "gantt-assistant"],
    ] as const) {
      assert.equal(visiteAProposer(VISITES, chemin, rien)?.id, geste);
      // Le geste suivi OU passé : la visite de l'assistant se propose — y compris
      // à ceux qui ont découvert le logiciel avant qu'elle existe.
      assert.equal(visiteAProposer(VISITES, chemin, new Set([geste]))?.id, assistant);
      assert.equal(visiteAProposer(VISITES, chemin, new Set([geste, assistant])), null);
    }
  });

  test("⚠️  pas deux visites coup sur coup : la seconde attend la prochaine venue dans le logiciel", () => {
    const servis = new Set(["/crm"]);
    // On vient de finir le geste du CRM sur cette page : son assistant ne surgit pas aussitôt.
    assert.equal(visiteAProposer(VISITES, "/crm/pistes", new Set(["crm-premiere-piste"]), null, servis), null);
    // Un AUTRE logiciel n'est pas concerné.
    assert.equal(visiteAProposer(VISITES, "/erp", new Set(["crm-premiere-piste"]), null, servis)?.id, "erp-premier-client");
    // Page rouverte : plus rien de « servi », l'assistant se propose.
    assert.equal(visiteAProposer(VISITES, "/crm/pistes", new Set(["crm-premiere-piste"]), null, new Set())?.id, "crm-assistant");
    // Demandée par « Visite guidée », elle se joue tout de suite.
    assert.equal(visiteAProposer(VISITES, "/crm/pistes", new Set(["crm-premiere-piste"]), "crm-assistant", servis)?.id, "crm-assistant");
    const ecran = lire("components/visite/visite-guidee.tsx");
    assert.match(ecran, /proposees\.current\.add\(aJouer\.id\);[\s\S]{0,260}if \(!voulue\) servis\.current\.add\(aJouer\.chemin\);/);
  });

  test("une visite DEMANDÉE passe devant « déjà vue », jamais devant le chemin", () => {
    assert.equal(visiteAProposer(VISITES, "/apps", new Set([VISITE_ACCUEIL]), VISITE_ACCUEIL)?.id, VISITE_ACCUEIL);
    // Demandée ailleurs que chez elle : ses cibles n'y sont pas, on ne la joue pas.
    assert.equal(visiteAProposer(VISITES, "/dashboard", rien, VISITE_ACCUEIL), null);
    assert.equal(visiteAProposer(VISITES, "/erp", rien, VISITE_ACCUEIL)?.id, "erp-premier-client", "la visite de l'écran reste proposée");
    assert.equal(visiteAProposer(VISITES, "/apps", rien, "inconnue")?.id, VISITE_ACCUEIL);
    assert.equal(visiteAProposer(VISITES, "/apps", rien, null)?.id, VISITE_ACCUEIL);
  });

  test("⚠️  chaque personne voit chaque visite, une fois — anciens comptes compris", () => {
    // Décision du 12/10/2026. La première version réservait les gestes aux comptes de moins de trente jours.
    for (const fichier of ["lib/visites/suivi.ts", "lib/visites/parcours.ts", "components/visite/visite-guidee.tsx", "components/visite/suivi-client.ts", "app/api/visites/route.ts"]) {
      assert.ok(!/nouveau: |JOURS_NOUVEAU|vuesPourProposer|created_at/.test(lire(fichier)), fichier);
    }
    assert.match(lire("components/visite/visite-guidee.tsx"), /const aJouer = visiteAProposer\(VISITES, chemin, vues, demande, servis\.current\);/);
  });

  test("« Visite guidée » rejoue celle du logiciel où l'on est — jamais celle de l'accueil", () => {
    assert.equal(visiteDuLogiciel("/erp/clients/nouveau")?.id, "erp-premier-client");
    assert.equal(visiteDuLogiciel("/marketseek")?.id, "marketseek-etude");
    assert.equal(visiteDuLogiciel("/apps"), undefined);
    assert.equal(visiteDuLogiciel("/settings/profil"), undefined);
    assert.equal(visiteDuLogiciel("/erpnext"), undefined);
  });

  test("le serveur n'est interrogé que sur les écrans qui ont une visite", () => {
    assert.equal(cheminAVisite(VISITES, "/apps"), true);
    assert.equal(cheminAVisite(VISITES, "/rh/salaries/nouveau"), true);
    for (const chemin of ["/", "/register", "/settings", "/dashboard", "/apps/x"]) assert.equal(cheminAVisite(VISITES, chemin), false, chemin);
  });
});

describe("le voile : tout l'écran, sauf ce qu'on montre", () => {
  test("la fenêtre nette est la cible et son halo, sans sortir de l'écran", () => {
    assert.deepEqual(fenetreNette(rect(100, 200, 300, 50), ECRAN), rect(100 - HALO, 200 - HALO, 300 + 2 * HALO, 50 + 2 * HALO));
    assert.deepEqual(fenetreNette(rect(0, 0, 256, 800), ECRAN), rect(0, 0, 256 + HALO, 800), "une barre latérale : ni à gauche, ni au-dessus, ni en dessous");
    assert.deepEqual(fenetreNette(rect(1200, 780, 200, 100), ECRAN), rect(1192, 772, 88, 28));
  });

  test("⚠️  UN voile découpé : l'écran entier, moins la fenêtre nette aux coins arrondis", () => {
    const nette = fenetreNette(rect(100, 200, 300, 50), ECRAN);
    assert.deepEqual(nette, rect(92, 192, 316, 66));
    assert.equal(
      decoupe(nette, ECRAN),
      "M0 0H1280V800H0Z" + "M104 192H396A12 12 0 0 1 408 204V246A12 12 0 0 1 396 258H104A12 12 0 0 1 92 246V204A12 12 0 0 1 104 192Z",
    );
  });

  test("le trou est exactement la fenêtre : ses quatre bords sont ceux de la cible et de son halo", () => {
    /** Les points par où passe un tracé fait de M, H, V, A et Z — de quoi en prendre l'encombrement. */
    const points = (trace: string): { x: number; y: number }[] => {
      const sortie: { x: number; y: number }[] = [];
      let x = 0;
      let y = 0;
      for (const m of trace.matchAll(/([MHVA])([^MHVAZ]*)/g)) {
        const n = m[2].trim().split(/\s+/).map(Number);
        if (m[1] === "M") [x, y] = n;
        else if (m[1] === "H") [x] = n;
        else if (m[1] === "V") [y] = n;
        else [x, y] = [n[5], n[6]];
        sortie.push({ x, y });
      }
      return sortie;
    };
    for (const cible of [rect(100, 200, 300, 50), rect(600, 16, 120, 36), rect(40, 700, 1200, 60), rect(0, 0, 256, 800), rect(54.5, 311.977, 912.25, 127.4)]) {
      const nette = fenetreNette(cible, ECRAN);
      const [ecranEntier, trou] = decoupe(nette, ECRAN).split("Z");
      assert.equal(ecranEntier, "M0 0H1280V800H0");
      const pts = points(trou);
      assert.equal(pts.length, 9, "un départ, quatre côtés, quatre coins");
      assert.equal(Math.min(...pts.map((q) => q.x)), nette.x, JSON.stringify(cible));
      assert.equal(Math.max(...pts.map((q) => q.x)), nette.x + nette.largeur, JSON.stringify(cible));
      assert.equal(Math.min(...pts.map((q) => q.y)), nette.y, JSON.stringify(cible));
      assert.equal(Math.max(...pts.map((q) => q.y)), nette.y + nette.hauteur, JSON.stringify(cible));
      // Le tracé se referme là où il a commencé.
      assert.deepEqual(pts.at(-1), pts[0]);
    }
    assert.equal(RAYON, 12, "celui du cadre `rounded-xl` qui entoure la fenêtre");
  });

  test("un coin n'est jamais plus rond que la fenêtre n'est grande", () => {
    // Une cible de 4 px de haut, halo compris 20 : le rayon tombe à 10.
    assert.match(decoupe(fenetreNette(rect(100, 100, 200, 4), ECRAN), ECRAN), /A10 10 0 0 1/);
    assert.match(decoupe(rect(10, 10, 0, 0), ECRAN), /A0 0 0 0 1/);
  });

  test("⚠️  des pixels entiers : une cible posée au demi-pixel donne un tracé net", () => {
    const nette = fenetreNette(rect(54.5, 311.977, 912.25, 127.4), ECRAN);
    assert.deepEqual(nette, rect(46, 303, 929, 145), "arrondie vers l'extérieur : rien de la cible n'est couvert");
    assert.ok(!decoupe(nette, ECRAN).includes("."));
  });

  test("un seul voile à l'écran : plus de jointure où le flou change", () => {
    const ecranSource = lire("components/visite/visite-guidee.tsx");
    assert.equal((ecranSource.match(/backdrop-blur-\[3px\]/g) ?? []).length, 1);
    assert.match(ecranSource, /style=\{nette \? \{ clipPath: `path\(evenodd, "\$\{decoupe\(nette, ecran\)\}"\)` \} : undefined\}/);
  });
});

describe("la bulle ne cache jamais ce qu'elle désigne", () => {
  const dans = (p: { x: number; y: number }) => p.x >= ECART && p.y >= ECART && p.x + BULLE.largeur <= ECRAN.largeur - ECART && p.y + BULLE.hauteur <= ECRAN.hauteur - ECART;
  const bulleEn = (p: { x: number; y: number }) => rect(p.x, p.y, BULLE.largeur, BULLE.hauteur);

  test("dessous quand elle y tient, centrée sur la cible", () => {
    const cible = rect(400, 100, 300, 60);
    const p = placerBulle(cible, BULLE, ECRAN);
    assert.deepEqual(p, { x: 400 + 150 - 180, y: 100 + 60 + HALO + ECART, cote: "bas" });
  });

  test("dessus quand le dessous manque ; à droite d'une barre latérale ; à gauche d'un panneau de droite", () => {
    assert.equal(placerBulle(rect(400, 700, 300, 60), BULLE, ECRAN).cote, "haut");
    assert.deepEqual(placerBulle(rect(0, 0, 256, 800), BULLE, ECRAN), { x: 264 + ECART, y: 310, cote: "droite" });
    assert.equal(placerBulle(rect(1000, 0, 280, 800), BULLE, ECRAN).cote, "gauche");
  });

  test("⚠️  où qu'elle soit posée, elle reste dans l'écran et hors de la fenêtre nette", () => {
    for (const cible of [rect(400, 100, 300, 60), rect(400, 700, 300, 60), rect(0, 0, 256, 800), rect(1000, 0, 280, 800), rect(1180, 14, 90, 36), rect(8, 760, 80, 30), rect(0, 300, 1280, 200)]) {
      const p = placerBulle(cible, BULLE, ECRAN);
      assert.ok(dans(p), `hors de l'écran pour ${JSON.stringify(cible)}`);
      assert.ok(!chevauche(bulleEn(p), fenetreNette(cible, ECRAN)), `sur la cible pour ${JSON.stringify(cible)}`);
    }
  });

  test("une cible qui occupe tout l'écran : la bulle se pose en bas, dans l'écran", () => {
    const p = placerBulle(rect(0, 0, 1280, 800), BULLE, ECRAN);
    assert.equal(p.cote, "centre");
    assert.ok(dans(p));
    assert.equal(p.y, ECRAN.hauteur - BULLE.hauteur - ECART);
  });

  test("sans cible, au milieu", () => {
    assert.deepEqual(placerBulle(null, BULLE, ECRAN), { x: 460, y: 310, cote: "centre" });
  });

  test("sur un téléphone, elle tient dans la largeur", () => {
    const telephone = { largeur: 375, hauteur: 667 };
    const etroite = { largeur: 351, hauteur: 190 };
    for (const cible of [rect(16, 80, 343, 300), rect(300, 12, 60, 36), rect(0, 607, 375, 60)]) {
      const p = placerBulle(cible, etroite, telephone);
      assert.ok(p.x >= ECART && p.x + etroite.largeur <= telephone.largeur - ECART, JSON.stringify(cible));
      assert.ok(p.y >= ECART && p.y + etroite.hauteur <= telephone.hauteur - ECART, JSON.stringify(cible));
    }
  });

  test("pendant une saisie, d'abord au-dessus : le clavier du téléphone monte du bas", () => {
    const champ = rect(16, 300, 343, 44);
    const telephone = { largeur: 375, hauteur: 667 };
    const etroite = { largeur: 351, hauteur: 160 };
    assert.equal(placerBulle(champ, etroite, telephone).cote, "bas");
    assert.equal(placerBulle(champ, etroite, telephone, { dessusDabord: true }).cote, "haut");
    // Un champ tout en haut de l'écran : pas la place au-dessus, elle retombe dessous.
    assert.equal(placerBulle(rect(16, 40, 343, 44), etroite, telephone, { dessusDabord: true }).cote, "bas");
  });
});

describe("le fil des étapes", () => {
  const accueil = visiteParId(VISITE_ACCUEIL)!;

  test("l'invitation précède la première étape, la conclusion suit la dernière", () => {
    assert.equal(INVITATION, -1);
    assert.equal(estLaConclusion(accueil, accueil.etapes.length - 1), false);
    assert.equal(estLaConclusion(accueil, accueil.etapes.length), true);
  });

  test("« 2 sur 5 » — ni l'invitation ni la conclusion ne comptent", () => {
    assert.equal(progression(accueil, 1), "2 sur 5");
    assert.equal(progression(accueil, INVITATION), "");
    assert.equal(progression(accueil, accueil.etapes.length), "");
  });
});

describe("ce que chacun a déjà vu, gardé en base", () => {
  const migration = readFileSync(path.resolve(import.meta.dirname, "..", "migrations", "072_visites_guidees.up.sql"), "utf8");

  test("une ligne par personne et par visite, cloisonnée par entreprise", () => {
    assert.match(migration, /PRIMARY KEY \(user_id, visite\)/);
    assert.match(migration, /FOREIGN KEY \(user_id, tenant_id\) REFERENCES users\(id, tenant_id\) ON DELETE CASCADE/);
    assert.match(migration, /ALTER TABLE visites_guidees FORCE ROW LEVEL SECURITY;/);
    assert.match(migration, /USING \(tenant_id = app_current_tenant\(\)\)\s+WITH CHECK \(tenant_id = app_current_tenant\(\)\);/);
  });

  test("la base n'admet que nos noms de visite et nos deux issues ; l'application ne supprime pas", () => {
    assert.match(migration, /CHECK \(visite ~ '\^\[a-z\]\[a-z0-9-\]\{1,39\}\$'\)/);
    assert.match(migration, /CHECK \(etat IN \('faite', 'passee'\)\)/);
    assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON visites_guidees TO nodeos_app;/);
    assert.ok(!/GRANT[^;]*DELETE[^;]*visites_guidees/.test(migration));
  });

  test("« faite » ne redevient jamais « passee », et chaque requête s'en tient à la personne", () => {
    const suivi = lire("lib/visites/suivi.ts");
    assert.match(suivi, /ON CONFLICT \(user_id, visite\) DO UPDATE\s+SET etat = EXCLUDED\.etat, le = now\(\)\s+WHERE visites_guidees\.etat <> 'faite'/);
    assert.match(suivi, /FROM visites_guidees WHERE user_id = \$1/);
  });

  test("une visite que le code ne connaît pas n'est pas écrite — sans même toucher à la base", async () => {
    assert.equal(await noterVisite("00000000-0000-0000-0000-000000000000", "00000000-0000-0000-0000-000000000000", "inventee", "faite"), false);
    assert.equal(estUnEtat("faite"), true);
    assert.equal(estUnEtat("passee"), true);
    for (const v of ["vue", "", null, 1, undefined]) assert.equal(estUnEtat(v), false);
  });

  test("⚠️  fermées par défaut : ouvertes aux seuls espaces nommés, ou à tous par l'étoile", () => {
    const avant = process.env.VISITES_GUIDEES_ESPACES;
    const A = "11111111-1111-4111-8111-111111111111";
    const B = "22222222-2222-4222-8222-222222222222";
    try {
      delete process.env.VISITES_GUIDEES_ESPACES;
      assert.equal(visitesOuvertesA(A), false, "sans réglage : personne");
      process.env.VISITES_GUIDEES_ESPACES = "";
      assert.equal(visitesOuvertesA(A), false);
      process.env.VISITES_GUIDEES_ESPACES = ` ${A.toUpperCase()} , autre `;
      assert.equal(visitesOuvertesA(A), true);
      assert.equal(visitesOuvertesA(B), false);
      process.env.VISITES_GUIDEES_ESPACES = "*";
      assert.equal(visitesOuvertesA(B), true);
    } finally {
      if (avant === undefined) delete process.env.VISITES_GUIDEES_ESPACES;
      else process.env.VISITES_GUIDEES_ESPACES = avant;
    }
  });

  test("la route ne lit ni n'écrit pour un espace fermé, et le dit sans erreur", () => {
    const route = lire("app/api/visites/route.ts");
    assert.match(route, /if \(!visitesOuvertesA\(session\.tenantId\)\) return NextResponse\.json\(\{ vues: \[\], ferme: true \}\);\s+try \{/);
    assert.match(route, /if \(!visitesOuvertesA\(session\.tenantId\)\) return NextResponse\.json\(\{ error: "ferme" \}, \{ status: 404 \}\);\s+const corps/);
    for (const compose of ["../docker-compose.prod.yml", "../docker-compose.yml"]) {
      assert.match(readFileSync(path.resolve(import.meta.dirname, "..", compose), "utf8"), /VISITES_GUIDEES_ESPACES: \$\{VISITES_GUIDEES_ESPACES:-\}/, compose);
    }
  });

  test("la route n'écrit que pour la personne connectée, et la lecture ne bride pas", () => {
    const route = lire("app/api/visites/route.ts");
    assert.equal((route.match(/const garde = await requireSession\(\);\s+if \(!garde\.ok\) return garde\.response;/g) ?? []).length, 2);
    assert.match(route, /return NextResponse\.json\(\{ vues: await visitesVues\(session\.tenantId, session\.userId\) \}\);/);
    assert.match(route, /noterVisite\(session\.tenantId, session\.userId, corps\.visite, corps\.etat\)/);
    // ⚠️  Un 429 fait bannir l'adresse par le serveur : la lecture, appelée à chaque page, n'en rend jamais.
    const lecture = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
    assert.ok(!lecture.includes("enforceRateLimit"));
    assert.match(lecture, /return NextResponse\.json\(\{ vues: \[\], incertain: true \}\);/);
    assert.match(route, /if \(!notee\) return NextResponse\.json\(\{ error: "visite_inconnue" \}, \{ status: 404 \}\);/);
  });
});

describe("la visite à l'écran", () => {
  const ecran = lire("components/visite/visite-guidee.tsx");

  test("montée une fois, dans le gabarit racine, sous la session", () => {
    assert.match(lire("app/layout.tsx"), /<AuthProvider>\s+\{children\}[\s\S]*?<VisiteGuidee \/>[\s\S]*?<LanceurDeGuides \/>\s+<\/AuthProvider>/);
  });

  test("⚠️  sans savoir ce qui a été vu, rien n'est proposé", () => {
    // Fermé à cet espace, incertain, injoignable : la même réponse, « rien ».
    const client = lire("components/visite/suivi-client.ts");
    assert.match(client, /if \(d\?\.ferme\) \{\s+ferme = true;\s+return null;\s+\}\s+if \(!d \|\| d\.incertain \|\| !Array\.isArray\(d\.vues\)\) return null;/);
    assert.match(ecran, /void suiviDesVisites\(\)\.then\(\(recu\) => \{\s+if \(annule \|\| recu === null\) return;/);
    assert.match(ecran, /if \(status !== "authenticated" \|\| vues === null \|\| visite !== null\) return;/);
    assert.match(ecran, /if \(status !== "authenticated" \|\| vues !== null \|\| !cheminAVisite\(VISITES, chemin\)\) return;/);
  });

  test("une visite proposée d'office ne l'est qu'une fois par onglet ; demandée, elle se rejoue", () => {
    assert.match(ecran, /const voulue = demande === aJouer\.id;\s+if \(!voulue && proposees\.current\.has\(aJouer\.id\)\) return;/);
    // L'adresse est nettoyée : sinon la visite reprendrait à chaque fois qu'on la termine.
    assert.match(ecran, /adresse\.searchParams\.delete\("visite"\);\s+window\.history\.replaceState\(null, "", adresse\);/);
  });

  test("⚠️  « Enregistrer » refusé : la vitre se lève, l'écran dit ce qui manque", () => {
    // Sans cela, un champ obligatoire oublié laissait la personne devant un
    // formulaire flouté, où elle ne pouvait rien corriger.
    // Au bouton, pas à la montre : occupé (« Enregistrement… »), on attend ;
    // redevenu cliquable sur le même écran, c'est un refus.
    assert.match(ecran, /const occupe = cible\.matches\(":disabled"\)/);
    assert.match(ecran, /if \(!occupe && Date\.now\(\) - debut >= DEPART_REFUSE_MS\) \{\s+window\.clearInterval\(veille\);\s+setRefuse\(true\);/);
    assert.match(ecran, /\{refuse \? null : \(/);
    assert.match(ecran, /"Il manque quelque chose"/);
    // L'étape suivante repart avec sa vitre.
    assert.match(ecran, /setPosition\(null\);\s+setRefuse\(false\);/);
  });

  test("une cible poussée hors de l'écran pendant qu'il se pose y est ramenée — jamais ensuite", () => {
    assert.match(ecran, /if \(Date\.now\(\) - trouveeLe\.current < MISE_EN_PLACE_MS && \(r\.y < 0 \|\| r\.y \+ r\.hauteur > window\.innerHeight\)\) \{\s+cible\.scrollIntoView/);
    assert.match(ecran, /const MISE_EN_PLACE_MS = 2_500;/);
  });

  test("une liste de choix ouverte dans la cible fait partie de ce qu'on montre", () => {
    assert.match(ecran, /el\.querySelectorAll<HTMLElement>\('\[role="listbox"\]'\)/);
    assert.match(ecran, /ouvertures\?\.observe\(cible, \{ childList: true, subtree: true \}\);/);
  });

  test("on regarde sans toucher ; seule une étape à faire laisse la cible libre", () => {
    assert.match(ecran, /\{etape\?\.avance === "suivant" \? \(\s+<div aria-hidden className="fixed z-\[201\]"/);
    // Un bouton grisé ne se demande pas : « Suivant » prend sa place.
    assert.match(ecran, /const aLaPersonne = \(etape\?\.avance === "clic" && !inactive\) \|\| etape\?\.avance === "depart";/);
    assert.match(ecran, /setInactive\(cible\.matches\(":disabled, \[aria-disabled='true'\]"\)\);/);
    assert.match(ecran, /if \(e\.target instanceof Node && cible\.contains\(e\.target\)\) avancer\(\);/);
    assert.match(ecran, /document\.addEventListener\("click", surClic, true\);/);
  });

  test("« Suivant » attend qu'on ait écrit ; l'enregistrement attend que l'écran change", () => {
    assert.match(ecran, /disabled=\{etape\?\.avance === "saisie" && !saisi\}/);
    assert.match(ecran, /if \(etape\?\.avance !== "depart" \|\| cheminDeLEtape\.current === null\) return;\s+if \(chemin === cheminDeLEtape\.current\) return;/);
  });

  test("la conclusion note « faite » ; fermer avant note « passee » ; une cible absente ne laisse personne en plan", () => {
    assert.match(ecran, /if \(estLaConclusion\(visite, rang \+ 1\)\) \{[\s\S]*?if \(montrees\.current === 0\) \{\s+surFermeture\(\);\s+return;\s+\}[\s\S]*?surIssue\("faite"\);\s+\}/);
    assert.match(ecran, /const passer = useCallback\(\(\) => \{\s+surIssue\("passee"\);\s+surFermeture\(\);/);
    assert.match(ecran, /const suivante = visite\.etapes\[rang \+ 1\];\s+if \(sansCible\(etape, suivante !== undefined && trouverCible\(suivante\) !== null\) === "suite"\) avancer\(\);\s+else \{\s+surIssue\("passee"\);\s+setImpossible\(true\);/);
    assert.match(ecran, /La visite s'arrête ici/);
  });

  test("une cible absente : on passe ce qu'on voulait montrer, et ce qui est déjà fait ; sinon on s'arrête", () => {
    const etape = (avance: Visite["etapes"][number]["avance"]) => ({ cible: "x", titre: "x", texte: "y", avance });
    // Montrer ce qui n'existe pas chez cette personne : la suite.
    assert.equal(sansCible(etape("suivant"), false), "suite");
    // Un champ à remplir que ce métier n'affiche pas : la suite aussi.
    assert.equal(sansCible(etape("remplir"), false), "suite");
    // ⚠️  Faire cliquer ce qui a déjà été cliqué — le panneau de l'assistant
    //     était ouvert avant la visite, son bouton n'est plus là : la suite.
    assert.equal(sansCible(etape("clic"), true), "suite");
    // Un bouton qui manque à ce compte, et rien derrière : on le dit.
    assert.equal(sansCible(etape("clic"), false), "arret");
    // Écrire ou enregistrer ne se « passe » jamais : la fiche ne serait pas créée.
    assert.equal(sansCible(etape("saisie"), true), "arret");
    assert.equal(sansCible(etape("depart"), true), "arret");
  });

  test("⚠️  une visite ne se propose pas sur un écran qui n'a rien à montrer", () => {
    // Une messagerie sans boîte, un outil hors forfait : « Commencer » ne mènerait nulle part.
    assert.match(ecran, /const surPlace = aJouer\.ouvre === undefined \|\| chemin === aJouer\.ouvre;/);
    assert.match(ecran, /if \(!voulue && surPlace && premiere && ciblesDe\(premiere\)\.length > 0 && !trouverCible\(premiere\)\) \{\s+if \(Date\.now\(\) - debut < ATTENTE_PROPOSITION_MS\) minuterie = window\.setTimeout\(proposer, 300\);\s+return;\s+\}\s+proposees\.current\.add\(aJouer\.id\);/);
  });

  test("on n'attend longtemps une cible qu'après un changement d'écran", () => {
    assert.match(ecran, /const apresNavigation = rang === 0 \? visite\.ouvre !== undefined : precedente === "clic" \|\| precedente === "depart";\s+const attente = apresNavigation \? ATTENTE_CIBLE_MS : ATTENTE_SUR_PLACE_MS;/);
    assert.match(ecran, /if \(Date\.now\(\) - debut > attente\) \{/);
    assert.match(ecran, /const ATTENTE_SUR_PLACE_MS = 2_000;/);
  });

  test("l'explication s'affiche sous le texte, et seulement quand l'étape en a une", () => {
    assert.match(ecran, /\{etape\?\.explication \? \(\s+<p className="mt-3 flex items-start gap-2 rounded-xl bg-accent-soft[^>]+>\s+<Lightbulb[^>]+\/>\s+<span>\{etape\.explication\}<\/span>/);
  });

  test("le geste part de sa liste : « Commencer » y emmène", () => {
    assert.match(ecran, /if \(visite\.ouvre && chemin !== visite\.ouvre\) router\.push\(visite\.ouvre\);\s+avancer\(\);/);
    // En route, le bouton « Nouveau » d'une AUTRE liste n'est pas pris pour le sien.
    assert.match(ecran, /const enRoute = rang === 0 && visite\.ouvre !== undefined && window\.location\.pathname !== visite\.ouvre;\s+const el = enRoute \? null : trouverCible\(etape\);/);
  });

  test("la visite et le menu posent la même question au serveur, une seule fois ; un « rien » n'est pas gardé", () => {
    const client = lire("components/visite/suivi-client.ts");
    assert.match(client, /if \(enCours\) return enCours;/);
    // ⚠️  « Fermé » est gardé pour la page : sinon chaque écran de chaque client d'un espace fermé rappellerait le serveur.
    assert.match(client, /if \(ferme\) return Promise\.resolve\(null\);\s+if \(enCours\) return enCours;/);
    assert.equal((client.match(/fetch\("\/api\/visites"\)/g) ?? []).length, 1);
    assert.match(client, /if \(recu === null && enCours === demande\) enCours = null;/);
    assert.ok(!ecran.includes('fetch("/api/visites")\n'), "la visite ne lit plus de son côté");
  });

  test("⚠️  le menu ne montre l'entrée que là où les visites sont ouvertes", () => {
    const menu = lire("components/shell/user-menu.tsx");
    assert.match(menu, /if \(!annule\) setVisiteOuverte\(recu !== null\);/);
    assert.match(menu, /\{visiteOuverte \? \(\s+<Link\s+href=\{`\/apps\?visite=\$\{VISITE_ACCUEIL\}`\}/);
  });

  test("le menu propose de la revoir, même quand on est déjà sur l'accueil", () => {
    const menu = lire("components/shell/user-menu.tsx");
    assert.match(menu, /href=\{`\/apps\?visite=\$\{VISITE_ACCUEIL\}`\}/);
    assert.match(menu, /if \(chemin !== "\/apps"\) return;\s+e\.preventDefault\(\);\s+demanderVisite\(VISITE_ACCUEIL\);/);
    assert.match(menu, /Visite guidée/);
  });

  test("les cinq repères de l'accueil sont posés là où la visite les attend", () => {
    for (const repere of ["accueil-logiciels", "accueil-ia", "accueil-navigation", "accueil-barre", "accueil-credits", "accueil-menu"]) {
      assert.ok(reperes.has(repere), repere);
    }
    assert.match(lire("components/ui/barre-mobile.tsx"), /data-visite=\{visite\}/);
  });
});

/** Une visite inventée ne se glisse pas dans la liste par mégarde. */
const _controle: readonly Visite[] = VISITES;
void _controle;
