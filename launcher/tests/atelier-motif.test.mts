import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { motifLisible } from "@/lib/atelier/motif";

/**
 * Ce qu'une personne lit quand un outil de l'atelier échoue.
 *
 * Le fil affichait le message d'exception tel quel. Constaté par le
 * propriétaire sur une vraie conversation :
 *
 *     Lire la liste des « Customer » — Frappe a répondu 417 —
 *     frappe.exceptions.DataError: Champ non autorisé dans la requête: email
 *
 * ⚠️  Ces tests vérifient AUSSI que le message brut continue de partir au
 *     modèle. Adoucir ce qu'il reçoit le priverait de l'information qui lui
 *     permet de se corriger — dans la conversation ci-dessus, il a relu la
 *     structure du document puis relancé sa requête, et le travail a abouti.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(RACINE, relatif), "utf8");

describe("le motif d'échec affiché", () => {
  test("le cas constaté : ni code HTTP, ni classe d'exception", () => {
    const brut =
      "Frappe a répondu 417 — frappe.exceptions.DataError: Champ non autorisé dans la requête: email";
    const lisible = motifLisible(brut);

    assert.equal(lisible, "Champ non autorisé dans la requête: email.");
    assert.ok(!lisible.includes("417"), "le code HTTP ne doit pas rester");
    assert.ok(!lisible.includes("frappe.exceptions"), "la classe Python ne doit pas rester");
  });

  test("un refus de droits dit ce qu'il faut comprendre, pas ce que Frappe raconte", () => {
    const lisible = motifLisible(
      "Frappe a répondu 403 — frappe.exceptions.PermissionError: Insufficient Permission for Sales Invoice",
    );
    assert.equal(lisible, "Vous n'avez pas accès à cette information.");
  });

  test("les pannes passagères se disent relançables", () => {
    for (const code of [500, 502, 503]) {
      assert.match(motifLisible(`Frappe a répondu ${code} — boom`), /relancée/);
    }
    assert.match(motifLisible("Frappe a répondu 429 — trop d'appels"), /relancée/);
  });

  test("un document absent le dit", () => {
    assert.equal(motifLisible("Frappe a répondu 404"), "Ce document n'existe pas.");
  });

  test("une trace Python ne garde que sa dernière ligne utile", () => {
    const brut = [
      "Frappe a répondu 417 — Traceback (most recent call last):",
      '  File "/home/frappe/apps/frappe/frappe/model/db_query.py", line 120, in execute',
      "    raise DataError",
      "frappe.exceptions.ValidationError: La date de fin précède la date de début",
    ].join("\n");
    assert.equal(motifLisible(brut), "La date de fin précède la date de début.");
  });

  test("un message déjà écrit pour un humain traverse intact", () => {
    // Les refus de portée (`OutilRefuseError`) sont rédigés dans le registre :
    // les réécrire les abîmerait.
    const refus = "Ce type de document ne fait pas partie de ce que je peux modifier";
    assert.equal(motifLisible(refus), `${refus}.`);
    assert.equal(motifLisible("Solde de crédits insuffisant."), "Solde de crédits insuffisant.");
  });

  test("rien de présentable ne laisse jamais un résidu technique", () => {
    assert.equal(motifLisible(""), "L'opération n'a pas abouti.");
    assert.equal(motifLisible("Frappe a répondu 417"), "L'opération a été refusée.");
    // Un détail réduit à un identifiant ne dit rien à personne.
    assert.equal(
      motifLisible("Frappe a répondu 400 — frappe.exceptions.DataError: OperationalError"),
      "L'opération a été refusée.",
    );
  });

  test("chaque motif est une phrase — majuscule et point final", () => {
    for (const brut of [
      "Frappe a répondu 417 — frappe.exceptions.DataError: champ inconnu",
      "quelque chose a échoué",
      "Frappe a répondu 404 — document introuvable",
    ]) {
      const m = motifLisible(brut);
      assert.match(m, /^[A-ZÀ-Ý]/, `« ${m} » devrait commencer par une majuscule`);
      assert.match(m, /[.!?…]$/, `« ${m} » devrait finir par un point`);
    }
  });
});

describe("ce que le modèle continue de recevoir", () => {
  const boucle = lire("src/lib/atelier/boucle.ts");

  test("le message BRUT est enregistré, le lisible ne sert qu'à l'écran", () => {
    // ⚠️  Si `outilResultat` portait un jour le texte adouci, le modèle perdrait
    //     le nom du champ refusé — et le rattrapage qui fait aboutir le travail
    //     cesserait de fonctionner, sans que rien ne le signale.
    assert.match(boucle, /outilResultat:\s*\{\s*erreur:\s*motifEchec\s*\}/);
    assert.match(boucle, /resume:\s*motifLisible\(motifEchec\)/);
  });

  test("un geste accordé qui échoue suit la même règle", () => {
    // La reprise après un accord exécute les gestes du lot : le brut y est
    // finalisé en base, le lisible part à l'écran.
    assert.match(boucle, /finaliser\(ctx\.tenantId, g\.id, "echec", \{ erreur: motif \}\)/);
    assert.match(boucle, /etat: "echec", resume: motifLisible\(motif\)/);
  });
});

describe("la consigne système de l'atelier", () => {
  // La consigne a quitté la boucle le 01/10/2026 : elle sert désormais aussi
  // aux assistants des logiciels, qui en reçoivent la même liste de règles.
  const source = lire("src/lib/atelier/consigne.ts");
  const consigne = source.slice(source.indexOf("export function consigneSysteme"));

  test("elle impose le vouvoiement", () => {
    // Tout le produit vouvoie — 57 occurrences contre 1 dans les e-mails. Un
    // agent qui tutoie sort du logiciel dans lequel il vit.
    assert.match(consigne, /VOUVOIE/);
  });

  test("elle interdit de promettre une récurrence qu'aucun outil ne sait créer", () => {
    // L'atelier n'a que cinq outils, aucun ne planifie. Proposer « je m'en
    // charge chaque lundi » est une promesse que personne ne verrait tomber.
    const outils = lire("src/lib/atelier/outils/index.ts");
    assert.ok(
      !/creer_tache|planifier|recurrence/i.test(outils),
      "un outil de planification est apparu — la règle 11 est à revoir",
    );
    assert.match(consigne, /Le refaire automatiquement/);
  });

  test("elle exige de signaler ce qui n'a pas pu être livré", () => {
    assert.match(consigne, /tu le DIS/);
  });

  test("elle interdit les textes à trous", () => {
    assert.match(consigne, /\[nom\]/);
  });

  test("elle interdit d'annoncer plus que ce que les listes blanches permettent", () => {
    // L'agent écrivait « Lire : … et tout autre document de l'entreprise » et
    // « Créer : … ou tout autre document interne ». Or `atelier/registre.ts`
    // porte deux listes FERMÉES : 27 types lisibles, 27 écrivables dont 13
    // sous validation. La promesse tombe au premier essai.
    assert.match(consigne, /tout autre document/);
    assert.match(consigne, /listes FERMÉES/);
  });

  test("elle interdit de nommer la technologie au client", () => {
    // « directement dans votre ERP Frappe » : le nom n'apparaît nulle part
    // dans les pages publiques hors mentions légales. Le client achète NØDE OS.
    assert.match(consigne, /Tu ne nommes jamais la technologie/);
  });
});

describe("le texte de l'agent est RENDU, pas affiché en source", () => {
  const atelier = lire("src/app/autopilot/page.tsx");

  test("l'atelier passe par le même composant que la conversation", () => {
    // ⚠️  LE DÉFAUT PRINCIPAL, signalé par le propriétaire. L'atelier rendait
    //     la réponse du modèle dans un `whitespace-pre-wrap` : un modèle écrit
    //     du markdown, donc la personne lisait « **Lire** : les devis… » avec
    //     ses astérisques, sur toute la hauteur du message. La conversation
    //     rendait déjà correctement — c'était un écran sur deux.
    //
    // Depuis le 01/10/2026 le fil est rendu par `FilAgent`, commun à l'atelier
    // et aux assistants : l'écran lui passe SON rendu, et le fil l'applique au
    // texte de l'agent.
    assert.match(atelier, /rendreTexte=\{\(texte\) => <FormattedResponse content=\{texte\} \/>\}/);
    const fil = lire("src/components/ia/fil-agent.tsx");
    assert.match(fil, /bloc\.genre === "agent"[\s\S]{0,400}rendreTexte\(bloc\.texte\)/);
    const blocAgent = fil.slice(fil.indexOf('bloc.genre === "agent"'), fil.indexOf('bloc.genre === "erreur"'));
    assert.ok(
      !/className=[^>]*whitespace-pre-wrap/.test(blocAgent),
      "le texte de l'agent est de nouveau affiché en source",
    );
  });

  test("le composant de rendu est partagé, pas recopié", () => {
    // Quatre copies de `RetourAuHub` avaient déjà coûté trois occasions de
    // corriger l'une en oubliant les autres.
    const partage = "src/components/ui/reponse-formatee.tsx";
    assert.ok(lire(partage).includes("export function FormattedResponse"));
    for (const ecran of [
      "src/app/autopilot/page.tsx",
      "src/components/conversation/node-workspace.tsx",
    ]) {
      assert.match(lire(ecran), /@\/components\/ui\/reponse-formatee/, ecran);
    }
  });
});
