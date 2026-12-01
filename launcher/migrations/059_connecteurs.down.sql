-- Retour arrière.
--
-- Rien ici n'est une pièce : ce sont des réglages (où envoyer, quoi montrer) et
-- la mémoire de ce qui a déjà été annoncé. Les perdre coupe les notifications
-- et rend muets les liens d'agenda déjà collés chez Google, Outlook ou Apple —
-- les agendas affichent alors leur dernière copie, sans plus la mettre à jour.
-- Aucune donnée de gestion n'est touchée : elle vit chez Frappe.
DROP TABLE IF EXISTS connecteurs_envois;
DROP TABLE IF EXISTS connecteurs_occurrences;
DROP TABLE IF EXISTS connecteurs_curseurs;
DROP TABLE IF EXISTS connecteurs_canaux;
DROP TABLE IF EXISTS agenda_abonnements;
