-- 045 — Le support client.
--
-- ════════════════════════════════════════════════════════════════════════════
-- CE QUE CETTE TABLE REMPLACE
-- ════════════════════════════════════════════════════════════════════════════
--
-- Rien. Et c'est le problème : un client bloqué n'avait qu'une adresse e-mail.
-- Un message perdu dans une boîte mutualisée n'a ni état, ni historique, ni
-- moyen pour le client de savoir si quelqu'un l'a lu. La question « où en est
-- ma demande ? » n'avait aucune réponse.
--
-- ── ⚠️  DEUX TABLES, PARCE QU'UN TICKET EST UNE CONVERSATION ──────────────
--
-- Un champ `reponse` unique aurait tenu dans une table. Il aurait aussi rendu
-- impossible le deuxième aller-retour — celui qui arrive presque toujours,
-- « pouvez-vous préciser ? ». Le fil est donc une table à part, et chaque
-- message dit s'il vient du client ou de nous.
--
-- ── ⚠️  L'EXPLOITANT LIT ICI, CONTRAIREMENT AU POINTAGE ───────────────────
--
-- La migration 041 refuse explicitement tout `GRANT … TO nodeos_admin` : les
-- codes de pointage sont des secrets de salariés, et l'exploitant n'a aucune
-- raison d'y accéder. Un ticket de support, lui, EST ADRESSÉ à l'exploitant :
-- le lire est la finalité même de la table, et le lui refuser viderait la
-- fonction de son sens.
--
-- ⚠️  Le droit accordé reste `SELECT` SEUL. Le rôle d'exploitation ouvre ses
--     transactions en `READ ONLY` et ne doit jamais écrire chez un client :
--     une réponse de l'exploitant passe par `withTenant`, avec le contexte du
--     client concerné, exactement comme l'exige le commentaire de
--     `lib/db/admin.ts`. C'est ce qui garantit qu'on écrit chez le bon.

CREATE TABLE support_tickets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- ⚠️  `ON DELETE SET NULL`, et non CASCADE. Un ticket doit survivre au départ
  --     de la personne qui l'a ouvert : c'est l'historique du support, pas la
  --     propriété d'un compte. Le nom et l'adresse sont donc RECOPIÉS, sans
  --     quoi un ticket orphelin deviendrait anonyme.
  auteur        uuid REFERENCES users(id) ON DELETE SET NULL,
  auteur_nom    varchar(200) NOT NULL,
  auteur_email  varchar(320) NOT NULL,

  sujet         varchar(200) NOT NULL,
  categorie     text NOT NULL DEFAULT 'question'
                CHECK (categorie IN ('probleme', 'question', 'suggestion', 'facturation')),
  statut        text NOT NULL DEFAULT 'ouvert'
                CHECK (statut IN ('ouvert', 'en_cours', 'resolu')),

  -- L'écran depuis lequel le ticket a été ouvert. Il évite le premier
  -- aller-retour, celui qui coûte une journée : « sur quelle page étiez-vous ? »
  ecran         varchar(200),

  cree_le       timestamptz NOT NULL DEFAULT now(),
  -- Bougé à chaque message : c'est ce qui trie la file de l'exploitant.
  maj_le        timestamptz NOT NULL DEFAULT now(),
  -- Dernière ouverture du fil par le client. Sert à marquer « réponse non lue »
  -- sans avoir à tenir un compteur qui divergerait.
  lu_le         timestamptz
);

CREATE TABLE support_messages (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ticket_id      uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,

  -- ⚠️  D'où vient le message. Un booléen plutôt qu'un lien vers `users` : la
  --     réponse de l'exploitant n'est écrite par AUCUN compte du client, et
  --     lier les deux obligerait à créer un utilisateur fantôme chez chacun.
  de_lexploitant boolean NOT NULL DEFAULT false,
  auteur_nom     varchar(200) NOT NULL,
  corps          text NOT NULL,
  cree_le        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX support_tickets_file ON support_tickets (statut, maj_le DESC);
CREATE INDEX support_messages_fil ON support_messages (ticket_id, cree_le);

ALTER TABLE support_tickets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets  FORCE  ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON support_tickets
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON support_messages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON support_tickets  TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON support_messages TO nodeos_app;

-- Voir l'en-tête : lecture seule, et c'est la finalité de la table.
GRANT SELECT ON support_tickets  TO nodeos_admin;
GRANT SELECT ON support_messages TO nodeos_admin;

-- ⚠️  Rien pour `nodeos_worker` : aucun traitement de fond n'y touche. Le droit
--     s'ajoutera avec le code qui en aura besoin — une relance automatique des
--     tickets sans réponse, par exemple, qui n'existe pas aujourd'hui.
