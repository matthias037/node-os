-- 044 — Ce que l'opérateur déclare en quittant sa production.
--
-- ════════════════════════════════════════════════════════════════════════════
-- POURQUOI LES QUANTITÉS NE PEUVENT PAS ALLER DANS LA FEUILLE DE TEMPS
-- ════════════════════════════════════════════════════════════════════════════
--
-- `Timesheet Detail` porte des heures, une activité, un projet, une tâche — et
-- RIEN pour un nombre de pièces (vérifié champ par champ sur le doctype
-- installé). Les y mettre demanderait un champ personnalisé sur le site du
-- client, donc une modification de son schéma ERP pour une donnée qui nous est
-- propre.
--
-- ⚠️  ET ON NE DUPLIQUE PAS L'ÉTAT DE LA SESSION. Cette table est écrite UNE
--     FOIS, à la fin, et n'est JAMAIS relue pour savoir si quelqu'un est en
--     production : cette vérité-là reste dans Frappe, dans la ligne sans heure
--     de fin. Deux sources pour le même fait divergeraient au premier
--     correctif passé depuis l'ERP.
--
-- ── ⚠️  LES QUANTITÉS SONT CELLES DE LA SESSION, PAS DE L'AFFAIRE ──────────
--
-- Un opérateur charge une machine, la laisse tourner, revient la décharger : il
-- déclare ce qu'il a fait PENDANT SON PASSAGE. Une même production reçoit donc
-- plusieurs déclarations, qui s'additionnent. Vouloir un total unique par
-- affaire obligerait à demander « combien en tout ? » à quelqu'un qui ne sait
-- que ce qu'il vient de faire.
--
-- `pieces_rebutees` est SÉPARÉ, jamais soustrait : le rebut est une information
-- de qualité. Le noyer dans un solde effacerait la seule trace qu'un lot s'est
-- mal passé.

CREATE TABLE pointage_declarations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- Le numéro TEL QU'IL A ÉTÉ TAPÉ, en plus de l'affaire résolue. Le jour où
  -- une résolution se révèle fausse, c'est la seule façon de savoir ce que
  -- l'opérateur avait réellement sous les yeux.
  numero          varchar(40) NOT NULL,
  affaire_type    text NOT NULL CHECK (affaire_type IN ('projet', 'tache')),
  affaire         varchar(140) NOT NULL,
  affaire_libelle varchar(300) NOT NULL,

  employe         varchar(140) NOT NULL,
  employe_nom     varchar(200) NOT NULL,

  debut           timestamptz NOT NULL,
  fin             timestamptz NOT NULL,

  -- ⚠️  Bornés en base et pas seulement dans l'écran. Une borne est un client
  --     comme un autre : un appel forgé ne doit pas pouvoir inscrire un million
  --     de pièces dans les statistiques d'un atelier.
  pieces_bonnes   integer NOT NULL DEFAULT 0 CHECK (pieces_bonnes   BETWEEN 0 AND 1000000),
  pieces_rebutees integer NOT NULL DEFAULT 0 CHECK (pieces_rebutees BETWEEN 0 AND 1000000),

  borne           varchar(120) NOT NULL,
  cree_le         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT declaration_ordre CHECK (fin >= debut)
);

CREATE INDEX pointage_declarations_affaire
  ON pointage_declarations (tenant_id, affaire, fin DESC);

ALTER TABLE pointage_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE pointage_declarations FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pointage_declarations
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON pointage_declarations TO nodeos_app;

-- ⚠️  Rien pour `nodeos_worker` ni `nodeos_admin`, comme en 041 et 043 :
--     l'exploitant n'a pas à lire la production de ses clients.
