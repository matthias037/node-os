-- 039 — L'atelier : les conversations où l'agent TRAVAILLE, et ce qu'il y a fait.
--
-- ── Pourquoi ces conversations vivent en base, contrairement aux autres ──────
--
-- ⚠️  L'assistant `/conversation` garde tout dans le `localStorage` du
--     navigateur. C'est tenable pour un échange de texte ; c'est intenable ici,
--     et pour trois raisons qui n'existaient pas avant :
--
--     1. L'AGENT AGIT. Un devis créé, un e-mail parti : il faut pouvoir dire
--        QUI l'a demandé, QUAND, et sur quelle consigne. Un journal qui vit dans
--        le navigateur de la personne disparaît avec son cache — et un dirigeant
--        qui demande « pourquoi ce message est-il parti ? » n'aurait aucune
--        réponse.
--
--     2. LA VALIDATION SUSPEND LE TRAVAIL. Un geste sensible arrête la boucle et
--        attend un clic, qui peut venir cinq minutes plus tard. Entre les deux,
--        l'état doit survivre à un rechargement de page — sinon la validation
--        porte sur un contexte perdu.
--
--     3. LA RÉCURRENCE REJOUE LA CONSIGNE. « Refais-le tous les lundis » n'a de
--        sens que si la consigne existe ailleurs que dans un onglet ouvert.

CREATE TABLE atelier_conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- ⚠️  RESTRICT et non CASCADE : effacer une personne ne doit pas effacer la
  --     trace de ce qui a été fait en son nom. C'est le même choix que pour le
  --     créateur d'une automatisation.
  auteur      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  titre       varchar(200) NOT NULL DEFAULT 'Nouvelle conversation',
  archivee    boolean NOT NULL DEFAULT false,
  cree_le     timestamptz NOT NULL DEFAULT now(),
  maj_le      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX atelier_conversations_recentes
  ON atelier_conversations (tenant_id, auteur, maj_le DESC)
  WHERE NOT archivee;

CREATE TABLE atelier_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES atelier_conversations(id) ON DELETE CASCADE,
  -- L'ordre est porté par un rang explicite, PAS par l'horodatage : deux
  -- messages d'un même tour peuvent partager la milliseconde, et un tri sur
  -- `cree_le` reconstruirait alors la conversation dans le désordre — ce que le
  -- modèle relit ensuite comme un dialogue incohérent.
  rang            integer NOT NULL,
  role            varchar(16) NOT NULL CHECK (role IN ('user', 'assistant', 'outil')),
  contenu         text NOT NULL DEFAULT '',

  -- Renseignés uniquement pour un message d'outil.
  outil_nom       varchar(64),
  outil_appel_id  varchar(128),
  outil_params    jsonb,
  outil_resultat  jsonb,
  -- `en_attente` = geste sensible, arrêté avant exécution, en attente d'un clic.
  outil_statut    varchar(16) CHECK (outil_statut IN ('execute', 'en_attente', 'refuse', 'echec')),

  cree_le         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, rang)
);

CREATE INDEX atelier_messages_fil ON atelier_messages (conversation_id, rang);

-- ⚠️  UN SEUL GESTE EN ATTENTE À LA FOIS, PAR CONVERSATION. Sans cette
--     contrainte, deux onglets ouverts sur la même conversation poseraient deux
--     demandes de validation concurrentes, et un « oui » exécuterait un geste
--     que la personne croyait avoir laissé de côté. La boucle s'arrête de toute
--     façon au premier geste sensible ; l'index rend cette règle vérifiable
--     plutôt que seulement respectée.
CREATE UNIQUE INDEX atelier_un_seul_en_attente
  ON atelier_messages (conversation_id)
  WHERE outil_statut = 'en_attente';

ALTER TABLE atelier_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_conversations FORCE  ROW LEVEL SECURITY;
ALTER TABLE atelier_messages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_messages      FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON atelier_conversations
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON atelier_messages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON atelier_conversations TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON atelier_messages      TO nodeos_app;

-- ⚠️  RIEN pour `nodeos_worker`, délibérément. Aucun code de fond ne lit encore
--     ces tables. Le jour où la récurrence rejouera une consigne, le droit sera
--     ajouté AVEC ce code — pas avant. Un droit accordé « au cas où » est un
--     droit que personne ne relie plus à un besoin, et c'est ainsi qu'un rôle
--     d'exécution finit par tout pouvoir.
