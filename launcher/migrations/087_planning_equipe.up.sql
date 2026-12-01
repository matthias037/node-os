-- ══════════════════════════════════════════════════════════════════
-- 087 — Le planning d'équipe : qui travaille où, et quand.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 18/10/2026 : « les emplois du temps sont en lien
-- avec les employés ? … fais ce qui manque, il doit être le plus performant
-- possible ». Le calendrier de Projets ne montrait que l'agenda de la personne
-- connectée : le Dirigeant ne pouvait ni voir sa semaine d'équipe, ni poser
-- « Pierre, chantier Dupont, mardi 8 h – 17 h ».
--
-- ⚠️  Pas chez Frappe. `Shift Assignment` (HRMS) attribue un HORAIRE type, pas un
--     chantier, une affaire ou un ordre de fabrication ; il refuse deux créneaux
--     le même jour et déclenche l'assiduité. `Event` a les défauts relevés à la
--     migration 081. Le planning est donc à nous, comme les rendez-vous.
--
-- ── Ce qui est gardé ─────────────────────────────────────────────────────────
--
-- Un créneau : le salarié (le nom de sa fiche RH chez Frappe, et son nom affiché
-- au moment de la saisie), un jour, une heure de début et de fin, une pause, ce
-- qu'il y fait (genre, titre, lieu, note) et, s'il y en a un, le document qu'il
-- sert (une affaire du CRM, un projet, un ordre de fabrication). `serie` relie
-- les créneaux posés ensemble par une répétition, pour les retirer d'un geste.
--
-- ── Durée ────────────────────────────────────────────────────────────────────
--
-- Treize mois après le jour du créneau (`ops/purger-donnees-perimees.sh`) : de
-- quoi comparer une saison à la précédente. Avec l'entreprise (cascade).
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS planning_creneaux (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- La fiche salarié chez Frappe (`Employee.name`, « HR-EMP-00003 »).
  salarie       text NOT NULL CHECK (char_length(salarie) BETWEEN 1 AND 140),
  salarie_nom   text NOT NULL DEFAULT '' CHECK (char_length(salarie_nom) <= 140),
  jour          date NOT NULL,
  -- Heures MURALES de Paris.
  debut         time NOT NULL,
  fin           time NOT NULL,
  pause_minutes smallint NOT NULL DEFAULT 0 CHECK (pause_minutes BETWEEN 0 AND 240),
  genre         text NOT NULL DEFAULT 'chantier'
                CHECK (genre IN ('chantier', 'atelier', 'bureau', 'deplacement', 'formation', 'astreinte', 'autre')),
  titre         text NOT NULL DEFAULT '' CHECK (char_length(titre) <= 200),
  lieu          text NOT NULL DEFAULT '' CHECK (char_length(lieu) <= 200),
  note          text NOT NULL DEFAULT '' CHECK (char_length(note) <= 600),
  lien_type     text CHECK (lien_type IS NULL OR lien_type IN ('affaire', 'projet', 'ordre')),
  lien_ref      text CHECK (lien_ref IS NULL OR char_length(lien_ref) BETWEEN 1 AND 140),
  lien_libelle  text NOT NULL DEFAULT '' CHECK (char_length(lien_libelle) <= 200),
  serie         uuid,
  cree_par      uuid,
  cree_le       timestamptz NOT NULL DEFAULT now(),
  modifie_le    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT planning_creneaux_heures CHECK (fin > debut),
  -- Un lien est entier ou absent : un type sans référence ne mène nulle part.
  CONSTRAINT planning_creneaux_lien CHECK ((lien_type IS NULL) = (lien_ref IS NULL))
);

-- Les lectures : la semaine de l'entreprise, et celle d'un salarié.
CREATE INDEX IF NOT EXISTS planning_creneaux_semaine ON planning_creneaux (tenant_id, jour);
CREATE INDEX IF NOT EXISTS planning_creneaux_salarie ON planning_creneaux (tenant_id, salarie, jour);
CREATE INDEX IF NOT EXISTS planning_creneaux_serie ON planning_creneaux (serie) WHERE serie IS NOT NULL;

ALTER TABLE planning_creneaux ENABLE ROW LEVEL SECURITY;
ALTER TABLE planning_creneaux FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON planning_creneaux
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON planning_creneaux TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il n'a
-- pas à savoir où travaille le salarié de quiconque : de quoi compter.
REVOKE ALL ON planning_creneaux FROM nodeos_admin;
GRANT SELECT (tenant_id, cree_le) ON planning_creneaux TO nodeos_admin;

-- « Mon planning » entre dans les sources par défaut d'un agenda (lien
-- d'abonnement, miroir), comme dans `SOURCES_PAR_DEFAUT`. Les agendas DÉJÀ
-- réglés reçoivent la source quand le Dirigeant pose un premier créneau à la
-- personne (`inscrirePlanning`).
ALTER TABLE agenda_abonnements
  ALTER COLUMN sources SET DEFAULT ARRAY['rendezvous', 'planning', 'relances', 'taches', 'conges']::text[];
ALTER TABLE agenda_miroirs
  ALTER COLUMN sources SET DEFAULT ARRAY['rendezvous', 'planning', 'relances', 'taches', 'conges']::text[];
