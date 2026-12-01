-- ═════════════════════════════════════════════════════════════════════════════
-- 096 — NØDE Discussions : un titre libre, un projet (23/10/2026).
--
-- Demande de Matthias : « discuter entre employés, avec la possibilité
-- d'attribuer une discussion à un projet, choisir les personnes dedans, avec
-- une interface simple ».
--
--   • `titre` : le nom écrit comme on parle (« Chantier Dupont — toiture »).
--     `nom` reste l'identifiant court et unique, dérivé du titre.
--   • `projet` / `projet_libelle` : le projet Frappe (`Project.name`) et son
--     nom à l'affichage, recopié pour ne pas interroger Frappe à chaque
--     ouverture de l'écran. Facultatifs.
--
-- Les personnes d'une discussion ne demandent AUCUNE colonne : ce sont les
-- exceptions du salon (`discussion_exceptions`) — « tout le monde » ne voit
-- pas, chaque participant voit et écrit. Le moteur de droits de la 050 reste
-- la seule règle d'accès.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE discussion_salons
  ADD COLUMN IF NOT EXISTS titre varchar(80) CHECK (titre IS NULL OR char_length(btrim(titre)) BETWEEN 1 AND 80),
  ADD COLUMN IF NOT EXISTS projet varchar(140),
  ADD COLUMN IF NOT EXISTS projet_libelle varchar(140);

CREATE INDEX IF NOT EXISTS discussion_salons_projet ON discussion_salons (tenant_id, projet) WHERE projet IS NOT NULL;
