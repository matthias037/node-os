DROP INDEX IF EXISTS mail_boites_tri_idx;
DROP INDEX IF EXISTS mail_boites_adressage_direct_unique;
ALTER TABLE mail_boite_membres DROP COLUMN IF EXISTS signature;
ALTER TABLE mail_boites
  DROP CONSTRAINT IF EXISTS mail_boites_compte_frappe_non_vide,
  DROP COLUMN IF EXISTS signature_titulaire,
  DROP COLUMN IF EXISTS signature_active,
  DROP COLUMN IF EXISTS signature,
  DROP COLUMN IF EXISTS suivi_ouverture,
  DROP COLUMN IF EXISTS adressage_direct;
