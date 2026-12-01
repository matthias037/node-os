-- ═════════════════════════════════════════════════════════════════════════════
-- 065 — Le rangement des documents : les devis et les factures de l'entreprise,
--       déposés en PDF dans le Google Drive ou le OneDrive du Dirigeant.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- « Google Drive » et « OneDrive » figuraient sous « Pas encore » sur l'écran
-- des connecteurs. Le rangement en est la première moitié : NØDE OS DÉPOSE chez
-- la personne, il n'y lit rien (`lib/rangement`).
--
-- Deux tables :
--   • `rangements`          le réglage de l'entreprise — une ligne au plus —
--                           et la trace de sa dernière passe ;
--   • `rangement_fichiers`  ce qui a été déposé, document par document : c'est
--                           ce qui empêche de déposer deux fois.
--
-- ── Un rangement par entreprise, porté par le compte d'UNE personne ─────────
--
-- Les factures sont à l'entreprise, mais un Drive est à quelqu'un : le
-- rangement s'appuie sur le compte relié du Dirigeant qui l'a mis en place
-- (`comptes_relies`, migration 061). S'il délie son compte, la ligne part avec
-- (cascade) ; les fichiers déjà déposés, eux, sont chez lui et y restent.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS rangements (
  -- La clé EST l'entreprise : une seule ligne possible, quoi que fasse le code.
  tenant_id    uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  compte_id    uuid NOT NULL REFERENCES comptes_relies(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  actif        boolean NOT NULL DEFAULT true,
  -- Ce qui se range : 'factures', 'devis' (`lib/rangement/natures.ts`). Une
  -- valeur que le code ne connaît pas est ignorée à la lecture.
  natures      text[] NOT NULL DEFAULT ARRAY['factures', 'devis']::text[],
  -- D'où part le rangement, écrit comme Frappe écrit `modified` : en heure
  -- murale du site. Du TEXTE, exprès — c'est à des horodatages de Frappe qu'il
  -- est comparé, et les convertir deux fois par passe serait deux occasions de
  -- se tromper d'une heure.
  depuis       varchar(26) NOT NULL,
  -- Où en est chaque nature : l'horodatage Frappe du dernier document traité.
  curseurs     jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Le dossier de NØDE OS chez le fournisseur, et l'adresse où l'ouvrir.
  racine       text,
  lien         text,
  -- Les sous-dossiers déjà créés : « Factures/2026 » → identifiant. Une
  -- mémoire, pas une vérité : si un identifiant ne vaut plus, il est oublié.
  dossiers     jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Arrêté D'OFFICE, et pourquoi : dossier supprimé, stockage plein, accord
  -- retiré. L'écran le dit ; rien ne repart sans un geste.
  arret_motif  varchar(300),
  cree_le      timestamptz NOT NULL DEFAULT now(),
  maj_le       timestamptz NOT NULL DEFAULT now(),
  -- ── La preuve que cela fonctionne ────────────────────────────────────────
  -- Même règle que les canaux et l'agenda : pas de « Branché » sur parole.
  derniere_passe_le timestamptz,
  dernier_succes_le timestamptz,
  dernier_detail    varchar(300),
  echecs_de_suite   integer NOT NULL DEFAULT 0 CHECK (echecs_de_suite >= 0),
  -- Une passe en cours : une DATE et non un verrou (elle traverse plusieurs
  -- transactions, et se périme seule si le processus meurt en route).
  passe_debutee_le  timestamptz,
  -- Le rangement ne peut pas être rattaché à la personne d'une AUTRE
  -- entreprise, même si la politique était contournée.
  CONSTRAINT rangements_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS rangements_compte_idx ON rangements (compte_id);

CREATE TABLE IF NOT EXISTS rangement_fichiers (
  tenant_id  uuid NOT NULL REFERENCES rangements(tenant_id) ON DELETE CASCADE,
  nature     varchar(16) NOT NULL,
  -- Le numéro du document chez Frappe (« ACC-SINV-2026-00012 »).
  document   varchar(140) NOT NULL,
  -- Où il va, et sous quel nom : « Factures/2026 », « ACC-SINV-… - Client.pdf ».
  -- Gardés avec la ligne pour qu'un nouvel essai n'ait pas à relire la fiche.
  chemin     varchar(80) NOT NULL,
  nom        varchar(260) NOT NULL,
  -- La clé du dépôt : posée AVANT de déposer, elle permet de retrouver chez le
  -- fournisseur un fichier parti juste avant une coupure.
  cle        varchar(40) NOT NULL,
  -- L'identifiant du fichier chez le fournisseur. NULL = dépôt non constaté.
  fichier    text,
  essais     integer NOT NULL DEFAULT 0 CHECK (essais >= 0),
  -- Pourquoi le dernier essai n'a pas abouti : un mot de notre liste
  -- (`lib/rangement/rangement.ts`), jamais le texte d'un service tiers.
  erreur     varchar(40),
  range_le   timestamptz,
  -- Le dernier essai : c'est de lui que se compte le délai avant le suivant.
  essaye_le  timestamptz,
  PRIMARY KEY (tenant_id, nature, document)
);

-- Les dépôts à reprendre : ce qui n'est pas encore constaté chez le fournisseur.
CREATE INDEX IF NOT EXISTS rangement_fichiers_a_reprendre_idx
  ON rangement_fichiers (tenant_id, essaye_le) WHERE fichier IS NULL;

ALTER TABLE rangements         ENABLE ROW LEVEL SECURITY;
ALTER TABLE rangements         FORCE ROW LEVEL SECURITY;
ALTER TABLE rangement_fichiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE rangement_fichiers FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON rangements
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON rangement_fichiers
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON rangements         TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON rangement_fichiers TO nodeos_app;

-- ⚠️  Le rôle d'exploitation reçoit d'office la lecture de toute table neuve
--     (`postgres/init/00-create-owner.sh`) : on la lui retire, et on ne lui
--     rend que de quoi savoir QUI relever et si cela se passe bien. Ni le
--     dossier d'un client, ni le nom d'une de ses factures.
REVOKE ALL ON rangements         FROM nodeos_admin;
REVOKE ALL ON rangement_fichiers FROM nodeos_admin;
GRANT SELECT (tenant_id, compte_id, user_id, actif, derniere_passe_le, echecs_de_suite) ON rangements TO nodeos_admin;

-- ── Un quatrième usage pour une liaison ─────────────────────────────────────
--
-- « fichiers » : la personne relie son compte pour que NØDE OS y dépose des
-- fichiers. Noté avec l'état de la liaison, comme les trois autres : c'est ce
-- qui dit, au retour, quoi vérifier et où ramener la personne.
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers'));
