-- ════════════════════════════════════════════════════════════════════════════
-- Importer ses contacts (Google, Outlook) : le carnet en attente de relecture
-- ════════════════════════════════════════════════════════════════════════════
--
-- Une personne demande à importer les contacts de SON compte Google ou
-- Microsoft 365. NØDE OS les lit UNE FOIS, avec une autorisation de lecture
-- seule qu'il ne garde pas (aucun jeton n'est stocké : rien ici ne permet de
-- relire le carnet plus tard), puis les lui montre. Elle coche ceux qu'elle
-- veut, et eux seuls deviennent des pistes du CRM — créées avec SA session.
--
-- Entre la lecture et ce choix, le carnet attend ici.
--
-- ── Pourquoi une table, et pourquoi si courte ──────────────────────────────
--
-- Un carnet d'adresses mêle clients, fournisseurs, amis et médecins. Rien ne
-- doit en entrer dans le CRM sans avoir été choisi (les quarante-sept fiches
-- parasites de septembre venaient d'une création automatique). Ce brouillon est
-- donc ce que la personne relit — et il porte des données de TIERS, qui n'ont
-- rien demandé :
--
--   • il n'est lu que par la personne qui l'a demandé — ni par un collègue, ni
--     par son Dirigeant ;
--   • il expire en vingt-quatre heures, qu'elle ait importé ou non, et il est
--     retiré dès qu'elle a fini ;
--   • le rôle d'exploitation n'en lit que de quoi le purger.
--
-- Un seul par personne et par fournisseur : relire son carnet remplace le
-- précédent.

CREATE TABLE IF NOT EXISTS contacts_imports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fournisseur varchar(16) NOT NULL CHECK (fournisseur IN ('microsoft', 'google')),
  -- L'adresse du compte dont vient le carnet, pour que la personne sache lequel elle relit.
  compte      varchar(320) NOT NULL,
  -- Les contacts lus : prénom, nom, organisation, fonction, e-mail, téléphone. Rien d'autre.
  contacts    jsonb NOT NULL,
  nombre      integer NOT NULL CHECK (nombre >= 0),
  -- Le carnet du compte en comptait davantage que ce que nous gardons.
  tronque     boolean NOT NULL DEFAULT false,
  cree_le     timestamptz NOT NULL DEFAULT now(),
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  UNIQUE (user_id, fournisseur),
  FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS contacts_imports_expire_idx ON contacts_imports (expire_le);

ALTER TABLE contacts_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON contacts_imports
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON contacts_imports TO nodeos_app;

-- ⚠️  Le rôle d'exploitation reçoit d'office la lecture de toute table neuve
--     (privilèges par défaut de l'amorçage). Ici ce serait le carnet d'adresses
--     de nos clients : on le lui RETIRE, puis on lui rend les deux colonnes qui
--     servent à savoir chez qui un brouillon a expiré — pour le faire purger.
REVOKE ALL ON contacts_imports FROM nodeos_admin;
GRANT SELECT (tenant_id, expire_le) ON contacts_imports TO nodeos_admin;

-- ─────────────────────────────────────────────────────────────────────────
-- Un troisième usage pour une liaison
-- ─────────────────────────────────────────────────────────────────────────
--
-- Le parcours est celui de l'agenda et de la boîte d'envoi ; au retour, il faut
-- savoir que c'est un carnet qu'on est venu lire — et que rien ne doit être
-- gardé de l'autorisation.

ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts'));
