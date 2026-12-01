-- ═════════════════════════════════════════════════════════════════════════════
-- 074 — La carte du CRM : la position d'une adresse, gardée pour ne pas la
--       redemander.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- La carte du CRM pose chaque piste à son adresse. L'adresse devient un point
-- par le service de géocodage de l'IGN ; redemander cinq cents adresses à
-- chaque ouverture de la carte serait lent, et impoli envers un service public.
-- Cette table garde donc le point de chaque adresse déjà demandée.
--
-- ── Pourquoi PAS sur la piste elle-même ──────────────────────────────────────
--
-- Écrire la latitude sur la piste changerait sa date de modification — celle
-- que la liste affiche sous « Dernier échange » et sur laquelle elle se trie.
-- Situer cent pistes d'un coup les ramènerait toutes en tête, « échangées
-- aujourd'hui ». La position se déduit de l'adresse : elle n'a rien à faire
-- dans la fiche.
--
-- ── Ce que la table porte, et ce qu'elle ne porte pas ────────────────────────
--
-- Une EMPREINTE de l'adresse (SHA-256, mêlée à l'identifiant de l'entreprise),
-- la précision obtenue, et le point. Ni l'adresse en clair, ni le nom de la
-- piste, ni le libellé rendu par le service : on ne peut pas relire d'ici à
-- qui appartient un point, ni savoir que deux entreprises suivent la même
-- adresse.
--
-- `introuvable` se garde aussi : c'est ce qui évite de reposer chaque jour la
-- même question sans réponse. Elle est reposée au bout de trente jours.
--
-- ── Durée ────────────────────────────────────────────────────────────────────
--
-- Une ligne qui n'a plus été demandée depuis treize mois est détruite par
-- `ops/purger-donnees-perimees.sh` : la piste a été supprimée, ou son adresse
-- a changé. Une entreprise supprimée emporte les siennes.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS positions_adresses (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  empreinte    text NOT NULL CHECK (empreinte ~ '^[0-9a-f]{64}$'),
  -- 'adresse' : au numéro ou à la rue. 'commune' : au centre de la ville, faute
  -- de mieux. 'introuvable' : le service n'a rien rendu de sûr.
  precision    varchar(12) NOT NULL CHECK (precision IN ('adresse', 'commune', 'introuvable')),
  latitude     double precision,
  longitude    double precision,
  calculee_le  timestamptz NOT NULL DEFAULT now(),
  -- La dernière fois qu'un écran l'a demandée : c'est elle que la purge regarde.
  demandee_le  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, empreinte),
  -- Un point a ses deux coordonnées, et « introuvable » n'en a aucune.
  CONSTRAINT positions_adresses_point
    CHECK ((latitude IS NULL) = (longitude IS NULL) AND (precision = 'introuvable') = (latitude IS NULL)),
  CONSTRAINT positions_adresses_bornes
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);

ALTER TABLE positions_adresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE positions_adresses FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON positions_adresses
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- L'application lit, écrit, et corrige (une adresse introuvable hier peut
-- exister aujourd'hui). Elle n'efface pas : c'est la purge qui le fait.
GRANT SELECT, INSERT, UPDATE ON positions_adresses TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il
-- n'a aucune raison de lire où se trouvent les prospects d'un client : il ne
-- garde que de quoi compter.
REVOKE ALL ON positions_adresses FROM nodeos_admin;
GRANT SELECT (tenant_id, precision, calculee_le) ON positions_adresses TO nodeos_admin;
