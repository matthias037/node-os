-- ═════════════════════════════════════════════════════════════════════════════
-- 014 — Progression des cours
--
-- ── Ce que cela remplace ─────────────────────────────────────────────────────
--
-- La progression vivait dans le `localStorage` du navigateur
-- (`node_os_course_global`, `node_os_course_crm_progress`, …). Trois
-- conséquences, toutes vécues par le client :
--
--   • un collaborateur qui change de poste ou vide son cache repart de zéro ;
--   • il suit le cours sur son ordinateur, ne le retrouve pas sur son
--     téléphone, et conclut que la plateforme a perdu son travail ;
--   • un Dirigeant qui forme son équipe n'a AUCUN moyen de savoir qui a suivi
--     quoi — alors que c'est précisément ce qu'il achète en formant ses gens.
--
-- ── Pourquoi une ligne par personne ET par cours ────────────────────────────
--
-- La formation est individuelle : deux collaborateurs de la même entreprise
-- avancent à leur rythme. Le `tenant_id` reste présent pour la RLS, mais il
-- n'est jamais la clé de progression.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE course_progress (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL,

  -- Identifiant du cours, tel que défini dans `config/courses`. Volontairement
  -- du texte et non une clé étrangère : le catalogue est du code, pas des
  -- données. Un cours retiré laisse une ligne orpheline sans casser la lecture.
  course_id   VARCHAR(64) NOT NULL,

  -- Dernière étape ATTEINTE (0 = pas commencé). On garde la position plutôt
  -- qu'une liste d'étapes vues : le parcours est linéaire, et une position
  -- suffit à reprendre là où l'on s'était arrêté.
  step_index  INTEGER NOT NULL DEFAULT 0 CHECK (step_index >= 0),

  -- Renseigné à la réussite de l'examen final. `NULL` tant qu'il n'est pas
  -- passé — distinct d'un score de 0, qui signifie « passé et échoué ».
  quiz_score      INTEGER CHECK (quiz_score BETWEEN 0 AND 100),
  completed_at    TIMESTAMPTZ,

  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (user_id, course_id),
  FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id) ON DELETE CASCADE
);

COMMENT ON TABLE course_progress IS
  'Avancement individuel dans les cours. Une ligne par personne et par cours ; '
  'survit au changement d''appareil, et permet au Dirigeant de suivre la '
  'formation de son équipe.';

ALTER TABLE course_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_progress FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON course_progress
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON course_progress TO nodeos_app;
GRANT SELECT ON course_progress TO nodeos_admin;
GRANT SELECT ON course_progress TO nodeos_backup;

-- Lecture dominante : « tous les cours de cette personne » pour son tableau de
-- bord de formation, et « tout le tenant » pour la vue d'équipe du Dirigeant.
CREATE INDEX course_progress_user_idx   ON course_progress (user_id);
CREATE INDEX course_progress_tenant_idx ON course_progress (tenant_id);
