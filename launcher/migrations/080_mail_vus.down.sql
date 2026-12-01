-- 080 (retour) — les nouveaux messages.
--
-- ⚠️  Ce qui est perdu : le repère de chaque personne sur chaque boîte. À la
--     prochaine visite, le code repose un repère à l'heure courante et annonce
--     zéro nouveau — donc aucun message ne sera signalé deux fois, mais ceux
--     arrivés entre la descente et la visite ne seront pas signalés du tout.
--     Aucun message n'est touché : ils vivent chez Frappe.
DROP TABLE IF EXISTS mail_vus;

ALTER TABLE mail_boites
  DROP CONSTRAINT IF EXISTS mail_boites_id_tenant;
