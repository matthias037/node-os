-- Annulation de 051.
--
-- Les tickets clos redeviennent résolus, les archivés aussi : la contrainte
-- d'origine ne connaît pas ces états, et un DELETE perdrait des demandes.

UPDATE support_tickets SET statut = 'resolu' WHERE statut IN ('clos', 'archive');

ALTER TABLE support_tickets DROP CONSTRAINT IF EXISTS support_tickets_statut_check;
ALTER TABLE support_tickets
  ADD CONSTRAINT support_tickets_statut_check
  CHECK (statut IN ('ouvert', 'en_cours', 'resolu'));
