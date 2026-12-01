-- ══════════════════════════════════════════════════════════════════
-- 076 — La veille des marchés publics : ce qu'une personne a déjà vu, et ce
--       qui est arrivé à un avis que l'entreprise suit.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Deux demandes du propriétaire, le 12/10/2026 : être prévenu des NOUVEAUX
-- marchés (une pastille dans le menu du CRM, sans e-mail), et qu'une affaire
-- SUIVE les rectificatifs de son avis. Mesuré le même jour : un appel d'offres
-- sur huit est rectifié, le plus souvent pour repousser sa date limite — et la
-- ligne de l'avis d'origine n'est jamais corrigée.
--
-- ── Ce qui est gardé, et rien d'autre ────────────────────────────────────────
--
--   • `marches_vus` — pour chaque personne : les numéros des avis qu'elle avait
--     sous les yeux à sa dernière visite, et l'heure de cette visite. De quoi
--     compter ce qui est paru depuis. Des numéros d'avis publics ; aucun texte.
--
--   • sur `marches_suivis` — pour chaque avis suivi : les numéros des avis qui
--     lui font SUITE et dont on a déjà tenu compte (rectificatif, annulation,
--     résultat), quand cela a bougé pour la dernière fois, et pourquoi. La date
--     limite (`limite`) devient celle EN VIGUEUR.
--
-- Toujours aucun corps d'avis : le texte d'un rectificatif porte des noms et
-- des adresses d'agents ; on n'en garde qu'un numéro et une date.
--
-- ── Durée ─────────────────────────────────────────────────────────────
--
-- `marches_vus` : treize mois après la dernière visite
-- (`ops/purger-donnees-perimees.sh`), ou avec la personne. `marches_suivis` :
-- inchangé — treize mois après la date limite.
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE marches_suivis
  -- Les numéros des avis qui font suite à celui-ci et dont la veille a déjà
  -- tenu compte : elle n'agit qu'une fois par suite.
  ADD COLUMN IF NOT EXISTS suites   text[] NOT NULL DEFAULT '{}',
  -- Quand l'avis a bougé pour la dernière fois, et comment.
  ADD COLUMN IF NOT EXISTS bouge_le timestamptz,
  ADD COLUMN IF NOT EXISTS motif    varchar(12);

ALTER TABLE marches_suivis
  ADD CONSTRAINT marches_suivis_suites
    CHECK (cardinality(suites) <= 60),
  ADD CONSTRAINT marches_suivis_motif
    CHECK (motif IS NULL OR motif IN ('rectifie', 'annule', 'resultat', 'relance')),
  -- Un motif sans date, ou une date sans motif, ne dit rien à personne.
  ADD CONSTRAINT marches_suivis_bouge
    CHECK ((motif IS NULL) = (bouge_le IS NULL));

CREATE TABLE IF NOT EXISTS marches_vus (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  -- Les numéros des avis ouverts à sa dernière visite (« 26-97911 »).
  vues       text[] NOT NULL DEFAULT '{}',
  vu_le      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id),
  -- La ligne ne peut pas être rattachée à la personne d'une AUTRE entreprise,
  -- même si la politique était contournée.
  CONSTRAINT marches_vus_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE,
  -- Une liste lit trois cents annonces au plus ; on en garde un peu plus pour
  -- ne pas redire « nouveau » d'un marché sorti de la liste puis revenu.
  CONSTRAINT marches_vus_taille
    CHECK (cardinality(vues) <= 600)
);

ALTER TABLE marches_vus ENABLE ROW LEVEL SECURITY;
ALTER TABLE marches_vus FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON marches_vus
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Une visite se pose, puis se met à jour. Rien ne s'efface à la main : la
-- ligne part avec la personne, ou à la purge.
GRANT SELECT, INSERT, UPDATE ON marches_vus TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il
-- n'a pas à savoir quels avis une personne a regardés : de quoi compter.
REVOKE ALL ON marches_vus FROM nodeos_admin;
GRANT SELECT (tenant_id, vu_le) ON marches_vus TO nodeos_admin;
