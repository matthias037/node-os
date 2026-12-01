-- ═════════════════════════════════════════════════════════════════════════════
-- 072 — Les visites guidées : ce que chaque personne a déjà suivi.
--
-- ── Pourquoi en base, et pas dans le navigateur ──────────────────────────────
--
-- Une visite guidée se propose D'ELLE-MÊME à la première venue : sur l'accueil,
-- puis à la première ouverture de chaque logiciel. « Première » doit valoir pour
-- la PERSONNE, pas pour l'appareil — quelqu'un qui passe du navigateur à
-- l'application de bureau, ou de son poste à son téléphone, ne doit pas la
-- revoir partout. Un stockage du navigateur ne sait pas cela.
--
-- ── Ce que la table porte, et rien d'autre ───────────────────────────────────
--
-- Une ligne par personne et par visite : son nom, et comment elle s'est
-- terminée — suivie jusqu'au bout, ou passée. Aucun contenu, aucune trace des
-- étapes : seulement de quoi ne pas reproposer ce qui a déjà été vu ou refusé.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS visites_guidees (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  -- Le nom de la visite, tel que le code la nomme (`config/visites.ts`).
  visite     varchar(40) NOT NULL CHECK (visite ~ '^[a-z][a-z0-9-]{1,39}$'),
  -- « faite » : suivie jusqu'à la dernière étape. « passee » : refusée ou
  -- quittée en route. Les deux valent « ne la repropose pas ».
  etat       varchar(8) NOT NULL CHECK (etat IN ('faite', 'passee')),
  le         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, visite),
  -- La ligne ne peut pas être rattachée à la personne d'une AUTRE entreprise,
  -- même si la politique était contournée.
  CONSTRAINT visites_guidees_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE visites_guidees ENABLE ROW LEVEL SECURITY;
ALTER TABLE visites_guidees FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON visites_guidees
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Pas de DELETE pour l'application : « revoir la visite » ne l'efface pas, elle
-- la relance — et ce qui a été suivi reste suivi.
GRANT SELECT, INSERT, UPDATE ON visites_guidees TO nodeos_app;
