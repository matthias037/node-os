-- Annulation de 052 : les photos sont perdues, rien d'autre.

ALTER TABLE users
  DROP COLUMN IF EXISTS avatar_modifie_le,
  DROP COLUMN IF EXISTS avatar_type,
  DROP COLUMN IF EXISTS avatar;
