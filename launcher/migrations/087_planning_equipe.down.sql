-- 087 (retour) — le planning d'équipe.
--
-- ⚠️  Ce qui est perdu : chaque créneau posé par le Dirigeant. Le miroir les
--     retire de l'agenda « NØDE OS » des salariés à sa passe suivante (la
--     source ne rend plus rien). Les fiches salarié, les affaires et les ordres
--     de fabrication vivent chez Frappe : ils ne sont pas touchés.
DROP TABLE IF EXISTS planning_creneaux;

-- Les sources par défaut d'avant. Une source « planning » restée dans un agenda
-- déjà réglé est ignorée à la lecture (`sourcesValides`), sans erreur.
ALTER TABLE agenda_abonnements
  ALTER COLUMN sources SET DEFAULT ARRAY['rendezvous', 'relances', 'taches', 'conges']::text[];
ALTER TABLE agenda_miroirs
  ALTER COLUMN sources SET DEFAULT ARRAY['rendezvous', 'relances', 'taches', 'conges']::text[];
