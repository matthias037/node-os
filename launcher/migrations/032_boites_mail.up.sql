-- ═══════════════════════════════════════════════════════════════════════════
-- Plusieurs boîtes mail par entreprise, et qui les relève
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Ce qui manquait ────────────────────────────────────────────────────────
--
-- Frappe sait déjà tenir N `Email Account` sur un site : relever plusieurs
-- boîtes en IMAP, en poster par SMTP, et rattacher chaque message reçu à la
-- fiche qui le concerne. Rien de tout cela n'était atteignable, pour deux
-- raisons distinctes :
--
--   • l'ordonnanceur du site était à 0 — corrigé le 02/09/2026 dans le
--     provisionneur et dans `docker/init.sh`. Sans lui, ni relève ni envoi ;
--   • le seul écran pour déclarer un compte est le Desk de Frappe, que nos
--     clients ne voient pas. Il n'existait donc AUCUN chemin produit.
--
-- Cette table est le second morceau : le registre des boîtes de l'entreprise,
-- et de qui les lit.
--
-- ── Ce que cette table ne contient PAS : le mot de passe ────────────────────
--
-- ⚠️  Aucune colonne de secret ici, et c'est délibéré. Le mot de passe IMAP /
--     SMTP part directement vers Frappe, qui le chiffre dans sa table `__Auth`
--     avec la clé du site. Le recopier ici l'exposerait une seconde fois, dans
--     une base qui n'a pas été conçue pour en garder — et nous obligerait à
--     répondre, un jour, de deux copies au lieu d'une.
--
--     Conséquence assumée : on ne peut pas RELIRE un mot de passe pour le
--     réafficher. L'écran de réglages propose de le remplacer, jamais de le
--     montrer. C'est le comportement correct de toute façon.
--
-- ── Deux portées, et une asymétrie assumée avec les Sessions IA ─────────────
--
-- `personnelle` : la boîte d'une personne. Elle seule la relève dans NØDE Mail.
-- `partagee`    : contact@, compta@, sav@ — plusieurs personnes nommément.
--
-- ⚠️  Contrairement aux Sessions IA, le Dirigeant n'a PAS d'accès de règle aux
--     boîtes personnelles de ses salariés. Un compte-rendu de réunion est un
--     document de gestion, créé exprès ; une boîte mail est un flux continu de
--     correspondance qui charrie aussi du personnel. La jurisprudence française
--     (Cass. soc., 2 oct. 2001, Nikon) protège les messages identifiés comme
--     personnels, et un accès patronal silencieux à une boîte entière ne se
--     défend pas de la même manière.
--
-- ⚠️  MAIS — et c'est écrit ici pour que personne ne s'y trompe — ce n'est PAS
--     une frontière opposable. Le Dirigeant porte le rôle Frappe
--     `System Manager` sur son site (voir `lib/tenancy/provisioning.ts`) : il
--     peut lire n'importe quelle `Communication` par l'API de Frappe. Cette
--     table décide de ce que NØDE MAIL montre, pas de ce que le site permet.
--     L'écran le dit au salarié en toutes lettres plutôt que de lui vendre une
--     confidentialité que nous ne tenons pas.

CREATE TYPE mail_portee AS ENUM ('personnelle', 'partagee');

CREATE TABLE IF NOT EXISTS mail_boites (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  adresse       varchar(255) NOT NULL,
  libelle       varchar(120) NOT NULL,

  -- ⚠️  Pas de DEFAULT, même raison qu'à la migration 030 : un défaut
  --     silencieux est le mécanisme qui produit les trous de visibilité.
  --     `NOT NULL` sans défaut fait échouer un chemin d'insertion distrait,
  --     au lieu de publier la boîte à toute l'entreprise.
  portee        mail_portee NOT NULL,

  -- Renseigné pour une boîte personnelle, NULL pour une boîte partagée.
  -- La contrainte plus bas interdit les deux incohérences.
  proprietaire  uuid REFERENCES users(id) ON DELETE CASCADE,

  -- Ce que Frappe en fait. Séparés parce qu'ils le sont chez lui, et parce
  -- qu'une boîte d'envoi seule (une adresse `ne-pas-repondre@`) est un cas réel.
  entrant       boolean NOT NULL DEFAULT true,
  sortant       boolean NOT NULL DEFAULT true,

  -- Le pont vers le CRM. `crm/utils/__init__.py:create_lead_from_incoming_email`
  -- crée un CRM Lead quand un inconnu écrit sur une boîte qui porte ce drapeau.
  -- Le mécanisme existe et est testé dans l'app CRM ; il n'était jamais activé
  -- faute d'écran pour le faire.
  creer_prospect boolean NOT NULL DEFAULT false,

  -- Nom du document `Email Account` côté Frappe. Sans lui on ne saurait pas
  -- quelle fiche mettre à jour ni supprimer — Frappe nomme d'après le libellé,
  -- que l'utilisateur peut changer.
  compte_frappe varchar(140),

  -- Dernier diagnostic connu, écrit par le test de connexion. Purement
  -- informatif : la vérité reste chez Frappe.
  etat          varchar(24) NOT NULL DEFAULT 'a_verifier',
  etat_detail   text,
  etat_le       timestamptz,

  cree_par      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  -- Une boîte personnelle a un propriétaire, une boîte partagée n'en a pas.
  -- Sans cette contrainte, une boîte personnelle sans propriétaire ne serait
  -- lisible par personne, et une boîte partagée avec propriétaire donnerait un
  -- accès qui n'apparaît dans aucune liste de membres.
  CONSTRAINT mail_boites_proprietaire_coherent CHECK (
    (portee = 'personnelle' AND proprietaire IS NOT NULL)
    OR (portee = 'partagee' AND proprietaire IS NULL)
  )
);

-- Une adresse ne peut être déclarée qu'une fois par entreprise : deux fiches
-- pour `contact@` relèveraient la même boîte deux fois et créeraient chaque
-- message en double.
CREATE UNIQUE INDEX IF NOT EXISTS mail_boites_adresse_key
  ON mail_boites (tenant_id, LOWER(adresse));

CREATE INDEX IF NOT EXISTS mail_boites_tenant_idx
  ON mail_boites (tenant_id, portee, proprietaire);

-- ── Les membres d'une boîte partagée ───────────────────────────────────────
--
-- `peut_envoyer` est distinct de la lecture, parce que les deux gestes n'ont
-- pas le même poids : lire `compta@` est une tâche d'équipe, écrire DEPUIS
-- `compta@` engage l'entreprise sous une adresse qui n'est celle de personne.
CREATE TABLE IF NOT EXISTS mail_boite_membres (
  boite_id     uuid NOT NULL REFERENCES mail_boites(id) ON DELETE CASCADE,
  -- Recopié depuis la boîte pour que la RLS s'applique ici aussi : sans
  -- `tenant_id` sur la table, la politique ne peut pas s'écrire, et une
  -- jointure suffirait à contourner l'isolation.
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peut_envoyer boolean NOT NULL DEFAULT false,
  ajoute_le    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (boite_id, user_id)
);

CREATE INDEX IF NOT EXISTS mail_boite_membres_user_idx
  ON mail_boite_membres (tenant_id, user_id);

ALTER TABLE mail_boites ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_boites FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mail_boites
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE mail_boite_membres ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_boite_membres FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mail_boite_membres
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON mail_boites TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON mail_boite_membres TO nodeos_app;

COMMENT ON TABLE mail_boites IS
  'Boîtes mail déclarées par l''entreprise. Aucun secret ici : les mots de passe restent chiffrés côté Frappe.';
COMMENT ON COLUMN mail_boites.creer_prospect IS
  'Active le pont CRM : un inconnu qui écrit ici devient un CRM Lead.';
