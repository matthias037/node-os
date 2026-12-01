import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  PERMISSIONS as P,
  DROITS_DE_SALON,
  DROITS_PAR_DEFAUT,
  TOUS_LES_DROITS,
  accordable,
  droitsDansSalon,
  droitsDeBase,
  normaliserDroits,
  possede,
} from "@/lib/discussions/permissions";
import {
  LONGUEUR_MESSAGE_MAX,
  normaliserContenu,
  normaliserNomRole,
  normaliserNomSalon,
} from "@/lib/discussions/validation";

/**
 * NØDE Discussions — le calcul des droits, la saisie, et les garde-fous de la
 * passerelle qu'aucun typage ne peut tenir.
 *
 * Les cas du calcul rejouent la documentation publique de Discord : l'ordre des
 * étapes y est ce qui ferme ou rouvre un salon, et une inversion ne se verrait
 * nulle part ailleurs qu'ici.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(RACINE, relatif), "utf8");

const salarie = (roles: number[] = [], toutLeMonde = DROITS_PAR_DEFAUT) => ({
  estProprietaire: false,
  toutLeMonde,
  roles,
});

/** Le corps d'une fonction de premier niveau, pour les garde-fous de source. */
function corpsDe(source: string, signature: string): string {
  const debut = source.indexOf(signature);
  assert.ok(debut >= 0, `« ${signature} » introuvable`);
  const fin = source.indexOf("\n}\n", debut);
  assert.ok(fin > debut, `fin de « ${signature} » introuvable`);
  return source.slice(debut, fin);
}

describe("le calcul des droits — l'algorithme de Discord", () => {
  test("le Dirigeant a tous les droits, même dans un salon fermé à tous", () => {
    const dirigeant = { estProprietaire: true, toutLeMonde: 0, roles: [] };
    assert.equal(droitsDeBase(dirigeant), TOUS_LES_DROITS);
    const ferme = { autorise: 0, refuse: DROITS_DE_SALON };
    assert.equal(droitsDansSalon(dirigeant, { toutLeMonde: ferme, membre: ferme }), TOUS_LES_DROITS);
  });

  test("la base cumule « tout le monde » et chacun des rôles portés", () => {
    assert.equal(droitsDeBase(salarie([P.GERER_MESSAGES, P.GERER_SALONS], P.VOIR_SALON)),
      P.VOIR_SALON | P.GERER_MESSAGES | P.GERER_SALONS);
  });

  test("ADMINISTRATEUR dans un rôle donne tout, et les exceptions n'y peuvent rien", () => {
    const admin = salarie([P.ADMINISTRATEUR], 0);
    assert.equal(droitsDeBase(admin), TOUS_LES_DROITS);
    const ferme = { autorise: 0, refuse: DROITS_DE_SALON };
    assert.equal(droitsDansSalon(admin, { toutLeMonde: ferme, roles: [ferme], membre: ferme }), TOUS_LES_DROITS);
  });

  test("refuser la vue à tout le monde puis l'autoriser à un rôle ferme le salon à tous sauf ce rôle", () => {
    // Le cas qui fonde l'ordre des étapes : si les rôles passaient AVANT
    // « tout le monde », le refus général rouvrirait… non : il fermerait aussi
    // la Direction. Et dans l'autre sens, tout le monde entrerait.
    const exceptions = {
      toutLeMonde: { autorise: 0, refuse: P.VOIR_SALON },
      roles: [{ autorise: P.VOIR_SALON, refuse: 0 }],
    };
    const direction = droitsDansSalon(salarie([0]), exceptions);
    assert.ok(possede(direction, P.VOIR_SALON | P.ENVOYER_MESSAGES));

    const autre = droitsDansSalon(salarie([]), { toutLeMonde: exceptions.toutLeMonde, roles: [] });
    assert.equal(autre, 0);
  });

  test("entre deux rôles, l'autorisation l'emporte sur le refus", () => {
    const d = droitsDansSalon(salarie([0, 0], P.VOIR_SALON), {
      roles: [
        { autorise: 0, refuse: P.ENVOYER_MESSAGES },
        { autorise: P.ENVOYER_MESSAGES, refuse: 0 },
      ],
    });
    assert.ok(possede(d, P.ENVOYER_MESSAGES));
  });

  test("l'exception propre à la personne a le dernier mot sur celles de ses rôles", () => {
    const d = droitsDansSalon(salarie([0]), {
      roles: [{ autorise: P.ENVOYER_MESSAGES, refuse: 0 }],
      membre: { autorise: 0, refuse: P.ENVOYER_MESSAGES },
    });
    assert.ok(possede(d, P.VOIR_SALON));
    assert.ok(!possede(d, P.ENVOYER_MESSAGES));
  });

  test("sans VOIR_SALON, tous les droits du salon tombent", () => {
    // Écrire dans un salon qu'on ne voit pas serait une fuite par l'API.
    const d = droitsDansSalon(salarie([P.GERER_MESSAGES]), {
      toutLeMonde: { autorise: P.ENVOYER_MESSAGES, refuse: P.VOIR_SALON },
    });
    assert.equal(d, 0);
  });

  test("une exception de salon ne peut accorder ni ADMINISTRATEUR ni GERER_ROLES", () => {
    const d = droitsDansSalon(salarie([]), {
      toutLeMonde: { autorise: P.ADMINISTRATEUR | P.GERER_ROLES, refuse: 0 },
      membre: { autorise: P.ADMINISTRATEUR | P.GERER_ROLES, refuse: 0 },
    });
    assert.ok(!possede(d, P.ADMINISTRATEUR));
    assert.ok(!possede(d, P.GERER_ROLES));
    assert.equal(d, DROITS_PAR_DEFAUT);
  });

  test("une exception de salon ne peut pas non plus RETIRER un droit d'entreprise", () => {
    const d = droitsDansSalon(salarie([P.GERER_ROLES]), {
      membre: { autorise: 0, refuse: P.GERER_ROLES },
    });
    assert.ok(possede(d, P.GERER_ROLES));
  });

  test("on n'accorde jamais un droit qu'on n'a pas soi-même", () => {
    const moi = P.VOIR_SALON | P.ENVOYER_MESSAGES | P.GERER_ROLES;
    assert.ok(accordable(moi, P.VOIR_SALON | P.ENVOYER_MESSAGES));
    assert.ok(!accordable(moi, P.ADMINISTRATEUR), "se donner ADMINISTRATEUR en créant un rôle");
    assert.ok(!accordable(moi, P.GERER_SALONS));
    assert.ok(accordable(TOUS_LES_DROITS, TOUS_LES_DROITS));
  });

  test("les bits inconnus sont ignorés, les valeurs absurdes refusées", () => {
    assert.equal(normaliserDroits(P.VOIR_SALON | (1 << 20)), P.VOIR_SALON);
    assert.equal(normaliserDroits(-1), null);
    assert.equal(normaliserDroits(1.5), null);
    assert.equal(normaliserDroits("2"), null);
    assert.equal(droitsDeBase(salarie([1 << 20], 0)), 0);
  });
});

describe("la saisie", () => {
  test("un nom de salon prend la forme de Discord", () => {
    assert.equal(normaliserNomSalon("Général"), "general");
    assert.equal(normaliserNomSalon("  Équipe   Ventes !! "), "equipe-ventes");
    assert.equal(normaliserNomSalon("cœur de métier"), "coeur-de-metier");
    assert.equal(normaliserNomSalon("---"), null);
    assert.equal(normaliserNomSalon("   "), null);
    assert.equal(normaliserNomSalon(42), null);
    const long = normaliserNomSalon("a".repeat(60));
    assert.ok(long && long.length <= 40);
  });

  test("un nom coupé à 40 caractères ne finit pas sur un tiret", () => {
    const nom = normaliserNomSalon(`${"a".repeat(39)} b`);
    assert.ok(nom);
    assert.match(nom, /^[a-z0-9][a-z0-9_-]{0,39}$/);
    assert.ok(!nom.endsWith("-"));
  });

  test("le contenu d'un message", () => {
    assert.equal(normaliserContenu("  bonjour  "), "bonjour");
    assert.equal(normaliserContenu("a\r\nb"), "a\nb");
    assert.equal(normaliserContenu(""), null);
    assert.equal(normaliserContenu(" \n "), null);
    assert.equal(normaliserContenu("x".repeat(LONGUEUR_MESSAGE_MAX + 1)), null);
    assert.equal(normaliserContenu(42), null);
  });

  test("« Tout le monde » est réservé, sous toutes ses graphies", () => {
    assert.equal(normaliserNomRole("Direction"), "Direction");
    assert.equal(normaliserNomRole("tout le monde"), null);
    assert.equal(normaliserNomRole("  Tout   le   Monde "), null);
    assert.equal(normaliserNomRole(""), null);
    assert.equal(normaliserNomRole("x".repeat(41)), null);
  });
});

describe("les garde-fous de la passerelle", () => {
  const depot = lire("src/lib/discussions/depot.ts");
  const passerelle = lire("src/lib/discussions/passerelle.ts");

  test("la notification ne porte que des identifiants, jamais le message", () => {
    // PostgreSQL : les notifications sont visibles de tous, sans RLS.
    const emettre = corpsDe(depot, "async function emettre(");
    assert.match(emettre, /JSON\.stringify\(\{ t: tenantId, s: seq \}\)/);
    assert.ok(!/contenu/.test(emettre), "du contenu voyage dans la notification");
  });

  test("l'écoute tient sur UNE connexion dédiée, jamais sur le pool", () => {
    assert.match(passerelle, /new Client\(/);
    assert.ok(!/appPool|workerPool/.test(passerelle), "une écoute sur le pool perd son abonnement");
  });

  test("les événements d'une entreprise partent dans l'ordre, par une file", () => {
    const recevoir = corpsDe(passerelle, "function recevoir(");
    assert.match(recevoir, /files\.get\(tenantId\)/);
  });

  test("la reprise part du dernier numéro LU, pas du compteur", () => {
    const reprise = corpsDe(depot, "export async function evenementsDepuis(");
    assert.match(reprise, /const jusqua = rows\.length > 0 \? Number\(rows\[rows\.length - 1\]\.seq\) : depuis;/);
  });

  test("l'état initial lit le compteur AVANT les salons", () => {
    const etat = corpsDe(depot, "export async function etatInitial(");
    assert.ok(
      etat.indexOf("FROM discussion_sequences") < etat.indexOf("FROM discussion_salons"),
      "lu après, le compteur peut compter un événement que l'écran n'a pas vu",
    );
  });

  test("un salon invisible répond « introuvable », pas « interdit »", () => {
    const exiger = corpsDe(depot, "async function exigerSalon(");
    assert.match(exiger, /if \(!possede\(droits, PERMISSIONS\.VOIR_SALON\)\) throw introuvable\(\);/);
  });

  test("les droits de diffusion sont relus en base, compte désactivé exclu", () => {
    const diffusion = corpsDe(depot, "export async function preparerDiffusion(");
    assert.match(diffusion, /deactivated_at IS NULL/);
  });
});

describe("la migration 050", () => {
  const brut = lire("migrations/050_discussions.up.sql");
  // Les commentaires citent des contre-exemples : on ne teste que le SQL.
  const sql = brut
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");

  const TABLES = [
    "discussion_roles",
    "discussion_attributions",
    "discussion_salons",
    "discussion_exceptions",
    "discussion_messages",
    "discussion_sequences",
    "discussion_evenements",
  ];

  test("elle crée exactement ces tables", () => {
    const creees = [...sql.matchAll(/CREATE TABLE (discussion_\w+)/g)].map((m) => m[1]);
    assert.deepEqual([...creees].sort(), [...TABLES].sort());
  });

  for (const table of TABLES) {
    test(`${table} : RLS activée ET forcée, politique d'entreprise, droits de l'application`, () => {
      assert.match(sql, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`));
      assert.match(sql, new RegExp(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;`));
      assert.match(
        sql,
        new RegExp(
          `CREATE POLICY tenant_isolation ON ${table}\\s+USING \\(tenant_id = app_current_tenant\\(\\)\\) WITH CHECK \\(tenant_id = app_current_tenant\\(\\)\\);`,
        ),
      );
      assert.match(sql, new RegExp(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${table} TO nodeos_app;`));
    });
  }

  test("l'ordre des événements tient à un compteur par entreprise, pas à une identité globale", () => {
    assert.match(sql, /CREATE TABLE discussion_sequences/);
    assert.match(sql, /PRIMARY KEY \(tenant_id, seq\)/);
    assert.ok(!/GENERATED\s+(ALWAYS|BY DEFAULT)\s+AS\s+IDENTITY/i.test(sql));
  });

  test("les références internes au module sont composites, donc d'une seule entreprise", () => {
    assert.match(sql, /FOREIGN KEY \(tenant_id, role_id\) REFERENCES discussion_roles \(tenant_id, id\)/);
    assert.match(sql, /FOREIGN KEY \(tenant_id, salon_id\) REFERENCES discussion_salons \(tenant_id, id\)/);
  });

  test("elle se défait entièrement", () => {
    const bas = lire("migrations/050_discussions.down.sql");
    for (const table of TABLES) assert.match(bas, new RegExp(`DROP TABLE IF EXISTS ${table};`));
  });
});

describe("les routes et l'écran", () => {
  test("chaque méthode de chaque route vérifie le forfait « discussions »", async () => {
    const { readdirSync } = await import("node:fs");
    const base = path.join(RACINE, "src/app/api/discussions");
    const fichiers = (readdirSync(base, { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts"));
    assert.ok(fichiers.length >= 10, `seulement ${fichiers.length} routes trouvées`);

    for (const fichier of fichiers) {
      const source = readFileSync(path.join(base, fichier), "utf8");
      const methodes = [...source.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)\(/g)].length;
      const gardes = [...source.matchAll(/requireFeature\("discussions"\)/g)].length;
      assert.ok(methodes > 0, `${fichier} : aucune méthode exportée`);
      assert.equal(gardes, methodes, `${fichier} : ${methodes} méthode(s) pour ${gardes} garde(s)`);
    }
  });

  test("la passerelle s'abonne AVANT de relire", () => {
    // Relire d'abord laisse une fenêtre où un message n'est ni relu ni notifié.
    const code = lire("src/app/api/discussions/passerelle/route.ts")
      .split("\n")
      .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
      .join("\n");
    const abonnement = code.indexOf("abonner(");
    const relecture = code.indexOf("evenementsDepuis(");
    assert.ok(abonnement > 0 && relecture > 0, "abonnement ou relecture introuvable");
    assert.ok(abonnement < relecture, "la relecture précède l'abonnement : un message peut se perdre entre les deux");
  });

  test("le flux sort en NDJSON, que Caddy ne compresse pas", () => {
    assert.match(lire("src/app/api/discussions/passerelle/route.ts"), /"application\/x-ndjson; charset=utf-8"/);
  });

  test("l'écran porte le retour au hub", () => {
    assert.match(lire("src/components/discussions/espace.tsx"), /<RetourAuHub/);
  });
});
