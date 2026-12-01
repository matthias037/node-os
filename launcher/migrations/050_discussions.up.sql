-- 050 — NØDE Discussions : les salons de l'équipe, sur le mécanisme de Discord.
--
-- ════════════════════════════════════════════════════════════════════════════
-- CE QUE REPRODUIT CE SCHÉMA, ET CE QU'IL NE REPRODUIT PAS
-- ════════════════════════════════════════════════════════════════════════════
--
-- Le MÉCANISME de Discord, pas ses fonctionnalités :
--
--   serveur          → l'entreprise (tenant), déjà cloisonnée par la RLS
--   salons           → discussion_salons
--   rôles            → discussion_roles, dont UN rôle « tout le monde »
--   exceptions       → discussion_exceptions (les « permission overwrites »)
--   passerelle       → discussion_evenements + LISTEN/NOTIFY (lib/discussions)
--
-- Les droits d'une personne ne sont stockés NULLE PART : ils se recalculent à
-- chaque lecture depuis ses rôles et les exceptions du salon. Voir
-- `lib/discussions/permissions.ts`, qui suit l'algorithme publié par Discord.
--
-- ── Pourquoi PostgreSQL et pas Frappe ───────────────────────────────────────
--
-- Sur le site Frappe d'un client, le Dirigeant porte `System Manager` : il lit
-- toute la base, et aucun salon n'y serait réellement fermé à qui que ce soit.
-- Ici, c'est le launcher qui décide. Le Dirigeant garde tous les droits — comme
-- le propriétaire d'un serveur Discord — mais c'est une règle ÉCRITE et
-- affichée, pas un effet de bord d'un rôle d'administration.
--
-- ── ⚠️  L'ordre des événements : un compteur PAR ENTREPRISE ────────────────
--
-- La reprise après coupure repose sur un numéro : « renvoie-moi tout ce qui
-- suit le 11 ». Une identité globale (`GENERATED ALWAYS AS IDENTITY`) ne tient
-- PAS cette promesse : deux transactions simultanées peuvent obtenir 11 et 12
-- puis être validées dans l'ordre inverse. Le 12 est alors diffusé, le client
-- retient « 12 », et quand le 11 devient visible il est déjà trop tard — il ne
-- sera jamais renvoyé.
--
-- `discussion_sequences` porte le dernier numéro de chaque entreprise. Chaque
-- écriture l'incrémente dans SA transaction, ce qui verrouille la ligne jusqu'à
-- la validation : la seconde écriture attend la première. L'ordre de validation
-- est donc l'ordre des numéros, par construction.
--
-- Un numéro par entreprise a un second mérite : un client ne voit pas, dans ses
-- numéros, l'activité des autres clients de la plateforme.
--
-- ── ⚠️  Aucune donnée n'est créée ici ──────────────────────────────────────
--
-- Le rôle « tout le monde » et le salon #general de chaque entreprise sont
-- créés à la PREMIÈRE ouverture, par l'application. Une migration ne le peut
-- pas : elle tourne sous `nodeos_owner`, soumis à la RLS forcée, et un
-- `INSERT … SELECT FROM tenants` n'y verrait aucune ligne — sans erreur.
--
-- ── Rattachement à une entreprise ───────────────────────────────────────────
--
-- Les références internes au module sont COMPOSITES — `(tenant_id, salon_id)`,
-- `(tenant_id, role_id)`. Une clé étrangère simple vérifie qu'un rôle existe,
-- pas qu'il appartient à la même entreprise : la vérification référentielle ne
-- passe pas par la RLS. La clé composite rend l'attache à un rôle d'un autre
-- client impossible au niveau de la base.
--
-- Les références à `users` restent simples, comme dans le reste du schéma :
-- l'application vérifie sous RLS que le membre visé est bien de l'entreprise.

CREATE TABLE discussion_roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nom         varchar(40) NOT NULL CHECK (char_length(btrim(nom)) BETWEEN 1 AND 40),
  couleur     varchar(7) CHECK (couleur IS NULL OR couleur ~ '^#[0-9a-f]{6}$'),
  permissions integer NOT NULL DEFAULT 0 CHECK (permissions >= 0),
  position    integer NOT NULL DEFAULT 0,
  -- Le rôle « tout le monde » : un seul par entreprise, porté implicitement par
  -- chaque membre. C'est lui qu'une exception vise pour fermer un salon.
  par_defaut  boolean NOT NULL DEFAULT false,
  cree_le     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX discussion_roles_tout_le_monde ON discussion_roles (tenant_id) WHERE par_defaut;
CREATE UNIQUE INDEX discussion_roles_nom ON discussion_roles (tenant_id, lower(nom));

CREATE TABLE discussion_attributions (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role_id   uuid NOT NULL,
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, user_id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES discussion_roles (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX discussion_attributions_membre ON discussion_attributions (user_id);

CREATE TABLE discussion_salons (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Minuscules, chiffres, tirets : la forme d'un nom de salon Discord. La
  -- normalisation (accents, espaces) est faite par l'application.
  nom        varchar(40) NOT NULL CHECK (nom ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  sujet      varchar(300),
  position   integer NOT NULL DEFAULT 0,
  cree_par   uuid REFERENCES users(id) ON DELETE SET NULL,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  -- Un salon s'archive, il ne se supprime pas : ses messages sont l'historique
  -- de l'équipe, et une suppression en cascade l'effacerait d'un clic.
  archive_le timestamptz,
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX discussion_salons_nom ON discussion_salons (tenant_id, nom) WHERE archive_le IS NULL;

CREATE TABLE discussion_exceptions (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  salon_id  uuid NOT NULL,
  role_id   uuid,
  user_id   uuid REFERENCES users(id) ON DELETE CASCADE,
  autorise  integer NOT NULL DEFAULT 0 CHECK (autorise >= 0),
  refuse    integer NOT NULL DEFAULT 0 CHECK (refuse >= 0),
  -- Une exception vise un rôle OU une personne, jamais les deux ni aucun.
  CHECK ((role_id IS NULL) <> (user_id IS NULL)),
  -- Un même droit ne peut être autorisé et refusé à la fois.
  CHECK ((autorise & refuse) = 0),
  FOREIGN KEY (tenant_id, salon_id) REFERENCES discussion_salons (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id) REFERENCES discussion_roles (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX discussion_exceptions_role ON discussion_exceptions (salon_id, role_id) WHERE role_id IS NOT NULL;
CREATE UNIQUE INDEX discussion_exceptions_membre ON discussion_exceptions (salon_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE discussion_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  salon_id   uuid NOT NULL,
  -- SET NULL : un compte effacé (droit à l'effacement) ne doit pas emporter ce
  -- que les autres ont écrit autour de lui. Le message reste, signé « Ancien
  -- membre ». Un compte simplement DÉSACTIVÉ garde son nom : il n'est pas effacé.
  auteur     uuid REFERENCES users(id) ON DELETE SET NULL,
  contenu    text NOT NULL CHECK (char_length(contenu) BETWEEN 1 AND 4000),
  -- clock_timestamp() et non now() : now() est l'heure de DÉBUT de transaction,
  -- et deux messages d'une même transaction auraient la même heure.
  cree_le    timestamptz NOT NULL DEFAULT clock_timestamp(),
  modifie_le timestamptz,
  FOREIGN KEY (tenant_id, salon_id) REFERENCES discussion_salons (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX discussion_messages_fil ON discussion_messages (salon_id, cree_le DESC, id DESC);

CREATE TABLE discussion_sequences (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  dernier   bigint NOT NULL DEFAULT 0 CHECK (dernier >= 0)
);

CREATE TABLE discussion_evenements (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  seq       bigint NOT NULL,
  type      varchar(32) NOT NULL CHECK (type IN (
              'message_cree', 'message_modifie', 'message_supprime',
              'salon_cree', 'salon_modifie', 'salon_archive',
              'droits_modifies')),
  -- NULL pour un événement qui concerne toute l'entreprise (droits modifiés) :
  -- il part alors à tous, et chaque écran relit son état.
  salon_id  uuid,
  ref_id    uuid,
  cree_le   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq)
);

ALTER TABLE discussion_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE discussion_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_attributions FORCE ROW LEVEL SECURITY;
ALTER TABLE discussion_salons ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_salons FORCE ROW LEVEL SECURITY;
ALTER TABLE discussion_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_exceptions FORCE ROW LEVEL SECURITY;
ALTER TABLE discussion_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE discussion_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_sequences FORCE ROW LEVEL SECURITY;
ALTER TABLE discussion_evenements ENABLE ROW LEVEL SECURITY;
ALTER TABLE discussion_evenements FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON discussion_roles
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discussion_attributions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discussion_salons
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discussion_exceptions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discussion_messages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discussion_sequences
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON discussion_evenements
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_roles TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_attributions TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_salons TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_exceptions TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_messages TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_sequences TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON discussion_evenements TO nodeos_app;
