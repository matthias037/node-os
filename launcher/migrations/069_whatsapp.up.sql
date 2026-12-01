-- ════════════════════════════════════════════════════════════════════════════
-- Connecteurs : WhatsApp devient un genre de canal
-- ════════════════════════════════════════════════════════════════════════════
--
-- « vasi fait whatsapp maintenant » (Matthias, 08/10/2026), et son choix :
-- prévenir l'ÉQUIPE. Le Dirigeant et ses collègues reçoivent sur leur WhatsApp
-- ce qui s'annonce déjà dans Slack ou Teams. Un seul numéro expéditeur, celui
-- de NØDE OS ; Meta facture chaque message, à notre charge, sous un plafond par
-- entreprise.
--
-- ── Ce qui distingue WhatsApp de tous les autres genres ────────────────────
--
-- Un salon Slack est une ADRESSE que le Dirigeant colle : qui la connaît peut y
-- écrire, et c'est lui qui la possède. Un numéro WhatsApp est le téléphone
-- d'une PERSONNE. Le Dirigeant ne peut pas le saisir à sa place : WhatsApp
-- exige que la personne ait demandé à recevoir, et c'est aussi la seule preuve
-- que le numéro est le sien.
--
-- Un canal WhatsApp naît donc autrement :
--
--   1. le Dirigeant crée une INVITATION (un nom, des événements), qui porte un
--      code à usage unique valable un quart d'heure ;
--   2. la personne envoie ce code, depuis SON téléphone, au numéro de NØDE OS ;
--   3. à la réception, et seulement là, le canal est créé.
--
-- Rien de ce que le Dirigeant fait seul ne peut donc faire partir un message
-- vers un téléphone.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Le genre
-- ─────────────────────────────────────────────────────────────────────────
--
-- `DROP` sans « IF EXISTS », à dessein : si la contrainte ne porte plus ce nom,
-- la migration doit ÉCHOUER — sinon elle en poserait une seconde à côté de
-- l'ancienne, et le genre resterait refusé sans que rien ne le dise.
ALTER TABLE connecteurs_canaux DROP CONSTRAINT connecteurs_canaux_genre_check;
ALTER TABLE connecteurs_canaux
  ADD CONSTRAINT connecteurs_canaux_genre_check
  CHECK (genre IN ('slack', 'discord', 'google_chat', 'teams', 'whatsapp', 'webhook'));

-- Un canal WhatsApp n'a pas de clé de signature : il n'y a rien à signer, et
-- une clé posée là par erreur serait un secret sans usage.
ALTER TABLE connecteurs_canaux
  ADD CONSTRAINT connecteurs_canaux_whatsapp_sans_cle
  CHECK (genre <> 'whatsapp' OR cle_chiffree IS NULL);

-- ── Ce que ses colonnes veulent dire pour un canal WhatsApp ────────────────
--
--   • `adresse_chiffree` : le destinataire — son numéro, ou l'identifiant que
--     WhatsApp donne à qui masque son numéro, ou les deux. Chiffré comme une
--     adresse de webhook : c'est une donnée personnelle, et qui la connaît
--     peut être joint ;
--   • `adresse_apercu` : les quatre derniers chiffres, pour que le Dirigeant
--     reconnaisse de qui il s'agit.

-- De quoi rattacher une ligne à un canal ET à son entreprise d'un seul lien :
-- voir les deux tables ci-dessous.
ALTER TABLE connecteurs_canaux
  ADD CONSTRAINT connecteurs_canaux_id_tenant_key UNIQUE (id, tenant_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Les invitations
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE whatsapp_invitations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- ── Le code n'est PAS stocké ─────────────────────────────────────────────
  --
  -- Seule son empreinte l'est (HMAC-SHA256, clé hors de la base :
  -- `LAUNCHER_ENCRYPTION_KEY`). Une copie de cette table ne donne aucun code
  -- utilisable, même pendant le quart d'heure où il vaut.
  --
  -- Unique en travers des entreprises : c'est par elle que le message reçu
  -- retrouve l'entreprise qui a invité.
  code_empreinte varchar(64) NOT NULL UNIQUE,
  -- Le nom que le Dirigeant donne au canal : « Marc — atelier ».
  libelle        varchar(80) NOT NULL,
  evenements     text[] NOT NULL CHECK (cardinality(evenements) > 0),
  cree_par       uuid REFERENCES users(id) ON DELETE SET NULL,
  cree_le        timestamptz NOT NULL DEFAULT now(),
  expire_le      timestamptz NOT NULL,
  acceptee_le    timestamptz,
  -- Le canal qu'elle a fait naître. Supprimé depuis : l'invitation reste, vide.
  canal_id       uuid REFERENCES connecteurs_canaux(id) ON DELETE SET NULL,
  -- Ce que l'écran peut dire d'une tentative qui n'a pas abouti : « WhatsApp a
  -- refusé notre réponse ». Jamais le numéro de qui a essayé.
  detail         varchar(300),
  -- ⚠️  La durée de vie est bornée PAR LA BASE, pas seulement par le code : un
  --     défaut qui poserait « expire dans dix ans » ferait d'un code un accès
  --     permanent aux notifications d'une entreprise. Une heure est le plafond ;
  --     le code, lui, en donne un quart.
  CONSTRAINT whatsapp_invitations_duree
    CHECK (expire_le > cree_le AND expire_le <= cree_le + interval '1 hour')
);

CREATE INDEX whatsapp_invitations_tenant_idx ON whatsapp_invitations (tenant_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Qui reçoit — sans le dire
-- ─────────────────────────────────────────────────────────────────────────
--
-- ── Pourquoi une table de plus ─────────────────────────────────────────────
--
-- Quand quelqu'un répond « STOP », WhatsApp nous donne son numéro : il faut
-- retrouver SES canaux, dans toutes les entreprises qui le préviennent. Or le
-- destinataire d'un canal est chiffré avec un aléa — deux chiffrements du même
-- numéro ne se ressemblent pas, et rien ne s'y cherche.
--
-- Cette table porte donc une EMPREINTE du destinataire (HMAC-SHA256, clé hors
-- de la base) : on peut y chercher un numéro qu'on connaît, on ne peut pas en
-- tirer un numéro. Un canal en a une ou deux — le numéro, et l'identifiant
-- WhatsApp de la personne quand il nous est donné.
CREATE TABLE whatsapp_destinataires (
  canal_id   uuid NOT NULL,
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  empreinte  varchar(64) NOT NULL,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (canal_id, empreinte),
  -- Une même personne n'a qu'UN canal par entreprise : deux canaux vers le même
  -- téléphone, ce seraient deux messages — et deux fois le prix — pour chaque
  -- événement.
  CONSTRAINT whatsapp_destinataires_un_par_entreprise UNIQUE (tenant_id, empreinte),
  -- ⚠️  Le canal ET son entreprise, d'un seul lien. Les contrôles de clé
  --     étrangère ne passent PAS par le cloisonnement : avec un simple lien
  --     vers `connecteurs_canaux(id)`, une ligne de l'entreprise A pourrait
  --     désigner le canal de l'entreprise B, et un « STOP » de A couperait un
  --     canal de B.
  CONSTRAINT whatsapp_destinataires_canal_fk
    FOREIGN KEY (canal_id, tenant_id) REFERENCES connecteurs_canaux(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX whatsapp_destinataires_empreinte_idx ON whatsapp_destinataires (empreinte);

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Ce qui est parti
-- ─────────────────────────────────────────────────────────────────────────
--
-- ── Trois usages, et aucun contenu ─────────────────────────────────────────
--
--   • le PLAFOND : Meta facture chaque message de notification. On compte donc
--     ceux du mois, par entreprise, avant d'en envoyer un de plus ;
--   • la PREUVE : WhatsApp accepte un message, puis dit plus tard s'il a été
--     remis. Son identifiant (`wamid`) est ce qui relie les deux ;
--   • le prix : la catégorie que Meta a retenue, et si le message est facturé.
--
-- Ni texte, ni numéro, ni nom de client : un identifiant de message, une date,
-- un état.
CREATE TABLE whatsapp_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  canal_id    uuid,
  -- L'identifiant que WhatsApp donne au message. Ce n'est pas un secret : il ne
  -- permet ni de lire le message, ni d'en envoyer un.
  wamid       varchar(200) NOT NULL UNIQUE,
  -- « evenement » et « essai » partent par un modèle de message, que Meta
  -- facture : ce sont eux que le plafond compte. « reponse » est un texte libre,
  -- en réponse à la personne (l'accueil, par exemple).
  nature      varchar(12) NOT NULL CHECK (nature IN ('evenement', 'essai', 'reponse')),
  envoye_le   timestamptz NOT NULL DEFAULT now(),
  -- ⚠️  Pas d'état « lu ». WhatsApp nous dit aussi quand un message a été LU —
  --     si la personne laisse voir ses accusés de lecture. Nous n'en avons aucun
  --     usage, et un écran qui dirait au Dirigeant à quelle heure son salarié a
  --     ouvert son téléphone serait une surveillance que personne n'a demandée :
  --     un message lu est noté « remis », rien de plus.
  etat        varchar(12) NOT NULL DEFAULT 'accepte'
    CHECK (etat IN ('accepte', 'envoye', 'remis', 'echec')),
  etat_le     timestamptz,
  erreur      varchar(300),
  categorie   varchar(24),
  facturable  boolean,
  -- ⚠️  Le canal supprimé, la ligne RESTE (seul `canal_id` est vidé) : sinon,
  --     supprimer puis recréer un canal remettrait le compteur du mois à zéro,
  --     et le plafond ne plafonnerait plus rien.
  CONSTRAINT whatsapp_messages_canal_fk
    FOREIGN KEY (canal_id, tenant_id) REFERENCES connecteurs_canaux(id, tenant_id) ON DELETE SET NULL (canal_id)
);

-- Le compte du mois ne lit que ce qui est facturé.
CREATE INDEX whatsapp_messages_plafond_idx ON whatsapp_messages (tenant_id, envoye_le) WHERE nature <> 'reponse';
-- « Ce message est-il le dernier de son canal ? » — pour ne pas laisser l'état
-- tardif d'un vieux message recouvrir celui d'un plus récent.
CREATE INDEX whatsapp_messages_canal_idx ON whatsapp_messages (canal_id, id);

-- ─────────────────────────────────────────────────────────────────────────
-- Cloisonnement
-- ─────────────────────────────────────────────────────────────────────────
ALTER TABLE whatsapp_invitations   ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_invitations   FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_destinataires ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_destinataires FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages      FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON whatsapp_invitations
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON whatsapp_destinataires
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON whatsapp_messages
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_invitations   TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_destinataires TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_messages      TO nodeos_app;

-- ── Ce que la réception peut lire en travers des entreprises ───────────────
--
-- Un message qui arrive de WhatsApp ne dit pas à quelle entreprise il
-- s'adresse : il faut la retrouver, par le code (une invitation), par le
-- numéro (un « STOP ») ou par l'identifiant du message (un état de remise).
-- C'est le seul usage du rôle qui lit en travers, et il n'a droit qu'aux
-- colonnes qui servent à cela — aucune ne dit QUI, ni QUOI.
--
-- ⚠️  Le `REVOKE` est NÉCESSAIRE : l'amorçage de la base donne d'office à ce
--     rôle la lecture entière de toute table neuve (voir la migration 059).
REVOKE ALL ON whatsapp_invitations   FROM nodeos_admin;
REVOKE ALL ON whatsapp_destinataires FROM nodeos_admin;
REVOKE ALL ON whatsapp_messages      FROM nodeos_admin;
GRANT SELECT (id, tenant_id, code_empreinte, expire_le, acceptee_le) ON whatsapp_invitations TO nodeos_admin;
GRANT SELECT (canal_id, tenant_id, empreinte) ON whatsapp_destinataires TO nodeos_admin;
GRANT SELECT (id, tenant_id, wamid) ON whatsapp_messages TO nodeos_admin;
