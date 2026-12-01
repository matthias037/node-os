-- 051 — Support : clôturer, archiver.
--
-- Les tickets ne connaissaient que trois états — ouvert, en cours, résolu —
-- et rien ne sortait jamais de la file de l'exploitant. Deux états s'ajoutent :
--
--   clos     : la demande est terminée et FERMÉE. Le client la lit encore
--              mais n'y répond plus ; une suite est une nouvelle demande.
--              (« Résolu » reste un constat réversible : le client qui y
--              répond la rouvre. « Clos » ne se rouvre pas de lui-même.)
--   archive  : rangée hors de la file de l'exploitant, sans être supprimée.
--              Pour le client, une archive se lit comme une demande close.
--
-- La suppression, elle, est un vrai DELETE (les messages suivent, par la
-- clause ON DELETE CASCADE de la migration 045) : c'est un geste de
-- l'exploitant, confirmé à l'écran, réservé aux demandes closes ou archivées.
--
-- Une contrainte CHECK ne se modifie pas : on la remplace. Aucune ligne
-- existante ne viole la nouvelle, qui n'ajoute que des valeurs.

ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_statut_check;
ALTER TABLE support_tickets
  ADD CONSTRAINT support_tickets_statut_check
  CHECK (statut IN ('ouvert', 'en_cours', 'resolu', 'clos', 'archive'));
