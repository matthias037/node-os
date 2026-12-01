-- ═════════════════════════════════════════════════════════════════════════════
-- 084 — La borne pointe aussi sur les FICHES DE TRAVAIL de l'atelier.
--
-- « le pointage atelier qui se met à jour sur l'erp » (Matthias, 16/10/2026).
--
-- Jusqu'ici la borne ne connaissait que des projets et des tâches : le temps
-- partait dans une feuille de temps, et l'ordre de fabrication n'en savait
-- rien. Désormais un numéro de fiche de travail tapé à la borne écrit le temps
-- et les pièces SUR LA FICHE, chez ERPNext (`lib/pointage/fiches.ts`) : la
-- fiche avance, l'ordre aussi, et le coût réel des opérations le suit.
--
-- Les deux tables de la borne gardent ce qui s'est passé à la borne — les
-- pièces de chaque passage, le temps masqué — et nomment l'affaire par son
-- type. Il en faut un troisième.
--
-- `DROP` sans « IF EXISTS », à dessein (voir 069) : si la contrainte ne porte
-- plus ce nom, la migration doit ÉCHOUER plutôt que d'en poser une seconde à
-- côté, qui refuserait encore les fiches sans rien dire.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE pointage_declarations DROP CONSTRAINT pointage_declarations_affaire_type_check;
ALTER TABLE pointage_declarations
  ADD CONSTRAINT pointage_declarations_affaire_type_check
  CHECK (affaire_type IN ('projet', 'tache', 'fiche'));

ALTER TABLE pointage_temps_masque DROP CONSTRAINT pointage_temps_masque_affaire_type_check;
ALTER TABLE pointage_temps_masque
  ADD CONSTRAINT pointage_temps_masque_affaire_type_check
  CHECK (affaire_type IN ('projet', 'tache', 'fiche'));
