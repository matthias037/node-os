-- ═══════════════════════════════════════════════════════════════════════════
-- Mesure du produit : parcours d'inscription et usage des écrans
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Deux tables, deux natures très différentes ──────────────────────────────
--
-- `parcours_inscription` observe des VISITEURS — des gens qui n'ont pas encore
-- de compte. Elle ne porte ni adresse, ni nom, ni tenant : rien qui permette
-- de remonter à une personne. C'est délibéré, et suffisant pour savoir à
-- quelle étape l'inscription est abandonnée.
--
-- `vues_ecrans` observe l'usage à l'intérieur des espaces clients. Là, la
-- prudence est d'un autre ordre : ce sont les salariés de NOS clients. Un
-- journal nominatif de leurs déplacements dans le logiciel serait de la
-- surveillance, et l'éditeur n'a aucune raison légitime d'en tenir un.
--
-- La table est donc AGRÉGÉE À L'ÉCRITURE : une ligne par (tenant, jour, écran),
-- avec un simple compteur. Il n'y a pas d'identifiant d'utilisateur à retirer
-- plus tard — il n'y en a jamais eu. La granularité maximale est la journée.
--
-- Ce que cela permet : savoir quels modules servent réellement, lesquels sont
-- vendus et jamais ouverts, et où porter l'effort.
-- Ce que cela ne permet pas, par construction : savoir qui a fait quoi.

CREATE TABLE parcours_inscription (
  -- Jeton anonyme engendré par le navigateur, le temps d'une inscription. Il
  -- ne quitte pas l'onglet et n'est rattaché à rien.
  jeton         text PRIMARY KEY,

  -- Étape la PLUS AVANCÉE atteinte. On garde le maximum, pas la dernière : un
  -- visiteur qui revient en arrière pour corriger une saisie n'a pas abandonné
  -- à l'étape 2 parce qu'il y est repassé.
  etape_max     smallint NOT NULL DEFAULT 0,

  -- Forfait sélectionné, quand il l'a été. Sert à voir si l'abandon dépend du
  -- prix : un tunnel qui perd tout le monde juste après le choix du forfait ne
  -- dit pas la même chose qu'un tunnel qui perd tout le monde à la saisie.
  plan_choisi   varchar(32),

  -- L'inscription a-t-elle abouti ? C'est le dénominateur de la conversion.
  abouti        boolean NOT NULL DEFAULT false,

  -- Le visiteur venait-il d'un fournisseur d'identité ? Le parcours n'est pas
  -- le même : ni mot de passe à composer, ni code à saisir.
  via           varchar(16),

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Le tableau de bord lit par tranche de dates, et compte par étape.
CREATE INDEX parcours_inscription_date_idx ON parcours_inscription (created_at);
CREATE INDEX parcours_inscription_etape_idx ON parcours_inscription (etape_max);

-- Pas de tenant_id : cette table précède l'existence du tenant, et le
-- surveillant de `phase1-check.mjs` ne s'intéresse qu'aux tables qui en
-- portent un.
GRANT SELECT, INSERT, UPDATE, DELETE ON parcours_inscription TO nodeos_app;

-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE vues_ecrans (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- Le JOUR, jamais l'instant. Une horodate à la seconde permettrait de
  -- reconstituer les horaires de travail d'une personne dans un petit tenant.
  jour        date NOT NULL DEFAULT current_date,

  -- `erp`, `rh`, `gantt`, `sessions`, `os`… puis l'écran : `devis`, `salaries`.
  application varchar(32) NOT NULL,
  ecran       varchar(64) NOT NULL,

  vues        integer NOT NULL DEFAULT 0,

  PRIMARY KEY (tenant_id, jour, application, ecran)
);

-- ── RLS, comme toute table portant un tenant_id ────────────────────────────
--
-- L'écriture se fait avec le contexte du client qui navigue ; la lecture du
-- tableau de bord d'exploitation passe par `nodeos_admin`, qui a BYPASSRLS.
ALTER TABLE vues_ecrans ENABLE ROW LEVEL SECURITY;
ALTER TABLE vues_ecrans FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON vues_ecrans
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- La clé étrangère est ON DELETE CASCADE : PostgreSQL n'indexe jamais la
-- colonne référençante, et sans cet index la suppression d'un tenant balaie
-- la table entière. Même correction qu'en migration 022.
CREATE INDEX vues_ecrans_tenant_idx ON vues_ecrans (tenant_id);
CREATE INDEX vues_ecrans_jour_idx ON vues_ecrans (jour);

GRANT SELECT, INSERT, UPDATE ON vues_ecrans TO nodeos_app;
