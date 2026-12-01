-- ══════════════════════════════════════════════════════════════════
-- 089 — Parrainage et affiliation.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 19/10/2026 : un questionnaire pour devenir
-- affilié, un questionnaire pour parrainer une entreprise, et dans les
-- réglages un espace où le client suit les entreprises qu'il a parrainées.
-- Ses choix : une invitation part au nom du parrain avec un lien qui rattache
-- seul ; l'avoir se pose d'un clic de l'exploitant ; les candidatures
-- d'affiliés se lisent dans /admin.
--
-- ── Trois tables ────────────────────────────────────────────────────────────
--
--   • `candidatures_affilie` — hors RLS, comme `demandes_demo` : le registre
--     commercial de l'éditeur, qui n'appartient à aucune entreprise cliente ;
--
--   • `parrainages` — SOUS RLS, rangé chez le PARRAIN : c'est lui qui le lit
--     dans ses réglages. Une ligne par entreprise invitée ;
--
--   • `parrainage_lookup` — SANS RLS, comme `invitation_lookup` : le lien
--     d'inscription et le webhook Stripe arrivent SANS le contexte du parrain
--     (le filleul n'a pas encore d'espace, puis c'est SON espace qui paie). Ils
--     trouvent ici le parrain, puis écrivent dans `parrainages` sous SON
--     contexte. Le jeton n'y est gardé qu'en empreinte (SHA-256).
--
-- ── Une entreprise, un parrain ──────────────────────────────────────────────
--
-- L'index unique sur l'adresse invitée tient la règle des CGV (art. 11 :
-- « le premier qui l'a signalée ») et empêche d'écrire deux fois à la même
-- personne.
--
-- ── Combien de temps ────────────────────────────────────────────────────────
--
--   • candidature : 3 ans après l'envoi (`CANDIDATURES_ANNEES`) ;
--   • invitation restée sans inscription : 13 mois (`PARRAINAGES_MOIS`) ;
--   • parrainage abouti : tant que l'espace du parrain existe (CASCADE).
-- Tenu par ops/purger-donnees-perimees.sh, écrit dans la politique.
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS candidatures_affilie (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recue_le     timestamptz NOT NULL DEFAULT now(),
  -- Les réponses, telles que relues par `lib/parrainage/candidature.ts`.
  reponses     jsonb NOT NULL,
  email        varchar(160) NOT NULL,
  entreprise   varchar(120) NOT NULL,
  etat         varchar(12) NOT NULL DEFAULT 'nouvelle'
                 CHECK (etat IN ('nouvelle', 'acceptee', 'refusee')),
  traitee_le   timestamptz,
  -- Les e-mails : à l'éditeur, et l'accusé de réception au candidat.
  prevenu_le   timestamptz,
  confirme_le  timestamptz
);

CREATE INDEX IF NOT EXISTS candidatures_affilie_recue_le_idx ON candidatures_affilie (recue_le);

COMMENT ON TABLE candidatures_affilie IS
  'Candidatures au programme d''affiliation. Hors RLS : registre commercial de l''éditeur. Effacées 3 ans après l''envoi (ops/purger-donnees-perimees.sh).';

GRANT SELECT, INSERT, UPDATE ON candidatures_affilie TO nodeos_app;


CREATE TABLE IF NOT EXISTS parrainages (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Le PARRAIN : la ligne lui appartient.
  tenant_id              uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invite_par             varchar(160) NOT NULL,
  -- L'entreprise invitée, et la personne à qui l'invitation est écrite.
  entreprise             varchar(120) NOT NULL,
  contact_prenom         varchar(80) NOT NULL,
  contact_nom            varchar(80) NOT NULL DEFAULT '',
  contact_email          varchar(160) NOT NULL,
  -- Métier, taille, mot du parrain : `lib/parrainage/invitation.ts`.
  reponses               jsonb NOT NULL DEFAULT '{}'::jsonb,
  etat                   varchar(12) NOT NULL DEFAULT 'invitee'
                           CHECK (etat IN ('invitee', 'inscrite', 'abonnee', 'a_valider', 'recompensee', 'refusee')),
  cree_le                timestamptz NOT NULL DEFAULT now(),
  invitation_envoyee_le  timestamptz,
  inscrite_le            timestamptz,
  -- Les factures d'abonnement payées par le filleul : leurs identifiants
  -- Stripe, pour qu'un événement rejoué ne compte pas deux fois.
  factures_vues          text[] NOT NULL DEFAULT '{}',
  a_valider_le           timestamptz,
  -- L'avoir posé chez Stripe, et la transaction qui le prouve.
  avoir_cents            integer,
  avoir_stripe           varchar(80),
  decide_le              timestamptz,
  motif                  varchar(300)
);

CREATE INDEX IF NOT EXISTS parrainages_tenant_idx ON parrainages (tenant_id, cree_le DESC);
CREATE INDEX IF NOT EXISTS parrainages_a_valider_idx ON parrainages (etat) WHERE etat = 'a_valider';

ALTER TABLE parrainages ENABLE ROW LEVEL SECURITY;
ALTER TABLE parrainages FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON parrainages
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE ON parrainages TO nodeos_app;
-- L'exploitation garde sa lecture d'office : c'est elle qui valide l'avoir.

COMMENT ON TABLE parrainages IS
  'Entreprises invitées par un client (parrain). Sous RLS, chez le parrain. Invitation sans inscription effacée après 13 mois (ops/purger-donnees-perimees.sh).';


CREATE TABLE IF NOT EXISTS parrainage_lookup (
  parrainage_id      uuid PRIMARY KEY REFERENCES parrainages(id) ON DELETE CASCADE,
  -- Le parrain, pour ouvrir SON contexte avant d'écrire dans `parrainages`.
  tenant_id          uuid NOT NULL,
  jeton_hash         char(64) NOT NULL UNIQUE,
  email              varchar(160) NOT NULL,
  -- L'espace créé par le filleul, une fois inscrit par le lien.
  filleul_tenant_id  uuid UNIQUE
);

CREATE UNIQUE INDEX IF NOT EXISTS parrainage_lookup_email_idx ON parrainage_lookup (lower(email));

COMMENT ON TABLE parrainage_lookup IS
  'Index d''amorçage du parrainage (jeton → parrain, filleul → parrain). Volontairement SANS RLS : lu par l''inscription et le webhook, qui n''ont pas le contexte du parrain.';

GRANT SELECT, INSERT, UPDATE ON parrainage_lookup TO nodeos_app;
