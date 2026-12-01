-- 075 (retour) — retire les deux tables des marchés publics.
--
-- Aucune annonce n'y est gardée : ce qui se perd, ce sont les réglages du tri
-- et la mémoire de ce que chaque équipe a suivi ou écarté. Les affaires créées
-- dans le CRM, elles, ne sont pas touchées.
DROP TABLE IF EXISTS marches_suivis;
DROP TABLE IF EXISTS marches_profils;
