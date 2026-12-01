-- 100 — Les aléas de l'atelier (26/10/2026).
--
-- Une machine s'arrête pendant une fiche de travail : l'opérateur le déclare à
-- la borne avec UNE cause codifiée (attente matière, réglage, panne…), puis dit
-- quand elle repart. C'est la matière du taux de rendement des machines (TRS)
-- et du classement des causes d'arrêt : `lib/erp/aleas.ts`.
--
-- ⚠️  Pourquoi ici et pas dans `Downtime Entry` d'ERPNext : ce type exige une
--     heure de FIN et un salarié à l'enregistrement. Un arrêt EN COURS ne s'y
--     écrit pas — et c'est précisément celui que l'atelier doit voir.
--
-- ⚠️  L'aléa appartient au POSTE (la machine), pas à la personne : un collègue
--     peut le refermer. `ouvert_par` garde qui l'a déclaré.

CREATE TABLE atelier_aleas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- Le poste (Workstation) et la fiche (Job Card), tels qu'ERPNext les nomme.
  poste           varchar(140) NOT NULL,
  fiche           varchar(140) NOT NULL,

  -- ⚠️  La liste est aussi dans `CAUSES_D_ALEA` : un code inconnu fausserait
  --     le classement sans qu'aucun écran le montre. Ajouter une cause, c'est
  --     une migration ET une ligne dans le code.
  cause           text NOT NULL CHECK (cause IN
                    ('attente_matiere', 'reglage', 'panne', 'outil', 'qualite', 'consigne', 'autre')),

  debut           timestamptz NOT NULL DEFAULT now(),
  fin             timestamptz,

  ouvert_par      varchar(140) NOT NULL,
  ouvert_par_nom  varchar(200) NOT NULL,
  ferme_par_nom   varchar(200),
  borne           varchar(120) NOT NULL,

  CONSTRAINT aleas_ordre CHECK (fin IS NULL OR fin >= debut)
);

-- ⚠️  UN SEUL ARRÊT OUVERT PAR MACHINE. Deux arrêts simultanés compteraient le
--     même temps perdu deux fois. L'index tranche, pas une lecture préalable :
--     deux bornes peuvent passer entre les deux.
CREATE UNIQUE INDEX atelier_aleas_un_ouvert
  ON atelier_aleas (tenant_id, poste) WHERE fin IS NULL;

CREATE INDEX atelier_aleas_periode
  ON atelier_aleas (tenant_id, debut DESC);

ALTER TABLE atelier_aleas ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_aleas FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON atelier_aleas
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON atelier_aleas TO nodeos_app;

-- L'exploitant n'a pas à lire les arrêts des machines de ses clients.
REVOKE ALL ON atelier_aleas FROM nodeos_admin;

-- La sauvegarde, elle, doit tout lire.
GRANT SELECT ON atelier_aleas TO nodeos_backup;
