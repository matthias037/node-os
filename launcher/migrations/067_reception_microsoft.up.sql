-- ═════════════════════════════════════════════════════════════════════════════
-- 067 — Recevoir dans NØDE OS les messages d'une boîte Microsoft 365.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- « Lire votre messagerie Outlook dans NØDE OS » figurait sous « Pas encore ».
-- Une boîte Microsoft 365 ne faisait qu'ENVOYER (migration 062) : les réponses
-- des clients arrivaient dans Outlook, et rien n'en revenait ici.
--
-- Désormais son titulaire peut demander que ses messages reçus soient COPIÉS
-- dans la messagerie de NØDE OS : le launcher relève sa boîte de réception par
-- l'API de Microsoft, toutes les cinq minutes, et enregistre chaque message
-- chez Frappe — là où vivent déjà ceux des autres boîtes (`lib/mail/releve*`).
--
-- ── Ce que cette table contient, et ce qu'elle ne contient PAS ───────────────
--
-- Aucun message : ils sont chez Frappe, comme tous les autres. Ici, seulement
-- où en est la relève d'une boîte — son curseur, et la trace de sa dernière
-- passe. C'est la preuve que l'écran montre, et ce qui empêche de recopier
-- deux fois.
-- ═════════════════════════════════════════════════════════════════════════════

-- ── Une boîte Microsoft 365 peut désormais être relevée ─────────────────────
--
-- La contrainte de la migration 062 l'interdisait (« NOT entrant ») : nous ne
-- demandions alors que le droit d'envoyer. Elle reste PERSONNELLE — c'est le
-- jeton de son titulaire qui lit, et une boîte partagée demande chez Microsoft
-- un droit sur la boîte d'un autre, que nous ne demandons pas.
ALTER TABLE mail_boites DROP CONSTRAINT IF EXISTS mail_boites_microsoft_coherent;
ALTER TABLE mail_boites
  ADD CONSTRAINT mail_boites_microsoft_coherent
  CHECK (
    transport <> 'microsoft'
    OR (portee = 'personnelle' AND proprietaire IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS mail_releves_microsoft (
  -- Une relève par boîte : elle part avec elle (retirer la boîte = cascade).
  boite_id     uuid PRIMARY KEY REFERENCES mail_boites(id) ON DELETE CASCADE,
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Quand son titulaire l'a demandée. L'écran le lui redit.
  demande_le   timestamptz NOT NULL DEFAULT now(),
  -- Le PLANCHER de la relève : la réception, chez Microsoft, du plus ancien
  -- message à copier — rien de ce qui a été reçu avant ne l'est. Fixé à la mise
  -- en service (le centième message le plus récent) ; il ne remonte que si la
  -- relève repart après un long arrêt, et saute alors aux cent derniers.
  depuis       timestamptz NOT NULL,
  -- Où elle en est : la réception du dernier message traité. La passe suivante
  -- repart d'ICI, bornes incluses — un message déjà copié est reconnu chez
  -- Frappe, jamais recopié.
  curseur      timestamptz NOT NULL,
  -- Combien de messages ont été copiés depuis la mise en service.
  copies       integer NOT NULL DEFAULT 0 CHECK (copies >= 0),
  -- Le dernier RATTRAPAGE abouti : une fois par heure, la relève survole les
  -- trois derniers jours de la boîte pour prendre ce qui y est entré sans être
  -- neuf — un message sorti du courrier indésirable porte sa date d'origine,
  -- derrière le curseur, et aucune passe ordinaire ne le verrait.
  rattrapage_le timestamptz,
  -- Arrêtée D'OFFICE, et pourquoi : autorisation retirée, compte sans boîte.
  -- L'écran le dit ; rien ne repart sans un geste de son titulaire.
  arret_motif  varchar(300),
  -- ── La preuve que cela fonctionne ────────────────────────────────────────
  -- Même règle que les canaux, l'agenda et le rangement : pas de « Branché »
  -- sur parole.
  derniere_passe_le timestamptz,
  dernier_succes_le timestamptz,
  dernier_detail    varchar(300),
  echecs_de_suite   integer NOT NULL DEFAULT 0 CHECK (echecs_de_suite >= 0),
  -- Une passe en cours : une DATE et non un verrou (elle traverse plusieurs
  -- transactions, et se périme seule si le processus meurt en route).
  passe_debutee_le  timestamptz
);

CREATE INDEX IF NOT EXISTS mail_releves_microsoft_tenant_idx ON mail_releves_microsoft (tenant_id);

ALTER TABLE mail_releves_microsoft ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_releves_microsoft FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON mail_releves_microsoft
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON mail_releves_microsoft TO nodeos_app;

-- ⚠️  Le rôle d'exploitation reçoit d'office la lecture de toute table neuve
--     (`postgres/init/00-create-owner.sh`) : on la lui retire, et on ne lui
--     rend que de quoi savoir QUELLES boîtes relever et si cela se passe bien.
--     Ni le curseur, ni le détail d'une passe.
REVOKE ALL ON mail_releves_microsoft FROM nodeos_admin;
GRANT SELECT (boite_id, tenant_id, arret_motif, derniere_passe_le, echecs_de_suite) ON mail_releves_microsoft TO nodeos_admin;

-- ── Un sixième usage pour une liaison ───────────────────────────────────────
--
-- « reception » : la personne relie sa boîte pour ENVOYER ET RECEVOIR. Noté
-- avec l'état de la liaison, comme les cinq autres : c'est ce qui dit, au
-- retour, quoi vérifier et quoi mettre en service.
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous', 'reception'));
