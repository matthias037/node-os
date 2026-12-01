import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Les sauvegardes du serveur : deux défauts qui laissaient tout en apparente
 * bonne santé.
 *
 * ── Ce qui a été mesuré, le 15/09/2026 ──────────────────────────────────────
 *
 * 1. `ops/backup.sh` chargeait le .env par `set -a && . ./.env`. La ligne
 *    `MAIL_FROM=NØDE OS <support@node-tech.eu>` — valide pour Compose — est une
 *    erreur de syntaxe pour bash : lecture abandonnée à la ligne 95, script
 *    poursuivi. SAUVEGARDE_AGE_DESTINATAIRE, ligne 128, n'était jamais lue : la
 *    copie hors serveur installée sur le Mac ne recevait rien.
 *
 * 2. Le même script ne vidait qu'UN site Frappe, `crm.localhost` — le site
 *    technique. Les quatre espaces clients n'étaient dans aucune sauvegarde, et
 *    la vérification de restauration passait 14/14.
 *
 * Les scripts eux-mêmes ne tournent qu'avec les conteneurs de production. Ce
 * qui se vérifie ici : la lecture du .env, exécutée pour de vrai avec bash, et
 * les invariants dont l'absence a coûté ces deux pannes.
 */

const DEPOT = path.resolve(import.meta.dirname, "..", "..");
const OPS = path.join(DEPOT, "ops");
const lire = (relatif: string) => readFileSync(path.join(DEPOT, relatif), "utf8");

/** Le .env de production, dans sa forme : une valeur à espaces et chevrons AVANT la clé d'archive. */
const ENV_PRODUCTION = [
  "# Base",
  "POSTGRES_DB=nodeos",
  "MAIL_TRANSPORT=smtp",
  "MAIL_FROM=NØDE OS <support@node-tech.eu>",
  "NODE_OS_LEGAL_ADRESSE=12 rue des Lilas, 59000 Lille",
  "",
  "# Archives chiffrées des sauvegardes : clé PUBLIQUE age (ops/installer-copie-mac.sh)",
  "SAUVEGARDE_AGE_DESTINATAIRE=age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
  "",
].join("\n");

function dansUnDossier<T>(contenuEnv: string, action: (dossier: string) => T): T {
  const dossier = mkdtempSync(path.join(tmpdir(), "sauvegarde-"));
  try {
    writeFileSync(path.join(dossier, ".env"), contenuEnv);
    return action(dossier);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

function lireEnv(contenuEnv: string, nom: string): string {
  return dansUnDossier(contenuEnv, (dossier) =>
    execFileSync(
      "bash",
      ["-c", 'set -euo pipefail; . "$1"; lire_env "$2"', "_", path.join(OPS, "lib", "lire-env.sh"), nom],
      { cwd: dossier, encoding: "utf8" },
    ),
  );
}

describe("le .env se lit sans s'exécuter", () => {
  test("l'ancien chargement perdait bien tout ce qui suit MAIL_FROM", () => {
    // Le décor reproduit la panne : sans cela, le test suivant ne prouverait rien.
    const vu = dansUnDossier(ENV_PRODUCTION, (dossier) =>
      execFileSync(
        "bash",
        ["-c", 'set -a && . ./.env 2>/dev/null && set +a; printf "%s" "${SAUVEGARDE_AGE_DESTINATAIRE:-}"'],
        { cwd: dossier, encoding: "utf8" },
      ),
    );
    assert.equal(vu, "");
  });

  test("la clé d'archive est lue malgré la ligne que bash ne sait pas lire", () => {
    assert.match(lireEnv(ENV_PRODUCTION, "SAUVEGARDE_AGE_DESTINATAIRE"), /^age1q{58}$/);
    assert.equal(lireEnv(ENV_PRODUCTION, "MAIL_FROM"), "NØDE OS <support@node-tech.eu>");
    assert.equal(lireEnv(ENV_PRODUCTION, "NODE_OS_LEGAL_ADRESSE"), "12 rue des Lilas, 59000 Lille");
  });

  test("une valeur qui ressemble à une commande n'est jamais exécutée", () => {
    dansUnDossier("PIEGE=abc; touch pirate\nAUTRE=$(touch pirate2)\n", (dossier) => {
      execFileSync(
        "bash",
        ["-c", '. "$1"; lire_env PIEGE; lire_env AUTRE', "_", path.join(OPS, "lib", "lire-env.sh")],
        { cwd: dossier, encoding: "utf8" },
      );
      assert.equal(existsSync(path.join(dossier, "pirate")), false);
      assert.equal(existsSync(path.join(dossier, "pirate2")), false);
    });
  });

  test("comme Compose : guillemets, commentaire, dernière occurrence, export, CRLF", () => {
    const env = [
      'CITE="avec # dedans"  # note',
      "SIMPLE='un deux'",
      "COMMENTE=valeur # note",
      "COLLE=ab#cd",
      "export EXPORTE=oui",
      "DOUBLON=premier",
      "DOUBLON=second",
      "FIN=abc   ",
      "CRLF=windows\r",
      "VIDE=",
    ].join("\n");
    assert.equal(lireEnv(env, "CITE"), "avec # dedans");
    assert.equal(lireEnv(env, "SIMPLE"), "un deux");
    assert.equal(lireEnv(env, "COMMENTE"), "valeur");
    assert.equal(lireEnv(env, "COLLE"), "ab#cd");
    assert.equal(lireEnv(env, "EXPORTE"), "oui");
    assert.equal(lireEnv(env, "DOUBLON"), "second");
    assert.equal(lireEnv(env, "FIN"), "abc");
    assert.equal(lireEnv(env, "CRLF"), "windows");
    assert.equal(lireEnv(env, "VIDE"), "");
    assert.equal(lireEnv(env, "ABSENTE"), "");
  });

  test("aucun script d'exploitation n'exécute un .env", () => {
    const scripts: string[] = [];
    const parcourir = (dossier: string) => {
      for (const nom of readdirSync(dossier)) {
        const chemin = path.join(dossier, nom);
        if (statSync(chemin).isDirectory()) parcourir(chemin);
        else if (nom.endsWith(".sh")) scripts.push(chemin);
      }
    };
    parcourir(OPS);
    assert.ok(scripts.length > 10, "les scripts d'ops/ ont bien été trouvés");

    const fautifs = scripts.flatMap((chemin) =>
      readFileSync(chemin, "utf8")
        .split("\n")
        .map((ligne, i) => ({ ligne, numero: i + 1 }))
        .filter(({ ligne }) => !ligne.trimStart().startsWith("#"))
        .filter(({ ligne }) => /(^|[;&|(]\s*|\s)(\.|source)\s+["']?[^\s"']*\.env\b/.test(ligne))
        .map(({ numero }) => `${path.relative(DEPOT, chemin)}:${numero}`),
    );
    assert.deepEqual(fautifs, [], "lire les variables avec ops/lib/lire-env.sh");
  });
});

describe("une sauvegarde contient tous les sites, et le dit quand elle ne peut pas", () => {
  const sauvegarde = lire("ops/backup.sh");

  test("la liste des sites est lue sur le disque, jamais un site par défaut", () => {
    assert.doesNotMatch(sauvegarde, /FRAPPE_SITE/);
    assert.match(sauvegarde, /for f in \*\/site_config\.json/);
  });

  test("la vérification compare les sites sauvegardés à ceux de la production", () => {
    const verification = lire("ops/verify-restore.sh");
    assert.match(verification, /sites de la production ABSENTS de la sauvegarde/);
  });

  test("une archive incomplète ne passe pas, côté Mac, pour une copie fraîche", () => {
    // Le nom que backup.sh donne à une sauvegarde incomplète…
    assert.match(sauvegarde, /SUFFIXE="-incomplete"/);
    assert.match(sauvegarde, /nodeos-\$STAMP\$SUFFIXE\.tar\.age/);

    // …et le motif avec lequel le Mac cherche sa copie la plus récente.
    const recuperation = lire("ops/recuperer-sauvegardes.sh");
    const motif = recuperation.match(/PLUS_RECENTE=.*grep -E '([^']+)'/)?.[1];
    assert.ok(motif, "motif de la copie la plus récente introuvable");
    const fraiche = new RegExp(motif);
    assert.equal(fraiche.test("nodeos-20260915T095128Z.tar.age"), true);
    assert.equal(fraiche.test("nodeos-20260915T095128Z-incomplete.tar.age"), false);
  });
});

/**
 * ── La nuit du 07/10/2026 : une sauvegarde de PostgreSQL vide ───────────────
 *
 * La migration 059, livrée la veille, avait créé la première séquence du
 * schéma. Le rôle de sauvegarde ne recevait d'office que les tables, et
 * `pg_dump` n'écrit rien s'il ne peut pas tout lire : fichier de 0 octet.
 *
 * Ce que seule une vraie base peut dire — la commande aboutit, le carnet n'est
 * pas dans le fichier, l'outil de migration refuse — est éprouvé par
 * `ops/essai-sauvegarde.sh`. Ici, ce qui se lit dans les sources.
 */
describe("la sauvegarde de PostgreSQL lit tout, et ne garde pas les carnets", () => {
  const sauvegarde = lire("ops/backup.sh");
  const essai = lire("ops/essai-sauvegarde.sh");
  const migrateur = lire("launcher/scripts/migrate.mjs");

  test("les options de pg_dump n'ont qu'une définition, lue par le serveur et par l'essai", () => {
    assert.match(sauvegarde, /^\. \.\/ops\/lib\/sauvegarde-postgres\.sh$/m);
    assert.match(sauvegarde, /pg_dump -U nodeos_backup -d "\$POSTGRES_DB" "\$\{OPTIONS_PG_DUMP\[@\]\}" > "\$dump"/);
    assert.match(essai, /^\. "\$RACINE\/ops\/lib\/sauvegarde-postgres\.sh"$/m);
    assert.match(essai, /pg_dump -U nodeos_backup -d nodeos "\$\{OPTIONS_PG_DUMP\[@\]\}"/);
    // Une option écrite à la main, d'un côté ou de l'autre, et l'essai n'éprouve plus la vraie commande.
    for (const [nom, source] of [["ops/backup.sh", sauvegarde], ["ops/essai-sauvegarde.sh", essai]] as const) {
      assert.doesNotMatch(source, /--exclude-table|pg_dump[^\n]*-F[cdpt]/, nom);
    }
  });

  test("une seule table est sauvegardée sans son contenu : les carnets en attente", () => {
    const options = execFileSync(
      "bash",
      ["-c", 'set -euo pipefail; . "$1"; printf "%s\\n" "${OPTIONS_PG_DUMP[@]}"', "_", path.join(OPS, "lib", "sauvegarde-postgres.sh")],
      { encoding: "utf8" },
    );
    // Allonger cette liste retire des données de toutes les sauvegardes : c'est
    // une décision, qui se prend ici en même temps que dans la bibliothèque.
    assert.deepEqual(options.trim().split("\n"), ["-Fc", "--no-owner", "--exclude-table-data=contacts_imports"]);
  });

  test("le manifeste dit à qui restaure quelles tables reviennent vides", () => {
    assert.match(sauvegarde, /echo "pg_tables_sans_contenu=\$\{TABLES_SANS_CONTENU\[\*\]\}"/);
  });

  test("le rôle de sauvegarde reçoit les séquences, à l'amorçage comme par migration", () => {
    const amorcage = lire("postgres/init/00-create-owner.sh");
    assert.match(amorcage, /GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO nodeos_backup;/);
    assert.match(amorcage, /ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public\s+GRANT SELECT ON SEQUENCES TO nodeos_backup;/);

    // Sur une base déjà créée, l'amorçage ne rejoue pas : c'est la migration qui compte.
    const migration = lire("launcher/migrations/064_sauvegarde_sequences.up.sql");
    assert.match(migration, /^GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO nodeos_backup;$/m);
    assert.match(migration, /^ALTER DEFAULT PRIVILEGES IN SCHEMA public\n {2}GRANT SELECT ON SEQUENCES TO nodeos_backup;$/m);

    // Et qui crée le rôle à la main, sur une vieille installation, reçoit les mêmes lignes.
    assert.match(sauvegarde, /GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO nodeos_backup;/);
    assert.match(sauvegarde, /GRANT SELECT ON SEQUENCES TO nodeos_backup;/);
  });

  test("l'outil de migration contrôle la sauvegarde DANS la transaction, avant de valider", () => {
    const joue = migrateur.indexOf("await client.query(applySubstitutions(raw, map));");
    const controle = migrateur.indexOf("await illisiblesParLaSauvegarde(client)", joue);
    const registre = migrateur.indexOf('"INSERT INTO schema_migrations (version, name) VALUES ($1, $2)"', joue);
    const valide = migrateur.indexOf('await client.query("COMMIT");', joue);
    assert.ok(joue > 0, "la migration n'est plus jouée là où ce test la cherche");
    // Après la migration (sinon il ne voit pas ce qu'elle crée), avant le registre et la validation
    // (sinon il ne peut plus que constater).
    assert.ok(joue < controle && controle < registre && registre < valide, "le contrôle doit se tenir entre la migration et sa validation");
  });

  test("le contrôle regarde les tables ET les séquences, et vaut dès la migration qui répare", () => {
    assert.match(migrateur, /c\.relkind IN \('r', 'p', 'S'\)/);
    assert.match(migrateur, /has_sequence_privilege\(\$1::name, c\.oid, 'SELECT'\)/);
    assert.match(migrateur, /has_table_privilege\(\$1::name, c\.oid, 'SELECT'\)/);
    // Relever ce seuil dispense des migrations du contrôle : il vaut la 064, pas plus.
    assert.equal(migrateur.match(/const SAUVEGARDE_EXIGEE_DEPUIS = (\d+);/)?.[1], "64");
    assert.match(migrateur, /if \(Number\(m\.version\) >= SAUVEGARDE_EXIGEE_DEPUIS\) \{/);
  });
});
