-- ═══════════════════════════════════════════════════════════════════════════
-- Instantané quotidien des abonnements — la mémoire qui manquait
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le problème ─────────────────────────────────────────────────────────────
--
-- `tenants` ne porte que l'ÉTAT COURANT : `plan`, `created_at`, `updated_at`.
-- Aucun `plan_changed_at`, aucune trace d'une résiliation. Un client qui monte
-- en gamme, redescend, ou s'en va n'y laisse rien : la ligne est écrasée, ou
-- disparaît.
--
-- Conséquence : Net New MRR, Quick Ratio, churn (logo et revenu), NRR et GRR
-- sont tous incalculables. Ils comparent tous un AVANT à un APRÈS, et l'avant
-- n'existe nulle part.
--
-- ── Pourquoi un instantané plutôt qu'un journal d'événements ────────────────
--
-- Un journal supposerait de brancher chaque mutation : changement de forfait,
-- ajout d'un siège, désactivation, résiliation, suppression. En manquer une
-- corromprait l'histoire EN SILENCE — et une entreprise supprimée ne laisserait
-- rien du tout, alors que c'est précisément le churn qu'on veut mesurer.
--
-- Un instantané ne peut rien manquer : il photographie l'état, il ne suit pas
-- les transitions. L'ABSENCE d'une ligne au jour J+1, alors qu'elle existait au
-- jour J, EST le signal de départ. C'est aussi la façon dont NRR et GRR se
-- calculent réellement : le MRR d'une cohorte à deux dates.
--
-- ── Ce qui est photographié, et pourquoi ces colonnes-là ────────────────────
--
-- Les tarifs sont PAR SIÈGE (`pricePerSeatCents`). Le MRR d'un client bouge
-- donc pour deux raisons distinctes : il change de forfait, ou son équipe
-- grandit. Les deux doivent être séparables — sinon « expansion » mélange une
-- montée en gamme et l'arrivée d'un salarié, qui ne se pilotent pas pareil.
--
-- `mrr_cents` est figé à l'écriture plutôt que recalculé à la lecture : le jour
-- où la grille tarifaire changera, l'histoire doit rester celle qui a été
-- vécue, pas celle que les prix d'aujourd'hui laisseraient croire.
--
-- ⚠️  CETTE TABLE NE SE RATTRAPE PAS. Chaque jour sans instantané est un trou
--     définitif dans l'historique. C'est la seule raison pour laquelle elle
--     précède l'affichage des indicateurs.

CREATE TABLE instantanes_abonnement (
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  jour            date NOT NULL,

  plan            varchar(32) NOT NULL,
  -- Sièges FACTURÉS, c'est-à-dire les comptes actifs. Un compte désactivé ne
  -- coûte rien et ne doit pas gonfler le MRR.
  sieges          integer NOT NULL CHECK (sieges >= 0),
  -- Figé : prix du siège × sièges, au tarif du jour. Jamais recalculé.
  mrr_cents       integer NOT NULL CHECK (mrr_cents >= 0),

  -- Distingue un forfait payant RÉELLEMENT abonné d'un forfait simplement
  -- demandé. Sans lui, le MRR « théorique » se confond avec l'encaissé.
  avec_abonnement boolean NOT NULL DEFAULT false,
  -- Un impayé en cours : le revenu est encore compté, mais il est menacé.
  past_due        boolean NOT NULL DEFAULT false,

  PRIMARY KEY (tenant_id, jour)
);

COMMENT ON TABLE instantanes_abonnement IS
  'Photographie quotidienne de l''abonnement de chaque client. Alimentée par '
  '/api/internal/instantanes. Ne se reconstruit pas : un jour manquant est perdu.';

-- ── RLS, comme toute table portant un tenant_id ────────────────────────────
--
-- Aucun client n'a de raison de lire cette table — l'écriture et la lecture
-- passent toutes deux par `nodeos_admin`, qui a BYPASSRLS. La politique est
-- posée quand même : le jour où un chemin client y toucherait par accident, il
-- ne verrait que ses propres lignes au lieu de celles de tout le monde.
ALTER TABLE instantanes_abonnement ENABLE ROW LEVEL SECURITY;
ALTER TABLE instantanes_abonnement FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON instantanes_abonnement
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- La clé étrangère est ON DELETE CASCADE : PostgreSQL n'indexe jamais la
-- colonne référençante, et sans cet index la suppression d'un tenant balaie la
-- table entière. Même correction qu'en migrations 022 et 026.
CREATE INDEX instantanes_abonnement_tenant_idx ON instantanes_abonnement (tenant_id);
-- Les deux dates d'une comparaison sont cherchées par jour, jamais par tenant.
CREATE INDEX instantanes_abonnement_jour_idx ON instantanes_abonnement (jour);

-- `nodeos_app` n'y touche pas : ni lecture, ni écriture. C'est une donnée
-- d'exploitation, pas une donnée de produit.
GRANT SELECT, INSERT, UPDATE ON instantanes_abonnement TO nodeos_admin;
