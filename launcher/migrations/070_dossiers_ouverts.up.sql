-- ═════════════════════════════════════════════════════════════════════════════
-- 070 — Les dossiers de son stockage (Google Drive, OneDrive) que la personne
--       OUVRE à l'assistant, pour qu'il y cherche et y lise.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- « La lecture de vos dossiers par l'assistant » figurait sous « Pas encore »
-- sur l'écran des connecteurs. Jusqu'ici, tout allait dans UN sens : le
-- rangement DÉPOSE les devis et les factures chez le Dirigeant, et n'y lit
-- rien. Ceci est le sens inverse, et il est à chacun : la personne relie son
-- stockage en lecture, puis coche les dossiers où son assistant a le droit de
-- chercher (`lib/dossiers/`).
--
-- ── Ce que cette table NE contient PAS ───────────────────────────────────────
--
-- Aucun fichier. Ni contenu, ni nom de fichier, ni liste de ce qui se trouve
-- dans un dossier : tout cela est lu chez le fournisseur au moment où
-- l'assistant le demande, et n'est écrit nulle part ailleurs que dans la
-- conversation où la personne l'a demandé. Il n'y a ici que la LISTE des
-- dossiers cochés — leur identifiant chez le fournisseur, le nom qu'ils
-- portaient ce jour-là — et la trace de ce qui s'y est fait : une date, un
-- nombre.
--
-- ── Pourquoi cette liste est ce qui tient la promesse ────────────────────────
--
-- Ni Google ni Microsoft ne proposent d'autorisation qui ouvre UN dossier
-- choisi sur notre écran : celle qu'ils accordent couvre tout le stockage, en
-- lecture. C'est donc NOTRE code qui s'en tient aux dossiers cochés, et c'est
-- sur cette table qu'il s'appuie : sans ligne ici, rien n'est lu, quelle que
-- soit l'autorisation que le compte relié porte.
-- ═════════════════════════════════════════════════════════════════════════════

-- ── De quoi rattacher une ligne au compte ET à sa personne ──────────────────
--
-- `comptes_relies.id` est déjà unique. Cette contrainte ne sert qu'à la clé
-- étrangère ci-dessous : avec elle, une ligne ne peut pas désigner le compte
-- d'une personne et la personne d'une autre — même si la politique de
-- cloisonnement était contournée, même par une requête mal écrite.
ALTER TABLE comptes_relies
  ADD CONSTRAINT comptes_relies_id_personne_key UNIQUE (id, user_id, tenant_id);

CREATE TABLE IF NOT EXISTS dossiers_ouverts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compte_id    uuid NOT NULL,
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  -- L'identifiant du dossier CHEZ LE FOURNISSEUR. C'est par lui qu'on le
  -- retrouve : un dossier renommé ou déplacé reste le même dossier.
  dossier      varchar(200) NOT NULL CHECK (dossier <> ''),
  -- Le nom qu'il portait quand la personne l'a coché — ce que l'écran lui
  -- redit. Il peut avoir changé depuis : ce n'est pas lui qui fait foi.
  nom          varchar(200) NOT NULL,
  ouvert_le    timestamptz NOT NULL DEFAULT now(),
  -- ── La trace de ce qui s'y est fait ──────────────────────────────────────
  -- Même règle que le reste de l'écran : pas de « Branché » sur parole. La
  -- dernière fois que l'assistant y a regardé (une liste, une recherche, une
  -- lecture), et combien de fichiers il y a LUS depuis que le dossier est
  -- ouvert — un nombre, jamais leur nom ni leur contenu.
  lu_le        timestamptz,
  fichiers_lus integer NOT NULL DEFAULT 0 CHECK (fichiers_lus >= 0),
  CONSTRAINT dossiers_ouverts_un_par_compte UNIQUE (compte_id, dossier),
  -- Le compte délié emporte ses dossiers : il ne reste rien à quoi les lire.
  CONSTRAINT dossiers_ouverts_compte_fk
    FOREIGN KEY (compte_id, user_id, tenant_id) REFERENCES comptes_relies(id, user_id, tenant_id) ON DELETE CASCADE,
  -- La liste ne peut pas être rattachée à la personne d'une AUTRE entreprise.
  CONSTRAINT dossiers_ouverts_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS dossiers_ouverts_user_idx ON dossiers_ouverts (user_id);

ALTER TABLE dossiers_ouverts ENABLE ROW LEVEL SECURITY;
ALTER TABLE dossiers_ouverts FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON dossiers_ouverts
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON dossiers_ouverts TO nodeos_app;

-- ⚠️  Le rôle d'exploitation reçoit d'office la lecture de toute table neuve
--     (`postgres/init/00-create-owner.sh`) : on la lui retire, et on ne lui
--     rend RIEN. Aucune passe de fond ne lit de dossier — c'est la personne qui
--     le demande à son assistant, dans une conversation — et l'exploitant n'a
--     pas à savoir quels dossiers quelqu'un a ouverts, ni comment ils
--     s'appellent.
REVOKE ALL ON dossiers_ouverts FROM nodeos_admin;

-- ── Un septième usage pour une liaison ──────────────────────────────────────
--
-- « dossiers » : la personne relie son compte pour que son assistant y LISE
-- les dossiers qu'elle cochera. Noté avec l'état de la liaison, comme les six
-- autres : c'est ce qui dit, au retour, quoi vérifier et où ramener la
-- personne. (Un compte Dropbox ne sert toujours qu'au rangement : la
-- contrainte de la 068 le garde.)
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous', 'reception', 'dossiers'));
