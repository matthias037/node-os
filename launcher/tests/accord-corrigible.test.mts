import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  accordSur,
  appliquerEvenement,
  attendUnAccord,
  consigneDuTour,
  corrigeDesGestes,
  depuisFil,
  gesteRetouche,
  resultatRemplace,
  type BlocAgent,
  type MessageDuFil,
} from "@/lib/atelier/fil";
import { champsModifiables, retoucher, type Outil } from "@/lib/atelier/registre";
import { jetonsNonResolus, PiiShield } from "@/lib/privacy/pii";

/**
 * Corriger une proposition avant de l'accepter — sa demande du 17/10/2026 :
 * « la réponse est très bien, malheureusement je ne peux plus parler à l'agent,
 * je suis obligé d'accepter ou refuser ».
 *
 * Ce que ces tests protègent, côté écran et côté règles pures : une carte
 * remplacée ne s'accepte plus (ni ici, ni depuis un autre onglet), la consigne
 * corrigée garde la demande qu'elle corrige, une retouche à la main ne touche
 * que l'objet et le texte, et un jeton de protection non rendu se reconnaît.
 */

const geste = (id: string, statut: string, resultat: unknown = null): MessageDuFil => ({
  id,
  role: "outil",
  contenu: "",
  outilNom: "envoyer_email",
  outilStatut: statut,
  outilResultat: resultat,
  apercu: `Envoyer à ${id}@x.fr`,
  titre: "Envoyer un e-mail",
  details: [{ libelle: "Objet", valeur: "Bonjour" }],
});
const dit = (id: string, contenu: string): MessageDuFil => ({
  id,
  role: "user",
  contenu,
  outilNom: null,
  outilStatut: null,
  outilResultat: null,
});

describe("la carte remplacée par une correction", () => {
  test("à l'écran : elle s'éteint, et plus rien n'attend d'accord", () => {
    let blocs: BlocAgent[] = [];
    for (const id of ["g1", "g2"]) {
      blocs = appliquerEvenement(blocs, { type: "validation", messageId: id, nom: "envoyer_email", titre: "", apercu: id, details: [] });
    }
    assert.equal(attendUnAccord(blocs), true);
    blocs = [...blocs, { genre: "moi", texte: "Ajoute le lien du site." }];
    for (const id of ["g1", "g2"]) blocs = appliquerEvenement(blocs, { type: "geste", messageId: id, etat: "remplace" });
    assert.equal(attendUnAccord(blocs), false);
    // La nouvelle carte est une AUTRE carte, sous la correction.
    blocs = appliquerEvenement(blocs, { type: "validation", messageId: "g3", nom: "envoyer_email", titre: "", apercu: "g3", details: [] });
    const lots = blocs.filter((b) => b.genre === "lot");
    assert.equal(lots.length, 2);
    assert.deepEqual(lots[0].genre === "lot" && lots[0].gestes.map((g) => g.etat), ["remplace", "remplace"]);
    assert.deepEqual(lots[1].genre === "lot" && lots[1].gestes.map((g) => g.etat), ["attente"]);
  });

  test("relue : la carte caduque reste UNE carte, et la nouvelle se propose à part", () => {
    const blocs = depuisFil([
      dit("u1", "Écris aux pistes de Bayeux."),
      geste("g1", "refuse", resultatRemplace()),
      geste("g2", "refuse", resultatRemplace()),
      dit("u2", "Ajoute le lien du site."),
      geste("g3", "en_attente"),
    ]);
    assert.deepEqual(
      blocs.map((b) => (b.genre === "lot" ? `lot:${b.gestes.map((g) => g.etat).join(",")}` : b.genre)),
      ["moi", "lot:remplace,remplace", "moi", "lot:attente"],
    );
  });

  test("un geste écarté par un refus ordinaire n'est pas « remplacé »", () => {
    const blocs = depuisFil([dit("u1", "Écris."), geste("g1", "refuse", { refuse: "Non." })]);
    assert.equal(blocs[1].genre, "outil");
  });

  test("accepter une carte remplacée, depuis un autre onglet : ni accord, ni refus de la nouvelle", () => {
    assert.deepEqual(accordSur(["g3"], ["g1", "g2"]), { perime: true });
    assert.deepEqual(accordSur(["g3", "g4"], ["g3"]), { gestes: ["g3"] });
    // Rien de coché reste un refus — c'est la route qui le décide.
    assert.deepEqual(accordSur(["g3"], []), { gestes: [] });
    assert.equal(accordSur(["g3"], undefined), null);
  });
});

describe("la consigne d'une correction garde la demande qu'elle corrige", () => {
  const fil = [
    dit("u1", "Fais un mail de prospection pour les pistes de Bayeux, et quand le mail est envoyé mets-les en orange."),
    geste("g1", "refuse", resultatRemplace()),
    dit("u2", "Rajoute le lien de notre site web node-tech.eu dans tous les mails."),
  ];

  test("les gardes lisent la demande ET la correction", () => {
    const c = consigneDuTour(fil);
    assert.match(c, /mail de prospection/);
    assert.match(c, /node-tech\.eu/);
    assert.equal(corrigeDesGestes(fil, 2), true);
  });

  test("deux corrections de suite remontent jusqu'à la demande", () => {
    const deux = [...fil, geste("g2", "refuse", resultatRemplace()), dit("u3", "Change l'objet.")];
    const c = consigneDuTour(deux);
    assert.match(c, /prospection/);
    assert.match(c, /node-tech/);
    assert.match(c, /Change l'objet/);
  });

  test("après un refus ordinaire, la consigne suivante est une nouvelle demande", () => {
    const f = [dit("u1", "Écris aux pistes."), geste("g1", "refuse", { refuse: "Non." }), dit("u2", "Combien de devis ?")];
    assert.equal(consigneDuTour(f), "Combien de devis ?");
    assert.equal(corrigeDesGestes(f, 2), false);
  });
});

describe("retoucher un message à la main", () => {
  const outil = {
    nom: "envoyer_email",
    modifiables: [
      { champ: "objet", libelle: "Objet", longueurMax: 30 },
      { champ: "message", libelle: "Message", multiligne: true, longueurMax: 200 },
    ],
  } as unknown as Outil;
  const params = { destinataires: "a@x.fr", expediteur: "moi@x.fr", objet: "Bonjour", message: "Texte." };

  test("l'objet et le texte changent, le destinataire et la boîte jamais", () => {
    const r = retoucher(outil, params, { objet: "Nouvel objet", destinataires: "pirate@y.fr", expediteur: "autre@x.fr" });
    assert.ok("params" in r);
    assert.deepEqual(r.params, { ...params, objet: "Nouvel objet" });
  });

  test("vide, trop long, pas un texte, rien de changé : refusé", () => {
    assert.ok("refus" in retoucher(outil, params, { message: "   " }));
    assert.ok("refus" in retoucher(outil, params, { objet: "x".repeat(31) }));
    assert.ok("refus" in retoucher(outil, params, { objet: 3 }));
    assert.ok("refus" in retoucher(outil, params, { objet: "Bonjour" }));
  });

  test("un outil sans champ retouchable ne se retouche pas", () => {
    assert.ok("refus" in retoucher({ nom: "creer_document" } as unknown as Outil, params, { objet: "x" }));
  });

  test("la carte reçoit les valeurs enregistrées", () => {
    assert.deepEqual(
      champsModifiables(outil, params).map((c) => [c.champ, c.valeur]),
      [
        ["objet", "Bonjour"],
        ["message", "Texte."],
      ],
    );
  });

  test("la carte montre ce que le SERVEUR a rendu, seulement sur le geste retouché, seulement s'il attend", () => {
    let blocs: BlocAgent[] = [];
    for (const id of ["g1", "g2"]) {
      blocs = appliquerEvenement(blocs, { type: "validation", messageId: id, nom: "envoyer_email", titre: "", apercu: id, details: [{ libelle: "Objet", valeur: "Avant" }] });
    }
    blocs = gesteRetouche(blocs, "g1", { apercu: "g1 retouché", details: [{ libelle: "Objet", valeur: "Après" }] });
    const lot = blocs[0];
    assert.ok(lot.genre === "lot");
    assert.equal(lot.gestes[0].apercu, "g1 retouché");
    assert.equal(lot.gestes[0].details[0].valeur, "Après");
    assert.equal(lot.gestes[1].details[0].valeur, "Avant");
    // Un geste déjà tranché ne bouge plus.
    const tranche = appliquerEvenement(blocs, { type: "geste", messageId: "g2", etat: "fait" });
    const apres = gesteRetouche(tranche, "g2", { apercu: "non", details: [] });
    assert.ok(apres[0].genre === "lot" && apres[0].gestes[1].apercu === "g2");
  });
});

describe("un jeton de protection que le démasquage n'a pas rendu", () => {
  test("se reconnaît sous ses formes, et rien d'autre", () => {
    assert.deepEqual(jetonsNonResolus('{"destinataires":"__PII_EMAIL_102__"}'), ["__PII_EMAIL_102__"]);
    assert.deepEqual(jetonsNonResolus("appelez le [PII_PHONE_3]"), ["[PII_PHONE_3]"]);
    assert.deepEqual(jetonsNonResolus("Bonjour, voici notre site node-tech.eu."), []);
  });

  test("un jeton posé par le bouclier du tour est rendu ; un autre numéro reste un jeton", () => {
    const shield = new PiiShield();
    const masque = shield.mask("contact@gazette.fr et 02 31 55 01 01");
    assert.equal(masque, "__PII_EMAIL_1__ et __PII_PHONE_2__");
    assert.deepEqual(jetonsNonResolus(shield.unmask('{"a":"__PII_EMAIL_1__"}')), []);
    // Le type d'un autre, ou un numéro que ce tour n'a pas posé : non rendus.
    assert.deepEqual(jetonsNonResolus(shield.unmask('{"a":"__PII_EMAIL_2__"}')), ["__PII_EMAIL_2__"]);
    assert.deepEqual(jetonsNonResolus(shield.unmask('{"a":"__PII_EMAIL_102__"}')), ["__PII_EMAIL_102__"]);
  });
});
