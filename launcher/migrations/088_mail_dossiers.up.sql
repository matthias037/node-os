-- ═══════════════════════════════════════════════════════════════════════════
-- Les dossiers de la messagerie (18/10/2026)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- « rajoute la possibilité de créer des dossiers pour les mails afin de les
-- ranger » (Matthias).
--
-- ── Un dossier appartient à une BOÎTE, pas à une personne ──────────────────
--
-- Comme la corbeille et les onglets, ranger un message est une propriété DU
-- MESSAGE : sur `contact@`, partagée par trois personnes, le dossier « Litige
-- Dupont » est le même pour les trois. Un dossier rattaché à la personne
-- ferait ranger le message chez l'un et le laisserait en réception chez les
-- deux autres — qui le traiteraient une seconde fois.
--
-- ⚠️  Et on ne voit QUE les dossiers des boîtes qu'on lit (filtre par boîte,
--     `lib/mail/dossiers.ts`) : le nom d'un dossier dit déjà quelque chose
--     (« Licenciement M. X »), il ne doit pas fuir hors de sa boîte.
--
-- ── Le rangement lui-même vit chez Frappe ──────────────────────────────────
--
-- Le message porte l'étiquette du dossier (`_user_tags`), posée par le compte
-- de service, comme les onglets (`lib/mail/tri.ts`). Ici, seulement le nom et
-- l'étiquette : rien du contenu des messages.
CREATE TABLE IF NOT EXISTS mail_dossiers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- La boîte qui porte le dossier. Supprimée, ses dossiers partent avec elle.
  boite_id   uuid NOT NULL REFERENCES mail_boites(id) ON DELETE CASCADE,
  nom        varchar(60) NOT NULL CHECK (char_length(btrim(nom)) BETWEEN 1 AND 60),
  -- L'étiquette posée sur les messages : `nodeos-dossier-` + 8 caractères.
  -- Fixée à la création : renommer un dossier ne touche AUCUN message.
  etiquette  varchar(40) NOT NULL CHECK (etiquette ~ '^nodeos-dossier-[a-z0-9]{8}$'),
  cree_par   uuid REFERENCES users(id) ON DELETE SET NULL,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mail_dossiers_etiquette_unique UNIQUE (tenant_id, etiquette)
);

-- Deux dossiers du même nom dans une boîte, et l'on range au hasard.
CREATE UNIQUE INDEX IF NOT EXISTS mail_dossiers_nom_unique
  ON mail_dossiers (tenant_id, boite_id, lower(btrim(nom)));

ALTER TABLE mail_dossiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_dossiers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mail_dossiers
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON mail_dossiers TO nodeos_app;

-- L'exploitant compte, il ne lit pas les noms de dossiers d'un client.
REVOKE ALL ON mail_dossiers FROM nodeos_admin;
GRANT SELECT (tenant_id, cree_le) ON mail_dossiers TO nodeos_admin;
