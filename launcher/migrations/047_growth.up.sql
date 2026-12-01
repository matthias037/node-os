-- 047 — NØDE Growth Engine : les séquences commerciales et marketing.
--
-- ════════════════════════════════════════════════════════════════════════════
-- CE QUE CES TABLES REMPLACENT
-- ════════════════════════════════════════════════════════════════════════════
--
-- Une maquette : trois « campagnes » écrites en dur dans `app/growth/page.tsx`
-- — dont une sur WhatsApp et une sur LinkedIn, deux canaux que le produit n'a
-- jamais eus — et aucune route d'API. Le module était compris dans le forfait
-- Pro Business.
--
-- ── Ce qu'est une séquence ─────────────────────────────────────────────────
--
-- Une AUDIENCE lue dans les données du client (pistes CRM, affaires sans
-- mouvement, devis sans réponse, clients sans commande), de UN À QUATRE
-- MESSAGES espacés de quelques jours, envoyés depuis la messagerie DU CLIENT,
-- et des RÈGLES D'ARRÊT : une réponse, un devis accepté, une désinscription.
-- Chaque destinataire entre une fois (`UNIQUE (sequence_id, email)`), avance
-- d'étape en étape, et sort dès qu'une règle le dit.
--
-- ── ⚠️  LA DÉSINSCRIPTION EST PAR ENTREPRISE, PAS PAR SÉQUENCE ──────────────
--
-- Quelqu'un qui demande à ne plus recevoir de messages ne veut plus RIEN
-- recevoir de cette entreprise : la table est indexée par (tenant, adresse),
-- et toute séquence — présente ou future — la consulte avant d'inscrire.
--
-- ── ⚠️  AUCUN DROIT POUR LE WORKER ────────────────────────────────────────
--
-- La passe s'exécute dans le launcher, sous le rôle applicatif, avec le contexte
-- du tenant. Seule la DÉCOUVERTE des séquences actives passe par le rôle
-- d'exploitation, en lecture.

CREATE TABLE growth_sequences (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- ⚠️  Le CRÉATEUR est celui dont la séquence emprunte les droits et la
  --     boîte, à chaque passe. Son départ (SET NULL) arrête la séquence :
  --     sans clé, la passe la met en pause en le disant.
  createur              uuid REFERENCES users(id) ON DELETE SET NULL,
  createur_nom          varchar(200) NOT NULL DEFAULT '',

  nom                   varchar(160) NOT NULL,
  objectif              text NOT NULL DEFAULT '',
  audience              jsonb NOT NULL,
  etapes                jsonb NOT NULL DEFAULT '[]',
  regles                jsonb NOT NULL DEFAULT '{}',
  -- L'identifiant d'une boîte d'envoi (`mail_boites`), jamais une adresse.
  boite                 uuid,

  statut                text NOT NULL DEFAULT 'brouillon'
                        CHECK (statut IN ('brouillon', 'active', 'pause', 'terminee')),
  -- Pourquoi la passe l'a mise en pause, dit au client.
  motif_pause           text,
  journal               jsonb NOT NULL DEFAULT '[]',

  traitement_debute_le  timestamptz,
  derniere_passe_le     timestamptz,
  cree_le               timestamptz NOT NULL DEFAULT now(),
  maj_le                timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX growth_sequences_tenant_idx  ON growth_sequences (tenant_id, cree_le DESC);
CREATE INDEX growth_sequences_actives_idx ON growth_sequences (maj_le) WHERE statut = 'active';

CREATE TABLE growth_inscrits (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sequence_id           uuid NOT NULL REFERENCES growth_sequences(id) ON DELETE CASCADE,

  email                 varchar(320) NOT NULL,
  nom                   varchar(200) NOT NULL DEFAULT '',
  entreprise            varchar(200) NOT NULL DEFAULT '',
  -- Le document d'origine : c'est lui qu'on relit pour les règles d'arrêt.
  ref_doctype           varchar(80),
  ref_nom               varchar(200),
  -- Les champs de fusion : {{prenom}}, {{devis_montant}}…
  donnees               jsonb NOT NULL DEFAULT '{}',

  -- La prochaine étape à envoyer (0 = la première).
  etape                 smallint NOT NULL DEFAULT 0,
  statut                text NOT NULL DEFAULT 'en_cours'
                        CHECK (statut IN ('en_cours', 'termine', 'repondu', 'arrete', 'desinscrit', 'echec')),
  motif                 text,
  tentatives            smallint NOT NULL DEFAULT 0,
  prochaine_le          timestamptz,
  inscrit_le            timestamptz NOT NULL DEFAULT now(),
  dernier_envoi_le      timestamptz,
  journal               jsonb NOT NULL DEFAULT '[]',

  UNIQUE (sequence_id, email)
);

CREATE INDEX growth_inscrits_dus_idx ON growth_inscrits (sequence_id, prochaine_le)
  WHERE statut = 'en_cours';

-- Chaque message parti : la trace, le plafond quotidien, les statistiques.
CREATE TABLE growth_envois (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sequence_id           uuid NOT NULL REFERENCES growth_sequences(id) ON DELETE CASCADE,
  inscrit_id            uuid NOT NULL REFERENCES growth_inscrits(id) ON DELETE CASCADE,
  etape                 smallint NOT NULL,
  email                 varchar(320) NOT NULL,
  communication         varchar(200),
  envoye_le             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX growth_envois_sequence_idx ON growth_envois (sequence_id, envoye_le DESC);

CREATE TABLE growth_desinscriptions (
  tenant_id             uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email                 varchar(320) NOT NULL,
  le                    timestamptz NOT NULL DEFAULT now(),
  sequence_id           uuid,
  PRIMARY KEY (tenant_id, email)
);

ALTER TABLE growth_sequences       ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_sequences       FORCE  ROW LEVEL SECURITY;
ALTER TABLE growth_inscrits        ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_inscrits        FORCE  ROW LEVEL SECURITY;
ALTER TABLE growth_envois          ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_envois          FORCE  ROW LEVEL SECURITY;
ALTER TABLE growth_desinscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_desinscriptions FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON growth_sequences
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON growth_inscrits
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON growth_envois
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON growth_desinscriptions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON growth_sequences       TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON growth_inscrits        TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON growth_envois          TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON growth_desinscriptions TO nodeos_app;

-- Découverte des séquences actives, tous clients confondus — lecture seule.
GRANT SELECT ON growth_sequences TO nodeos_admin;
GRANT SELECT ON growth_envois    TO nodeos_admin;
