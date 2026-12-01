import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  cleDuVisiteur,
  lignesDuCourriel,
  lireDemandeAgence,
  messageDiscord,
  origineAdmise,
  pageDOrigine,
  webhookDiscord,
  type Champs,
} from "@/lib/agence/contact";

/**
 * Le formulaire de node-tech.eu, reçu par node-os.fr (22/10/2026) : PHP retiré
 * de l'hébergement de l'agence après l'alerte d'Hostinger. Chaque garde de
 * contact.php doit tenir ici.
 */

const T0 = 1_800_000_000_000;

function champs(extra: Record<string, string | string[]> = {}): Champs {
  const base: Record<string, string | string[]> = {
    type: "professionnel",
    nom: "Jeanne Martin",
    email: "jeanne@exemple.fr",
    projet: "Audit de vos outils",
    message: "Nous voulons revoir nos outils de devis et de facturation.",
    site_web: "",
    ouverture: String(T0 - 10_000),
    envoi: String(T0),
    ...extra,
  };
  return new Map(Object.entries(base).map(([k, v]) => [k, Array.isArray(v) ? v : [v]]));
}

describe("origine", () => {
  test("node-tech.eu et www passent, le reste non", () => {
    assert.equal(origineAdmise("https://node-tech.eu", null), "https://node-tech.eu");
    assert.equal(origineAdmise("https://www.node-tech.eu", null), "https://www.node-tech.eu");
    assert.equal(origineAdmise(null, "https://node-tech.eu/contact?x=1"), "https://node-tech.eu");
    assert.equal(origineAdmise("null", "https://node-tech.eu/contact"), "https://node-tech.eu");
    assert.equal(origineAdmise("https://node-tech.eu.pirate.com", null), null);
    assert.equal(origineAdmise("http://node-tech.eu", null), null);
    assert.equal(origineAdmise(null, null), null);
  });
  test("la page d'origine n'est gardée que si elle est sur node-tech.eu", () => {
    assert.equal(pageDOrigine("https://node-tech.eu/contact"), "https://node-tech.eu/contact");
    assert.equal(pageDOrigine("https://ailleurs.fr/"), "");
  });
});

describe("robots : un succès, rien d'envoyé", () => {
  test("champ piège rempli, ou envoyé deux fois", () => {
    assert.deepEqual(lireDemandeAgence(champs({ site_web: "http://spam" }), T0), { ok: false, robot: true });
    assert.deepEqual(lireDemandeAgence(champs({ site_web: ["", ""] }), T0), { ok: false, robot: true });
  });
  test("moins de trois secondes", () => {
    assert.deepEqual(lireDemandeAgence(champs({ ouverture: String(T0 - 2000) }), T0), { ok: false, robot: true });
    assert.equal(lireDemandeAgence(champs({ ouverture: String(T0 - 3000) }), T0).ok, true);
  });
  test("sans script (pas d'horodatage), la demande est lue", () => {
    assert.equal(lireDemandeAgence(champs({ ouverture: "", envoi: "" }), T0).ok, true);
  });
});

describe("validation", () => {
  const erreur = (c: Champs) => {
    const l = lireDemandeAgence(c, T0);
    return !l.ok && !l.robot ? l.erreur : null;
  };
  test("une demande complète passe, nettoyée", () => {
    const l = lireDemandeAgence(champs({ nom: "  Jeanne \t Martin ", offres: ["nodeos", "sur-mesure"], prospection: "oui" }), T0);
    assert.ok(l.ok);
    assert.equal(l.demande.nom, "Jeanne Martin");
    assert.equal(l.demande.offres.length, 2);
    assert.equal(l.demande.prospection, true);
  });
  test("les listes sont fermées", () => {
    assert.match(erreur(champs({ projet: "Pirater" }))!, /Type de projet/);
    assert.match(erreur(champs({ budget: "1 €" }))!, /Budget/);
    assert.match(erreur(champs({ offres: ["autre"] }))!, /Ce qui vous intéresse/);
    assert.match(erreur(champs({ offres: ["__proto__"] }))!, /Ce qui vous intéresse/);
  });
  test("aucun saut de ligne ne peut entrer dans l'adresse (en-tête du courriel)", () => {
    assert.match(erreur(champs({ email: "a@b.fr\r\nBcc: x@y.fr" }))!, /adresse e-mail/);
    assert.match(erreur(champs({ email: "a@b.fr%0aBcc:x@y.fr" }))!, /adresse e-mail/);
    assert.match(erreur(champs({ email: "pas-une-adresse" }))!, /adresse e-mail/);
  });
  test("manques et longueurs", () => {
    assert.match(erreur(champs({ nom: "", message: "court" }))!, /votre nom.*20 caractères/);
    assert.match(erreur(champs({ message: "x".repeat(5001) }))!, /trop longue/);
    assert.match(erreur(champs({ nom: "x".repeat(121) }))!, /trop long/);
    assert.match(erreur(champs({ nom: ["a", "b"] }))!, /Nom complet/);
  });
});

describe("limite de débit", () => {
  test("une IPv6 compte par /64, une IPv4 seule, jamais en clair", () => {
    const a = cleDuVisiteur("2a01:cb00:1:2:aaaa::1", "sel");
    assert.equal(a, cleDuVisiteur("2a01:cb00:1:2:bbbb:cccc:dddd:eeee", "sel"));
    assert.notEqual(a, cleDuVisiteur("2a01:cb00:1:3::1", "sel"));
    assert.equal(cleDuVisiteur("::ffff:90.63.1.2", "sel"), cleDuVisiteur("90.63.1.2", "sel"));
    assert.notEqual(cleDuVisiteur("90.63.1.2", "sel"), cleDuVisiteur("90.63.1.3", "sel"));
    assert.doesNotMatch(cleDuVisiteur("90.63.1.2", "sel"), /90\.63/);
  });
});

describe("courriel et Discord", () => {
  const l = lireDemandeAgence(champs({ telephone: "06 00 00 00 00", budget: "Je ne sais pas encore" }), T0);
  assert.ok(l.ok);
  test("le courriel reprend toutes les réponses", () => {
    const texte = lignesDuCourriel(l.demande, new Date(T0), "https://node-tech.eu/contact").join("\n");
    for (const attendu of ["Jeanne Martin", "jeanne@exemple.fr", "06 00 00 00 00", "Audit de vos outils", "heure de Paris"]) {
      assert.ok(texte.includes(attendu), attendu);
    }
  });
  test("Discord ne reçoit aucune donnée personnelle ni saisie libre", () => {
    const json = JSON.stringify(messageDiscord(l.demande, new Date(T0)));
    for (const interdit of ["Jeanne", "jeanne@", "06 00", "devis et de facturation"]) assert.ok(!json.includes(interdit), interdit);
    assert.ok(json.includes("Audit de vos outils"));
  });
  test("le webhook n'est lu que s'il a la forme de Discord", () => {
    assert.equal(webhookDiscord({ AGENCE_DISCORD_WEBHOOK: "https://discord.com/api/webhooks/123/abc-DEF_9" }), "https://discord.com/api/webhooks/123/abc-DEF_9");
    assert.equal(webhookDiscord({ AGENCE_DISCORD_WEBHOOK: "https://evil.com/api/webhooks/1/a" }), null);
    assert.equal(webhookDiscord({}), null);
  });
});
