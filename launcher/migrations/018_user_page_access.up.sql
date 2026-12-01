-- ═══════════════════════════════════════════════════════════════════════════
-- Restrictions d'accès par PAGE, décidées par le Dirigeant
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le besoin ───────────────────────────────────────────────────────────────
--
-- `user_app_roles` donne le grain du LOGICIEL : un salarié a l'ERP, ou ne l'a
-- pas. Trop grossier — un commercial a besoin des articles et des clients, pas
-- du plan comptable ; un chef d'atelier a besoin des ordres de fabrication, pas
-- des bulletins de paie.
--
-- ── Pourquoi une liste de REFUS, et non d'autorisations ────────────────────
--
-- Une liste d'autorisations serait plus orthodoxe au regard du moindre
-- privilège. Elle a un défaut pratique qui la disqualifie ici : toute page
-- AJOUTÉE au produit serait invisible pour tout le monde jusqu'à ce que chaque
-- Dirigeant re-coche vingt-huit cases. Une nouveauté livrée que personne ne
-- voit, sans message d'erreur : c'est le pire des deux mondes.
--
-- On enregistre donc ce que le Dirigeant RETIRE. Le défaut reste « ce que le
-- rôle applicatif accorde », et l'ajout d'un écran suit ce défaut.
--
-- ⚠️  CE N'EST PAS UNE FRONTIÈRE DE DONNÉES.
--
--     Nos écrans interrogent Frappe DEPUIS LE NAVIGATEUR. Masquer une page
--     empêche d'y aller, pas d'appeler l'API. Un salarié déterminé lit toujours
--     ce que ses rôles Frappe l'autorisent à lire.
--
--     Cette table sert à mettre de l'ordre dans l'outil quotidien — pas à
--     protéger un secret. Le verrou réel reste le rôle Frappe, et c'est lui
--     qu'il faut resserrer pour une vraie restriction.

CREATE TABLE user_page_access (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,

  -- Application propriétaire de l'écran : « erp », « rh » ou « gantt ». Volontairement
  -- pas une énumération SQL : le jour où un module s'ajoute, une migration de
  -- type ne doit pas être un préalable.
  base       varchar(16) NOT NULL,

  -- Slug de la ressource, tel que déclaré dans les registres TypeScript
  -- (`factures-vente`, `bulletins-paie`, `taches`…).
  slug       varchar(64) NOT NULL,

  refuse_par uuid REFERENCES users(id) ON DELETE SET NULL,
  refuse_le  timestamptz NOT NULL DEFAULT now(),

  -- `(user_id, base, slug)` et non `(tenant_id, …)` : un utilisateur
  -- n'appartient qu'à un tenant, et la contrainte doit rester vraie même si la
  -- politique RLS était contournée par erreur.
  CONSTRAINT user_page_access_unique UNIQUE (user_id, base, slug),

  -- Cohérence tenant : interdit de rattacher une restriction à un utilisateur
  -- d'un AUTRE tenant. `users` porte l'unicité `(id, tenant_id)` pour cela.
  CONSTRAINT user_page_access_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX user_page_access_user_idx ON user_page_access (user_id);
CREATE INDEX user_page_access_tenant_idx ON user_page_access (tenant_id);

ALTER TABLE user_page_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_page_access FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON user_page_access
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON user_page_access TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_page_access TO nodeos_worker;
