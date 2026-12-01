-- 081 (retour) — les rendez-vous enregistrés dans NØDE OS.
--
-- ⚠️  Ce qui est perdu : chaque rendez-vous enregistré par chacun. Le miroir
--     les retire de l'agenda « NØDE OS » à sa passe suivante (la source ne rend
--     plus rien). Les e-mails d'où ils venaient ne sont pas touchés : ils vivent
--     chez Frappe, et la carte « Ajouter à l'agenda » peut les reproposer.
DROP TABLE IF EXISTS rendez_vous;

-- Les sources par défaut d'avant. Une source « rendezvous » restée dans un
-- agenda déjà réglé est ignorée à la lecture (`sourcesValides`), sans erreur.
ALTER TABLE agenda_abonnements
  ALTER COLUMN sources SET DEFAULT ARRAY['relances', 'taches', 'conges']::text[];
ALTER TABLE agenda_miroirs
  ALTER COLUMN sources SET DEFAULT ARRAY['relances', 'taches', 'conges']::text[];
