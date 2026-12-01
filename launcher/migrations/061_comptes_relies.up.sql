-- ════════════════════════════════════════════════════════════════════════════
-- Comptes reliés : le compte Microsoft 365 ou Google d'une personne, et son agenda
-- ════════════════════════════════════════════════════════════════════════════
--
-- ── Pourquoi ces tables existent ───────────────────────────────────────────
--
-- Le 06/10/2026 : « la plupart des entreprises sont sur Office 365, il faut
-- absolument que NØDE OS soit compatible ». Jusqu'ici, deux choses seulement
-- passaient chez Microsoft : la connexion par compte professionnel, et
-- l'abonnement d'agenda (un lien qu'Outlook relit quand il veut, à sens
-- unique). Rien n'écrivait dans le compte de la personne.
--
-- ── La leçon de l'ancien écran, qui dicte le dessin de celles-ci ───────────
--
-- Les connecteurs Google d'origine ne pouvaient pas tenir : le jeton était
-- émis par la plateforme et rafraîchi par le site du client, qui n'a pas les
-- identifiants de l'application. Ici, tout vit au MÊME endroit : c'est le
-- launcher qui obtient le jeton, le garde chiffré, le renouvelle, et parle à
-- Microsoft. Frappe n'en voit jamais rien.
--
-- ── À qui appartient un compte relié ───────────────────────────────────────
--
-- À une PERSONNE, pas à l'entreprise : son agenda, ses contacts, son OneDrive.
-- Le Dirigeant ne relie pas le compte d'un salarié à sa place, et ne lit pas
-- ce qui y transite. Le cloisonnement par entreprise est tenu par la base
-- (RLS) ; le cloisonnement par personne l'est par le code, dont chaque requête
-- porte `user_id` — comme pour `agenda_abonnements`.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Le compte relié
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS comptes_relies (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL,
  -- Une énumération, et c'est voulu : un fournisseur de plus demande du code
  -- (ses adresses, ses refus, ses portées), donc une migration ne coûte rien
  -- de plus — et elle empêche d'enregistrer un compte que rien ne sait servir.
  fournisseur   varchar(16) NOT NULL CHECK (fournisseur IN ('microsoft', 'google')),
  -- Ce que l'écran montre : « relié à prenom@entreprise.fr ».
  compte        varchar(254) NOT NULL,
  nom           varchar(200),
  -- L'identité chez le fournisseur. L'adresse peut changer (mariage, nouveau
  -- domaine) ; ces deux-là, non : c'est par elles qu'on reconnaît le compte.
  -- `annuaire` est vide pour un compte Google personnel, qui n'en a pas.
  identifiant   varchar(80) NOT NULL,
  annuaire      varchar(80) NOT NULL,
  -- Ce que le fournisseur a RÉELLEMENT accordé — pas ce qu'on a demandé. Une
  -- fonction ne s'allume que si ses portées y figurent.
  portees       text[] NOT NULL DEFAULT ARRAY[]::text[],
  -- Chiffrés (AES-256-GCM, clé hors de la base : `LAUNCHER_ENCRYPTION_KEY`).
  -- Une copie de cette table ne donne aucun jeton utilisable.
  jeton_acces            text NOT NULL,
  acces_expire_le        timestamptz NOT NULL,
  jeton_rafraichissement text NOT NULL,
  relie_le      timestamptz NOT NULL DEFAULT now(),
  maj_le        timestamptz NOT NULL DEFAULT now(),
  -- Le fournisseur a refusé le renouvellement : la personne doit relier de
  -- nouveau. Tant que cette date est posée, plus rien n'est tenté — réessayer
  -- un jeton mort à chaque passe ne le ressuscite pas.
  rompue_le     timestamptz,
  erreur        varchar(300),
  CONSTRAINT comptes_relies_un_par_fournisseur UNIQUE (user_id, fournisseur),
  -- Même garde que `agenda_abonnements` : un compte ne peut pas être rattaché à
  -- la personne d'une AUTRE entreprise, même si la politique était contournée.
  -- Et la personne supprimée emporte ses jetons.
  CONSTRAINT comptes_relies_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS comptes_relies_tenant_idx ON comptes_relies (tenant_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Les consentements en cours
-- ─────────────────────────────────────────────────────────────────────────
--
-- ── SANS RLS, et c'est la seule table d'ici dans ce cas ────────────────────
--
-- Le retour du fournisseur arrive sur le domaine racine, sans session : il n'y
-- a pas d'entreprise courante au moment de lire l'état, c'est l'état qui la
-- DONNE. Même raison que `fe_etats_oauth` (migration 053).
--
-- Ce qui la protège : l'état est une valeur aléatoire de 256 bits, à usage
-- unique (lu et détruit dans la même requête), qui expire en trente minutes,
-- et qui ne vaut rien sans le témoin posé dans le navigateur qui l'a demandé —
-- la base n'en garde que l'empreinte.
CREATE TABLE IF NOT EXISTS comptes_relies_etats (
  etat         text PRIMARY KEY,
  fournisseur  varchar(16) NOT NULL,
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  frappe_site  varchar(200) NOT NULL,
  -- Le vérificateur PKCE : il ne voyage jamais, seul son condensé part.
  verificateur text NOT NULL,
  empreinte_navigateur text NOT NULL,
  portees      text[] NOT NULL,
  expire_le    timestamptz NOT NULL,
  cree_le      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS comptes_relies_etats_expire_idx ON comptes_relies_etats (expire_le);

-- ─────────────────────────────────────────────────────────────────────────
-- 3. L'approbation de l'administrateur
-- ─────────────────────────────────────────────────────────────────────────
--
-- Microsoft n'ouvre l'agenda ou la messagerie d'une organisation à un logiciel
-- tiers que si son ADMINISTRATEUR l'a approuvé (règle par défaut depuis fin
-- 2025, et de toute façon pour un éditeur non vérifié). Cette ligne note que
-- l'approbation a été donnée, pour que l'écran puisse dire aux salariés
-- « c'est approuvé, vous pouvez relier votre compte ».
--
-- ⚠️  C'EST UNE INFORMATION, PAS UNE AUTORISATION. Elle est écrite au retour de
--     Microsoft, sur la foi d'un paramètre d'adresse que Microsoft lui-même
--     demande de ne jamais tenir pour une preuve. Rien ne s'appuie dessus pour
--     ouvrir un accès : c'est Microsoft qui accepte ou refuse, à chaque jeton.
CREATE TABLE IF NOT EXISTS comptes_relies_approbations (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  fournisseur varchar(16) NOT NULL,
  annuaire    varchar(80),
  approuve_le timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, fournisseur)
);

-- ─────────────────────────────────────────────────────────────────────────
-- 4. Le miroir d'agenda
-- ─────────────────────────────────────────────────────────────────────────
--
-- Les échéances de la personne, ÉCRITES dans un calendrier à part de son
-- compte (« NØDE OS »), et tenues à jour : ce que l'abonnement par lien ne
-- sait pas faire — Outlook relit un lien quand il veut, parfois le lendemain.
--
-- Un miroir par compte relié. Le calendrier est le nôtre : rien n'est écrit
-- ailleurs dans l'agenda de la personne, et rien n'y est lu.
CREATE TABLE IF NOT EXISTS agenda_miroirs (
  compte_id    uuid PRIMARY KEY REFERENCES comptes_relies(id) ON DELETE CASCADE,
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  actif        boolean NOT NULL DEFAULT true,
  sources      text[] NOT NULL DEFAULT ARRAY['relances', 'taches', 'conges']::text[],
  -- L'identifiant du calendrier « NØDE OS » chez le fournisseur. Absent tant
  -- qu'il n'a pas été créé ou retrouvé.
  calendrier   text,
  -- Arrêté D'OFFICE, et pourquoi : la personne a supprimé le calendrier, ou le
  -- compte n'a pas de boîte. L'écran le dit ; rien ne repart sans un geste.
  arret_motif  varchar(300),
  cree_le      timestamptz NOT NULL DEFAULT now(),
  maj_le       timestamptz NOT NULL DEFAULT now(),
  -- ── La preuve que cela fonctionne ────────────────────────────────────────
  --
  -- Même règle que les canaux : pas de « Branché » sur parole. L'écran montre
  -- la dernière passe, datée, et ce qu'elle a fait.
  derniere_passe_le timestamptz,
  dernier_succes_le timestamptz,
  dernier_detail    varchar(300),
  echecs_de_suite   integer NOT NULL DEFAULT 0 CHECK (echecs_de_suite >= 0),
  -- Combien d'échéances sont dans le calendrier à l'issue de la dernière passe.
  a_jour       integer NOT NULL DEFAULT 0 CHECK (a_jour >= 0),
  -- Une passe en cours. Une DATE et non un verrou : elle tient à travers
  -- plusieurs transactions et se périme seule si le processus meurt en route
  -- (même raisonnement que `fe_connexions.synchro_debutee_le`).
  passe_debutee_le  timestamptz,
  CONSTRAINT agenda_miroirs_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS agenda_miroirs_tenant_idx ON agenda_miroirs (tenant_id);

-- Ce que NOUS avons écrit dans le calendrier : une ligne par échéance.
--
-- ── La ligne est posée AVANT l'appel ───────────────────────────────────────
--
-- `transaction` est tiré au sort et enregistré avant de créer l'événement ;
-- `evenement` n'est rempli qu'à la réponse. Si le processus meurt entre les
-- deux, la passe suivante retrouve la ligne sans événement et REFAIT la même
-- création, avec le même numéro : le fournisseur reconnaît la répétition et ne
-- crée pas de doublon. Sans cela, chaque coupure au mauvais moment laisserait
-- une échéance en double dans l'agenda de la personne.
CREATE TABLE IF NOT EXISTS agenda_miroir_elements (
  compte_id   uuid NOT NULL REFERENCES agenda_miroirs(compte_id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- L'identité de l'échéance dans NØDE OS (« relance-12@acme.node-os.fr »).
  uid         varchar(200) NOT NULL,
  evenement   text,
  transaction varchar(40) NOT NULL,
  -- L'empreinte de ce qui a été écrit : tant qu'elle ne change pas, on n'écrit
  -- rien. Vide = contenu inconnu (événement retrouvé), à réécrire.
  empreinte   varchar(64) NOT NULL DEFAULT '',
  maj_le      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (compte_id, uid)
);

CREATE INDEX IF NOT EXISTS agenda_miroir_elements_tenant_idx ON agenda_miroir_elements (tenant_id);

-- ─────────────────────────────────────────────────────────────────────────
-- 5. Le cloisonnement
-- ─────────────────────────────────────────────────────────────────────────
ALTER TABLE comptes_relies              ENABLE ROW LEVEL SECURITY;
ALTER TABLE comptes_relies              FORCE ROW LEVEL SECURITY;
ALTER TABLE comptes_relies_approbations ENABLE ROW LEVEL SECURITY;
ALTER TABLE comptes_relies_approbations FORCE ROW LEVEL SECURITY;
ALTER TABLE agenda_miroirs              ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_miroirs              FORCE ROW LEVEL SECURITY;
ALTER TABLE agenda_miroir_elements      ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_miroir_elements      FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON comptes_relies
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON comptes_relies_approbations
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON agenda_miroirs
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON agenda_miroir_elements
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON comptes_relies              TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON comptes_relies_approbations TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON agenda_miroirs              TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON agenda_miroir_elements      TO nodeos_app;
GRANT SELECT, INSERT, DELETE         ON comptes_relies_etats        TO nodeos_app;

-- ─────────────────────────────────────────────────────────────────────────
-- 6. Ce que voit le rôle d'exploitation — et surtout ce qu'il ne voit pas
-- ─────────────────────────────────────────────────────────────────────────
--
-- ⚠️  « Ne rien accorder » ne ferme rien : la base donne PAR DÉFAUT la lecture
--     de toute table neuve à `nodeos_admin` (`postgres/init/00-create-owner.sh`,
--     constaté sur le serveur le 06/10/2026). Il faut retirer, puis redonner
--     colonne par colonne.
--
-- La passe de fond n'a pas d'entreprise courante : c'est ce rôle qui lui dit
-- quels miroirs relever. Il lui faut donc QUI et CHEZ QUEL fournisseur, et rien
-- d'autre — ni jeton, ni adresse de compte, ni vérificateur d'un consentement
-- en cours. `id` n'est que le lien entre un miroir et son compte.
REVOKE ALL ON comptes_relies              FROM nodeos_admin;
REVOKE ALL ON comptes_relies_etats        FROM nodeos_admin;
REVOKE ALL ON comptes_relies_approbations FROM nodeos_admin;
REVOKE ALL ON agenda_miroirs              FROM nodeos_admin;
REVOKE ALL ON agenda_miroir_elements      FROM nodeos_admin;

GRANT SELECT (id, tenant_id, user_id, fournisseur, rompue_le) ON comptes_relies TO nodeos_admin;
GRANT SELECT (compte_id, tenant_id, user_id, actif, derniere_passe_le, echecs_de_suite) ON agenda_miroirs TO nodeos_admin;
