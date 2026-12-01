-- ═════════════════════════════════════════════════════════════════════════════
-- 098 — NØDE IA dans NØDE CAD : l'abonnement, l'essai et la consommation (24/10/2026).
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Décision de Matthias : NØDE CAD reste gratuit, son IA intégrée est payante.
-- Le logiciel étant open source, l'IA ne peut pas se fermer dans l'application :
-- elle passe par le serveur (`/api/cad/ia/v1/…`), qui vérifie le compte, appelle
-- Mistral avec la clé de NØDE et tient le compte de ce qui est consommé.
--
-- Un abonnement À PART de NØDE OS (29 € HT par mois), payé par une adresse et
-- non par une entreprise : il vit donc sur `node_cad_comptes`, sans `tenant_id`.
-- L'essai gratuit est accordé À LA MAIN par Matthias, sur demande
-- (`ops/node-cad/accorder-essai.sh`).
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE node_cad_comptes
  ADD COLUMN IF NOT EXISTS stripe_customer_id  varchar(64),
  ADD COLUMN IF NOT EXISTS abonnement_id       varchar(64),
  -- L'état Stripe de l'abonnement (`active`, `past_due`, `canceled`…), recopié
  -- par le webhook ; `NULL` pour qui ne s'est jamais abonné.
  ADD COLUMN IF NOT EXISTS abonnement_statut   varchar(32),
  -- La fin de la période payée.
  ADD COLUMN IF NOT EXISTS abonnement_fin      timestamptz,
  -- L'essai que Matthias a accordé, jusqu'à cette date.
  ADD COLUMN IF NOT EXISTS essai_fin           timestamptz,
  -- La dernière demande d'essai, pour ne pas l'envoyer dix fois.
  ADD COLUMN IF NOT EXISTS essai_demande_le    timestamptz,
  -- Les jetons de l'application émis AVANT cette date ne valent plus
  -- (« déconnecter tous les appareils »).
  ADD COLUMN IF NOT EXISTS jetons_valides_apres timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS node_cad_comptes_abonnement
  ON node_cad_comptes (abonnement_id) WHERE abonnement_id IS NOT NULL;

-- Ce qu'un compte a consommé dans le mois : de quoi tenir le plafond, et de quoi
-- vérifier qu'un abonnement à 29 € ne coûte pas plus qu'il ne rapporte.
CREATE TABLE IF NOT EXISTS node_cad_ia_conso (
  compte_id      uuid NOT NULL REFERENCES node_cad_comptes (id) ON DELETE CASCADE,
  mois           date NOT NULL,
  demandes       integer NOT NULL DEFAULT 0 CHECK (demandes >= 0),
  jetons_entree  bigint  NOT NULL DEFAULT 0 CHECK (jetons_entree >= 0),
  jetons_sortie  bigint  NOT NULL DEFAULT 0 CHECK (jetons_sortie >= 0),
  pages_ocr      integer NOT NULL DEFAULT 0 CHECK (pages_ocr >= 0),
  PRIMARY KEY (compte_id, mois)
);

GRANT SELECT, INSERT, UPDATE ON node_cad_ia_conso TO nodeos_app;
