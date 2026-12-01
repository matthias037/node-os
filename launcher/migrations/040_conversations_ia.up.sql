-- 040 — Les conversations IA sortent du navigateur.
--
-- ════════════════════════════════════════════════════════════════════════════
-- LE DÉFAUT QUE CETTE MIGRATION RÉPARE
-- ════════════════════════════════════════════════════════════════════════════
--
-- Les conversations de `/conversation` et des cinq copilotes vivaient dans le
-- `localStorage` du navigateur (`node_os_sessions`, `nodeos_erp_conversations`,
-- `nodeos_rh_conv_<id>`…). Constaté par le propriétaire lui-même : ses
-- conversations ont SURVÉCU à la suppression de son compte et à la création d'un
-- nouveau.
--
-- Trois conséquences, et aucune n'est théorique :
--
--   1. supprimer un compte n'efface pas ses conversations — or elles portent des
--      noms, des adresses et des chiffres d'entreprise ;
--   2. sur un poste partagé, celui qui se connecte ensuite lit celles du
--      précédent ;
--   3. le réglage « conversations partagées avec l'équipe » n'avait aucune prise
--      sur elles : il ne gouvernait que le CRM.
--
-- Le même défaut avait déjà été corrigé une fois, côté CRM, en déplaçant les
-- conversations vers un doctype Frappe. Celui-ci était resté.
--
-- ── ⚠️  CASCADE ICI, ALORS QUE L'ATELIER EST EN RESTRICT ────────────────────
--
-- `atelier_conversations.auteur` est en `ON DELETE RESTRICT` : l'agent y AGIT —
-- il crée des documents, envoie des messages — et la trace de ce qui a été fait
-- au nom de quelqu'un doit survivre à son départ.
--
-- Ici, c'est l'inverse, et c'est tout l'objet de la migration : une conversation
-- est une donnée PERSONNELLE, sans effet sur l'entreprise. Effacer le compte
-- doit l'effacer. Choisir `RESTRICT` par symétrie reproduirait exactement le
-- défaut qu'on répare — avec, en prime, une suppression de compte qui échoue.
--
-- ── Une seule paire de tables pour six écrans ──────────────────────────────
--
-- `module` distingue `/conversation` des cinq copilotes. Une table par logiciel
-- aurait donné six schémas à faire évoluer ensemble — c'est déjà l'erreur qui
-- avait produit quatre copies du composant de copilote, et quatre endroits où
-- oublier un correctif.

CREATE TABLE ia_conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  auteur     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- 'conversation' (l'assistant généraliste) | 'erp' | 'rh' | 'gantt' | 'mail' |
  -- 'sessions'. Volontairement un varchar et non un CHECK : le CHECK de
  -- `frappe_sync_queue.operation` a été réécrit SEPT fois, et un module de plus
  -- ne doit pas coûter une migration.
  module     varchar(32) NOT NULL,
  titre      varchar(200) NOT NULL DEFAULT 'Nouvelle conversation',
  archivee   boolean NOT NULL DEFAULT false,
  -- L'épinglage de `/conversation`. Vivait dans le navigateur, comme le reste,
  -- et disparaissait donc d'un poste à l'autre.
  epingle    boolean NOT NULL DEFAULT false,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  maj_le     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ia_conversations_recentes
  ON ia_conversations (tenant_id, module, auteur, maj_le DESC)
  WHERE NOT archivee;

CREATE TABLE ia_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES ia_conversations(id) ON DELETE CASCADE,
  -- L'ordre est porté par un rang explicite, PAS par l'horodatage : une réponse
  -- et la question qui la précède peuvent partager la milliseconde, et un tri
  -- sur `cree_le` reconstruirait alors le dialogue dans le désordre.
  rang            integer NOT NULL,
  role            varchar(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  contenu         text NOT NULL DEFAULT '',
  -- Ce qui accompagne un message et diffère d'un écran à l'autre : les
  -- propositions cliquables des copilotes, le modèle et l'effort de
  -- `/conversation`, le nombre de fichiers joints.
  --
  -- ⚠️  Un `jsonb` plutôt qu'une colonne par cas. Six écrans aux besoins
  --     légèrement différents produiraient sinon une table à vingt colonnes
  --     dont chacune est nulle cinq fois sur six.
  meta            jsonb,
  cree_le         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, rang)
);

CREATE INDEX ia_messages_fil ON ia_messages (conversation_id, rang);

ALTER TABLE ia_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_conversations FORCE  ROW LEVEL SECURITY;
ALTER TABLE ia_messages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_messages      FORCE  ROW LEVEL SECURITY;

-- ⚠️  La RLS cloisonne les ENTREPRISES, pas les personnes. Le cloisonnement par
--     utilisateur — et le réglage « partagées avec l'équipe » — se fait dans les
--     requêtes du dépôt, qui reçoivent l'identité de l'appelant. Le mettre ici
--     supposerait un `app.current_user_id` que rien ne pose aujourd'hui.
CREATE POLICY tenant_isolation ON ia_conversations
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON ia_messages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON ia_conversations TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ia_messages      TO nodeos_app;

-- Rien pour `nodeos_worker` : aucun traitement de fond ne lit ces tables. Le
-- droit s'ajoutera avec le code qui en aura besoin, jamais « au cas où ».
