-- ═════════════════════════════════════════════════════════════════════════════
-- 053 — Facturation électronique : la connexion d'une entreprise à sa plateforme
--       agréée, et le suivi des factures qui y passent.
--
-- ── Trois tables, deux régimes ───────────────────────────────────────────────
--
--   fe_connexions   UNE par entreprise : ses jetons OAuth (chiffrés), l'identité
--                   de la société chez la plateforme, et les deux curseurs de
--                   synchronisation. Sous RLS.
--   fe_factures     chaque facture émise ou reçue par la plateforme, son dernier
--                   état, la frise de ses événements. Sous RLS.
--   fe_etats_oauth  le `state` d'un consentement en cours. SANS RLS, et c'est
--                   voulu : le retour d'OAuth arrive sur le DOMAINE RACINE, où il
--                   n'y a ni session ni contexte d'entreprise — c'est cette ligne,
--                   à usage unique et de dix minutes, qui dit à quelle entreprise
--                   appartient le code reçu. Même régime que `sso_tickets`.
--
-- ⚠️  Les jetons ne sont JAMAIS en clair : `encryptSecret` (AES-256-GCM, clé
--     `LAUNCHER_ENCRYPTION_KEY`, hors base). Une sauvegarde volée ne donne donc
--     accès à la plateforme de personne.
--
-- ⚠️  Le jeton de rafraîchissement est REMPLACÉ à chaque usage (OAuth 2.1). Deux
--     rafraîchissements concurrents — l'écran et la tâche de fond — et le second
--     présente un jeton déjà consommé : la connexion est perdue. Le code
--     rafraîchit donc sous `SELECT … FOR UPDATE` de la ligne de l'entreprise.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE fe_connexions (
  tenant_id              uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,

  -- L'identité de la société CHEZ LA PLATEFORME, relue à la connexion.
  entreprise_id          bigint NOT NULL,
  entreprise_nom         varchar(200) NOT NULL,
  entreprise_numero      varchar(40) NOT NULL,
  numero_schema          varchar(40) NOT NULL,
  -- `sandbox` : rien n'est réellement transmis. L'écran le dit en toutes lettres.
  environnement          varchar(12) NOT NULL CHECK (environnement IN ('sandbox', 'production')),

  jeton_acces            text NOT NULL,
  acces_expire_le        timestamptz NOT NULL,
  jeton_rafraichissement text NOT NULL,

  connecte_par           uuid REFERENCES users(id) ON DELETE SET NULL,
  connecte_le            timestamptz NOT NULL DEFAULT now(),

  -- Curseurs : la plateforme garantit des identifiants strictement croissants,
  -- et `starting_after_id` rend tout ce qui suit. Aucun trou possible.
  dernier_id_facture     bigint NOT NULL DEFAULT 0 CHECK (dernier_id_facture >= 0),
  dernier_id_evenement   bigint NOT NULL DEFAULT 0 CHECK (dernier_id_evenement >= 0),
  derniere_synchro       timestamptz,

  erreur                 text,
  -- Posé quand la plateforme refuse le jeton : la connexion est à refaire.
  rompue_le              timestamptz
);

CREATE TABLE fe_factures (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sens           varchar(6) NOT NULL CHECK (sens IN ('emise', 'recue')),
  environnement  varchar(12) NOT NULL CHECK (environnement IN ('sandbox', 'production')),

  id_plateforme  bigint NOT NULL,
  numero         varchar(140) NOT NULL,
  tiers          varchar(200),
  total_ttc      numeric(14, 2),
  devise         varchar(3),
  date_facture   date,

  -- Le document ERPNext : la facture de vente émise, ou la facture d'achat créée
  -- en brouillon à la réception. NULL tant que cette dernière n'existe pas.
  doctype        varchar(40),
  document       varchar(140),

  etat           varchar(40) NOT NULL DEFAULT 'api:uploaded',
  evenements     jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- La facture reçue, au modèle EN 16931 : de quoi la montrer et recréer la
  -- facture d'achat même si la première tentative a échoué.
  contenu        jsonb,
  erreur         text,

  cree_le        timestamptz NOT NULL DEFAULT now(),
  maj_le         timestamptz NOT NULL DEFAULT now(),

  UNIQUE (tenant_id, environnement, id_plateforme)
);
-- Une facture de vente ne part qu'UNE fois par environnement : c'est cet index,
-- pas une vérification applicative, qui rend l'envoi idempotent.
CREATE UNIQUE INDEX fe_factures_emise ON fe_factures (tenant_id, environnement, doctype, document)
  WHERE sens = 'emise' AND document IS NOT NULL;
CREATE INDEX fe_factures_liste ON fe_factures (tenant_id, sens, cree_le DESC);

CREATE TABLE fe_etats_oauth (
  etat         text PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES users(id) ON DELETE CASCADE,
  frappe_site  varchar(200) NOT NULL,
  -- PKCE : le vérificateur ne quitte jamais le serveur.
  verificateur text NOT NULL,
  expire_le    timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  cree_le      timestamptz NOT NULL DEFAULT now()
);
-- Sans cet index, le `ON DELETE CASCADE` d'une entreprise parcourt la table.
CREATE INDEX fe_etats_oauth_tenant ON fe_etats_oauth (tenant_id);

ALTER TABLE fe_connexions ENABLE ROW LEVEL SECURITY;
ALTER TABLE fe_connexions FORCE ROW LEVEL SECURITY;
ALTER TABLE fe_factures ENABLE ROW LEVEL SECURITY;
ALTER TABLE fe_factures FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON fe_connexions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON fe_factures
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON fe_connexions TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fe_factures TO nodeos_app;
GRANT SELECT, INSERT, DELETE ON fe_etats_oauth TO nodeos_app;
