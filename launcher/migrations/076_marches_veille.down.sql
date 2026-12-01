-- 076 (retour) — la veille des marchés publics.
--
-- ⚠️  Ce qui est perdu : ce que chaque personne avait vu (la pastille recompte
--     tout comme nouveau à la prochaine visite), et la mémoire des suites déjà
--     traitées — si la migration est rejouée, la veille repasse sur les mêmes
--     rectificatifs. Elle ne redéplace rien (la date gardée, elle, est restée :
--     une date identique ne change rien) et ne redouble pas une note (reconnue
--     à son titre) ; mais un rectificatif déjà appliqué reçoit une seconde
--     note, « à lire », qui dit que la date ne change pas.
DROP TABLE IF EXISTS marches_vus;

ALTER TABLE marches_suivis
  DROP CONSTRAINT IF EXISTS marches_suivis_bouge,
  DROP CONSTRAINT IF EXISTS marches_suivis_motif,
  DROP CONSTRAINT IF EXISTS marches_suivis_suites;

ALTER TABLE marches_suivis
  DROP COLUMN IF EXISTS motif,
  DROP COLUMN IF EXISTS bouge_le,
  DROP COLUMN IF EXISTS suites;
