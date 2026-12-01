-- ═════════════════════════════════════════════════════════════════════════════
-- 012 — Partage des conversations IA au sein de l'entreprise
--
-- ── Ce que ce réglage décide ─────────────────────────────────────────────────
--
-- Les conversations avec l'agent CRM sont-elles visibles par toute l'équipe, ou
-- restent-elles privées à leur auteur ?
--
-- Ce n'est pas un détail d'affichage. L'agent CRM AGIT sur les données : il crée
-- des pistes, change des statuts, propose des attributions. Son historique est
-- donc une trace de ce qui a été fait sur les données de l'entreprise, et par
-- qui. Le partage, c'est la traçabilité ; son absence, la confidentialité.
--
-- Les deux se défendent selon le métier du client — d'où la question posée à
-- l'inscription plutôt qu'un choix imposé.
--
-- ── Pourquoi en base, et pas seulement dans l'interface ──────────────────────
--
-- Parce que c'est le SERVEUR qui doit trancher. Un réglage appliqué uniquement
-- côté navigateur se contourne en modifiant une requête — et si ce partage
-- devient un jour une option payante, un client non abonné l'activerait sans
-- payer.
--
-- La valeur est ensuite POUSSÉE vers le site Frappe du tenant, où l'API du CRM
-- la relit à chaque enregistrement. Le client ne peut donc pas l'imposer depuis
-- sa requête.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE tenants
  -- Défaut : PARTAGÉ.
  --
  -- C'est le comportement le plus utile à une équipe, et le plus cohérent avec
  -- un agent qui agit : un dirigeant doit pouvoir savoir qui a demandé quoi.
  -- Un client qui veut la confidentialité le dit explicitement à l'inscription ;
  -- l'inverse — tout privé par défaut — laisserait des équipes entières sans
  -- visibilité sans qu'elles sachent que le réglage existe.
  ADD COLUMN ai_conversations_shared BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN tenants.ai_conversations_shared IS
  'Les conversations avec les agents IA sont-elles visibles par toute '
  'l''équipe ? Choisi à l''inscription. Poussé vers le site Frappe du tenant : '
  'c''est le serveur qui tranche, jamais la requête du client.';

-- Le worker doit pouvoir répercuter un changement de réglage vers le site.
GRANT UPDATE (ai_conversations_shared) ON tenants TO nodeos_worker;

-- ── Nouvelle opération de file ───────────────────────────────────────────────
-- Pousse le réglage vers le site Frappe du tenant. Passée par la file plutôt
-- qu'écrite en direct : si Frappe est indisponible au moment du choix,
-- l'inscription ne doit pas échouer — le réglage sera appliqué au rejeu.
ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_site',
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user',
    'apply_ai_settings'
  ));
