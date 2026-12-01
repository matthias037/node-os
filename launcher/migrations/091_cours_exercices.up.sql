-- ═════════════════════════════════════════════════════════════════════════════
-- 091 — Les exercices des formations : commencés quand, constatés faits quand.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 19/10/2026 : refaire les formations « pour avoir
-- une meilleure performance de formation, de meilleures informations, avec de
-- vrais exercices ». Un exercice se fait dans le VRAI logiciel — créer une
-- piste, enregistrer un devis — et se VÉRIFIE dans les données : la fiche
-- existe, c'est la personne qui l'a créée, et elle l'a créée pendant
-- l'exercice. Cocher « j'ai compris » n'apprend rien ; faire, si.
--
-- ── Ce que la table porte, et rien d'autre ───────────────────────────────────
--
-- Une ligne par personne, par cours et par exercice : quand l'exercice a été
-- ouvert (c'est l'heure à partir de laquelle on cherche ce qu'elle a fait),
-- quand il a été constaté fait, et ce qui a été vu (« 1 piste créée »). Rien
-- de ce qu'elle a saisi dans ses logiciels.
--
-- Une formation n'est validée qu'examen réussi ET exercices faits : c'est
-- cette table que la route de progression consulte.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS cours_exercices (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  -- Les noms tels que le code les écrit (`config/courses`) : du texte, pas une
  -- clé étrangère — le catalogue est du code.
  course_id    varchar(64) NOT NULL,
  exercice_id  varchar(64) NOT NULL CHECK (exercice_id ~ '^[a-z][a-z0-9-]{1,63}$'),
  commence_le  timestamptz NOT NULL DEFAULT now(),
  fait_le      timestamptz,
  -- Ce qui a été constaté : « 1 piste créée ». Court, et jamais une donnée saisie.
  detail       varchar(120),
  PRIMARY KEY (user_id, course_id, exercice_id),
  CONSTRAINT cours_exercices_fait_apres CHECK (fait_le IS NULL OR fait_le >= commence_le),
  -- La ligne ne peut pas être rattachée à la personne d'une AUTRE entreprise.
  CONSTRAINT cours_exercices_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

COMMENT ON TABLE cours_exercices IS
  'Exercices des formations : ouvert quand, constaté fait quand. Une ligne par '
  'personne, cours et exercice ; aucune donnée saisie dans les logiciels.';

ALTER TABLE cours_exercices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cours_exercices FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON cours_exercices
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Pas de DELETE : un exercice fait le reste. La ligne part avec la personne.
GRANT SELECT, INSERT, UPDATE ON cours_exercices TO nodeos_app;
-- Comme la progression des cours : l'exploitation et la sauvegarde la lisent.
GRANT SELECT ON cours_exercices TO nodeos_admin;
GRANT SELECT ON cours_exercices TO nodeos_backup;

CREATE INDEX IF NOT EXISTS cours_exercices_tenant_idx ON cours_exercices (tenant_id);
