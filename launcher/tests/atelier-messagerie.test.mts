import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { demandeDeMessages, jourDemande, listeDeMessages } from "@/lib/atelier/outils/messagerie";
import { outilParNom } from "@/lib/atelier/registre";
import { filtresListe } from "@/lib/mail/messages";

/**
 * « Résume-moi les messages reçus aujourd'hui. »
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Comparaison des modèles du 04/10/2026 : à cette demande, les trois modèles les
 * plus capables ont passé la date du jour dans « recherche ». La recherche lit
 * l'objet, l'expéditeur et le destinataire — aucun message ne s'appelle
 * « 2026-10-04 » — et l'assistant a répondu « aucun message reçu aujourd'hui »
 * devant une boîte qui en contenait deux.
 *
 * Ce défaut ne dépend pas du modèle, et il se corrige donc sans lui : l'outil
 * sait désormais ce qu'est une date, quel que soit le paramètre où elle arrive ;
 * et quand une recherche par MOT ne trouve rien, le résultat dit lui-même que
 * cela ne prouve pas qu'il n'y a rien.
 */

const AUJOURDHUI = "2026-10-05";

describe("un jour, sous toutes ses écritures", () => {
  test("celle des filtres, la française, et les deux mots qu'un modèle passe tels quels", () => {
    assert.equal(jourDemande("2026-10-04", AUJOURDHUI), "2026-10-04");
    assert.equal(jourDemande("2026-10-04 08:12", AUJOURDHUI), "2026-10-04");
    assert.equal(jourDemande("2026-10-04T08:12:00Z", AUJOURDHUI), "2026-10-04");
    assert.equal(jourDemande("04/10/2026", AUJOURDHUI), "2026-10-04");
    assert.equal(jourDemande("4/10/2026", AUJOURDHUI), "2026-10-04");
    assert.equal(jourDemande("aujourd'hui", AUJOURDHUI), "2026-10-05");
    assert.equal(jourDemande("Aujourd’hui", AUJOURDHUI), "2026-10-05");
    assert.equal(jourDemande("hier", AUJOURDHUI), "2026-10-04");
    // Hier, un premier du mois : la veille est dans le mois d'avant.
    assert.equal(jourDemande("hier", "2026-10-01"), "2026-09-30");
  });

  test("⚠️  ce qui n'est pas un jour reste un mot à chercher", () => {
    for (const mot of ["facturation", "Plomberie Henry", "henry@plomberie-henry.fr", "DEV-2026-00057", "2026", "octobre", "", null, undefined]) {
      assert.equal(jourDemande(mot, AUJOURDHUI), null, String(mot));
    }
    assert.equal(jourDemande("2026-02-30", AUJOURDHUI), null, "la forme d'une date n'en fait pas une");
    assert.equal(jourDemande("31/04/2026", AUJOURDHUI), null);
  });
});

describe("ce que l'outil comprend de la demande", () => {
  test("⚠️  une date passée dans « recherche » devient une PÉRIODE — et n'est plus cherchée comme un mot", () => {
    // L'appel exact des trois modèles, le 04/10/2026.
    assert.deepEqual(demandeDeMessages({ vue: "reception", recherche: "2026-10-04", limite: 30 }, AUJOURDHUI), {
      limite: 30,
      vue: "reception",
      recherche: null,
      depuis: "2026-10-04",
      jusqua: "2026-10-04",
    });
    assert.deepEqual(demandeDeMessages({ recherche: "aujourd'hui" }, AUJOURDHUI), {
      limite: 15,
      vue: "reception",
      recherche: null,
      depuis: "2026-10-05",
      jusqua: "2026-10-05",
    });
  });

  test("un mot reste un mot ; la période se donne à part", () => {
    assert.deepEqual(demandeDeMessages({ recherche: " facturation ", depuis: "2026-10-01", vue: "envoyes" }, AUJOURDHUI), {
      limite: 15,
      vue: "envoyes",
      recherche: "facturation",
      depuis: "2026-10-01",
      jusqua: null,
    });
    // Une période donnée ET une date en recherche : la période donnée gagne.
    const d = demandeDeMessages({ recherche: "2026-10-04", depuis: "2026-10-01", jusqu_a: "03/10/2026" }, AUJOURDHUI);
    assert.deepEqual([d.recherche, d.depuis, d.jusqua], [null, "2026-10-01", "2026-10-03"]);
  });

  test("des bornes à l'envers sont remises dans l'ordre ; une limite folle est ramenée", () => {
    const d = demandeDeMessages({ depuis: "2026-10-04", jusqu_a: "2026-10-01", limite: 500 }, AUJOURDHUI);
    assert.deepEqual([d.depuis, d.jusqua, d.limite], ["2026-10-01", "2026-10-04", 30]);
    assert.equal(demandeDeMessages({ limite: "trois" }, AUJOURDHUI).limite, 15);
    assert.equal(demandeDeMessages({ depuis: "la semaine dernière" }, AUJOURDHUI).depuis, null, "une période incomprise n'est pas inventée");
  });

  test("l'outil déclare la période au modèle, et lui dit de ne pas la chercher comme un mot", () => {
    const outil = outilParNom("lister_messages");
    const proprietes = (outil?.parametres as { properties: Record<string, { description?: string }> }).properties;
    assert.deepEqual(Object.keys(proprietes), ["recherche", "depuis", "jusqu_a", "vue", "limite"]);
    assert.match(proprietes.recherche.description ?? "", /JAMAIS une date/);
    assert.equal(outil?.apercu({ recherche: "2026-10-04" }), "Lire les messages reçus du 04/10/2026");
    assert.equal(outil?.apercu({ recherche: "facturation" }), "Chercher « facturation » dans la messagerie");
    assert.equal(outil?.apercu({}), "Lire les derniers messages reçus");
    assert.equal(outil?.apercu({ vue: "envoyes", depuis: "2026-10-01" }), "Lire les messages envoyés depuis le 01/10/2026");
  });
});

describe("ce que la messagerie filtre", () => {
  const base = { comptes: ["contact"], vue: "reception" as const };
  const surLaDate = (f: unknown[]) => f.filter((x) => Array.isArray(x) && x[0] === "communication_date");

  test("la journée entière, bornes incluses", () => {
    assert.deepEqual(surLaDate(filtresListe({ ...base, depuis: "2026-10-04", jusqua: "2026-10-04" })), [
      ["communication_date", ">=", "2026-10-04 00:00:00"],
      ["communication_date", "<=", "2026-10-04 23:59:59"],
    ]);
    assert.deepEqual(surLaDate(filtresListe({ ...base, depuis: "2026-10-01" })), [["communication_date", ">=", "2026-10-01 00:00:00"]]);
  });

  test("⚠️  sans période, RIEN ne change pour l'écran ; une valeur malformée est ignorée", () => {
    assert.deepEqual(surLaDate(filtresListe(base)), []);
    assert.deepEqual(surLaDate(filtresListe({ ...base, depuis: "hier", jusqua: "2026-10-04'; --" })), []);
    // Et le cloisonnement par boîtes reste le premier filtre, période ou non.
    assert.deepEqual(filtresListe({ ...base, depuis: "2026-10-04" })[2], ["email_account", "in", ["contact"]]);
  });
});

describe("ce que le modèle lit du résultat", () => {
  const message = { identifiant: "COMM-1", objet: "Votre devis", sens: "reçu", de: "Henry <henry@plomberie-henry.fr>", date: "2026-10-04 08:12" };

  test("la période retenue est DITE — même quand la date était arrivée par « recherche »", () => {
    const d = demandeDeMessages({ recherche: "2026-10-04" }, AUJOURDHUI);
    const r = listeDeMessages([message], d);
    assert.equal((r.donnee as { periode?: string }).periode, "du 04/10/2026");
    assert.equal(r.resume, "1 message lu du 04/10/2026.");
    assert.match((r.donnee as { conseil?: string }).conseil ?? "", /lire_message/);
  });

  test("⚠️  un MOT qui ne trouve rien ne prouve pas qu'il n'y a rien : la suite est dite", () => {
    const r = listeDeMessages([], demandeDeMessages({ recherche: "service facturation" }, AUJOURDHUI));
    const conseil = (r.donnee as { conseil?: string }).conseil ?? "";
    assert.match(conseil, /Aucun message ne porte « service facturation »/);
    assert.match(conseil, /relance « lister_messages » SANS « recherche »/);
    assert.equal(r.resume, "Aucun message ne porte « service facturation ».");
    assert.equal((r.donnee as { nombre: number }).nombre, 0);
  });

  test("une journée vide, elle, EST une absence : aucun conseil ne la met en doute", () => {
    const r = listeDeMessages([], demandeDeMessages({ depuis: "aujourd'hui", jusqu_a: "aujourd'hui" }, AUJOURDHUI));
    assert.equal("conseil" in (r.donnee as object), false);
    assert.equal(r.resume, "Aucun message ne correspond du 05/10/2026.");
    // Et les échanges d'une fiche gardent leurs propres phrases.
    assert.equal(listeDeMessages([], { fiche: { type_document: "CRM Lead", identifiant: "L-1" } }).resume, "Aucun échange rattaché à cette fiche.");
  });
});
