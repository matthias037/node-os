-- ════════════════════════════════════════════════════════════════════════════
-- Connecteurs : l'agenda par abonnement, et ce qui part vers les outils du client
-- ════════════════════════════════════════════════════════════════════════════
--
-- ── Pourquoi ces tables existent ───────────────────────────────────────────
--
-- L'écran « Connecteurs » reposait sur les intégrations d'origine de Frappe
-- (Google Agenda, Google Contacts, Google Drive, Dropbox, Slack). Relevé du
-- 05/10/2026 sur les six espaces : AUCUNE n'a jamais été reliée, et aucune ne
-- pouvait aboutir — le jeton Google était émis par la plateforme et rafraîchi
-- par le site, qui n'a pas les identifiants ; Slack enregistrait une adresse
-- vers laquelle rien n'écrivait jamais ; Dropbox enregistrait des clés sans
-- l'autorisation qui va avec.
--
-- Ce qui suit ne dépend plus d'aucune de ces intégrations. Tout vit ici, et
-- c'est le launcher qui lit Frappe puis écrit vers l'extérieur.
--
-- ── Deux objets, deux propriétaires ────────────────────────────────────────
--
--   • l'AGENDA appartient à une PERSONNE : ses relances, ses tâches, ses
--     congés. Un lien privé par personne, que son agenda relit de lui-même ;
--   • un CANAL appartient à l'ENTREPRISE : un salon Slack, Discord ou Google
--     Chat, ou une adresse d'automatisation (Zapier, Make, n8n). C'est le
--     Dirigeant qui le pose.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. L'abonnement d'agenda
-- ─────────────────────────────────────────────────────────────────────────
--
-- ── Le lien n'est PAS stocké ───────────────────────────────────────────────
--
-- Il porte l'entreprise, la personne et un numéro de version, scellés par un
-- HMAC dont la clé vit hors de la base (`LAUNCHER_ENCRYPTION_KEY`). Une copie
-- de cette table ne donne donc aucun lien utilisable.
--
-- « Renouveler le lien » augmente `version` : l'ancien lien, où qu'il ait été
-- collé, cesse de répondre à la lecture suivante. C'est le seul geste de
-- révocation, et il ne demande rien à l'agenda d'en face.
CREATE TABLE IF NOT EXISTS agenda_abonnements (
  user_id     uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  version     integer NOT NULL DEFAULT 1 CHECK (version > 0),
  -- Coupé sans être supprimé : la personne retrouve ses réglages en réactivant,
  -- mais le lien précédent ne répond plus (la version monte à la réactivation).
  actif       boolean NOT NULL DEFAULT true,
  -- Ce que la personne veut y voir. Pas d'énumération SQL : une source de plus
  -- ne doit pas exiger une migration. Les valeurs inconnues sont ignorées à la
  -- lecture (`lib/agenda/sources.ts`).
  sources     text[] NOT NULL DEFAULT ARRAY['relances', 'taches', 'conges']::text[],
  cree_le     timestamptz NOT NULL DEFAULT now(),
  maj_le      timestamptz NOT NULL DEFAULT now(),
  -- ── La preuve que cela fonctionne ────────────────────────────────────────
  --
  -- Un abonnement d'agenda échoue en silence : l'agenda d'en face ne dit rien
  -- quand il ne lit plus. Ces trois colonnes permettent d'écrire à l'écran
  -- « lu il y a deux heures par Google Agenda » — ou « jamais lu ».
  --
  -- ⚠️  `dernier_lecteur` est une FAMILLE (« Google Agenda », « Outlook »…),
  --     jamais l'en-tête brut du client : rien ici ne doit permettre de
  --     reconnaître un appareil.
  derniere_lecture_le timestamptz,
  dernier_lecteur     varchar(40),
  lectures            integer NOT NULL DEFAULT 0,
  -- Même garde que `user_page_access` : un abonnement ne peut pas être rattaché
  -- à la personne d'une AUTRE entreprise, même si la politique était contournée.
  CONSTRAINT agenda_abonnements_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS agenda_abonnements_tenant_idx ON agenda_abonnements (tenant_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Les canaux
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS connecteurs_canaux (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  genre       varchar(16) NOT NULL
    CHECK (genre IN ('slack', 'discord', 'google_chat', 'webhook')),
  libelle     varchar(80) NOT NULL,
  -- ── L'adresse EST le secret ──────────────────────────────────────────────
  --
  -- Qui connaît l'adresse d'un webhook Slack peut écrire dans le salon. Elle
  -- est donc chiffrée (AES-256-GCM, `lib/crypto/secret-box.ts`), comme les clés
  -- d'API des sites. Frappe, lui, la gardait en clair dans un champ `Data`.
  adresse_chiffree text NOT NULL,
  -- Ce que l'écran a le droit de montrer : le service et la fin de l'adresse,
  -- assez pour reconnaître son salon, pas assez pour y écrire.
  adresse_apercu   varchar(120) NOT NULL,
  -- Clé de signature (genre « webhook » seulement), chiffrée elle aussi : elle
  -- permet à celui qui reçoit de vérifier que le message vient bien de nous.
  cle_chiffree     text,
  -- Les événements auxquels le canal est abonné (`lib/connecteurs/catalogue.ts`).
  evenements  text[] NOT NULL DEFAULT ARRAY[]::text[],
  actif       boolean NOT NULL DEFAULT true,
  -- Renseigné quand le canal a été coupé D'OFFICE (adresse supprimée chez le
  -- fournisseur, plus aucune réponse depuis des jours). Vide si c'est le
  -- Dirigeant qui l'a coupé.
  coupe_motif varchar(300),
  cree_par    uuid REFERENCES users(id) ON DELETE SET NULL,
  cree_le     timestamptz NOT NULL DEFAULT now(),
  maj_le      timestamptz NOT NULL DEFAULT now(),
  dernier_envoi_le  timestamptz,
  dernier_succes_le timestamptz,
  -- La dernière réponse, telle qu'elle peut se lire : « Slack a répondu 404 ».
  -- Jamais le contenu du message envoyé.
  dernier_detail    varchar(300),
  echecs_de_suite   integer NOT NULL DEFAULT 0 CHECK (echecs_de_suite >= 0)
);

CREATE INDEX IF NOT EXISTS connecteurs_canaux_tenant_idx ON connecteurs_canaux (tenant_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Où en est la relève, par entreprise et par événement
-- ─────────────────────────────────────────────────────────────────────────
--
-- ⚠️  LES DEUX VALEURS SONT DES HEURES DE FRAPPE, PAS DES NÔTRES. Frappe rend
--     des dates sans fuseau, à l'heure du site. Les comparer à `now()` de
--     PostgreSQL décalerait la relève d'une ou deux heures selon la saison —
--     et un événement survenu dans l'écart ne serait jamais signalé. On
--     conserve donc la chaîne telle que Frappe l'a rendue, et on la lui
--     renvoie telle quelle.
CREATE TABLE IF NOT EXISTS connecteurs_curseurs (
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  evenement    varchar(40) NOT NULL,
  -- Tout ce qui est antérieur a déjà été examiné.
  curseur      varchar(40) NOT NULL,
  -- Le moment où la surveillance a commencé : rien de ce qui a été CRÉÉ avant
  -- n'est signalé, même si le document est modifié depuis. Sans cela, brancher
  -- un canal ferait remonter des factures vieilles de six mois à la première
  -- retouche.
  actif_depuis varchar(40) NOT NULL,
  -- Dernière relève (notre horloge, celle-ci) : une surveillance interrompue
  -- plus d'un jour repart de l'instant présent au lieu de déverser l'arriéré.
  releve_le    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, evenement)
);

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Ce qui a été constaté, et ce qui est parti
-- ─────────────────────────────────────────────────────────────────────────
--
-- ── Aucun contenu ──────────────────────────────────────────────────────────
--
-- Une occurrence est un identifiant de document (« CRM-DEAL-2026-00012 ») et
-- le nom d'un événement. Ni nom de client, ni montant, ni message : le texte
-- est composé au moment de l'envoi, en relisant le document chez Frappe, et
-- n'est conservé nulle part.
--
-- ── Pourquoi elles ne sont pas purgées ─────────────────────────────────────
--
-- C'est la mémoire qui empêche de signaler deux fois la même chose. Une facture
-- validée garde son identifiant ; si elle est retouchée dans un an, seule cette
-- ligne dit qu'elle a déjà été annoncée. Elles partent avec l'entreprise.
CREATE TABLE IF NOT EXISTS connecteurs_occurrences (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  evenement   varchar(40) NOT NULL,
  -- Ce qui rend l'occurrence unique : le document, ou la ligne du journal de
  -- statuts quand un même document peut vivre l'événement plusieurs fois.
  occurrence  varchar(140) NOT NULL,
  -- Le document à relire pour composer le message.
  document    varchar(140) NOT NULL,
  detectee_le timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, evenement, occurrence)
);

CREATE TABLE IF NOT EXISTS connecteurs_envois (
  occurrence_id bigint NOT NULL REFERENCES connecteurs_occurrences(id) ON DELETE CASCADE,
  canal_id      uuid NOT NULL REFERENCES connecteurs_canaux(id) ON DELETE CASCADE,
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  etat          varchar(12) NOT NULL DEFAULT 'attente'
    CHECK (etat IN ('attente', 'envoye', 'abandonne')),
  tentatives    integer NOT NULL DEFAULT 0 CHECK (tentatives >= 0),
  -- Pas avant : c'est ce qui espace les nouvelles tentatives.
  prochaine_le  timestamptz NOT NULL DEFAULT now(),
  cree_le       timestamptz NOT NULL DEFAULT now(),
  termine_le    timestamptz,
  detail        varchar(300),
  PRIMARY KEY (occurrence_id, canal_id)
);

-- La relève ne lit que ce qui attend : l'index ne porte que ces lignes-là.
CREATE INDEX IF NOT EXISTS connecteurs_envois_attente_idx
  ON connecteurs_envois (tenant_id, prochaine_le)
  WHERE etat = 'attente';

-- ─────────────────────────────────────────────────────────────────────────
-- Cloisonnement
-- ─────────────────────────────────────────────────────────────────────────
ALTER TABLE agenda_abonnements      ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_abonnements      FORCE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_canaux      ENABLE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_canaux      FORCE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_curseurs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_curseurs    FORCE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_occurrences FORCE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_envois      ENABLE ROW LEVEL SECURITY;
ALTER TABLE connecteurs_envois      FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON agenda_abonnements
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON connecteurs_canaux
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON connecteurs_curseurs
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON connecteurs_occurrences
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON connecteurs_envois
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON agenda_abonnements      TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON connecteurs_canaux      TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON connecteurs_curseurs    TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON connecteurs_occurrences TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON connecteurs_envois      TO nodeos_app;

-- ── Ce que l'exploitation peut lire, et rien de plus ───────────────────────
--
-- L'ordonnanceur doit savoir QUELLES entreprises ont un canal en service, pour
-- ne relever que celles-là. Il n'a besoin ni de l'adresse, ni de la clé, ni du
-- libellé : le droit est donné colonne par colonne, et les deux secrets
-- restent hors de portée du rôle qui lit en travers de toutes les entreprises.
--
-- ⚠️  LE `REVOKE` N'EST PAS UNE PRÉCAUTION, IL EST NÉCESSAIRE. L'amorçage de la
--     base (`postgres/init/00-create-owner.sh`) pose des privilèges PAR DÉFAUT :
--     toute table créée par `nodeos_owner` est lisible d'office, en entier, par
--     `nodeos_admin`. Vérifié sur le serveur le 06/10/2026 (`pg_default_acl`).
--     Sans ce retrait, le droit par colonnes s'AJOUTERAIT à une lecture déjà
--     complète, et ne restreindrait rien du tout.
--
--     « Ne rien accorder » ne suffit donc pas à fermer une table à ce rôle : il
--     faut le lui retirer.
REVOKE ALL ON connecteurs_canaux FROM nodeos_admin;
GRANT SELECT (tenant_id, actif) ON connecteurs_canaux TO nodeos_admin;
