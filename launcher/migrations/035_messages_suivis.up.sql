-- ═══════════════════════════════════════════════════════════════════════════
-- Les messages suivis (l'étoile)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Pourquoi chez NOUS et pas chez Frappe ──────────────────────────────────
--
-- Frappe sait marquer un document comme aimé : `_liked_by`, alimenté par
-- `frappe.desk.like.toggle_like`. C'était le réflexe, et il est FAUX ici.
--
-- ⚠️  Nos écritures chez Frappe passent toutes par le COMPTE DE SERVICE du
--     site : c'est lui, et lui seul, que `_liked_by` enregistrerait. L'étoile
--     posée par un commercial apparaîtrait donc chez tous ses collègues, et
--     personne ne pourrait retrouver les siennes. Sur une boîte partagée entre
--     quatre personnes, la liste « suivis » serait celle des quatre mélangées.
--
--     Le suivi est un marque-page PERSONNEL. Il appartient à la personne, pas
--     au document — d'où cette table, et la colonne `user_id` qui en fait la
--     clé avec le message.
--
-- ── Ce qui n'est PAS stocké ────────────────────────────────────────────────
--
-- Aucun contenu : ni objet, ni expéditeur, ni date. Seulement l'identifiant du
-- message chez Frappe. Recopier l'objet ici pour éviter une jointure créerait
-- une seconde source de vérité, qui divergerait au premier message supprimé.
CREATE TABLE IF NOT EXISTS mail_suivis (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- La personne qui suit. `ON DELETE CASCADE` : ses marque-pages partent avec
  -- elle, ils n'ont aucun sens sans elle.
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- `Communication.name` chez Frappe. Une chaîne courte, jamais un contenu.
  --
  -- ⚠️  AUCUNE clé étrangère possible : le document vit dans MariaDB, sur le
  --     site du client. Un message supprimé chez Frappe laissera donc une ligne
  --     orpheline ici. C'est sans conséquence — la lecture croise toujours
  --     cette table avec les messages réellement lus, et une ligne sans message
  --     ne s'affiche nulle part.
  message_id varchar(140) NOT NULL,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, message_id)
);

-- La liste affichée est « mes suivis, les plus récents d'abord ». Sans cet
-- index, elle balaie la table de toute l'entreprise pour n'en garder qu'une
-- personne.
CREATE INDEX IF NOT EXISTS mail_suivis_par_personne_idx
  ON mail_suivis (tenant_id, user_id, cree_le DESC);

ALTER TABLE mail_suivis ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_suivis FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mail_suivis
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON mail_suivis TO nodeos_app;
