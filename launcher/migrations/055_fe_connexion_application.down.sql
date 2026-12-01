-- Retour arrière.
--
-- Une connexion « par l'application » n'a pas de jeton de rafraîchissement : elle
-- ne peut pas survivre au retour de la contrainte. On la retire — elle se
-- refait d'un clic, et le registre des factures (`fe_factures`), lui, reste.

DELETE FROM fe_connexions WHERE mode = 'application';

ALTER TABLE fe_connexions DROP CONSTRAINT IF EXISTS fe_connexions_jeton_selon_mode;
ALTER TABLE fe_connexions ALTER COLUMN jeton_rafraichissement SET NOT NULL;
ALTER TABLE fe_connexions DROP COLUMN IF EXISTS mode;
