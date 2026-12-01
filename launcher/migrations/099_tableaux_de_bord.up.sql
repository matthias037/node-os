-- ══════════════════════════════════════════════════════════════════
-- 099 — Le tableau de bord de chaque personne, composé par elle.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 26/10/2026 : « que la page Tableau de bord soit
-- modifiable par les utilisateurs un peu comme Notion, avec des modèles déjà
-- faits ; pouvoir modifier l'emplacement, la taille, créer des graphiques,
-- importer des éléments extérieurs ».
--
-- ── Ce que la ligne garde ────────────────────────────────────────────────────
--
-- La DISPOSITION seule : quels blocs, dans quel ordre, de quelle taille, et
-- leurs réglages (quel indicateur, quel graphique, le texte d'une note, une
-- adresse à intégrer, un petit tableau importé). Aucun chiffre de l'entreprise :
-- ils se relisent à chaque ouverture, avec les droits de la personne.
--
-- ⚠️  Un tableau importé (CSV, Excel) est COPIÉ dans la disposition, borné à
--     500 lignes et ~200 Ko par la route : c'est la donnée de la personne, qui
--     part avec sa ligne.
--
-- ── PAR PERSONNE ─────────────────────────────────────────────────────────────
--
-- Le commercial et le dirigeant ne regardent pas la même chose : chacun a sa
-- ligne. Aucune ligne = la disposition d'origine, calculée par l'écran.
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS tableaux_de_bord (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL,
  disposition jsonb NOT NULL,
  maj_le      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  CONSTRAINT tableaux_de_bord_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE,
  -- Un garde-fou en base, en plus de la route : une disposition démesurée
  -- alourdirait chaque ouverture de l'écran.
  CONSTRAINT tableaux_de_bord_taille CHECK (pg_column_size(disposition) <= 600000)
);

ALTER TABLE tableaux_de_bord ENABLE ROW LEVEL SECURITY;
ALTER TABLE tableaux_de_bord FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON tableaux_de_bord
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- « Revenir au modèle d'origine » supprime la ligne.
GRANT SELECT, INSERT, UPDATE, DELETE ON tableaux_de_bord TO nodeos_app;

-- L'exploitant n'a pas à lire comment chacun arrange son écran.
REVOKE ALL ON tableaux_de_bord FROM nodeos_admin;
GRANT SELECT (tenant_id, maj_le) ON tableaux_de_bord TO nodeos_admin;

-- La sauvegarde, elle, doit tout lire : une disposition perdue serait un travail perdu.
GRANT SELECT ON tableaux_de_bord TO nodeos_backup;
