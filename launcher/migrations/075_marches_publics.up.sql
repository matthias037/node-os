-- ═════════════════════════════════════════════════════════════════════════════
-- 075 — Les marchés publics dans le CRM : le réglage du tri, et ce qu'une
--       entreprise a décidé de chaque annonce.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- Le CRM montre les annonces du BOAMP (Bulletin officiel des annonces de
-- marchés publics, données ouvertes de la DILA), triées d'après le métier de
-- l'entreprise. Deux choses seulement sont à nous, et vivent ici :
--
--   • `marches_profils` — les métiers, la zone et les genres de marchés que le
--     Dirigeant a RÉGLÉS. Tant qu'il n'a rien réglé, la table n'a pas de ligne
--     pour lui : le tri est déduit à la volée (son code d'activité, sa région),
--     et rien de déduit n'est jamais écrit.
--
--   • `marches_suivis` — pour chaque annonce que l'équipe a touchée : suivie
--     (une affaire a été créée dans le CRM) ou écartée (« pas pour nous »).
--
-- ── Ce que ces tables ne portent PAS ─────────────────────────────────────────
--
-- Aucune annonce. Ni son objet, ni son acheteur, ni son texte : une annonce se
-- relit au BOAMP par son identifiant, à chaque fois. Le corps d'un avis porte
-- le nom et l'adresse e-mail de l'agent public qui le suit ; la DILA rappelle à
-- tout réutilisateur que ce sont des données personnelles. On ne peut pas mal
-- garder ce qu'on ne garde pas.
--
-- Ni QUI a suivi ou écarté : la décision est celle de l'équipe (une annonce
-- écartée disparaît pour tous), et personne n'a à en répondre nommément.
--
-- ── Durée ────────────────────────────────────────────────────────────────────
--
-- Une ligne de `marches_suivis` dont la date limite est passée depuis treize
-- mois est détruite par `ops/purger-donnees-perimees.sh` : le marché est clos
-- depuis longtemps, et l'affaire, elle, reste dans le CRM. Une entreprise
-- supprimée emporte les siennes.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS marches_profils (
  tenant_id     uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  -- Codes de descripteurs du BOAMP (ses 375 mots de métier).
  descripteurs  integer[] NOT NULL DEFAULT '{}',
  -- Codes de départements, écrits comme dans les annonces (« 1 », « 14 »,
  -- « 20A », « 974 »). Vide = la France entière.
  departements  text[] NOT NULL DEFAULT '{}',
  -- Vide = tous les genres de marchés.
  types         text[] NOT NULL DEFAULT '{}',
  -- Le département de l'entreprise : il ne filtre rien, il départage.
  siege         varchar(4),
  modifie_le    timestamptz NOT NULL DEFAULT now(),
  -- Les mêmes bornes que l'écran : une requête au BOAMP se compose de ces
  -- listes, et rien d'autre n'a à y entrer.
  CONSTRAINT marches_profils_tailles
    CHECK (cardinality(descripteurs) <= 40 AND cardinality(departements) <= 120 AND cardinality(types) <= 3),
  CONSTRAINT marches_profils_types
    CHECK (types <@ ARRAY['TRAVAUX', 'SERVICES', 'FOURNITURES']::text[]),
  CONSTRAINT marches_profils_siege
    CHECK (siege IS NULL OR siege ~ '^[0-9]{1,3}[AB]?$')
);

CREATE TABLE IF NOT EXISTS marches_suivis (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- L'identifiant de l'avis au BOAMP (« 26-97911 »).
  annonce     varchar(12) NOT NULL CHECK (annonce ~ '^[0-9]{2}-[0-9]{1,7}$'),
  -- 'suivie' : une affaire a été créée. 'ecartee' : « pas pour nous ».
  etat        varchar(8) NOT NULL CHECK (etat IN ('suivie', 'ecartee')),
  -- Le nom de l'affaire créée dans le CRM, pour y renvoyer.
  affaire     varchar(140),
  -- La date limite de réponse, telle que l'annonce la portait : c'est elle que
  -- la purge regarde. Absente quand l'annonce n'en avait pas.
  limite      timestamptz,
  le          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, annonce),
  -- Une affaire ne se rattache qu'à une annonce suivie.
  CONSTRAINT marches_suivis_affaire
    CHECK (affaire IS NULL OR etat = 'suivie')
);

ALTER TABLE marches_profils ENABLE ROW LEVEL SECURITY;
ALTER TABLE marches_profils FORCE ROW LEVEL SECURITY;
ALTER TABLE marches_suivis ENABLE ROW LEVEL SECURITY;
ALTER TABLE marches_suivis FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON marches_profils
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

CREATE POLICY tenant_isolation ON marches_suivis
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Le réglage se pose, se corrige, et se retire (« revenir au tri déduit »).
GRANT SELECT, INSERT, UPDATE, DELETE ON marches_profils TO nodeos_app;
-- Une annonce se suit, s'écarte, change d'avis, ou redevient neutre.
GRANT SELECT, INSERT, UPDATE, DELETE ON marches_suivis TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il
-- n'a pas à savoir quels marchés intéressent un client, ni quel est son métier :
-- il ne garde que de quoi compter.
REVOKE ALL ON marches_profils FROM nodeos_admin;
GRANT SELECT (tenant_id, modifie_le) ON marches_profils TO nodeos_admin;
REVOKE ALL ON marches_suivis FROM nodeos_admin;
GRANT SELECT (tenant_id, etat, le) ON marches_suivis TO nodeos_admin;
