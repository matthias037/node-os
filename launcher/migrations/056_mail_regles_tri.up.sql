-- ═══════════════════════════════════════════════════════════════════════════
-- Le tri de la messagerie : les règles posées par les personnes
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Ce que cette table porte, et ce qu'elle ne porte PAS ───────────────────
--
-- La CATÉGORIE d'un message (Principale, Notifications, Promotions, Réseaux)
-- n'est pas ici : elle vit chez Frappe, en étiquette sur le message, parce que
-- c'est Frappe qui pagine et compte la liste. Voir `lib/mail/tri.ts`.
--
-- Ici ne vit que la DÉCISION d'une personne : « les messages de cet expéditeur,
-- dans cette boîte, se rangent là ». Le tri automatique est une suite de
-- règles générales ; il se trompera sur un fournisseur qui écrit depuis un
-- outil d'e-mailing, et le seul correctif honnête est que la personne le dise
-- une fois et ne le redise jamais.
--
-- ── Rattachée à la BOÎTE, pas à l'entreprise ───────────────────────────────
--
-- ⚠️  `compte_frappe` est dans la clé. Une règle posée sur `compta@` ne doit
--     pas reclasser le courrier de la boîte personnelle d'un collègue : les
--     deux n'ont ni les mêmes lecteurs, ni les mêmes correspondants.
--
-- ── Aucun contenu ──────────────────────────────────────────────────────────
--
-- Une adresse d'expéditeur et un mot. Ni objet, ni corps, ni identifiant de
-- message : rien qui se périme quand un message disparaît.
CREATE TABLE IF NOT EXISTS mail_regles_tri (
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- `Email Account.name` chez Frappe. Pas de clé étrangère vers `mail_boites` :
  -- une boîte retirée puis raccordée de nouveau retrouve ses règles.
  compte_frappe varchar(140) NOT NULL,
  -- En minuscules, sans le nom affiché. 320 = la longueur maximale d'une adresse.
  expediteur    varchar(320) NOT NULL,
  categorie     varchar(16) NOT NULL
    CHECK (categorie IN ('principal', 'notifications', 'promotions', 'reseaux')),
  -- Qui l'a posée. `SET NULL` : la règle sert toute la boîte, elle survit au
  -- départ de son auteur.
  cree_par      uuid REFERENCES users(id) ON DELETE SET NULL,
  cree_le       timestamptz NOT NULL DEFAULT now(),
  maj_le        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, compte_frappe, expediteur),
  CHECK (expediteur = lower(expediteur))
);

ALTER TABLE mail_regles_tri ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_regles_tri FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mail_regles_tri
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON mail_regles_tri TO nodeos_app;
