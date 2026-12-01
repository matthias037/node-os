-- ══════════════════════════════════════════════════════════════════════════
-- 079 — L'assistant des marchés publics : ce qu'il écrit d'avance d'un avis,
--       et ce qu'il en dit pour une entreprise.
--
-- ── Pourquoi ───────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 13/10/2026 : « il y a des projets mais je ne
-- comprends pas le but ». L'objet d'un avis est écrit pour un juriste. Son
-- choix : que chaque marché de la liste soit expliqué « en clair » et jugé
-- « pour vous ? » D'AVANCE, sans crédits — donc sans attendre un clic. Ce qui
-- est écrit d'avance doit être gardé : c'est la nouveauté de cette migration
-- (jusqu'ici, rien de ce que l'assistant disait d'un avis n'était conservé).
--
-- ── Ce qui est gardé, et rien d'autre ──────────────────────────────────────
--
--   • `marches_fiches` — par AVIS, pour toutes les entreprises : un titre en
--     mots de tous les jours, une phrase, le métier concerné (écrits par
--     l'assistant), et les faits que le CODE a lus de l'avis (montant, durée,
--     nombre de lots, critères). Des informations PUBLIQUES sur un marché
--     public : aucune entreprise cliente n'y figure — d'où une table sans
--     cloisonnement, comme `audience_sources`.
--
--   • `marches_pertinences` — par ENTREPRISE et par avis : « votre métier »,
--     « à regarder », « pas votre métier », et pourquoi en quelques mots.
--     L'empreinte du métier d'après lequel c'est jugé : il change, on rejuge.
--     Un marché soumis à l'assistant dont aucun avis utilisable n'est revenu y
--     est gardé AUSSI (« aucun »), avec le nombre d'essais : c'est ce qui
--     empêche de le redemander à chaque passe, pour toujours.
--
--   • `marches_metiers` — par entreprise : la phrase par laquelle son Dirigeant
--     dit son métier. Une table à part du tri (`marches_profils`) : elle vit
--     aussi chez qui n'a pas réglé son tri, et « revenir au tri déduit » ne
--     l'efface pas.
--
-- ⚠️  AUCUNE PERSONNE dans ces tables. Ni le nom d'un agent de l'acheteur, ni
--     une adresse, ni un téléphone : le code refuse d'écrire une fiche qui en
--     porterait la trace (`lib/marches/fiche.ts`, `porteUnePersonne`), et la
--     base le refuse une seconde fois pour ce qui se reconnaît à sa forme (une
--     arobase, un jeton de masquage). Ni QUI a écrit la phrase du métier : c'est
--     le réglage de l'entreprise.
--
-- ⚠️  Toujours aucun corps d'avis. Une fiche fait trois phrases.
--
-- ── Durée ──────────────────────────────────────────────────────────────────
--
-- Une fiche et les avis qui s'y rapportent : quatre mois après la date limite
-- du marché (`ops/purger-donnees-perimees.sh`) — le temps que son résultat
-- paraisse et qu'on y revienne. Une fiche sans date limite se compte depuis
-- son écriture. La phrase du métier : celle de l'entreprise.
-- ══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS marches_fiches (
  -- Le numéro de l'avis au BOAMP.
  annonce     varchar(12) PRIMARY KEY CHECK (annonce ~ '^[0-9]{2}-[0-9]{1,7}$'),
  -- Vides : l'assistant n'a pas su écrire une fiche qu'on puisse garder. La
  -- ligne reste, pour compter les essais et ne pas redemander sans fin.
  titre       varchar(120) NOT NULL DEFAULT '',
  en_clair    varchar(340) NOT NULL DEFAULT '',
  pour_qui    varchar(170) NOT NULL DEFAULT '',
  -- Ce que le code a lu de l'avis : montant, durée, lots, jugement, visite.
  faits       jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- La date limite de l'avis au moment de l'écriture : c'est d'elle que part
  -- la durée de garde.
  echeance    date,
  -- Le numéro de la consigne qui l'a écrite : une consigne revue fait réécrire.
  version     smallint NOT NULL CHECK (version > 0),
  -- Combien de fois on a demandé cette fiche au modèle, pour cette consigne.
  essais      smallint NOT NULL DEFAULT 1 CHECK (essais BETWEEN 1 AND 9),
  ecrite_le   timestamptz NOT NULL DEFAULT now(),
  -- Deux mille octets : le code borne ces faits à quatre cents caractères
  -- (`faitsDuDossier`), soit mille deux cents octets au pire, plus les clés.
  -- Ce que le code écrit tient donc TOUJOURS ; la borne arrête le reste.
  CONSTRAINT marches_fiches_faits
    CHECK (jsonb_typeof(faits) = 'object' AND pg_column_size(faits) <= 2000),
  -- Le second verrou : ce qui a la FORME d'une adresse, ou d'un jeton qui en
  -- masquait une, n'entre pas — quoi qu'en ait dit le code.
  CONSTRAINT marches_fiches_sans_personne
    CHECK ((titre || ' ' || en_clair || ' ' || pour_qui) !~ '@|__PII_')
);

-- La purge et la passe de fond cherchent par date.
CREATE INDEX IF NOT EXISTS marches_fiches_echeance ON marches_fiches (echeance);

CREATE TABLE IF NOT EXISTS marches_pertinences (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  annonce     varchar(12) NOT NULL CHECK (annonce ~ '^[0-9]{2}-[0-9]{1,7}$'),
  -- « aucun » : soumis à l'assistant, sans avis utilisable en retour.
  avis        varchar(9) NOT NULL CHECK (avis IN ('oui', 'peut-etre', 'non', 'aucun')),
  raison      varchar(170) NOT NULL DEFAULT '',
  -- Le métier d'après lequel c'est jugé (un condensé, pas le métier).
  empreinte   varchar(8) NOT NULL CHECK (empreinte ~ '^[0-9a-f]{8}$'),
  -- Combien de fois de suite ce marché est resté sans avis, pour ce métier.
  essais      smallint NOT NULL DEFAULT 1 CHECK (essais BETWEEN 1 AND 9),
  juge_le     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, annonce),
  CONSTRAINT marches_pertinences_sans_personne CHECK (raison !~ '@|__PII_')
);

CREATE TABLE IF NOT EXISTS marches_metiers (
  tenant_id   uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  -- Ce que l'entreprise fait, dit par son Dirigeant, en une phrase.
  phrase      varchar(400) NOT NULL CHECK (btrim(phrase) <> ''),
  modifie_le  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE marches_pertinences ENABLE ROW LEVEL SECURITY;
ALTER TABLE marches_pertinences FORCE ROW LEVEL SECURITY;
ALTER TABLE marches_metiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE marches_metiers FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON marches_pertinences
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

CREATE POLICY tenant_isolation ON marches_metiers
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Les fiches : lues par toutes les entreprises, écrites par la tâche de fond
-- (le rôle applicatif, sans contexte d'entreprise). Jamais supprimées par
-- l'application : c'est la purge qui les retire.
GRANT SELECT, INSERT, UPDATE ON marches_fiches TO nodeos_app;
-- Les avis se rejugent (UPDATE) et s'effacent quand le métier est retiré.
GRANT SELECT, INSERT, UPDATE, DELETE ON marches_pertinences TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON marches_metiers TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Les
-- fiches sont publiques : il les lit. Il compte les avis rendus et les métiers
-- écrits — pas ce qu'une entreprise dit de son métier, ni pourquoi un marché
-- lui a été dit sien.
REVOKE ALL ON marches_pertinences FROM nodeos_admin;
GRANT SELECT (tenant_id, avis, juge_le) ON marches_pertinences TO nodeos_admin;
REVOKE ALL ON marches_metiers FROM nodeos_admin;
GRANT SELECT (tenant_id, modifie_le) ON marches_metiers TO nodeos_admin;
