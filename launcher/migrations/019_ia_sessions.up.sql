-- ═══════════════════════════════════════════════════════════════════════════
-- Sessions IA — enregistrement audio et analyse de réunions, entretiens, audits
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Ce que cette table garde, et ce qu'elle ne garde pas ────────────────────
--
-- Elle garde le TEXTE : transcription, analyse, décisions, actions. C'est ce
-- qu'on relit six mois plus tard, et c'est ce qui pèse quelques kilo-octets.
--
-- Elle ne garde PAS l'audio, qui vit sur un volume disque (`audio_chemin`) :
-- une heure de réunion pèse une trentaine de méga-octets, et PostgreSQL n'est
-- pas un serveur de fichiers. La ligne porte le chemin ; le fichier se supprime
-- avec elle.
--
-- ── Les segments sont en JSONB, et c'est délibéré ───────────────────────────
--
-- Une réunion d'une heure produit ~600 segments. Une table dédiée imposerait
-- une jointure à chaque lecture pour un usage qui est TOUJOURS « donne-moi la
-- session entière ». On ne cherche jamais un segment isolé : on cherche une
-- session, puis on la lit en entier.
--
-- ── RGPD : ces données sont sensibles ───────────────────────────────────────
--
-- Un entretien annuel, un audit fournisseur, une réunion commerciale : ce sont
-- des paroles de personnes identifiables, parfois sur leur travail et leurs
-- performances. D'où :
--
--   • RLS FORCÉE, comme partout ;
--   • `consentement_le` NON NULL — on n'enregistre pas sans que quelqu'un
--     atteste avoir prévenu les participants ;
--   • suppression en cascade avec le tenant et avec l'utilisateur.

CREATE TYPE ia_session_type AS ENUM ('reunion', 'entretien', 'audit');

CREATE TYPE ia_session_statut AS ENUM (
  'brouillon',      -- créée, audio pas encore reçu
  'transcription',  -- audio reçu, Voxtral en cours
  'analyse',        -- transcription faite, analyse en cours
  'terminee',
  'echec'
);

CREATE TABLE ia_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- Auteur de l'enregistrement. `SET NULL` plutôt que CASCADE : le compte-rendu
  -- d'une réunion survit au départ de celui qui l'a enregistrée — c'est un
  -- document de l'entreprise, pas une note personnelle.
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,

  titre       varchar(200) NOT NULL,
  type        ia_session_type NOT NULL,
  statut      ia_session_statut NOT NULL DEFAULT 'brouillon',

  -- ── Audio ────────────────────────────────────────────────────────────────
  -- Chemin RELATIF au volume, jamais absolu : le point de montage peut changer
  -- entre développement et production, les lignes en base ne doivent pas.
  audio_chemin varchar(300),
  audio_mime   varchar(80),
  audio_octets bigint,
  duree_ms     integer,

  -- ── Transcription ────────────────────────────────────────────────────────
  langue        varchar(12),
  transcription text,
  -- [{ "debutMs": 100, "finMs": 3000, "texte": "…", "locuteur": "speaker_1" }]
  segments      jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- [{ "id": "speaker_1", "nom": "Marie", "tempsMs": 42000 }]
  locuteurs     jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- ── Analyse ──────────────────────────────────────────────────────────────
  -- Forme dictée par le type de session (compte-rendu, grille d'entretien,
  -- rapport d'audit). JSONB plutôt que colonnes : les trois formes n'ont presque
  -- aucun champ commun, et une table par type serait trois fois le même code.
  --
  -- ⚠️  La colonne s'appelle `rapport` et non `analyse` : ANALYSE est un mot
  --     réservé de PostgreSQL (orthographe britannique d'ANALYZE). La nommer
  --     ainsi imposerait de la citer entre guillemets dans chaque requête.
  rapport       jsonb,

  -- ── Traçabilité ──────────────────────────────────────────────────────────
  credits_debites integer NOT NULL DEFAULT 0,
  erreur          text,

  -- Attestation de consentement des participants. Sans elle, pas d'analyse :
  -- voir la garde applicative. La colonne est nullable parce qu'une session en
  -- brouillon n'en a pas encore, mais l'application l'exige avant de traiter.
  consentement_le timestamptz,

  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  -- Cohérence tenant : interdit de rattacher une session à un utilisateur d'un
  -- AUTRE tenant, même si la politique RLS était contournée par erreur.
  CONSTRAINT ia_sessions_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE SET NULL
);

-- L'écran de liste trie par date décroissante et filtre par tenant : c'est
-- exactement cet index.
CREATE INDEX ia_sessions_tenant_idx ON ia_sessions (tenant_id, created_at DESC);
CREATE INDEX ia_sessions_user_idx   ON ia_sessions (user_id);
CREATE INDEX ia_sessions_statut_idx ON ia_sessions (tenant_id, statut);

ALTER TABLE ia_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_sessions FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON ia_sessions
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON ia_sessions TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ia_sessions TO nodeos_worker;
