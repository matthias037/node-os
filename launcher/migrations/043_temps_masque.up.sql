-- 043 — Le temps masqué.
--
-- ════════════════════════════════════════════════════════════════════════════
-- CE QUE C'EST, ET POURQUOI ERPNext NE SAIT PAS LE COMPTER
-- ════════════════════════════════════════════════════════════════════════════
--
-- Un opérateur lance une machine sur l'affaire A. Elle tourne quarante minutes
-- toute seule. Pendant ce temps, il travaille sur l'affaire B.
--
--   • L'affaire A a bel et bien consommé quarante minutes de MACHINE ;
--   • l'opérateur, lui, était sur B — pas sur A.
--
-- Compter les deux dans ses heures facturerait quatre-vingts minutes pour
-- quarante minutes d'un homme. C'est exactement ce que fait ERPNext si on le
-- laisse faire : `Timesheet.total_hours` est une SOMME PLATE des lignes.
--
-- ⚠️  ET IL REFUSE DE TOUTE FAÇON LE CHEVAUCHEMENT. `Timesheet.validate_overlap`
--     lève `OverlapError` dès que deux lignes d'un même salarié se recouvrent,
--     sauf à cocher `ignore_employee_time_overlap` dans les réglages Projets —
--     un garde-fou qui vaut pour TOUT le site, saisies manuelles comprises.
--     Le lever pour notre besoin dégraderait des contrôles que le client n'a pas
--     demandé de perdre.
--
-- ── ⚠️  D'OÙ LA SÉPARATION, QUI EST LA DÉCISION CENTRALE ───────────────────
--
-- La FEUILLE DE TEMPS du salarié ne porte QUE le temps où il est mobilisé. Rien
-- de faux ne peut donc remonter vers la paie ni vers la facturation.
--
-- Le TEMPS MASQUÉ vit ici, dans NØDE OS : c'est un compteur d'affaire, pas un
-- compteur de personne. Aucun chevauchement possible côté ERP, et les deux
-- nombres restent lisibles séparément — « affaire A : 3 h opérateur + 5 h
-- machine » dit quelque chose ; « 8 h » ne dit rien.
--
-- ⚠️  `ouvert_par` GARDE QUI A LAISSÉ TOURNER. Sans ce nom, une machine oubliée
--     en marche tout un week-end serait un mystère : il faut pouvoir demander à
--     quelqu'un ce qui s'est passé, pas seulement constater le trou.

CREATE TABLE pointage_temps_masque (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- L'affaire, telle qu'elle vit dans l'ERP. On garde le TYPE parce que
  -- `Timesheet Detail` distingue `project` et `task`, et qu'un nom seul ne dit
  -- pas dans laquelle des deux tables aller le chercher.
  affaire_type    text NOT NULL CHECK (affaire_type IN ('projet', 'tache')),
  affaire         varchar(140) NOT NULL,
  -- ⚠️  Le LIBELLÉ est recopié. Un projet renommé, ou supprimé, ne doit pas
  --     rendre illisible un historique de production déjà écrit.
  affaire_libelle varchar(300) NOT NULL,

  debut           timestamptz NOT NULL DEFAULT now(),
  fin             timestamptz,

  ouvert_par      varchar(140) NOT NULL,
  ouvert_par_nom  varchar(200) NOT NULL,
  ferme_par       varchar(140),
  ferme_par_nom   varchar(200),
  borne           varchar(120) NOT NULL,

  -- Une fin antérieure au début n'a aucun sens et fausserait toute somme.
  CONSTRAINT temps_masque_ordre CHECK (fin IS NULL OR fin >= debut)
);

-- ⚠️  UNE SEULE PÉRIODE OUVERTE PAR AFFAIRE. Deux compteurs simultanés sur la
--     même affaire compteraient son temps machine en double — la faute même que
--     cette table existe pour éviter. L'index partiel le rend impossible, plutôt
--     que de compter sur du code qui vérifie avant d'insérer.
CREATE UNIQUE INDEX pointage_temps_masque_unicite
  ON pointage_temps_masque (tenant_id, affaire) WHERE fin IS NULL;

CREATE INDEX pointage_temps_masque_affaire
  ON pointage_temps_masque (tenant_id, affaire, debut DESC);

ALTER TABLE pointage_temps_masque ENABLE ROW LEVEL SECURITY;
ALTER TABLE pointage_temps_masque FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pointage_temps_masque
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON pointage_temps_masque TO nodeos_app;

-- ⚠️  Rien pour `nodeos_worker` ni pour `nodeos_admin`, comme en 041 : aucun
--     traitement de fond n'y touche, et l'exploitant n'a pas à lire les affaires
--     en cours de ses clients. L'absence de ligne EST la décision.
