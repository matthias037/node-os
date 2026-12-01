-- ═══════════════════════════════════════════════════════════════════════════
-- NØDE Autopilot — tâches planifiées et récurrentes
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. LA CLÉ D'EXÉCUTION ──────────────────────────────────────────────────
--
-- ⚠️  C'EST LA PIÈCE QUI TIENT LA PROMESSE « jamais plus de droits que son
--     créateur ». À 3 h du matin il n'y a ni session ni cookie, et les trois
--     chemins d'écriture du produit échouent tous à la tenir :
--
--       • le compte de service porte System Manager — bien plus qu'un salarié ;
--       • `erp/api.ts` est « use client », il n'existe que dans le navigateur ;
--       • l'en-tête `X-Frappe-On-Behalf-Of` posé par le connecteur des agents
--         n'est lu par PERSONNE. Vérifié en production : avec la clé du compte
--         de service, `session.user` vaut `nodeos-service@nodeos.local` ; en
--         ajoutant l'en-tête au nom d'un salarié, la réponse est identique.
--
--     Une clé d'API Frappe, elle, résout vers son propriétaire :
--     `validate_api_key_secret` fait `frappe.set_user(propriétaire)` et exige
--     `enabled: True` (apps/frappe/frappe/auth.py). La tâche hérite donc des
--     rôles EXACTS du créateur, et la clé meurt à la seconde où son compte est
--     désactivé — le retrait d'un collaborateur révoque ses automatisations
--     sans une ligne de code de plus.
--
-- ⚠️  LES DROITS NE SONT PAS FIGÉS, ET C'EST VOULU. La clé résout vers la
--     personne : promue, la tâche gagne des droits ; rétrogradée, elle en perd.
--     Un instantané pris à la création ferait exactement ce que la règle
--     interdit — agir avec des droits que le créateur n'a plus.
CREATE TABLE IF NOT EXISTS autopilot_cles (
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- L'identifiant public de la clé côté Frappe. Sert à la retrouver et à la
  -- révoquer ; il n'ouvre rien seul.
  api_key         varchar(64) NOT NULL,

  -- ⚠️  CHIFFRÉ, comme `frappe_api_secret_encrypted` sur `tenants`. Une colonne
  --     en clair ici donnerait, à qui lit une sauvegarde, le pouvoir d'agir au
  --     nom de n'importe quel salarié de n'importe quel client.
  api_secret_chiffre text NOT NULL,

  cree_le         timestamptz NOT NULL DEFAULT now(),
  -- Dernière fois qu'une exécution s'en est servie. Sert à repérer une clé
  -- dormante, jamais à décider d'un droit.
  utilisee_le     timestamptz,

  PRIMARY KEY (tenant_id, user_id)
);

-- ── 2. LA TÂCHE : ce que le client a défini ────────────────────────────────
--
-- ⚠️  SÉPARÉE DE SON EXÉCUTION, et ce n'est pas de l'élégance. Loger une
--     définition récurrente dans une ligne de `frappe_sync_queue` la ferait
--     DÉTRUIRE par le plafond de tentatives : `markFailure` bascule en `failed`
--     à `attempts >= max_attempts`. Quelques heures d'indisponibilité Frappe
--     suffiraient à tuer silencieusement une planification hebdomadaire — le
--     compteur de tentatives d'une EXÉCUTION n'a aucun sens appliqué à une
--     DÉFINITION.
CREATE TABLE IF NOT EXISTS autopilot_taches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  nom             varchar(140) NOT NULL,
  description     text,

  -- ⚠️  Celui dont la tâche emprunte les droits. DISTINCT du `user_id` de
  --     `frappe_sync_queue`, qui désigne le SUJET d'une opération et dont
  --     `markDone` se sert pour poser `users.frappe_synced`. Les confondre
  --     casserait la synchronisation des comptes.
  --
  --     `ON DELETE RESTRICT` : on ne supprime pas quelqu'un dont des
  --     automatisations tournent encore sans que le geste soit conscient. Le
  --     produit ne supprime d'ailleurs jamais un collaborateur — il le
  --     désactive — donc ce cas ne devrait pas se présenter.
  createur        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,

  statut          varchar(16) NOT NULL DEFAULT 'actif'
                    CHECK (statut IN ('actif', 'pause', 'archive')),

  -- ⚠️  VARCHAR LIBRE, validé par le registre en code — surtout PAS un CHECK.
  --     `frappe_sync_queue.operation` est une contrainte SQL, et SIX migrations
  --     l'ont réécrite (001, 006, 009, 012, 015, 023) ; la dernière avertit que
  --     la liste SQL et le type TypeScript « doivent évoluer ENSEMBLE ». Un
  --     point d'extension qui exige une migration par action n'en est pas un.
  action          varchar(64) NOT NULL,
  parametres      jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- La politique de reprise, par tâche. `frappe_sync_queue.max_attempts` existe
  -- déjà par ligne mais n'est pas exposée à l'enfilement : on la porte ici et on
  -- la recopie sur l'occurrence.
  max_tentatives  smallint NOT NULL DEFAULT 3 CHECK (max_tentatives BETWEEN 1 AND 10),
  delai_reprise_s integer NOT NULL DEFAULT 300 CHECK (delai_reprise_s BETWEEN 60 AND 86400),

  -- ⚠️  PLAFOND DE DÉPENSE QUOTIDIEN. Aucun n'existe aujourd'hui dans le
  --     produit : la seule borne est le pool mensuel. Une tâche réglée toutes
  --     les cinq minutes sur une analyse IA viderait un forfait en une nuit,
  --     sans que personne ne soit là pour le voir.
  plafond_credits_jour integer NOT NULL DEFAULT 50 CHECK (plafond_credits_jour BETWEEN 0 AND 5000),

  cree_le         timestamptz NOT NULL DEFAULT now(),
  maj_le          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS autopilot_taches_tenant_idx
  ON autopilot_taches (tenant_id, statut);

-- ── 3. LA PLANIFICATION : quand ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS autopilot_planifications (
  tache_id        uuid PRIMARY KEY REFERENCES autopilot_taches(id) ON DELETE CASCADE,
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  type            varchar(16) NOT NULL CHECK (type IN ('unique', 'recurrent')),

  -- Forme canonique : cron à cinq champs. L'écran ne le montre jamais — il
  -- traduit dans les deux sens (« tous les lundis à 7 h » ↔ `0 7 * * 1`).
  cron            varchar(120),
  -- Pour une exécution unique : la date, et rien d'autre.
  echeance        timestamptz,

  -- ⚠️  LE FUSEAU N'EST PAS UN DÉTAIL. L'ordonnanceur raisonne en UTC, et
  --     « tous les matins à 8 h » se décalerait d'une heure deux fois par an
  --     sans lui. Stocké par planification, parce qu'une entreprise peut avoir
  --     des équipes ailleurs.
  fuseau          varchar(64) NOT NULL DEFAULT 'Europe/Paris',

  prochaine_execution timestamptz,

  CHECK (
    (type = 'recurrent' AND cron IS NOT NULL)
    OR (type = 'unique' AND echeance IS NOT NULL)
  )
);

-- La passe de matérialisation cherche exactement ceci : ce qui est dû.
CREATE INDEX IF NOT EXISTS autopilot_planifications_du_idx
  ON autopilot_planifications (prochaine_execution)
  WHERE prochaine_execution IS NOT NULL;

-- ── 4. L'EXÉCUTION : l'historique, et la clé d'idempotence ─────────────────
--
-- ⚠️  L'UNIQUE CI-DESSOUS EST LA GARANTIE D'IDEMPOTENCE, et elle n'est pas
--     optionnelle : `requeueStale` repasse en `pending` toute ligne restée en
--     `processing` plus de quinze minutes SANS incrémenter `attempts`. Une
--     tâche tuée à mi-chemin est donc rejouée DEPUIS LE DÉBUT, indéfiniment.
--     Sans clé, un résumé envoyé juste avant une coupure repartirait à chaque
--     passage du worker.
--
--     La clé est L'OCCURRENCE PRÉVUE, jamais l'instant d'exécution : deux
--     tentatives de la même occurrence se heurtent à la contrainte, et la
--     seconde ne fait rien.
--
--     C'est le motif que le dépôt emploie déjà pour les crédits :
--     `credit_transactions_ref_key ON (tenant_id, ref) WHERE ref IS NOT NULL`.
CREATE TABLE IF NOT EXISTS autopilot_executions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tache_id        uuid NOT NULL REFERENCES autopilot_taches(id) ON DELETE CASCADE,

  occurrence      timestamptz NOT NULL,

  statut          varchar(16) NOT NULL DEFAULT 'encours'
                    CHECK (statut IN ('encours', 'succes', 'echec', 'ignoree')),

  demarre_le      timestamptz NOT NULL DEFAULT now(),
  termine_le      timestamptz,
  duree_ms        integer,

  -- ⚠️  RECOPIÉS, jamais rejoints. Un journal qui pointe vers une définition
  --     mouvante ment sur le passé : la tâche renommée hier ferait croire que
  --     l'exécution d'il y a un mois portait le nouveau nom.
  action          varchar(64) NOT NULL,
  tache_nom       varchar(140) NOT NULL,

  resume          text,
  erreur          text,
  credits_debites integer NOT NULL DEFAULT 0,

  UNIQUE (tenant_id, tache_id, occurrence)
);

CREATE INDEX IF NOT EXISTS autopilot_executions_historique_idx
  ON autopilot_executions (tenant_id, tache_id, demarre_le DESC);

-- Le plafond quotidien se lit ici, sur la journée en cours.
CREATE INDEX IF NOT EXISTS autopilot_executions_jour_idx
  ON autopilot_executions (tache_id, demarre_le);

-- ── 5. CLOISONNEMENT ───────────────────────────────────────────────────────
ALTER TABLE autopilot_cles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE autopilot_cles            FORCE  ROW LEVEL SECURITY;
ALTER TABLE autopilot_taches          ENABLE ROW LEVEL SECURITY;
ALTER TABLE autopilot_taches          FORCE  ROW LEVEL SECURITY;
ALTER TABLE autopilot_planifications  ENABLE ROW LEVEL SECURITY;
ALTER TABLE autopilot_planifications  FORCE  ROW LEVEL SECURITY;
ALTER TABLE autopilot_executions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE autopilot_executions      FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON autopilot_cles
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON autopilot_taches
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON autopilot_planifications
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON autopilot_executions
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON autopilot_taches         TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON autopilot_planifications TO nodeos_app;
GRANT SELECT, INSERT, UPDATE         ON autopilot_executions     TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON autopilot_cles           TO nodeos_app;

-- ⚠️  PAS DE DELETE SUR LES EXÉCUTIONS, pour personne. Un journal se conserve :
--     c'est ce qui permet de dire au client ce qui s'est passé chez lui cette
--     nuit-là, et de prouver qu'une action a bien eu lieu.

-- ── 6. CE QUE LE WORKER PEUT FAIRE, ET RIEN DE PLUS ────────────────────────
--
-- ⚠️  Le worker EXÉCUTE, il ne planifie jamais. Il n'a donc AUCUN droit
--     d'insertion sur les tâches ni sur les planifications : la matérialisation
--     de la prochaine occurrence appartient à la route interne, qui tourne sous
--     le rôle applicatif.
--
--     C'est aussi une contrainte subie : `GRANT SELECT, UPDATE ON
--     frappe_sync_queue TO nodeos_worker` — il n'a pas le droit d'insérer dans
--     la file non plus. Une conception qui le ferait replanifier échouerait en
--     « permission denied », et seulement une fois déployée.
GRANT SELECT         ON autopilot_taches         TO nodeos_worker;
GRANT SELECT         ON autopilot_planifications TO nodeos_worker;
GRANT SELECT, UPDATE ON autopilot_executions     TO nodeos_worker;
GRANT SELECT         ON autopilot_cles           TO nodeos_worker;

-- ⚠️  AUCUNE dérogation `worker_cross_tenant` ici, contrairement à
--     `frappe_sync_queue`. Le worker pose le tenant de la ligne qu'il traite
--     (`withWorker(tenantId)`) : la RLS suffit, et l'ouvrir en grand ferait de
--     ces quatre tables un endroit de plus où un filtre oublié mélange deux
--     clients.

COMMENT ON TABLE autopilot_cles IS
  'Clé d''API Frappe du créateur d''une automatisation. Le secret est chiffré. '
  'C''est ce qui fait qu''une tâche s''exécute avec les droits EXACTS de son '
  'créateur, et qu''elle cesse de fonctionner dès son compte désactivé.';
COMMENT ON TABLE autopilot_executions IS
  'Journal d''exécution. Jamais de DELETE. L''UNIQUE (tenant_id, tache_id, '
  'occurrence) est la clé d''idempotence : requeueStale rejoue sans consommer '
  'de tentative, donc seule cette contrainte empêche un effet dupliqué.';

-- ── 7. L'OPÉRATION DE FILE ─────────────────────────────────────────────────
--
-- ⚠️  SEPTIÈME RÉÉCRITURE DE CE CHECK (001, 006, 009, 012, 015, 023, et celle-ci).
--     C'est exactement le coût que `autopilot_taches.action` évite en étant un
--     `varchar` validé par un registre en code : Autopilot ajoutera des actions
--     sans jamais retoucher à la base.
--
--     Une seule opération de file lui suffit — `autopilot_run` — quel que soit
--     le nombre d'actions au catalogue. C'est le payload qui dit laquelle.
--
--     Le type `SyncOperation` de queue.ts et cette liste doivent évoluer
--     ENSEMBLE : l'écart entre les deux a déjà été relevé une fois.
ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_site',
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user',
    'apply_ai_settings',
    'install_site_apps',
    'import_fiches',
    'autopilot_run'
  ));
