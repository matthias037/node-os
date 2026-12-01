-- ══════════════════════════════════════════════════════════════════════════
-- 102 — Visiteurs différents et visiteurs qui reviennent, sur le site public.
-- ══════════════════════════════════════════════════════════════════════════
--
-- Demande de l'éditeur (29/10/2026) : distinguer le nombre de visites du nombre
-- de visiteurs, et voir qui revient plusieurs fois.
--
-- Une ligne par (jour, rang, écart) et un total :
--
--   rang    — le combientième jour de visite de ce navigateur (1 = première
--             fois ; 10 regroupe « 10e et plus »), lu dans le témoin
--             `nodeos_passages`, qui ne porte que ce nombre et deux dates ;
--   ecart   — jours écoulés depuis son passage précédent (0 la première fois,
--             plafonné à 400). C'est lui qui permet de compter les visiteurs
--             DIFFÉRENTS d'une période sans aucun identifiant
--             (`lib/audience/passages.ts`).
--
-- ⚠️  Comme `audience_publique` (migration 028) : des compteurs, JAMAIS un
--     identifiant de visiteur. Ne pas ajouter de colonne qui distinguerait les
--     visiteurs : la mesure sortirait de l'exemption de consentement.

CREATE TABLE audience_visiteurs (
  jour     date     NOT NULL,
  rang     smallint NOT NULL CHECK (rang BETWEEN 1 AND 10),
  ecart    smallint NOT NULL CHECK (ecart BETWEEN 0 AND 400),
  visites  integer  NOT NULL DEFAULT 0 CHECK (visites >= 0),
  PRIMARY KEY (jour, rang, ecart)
);

COMMENT ON TABLE audience_visiteurs IS
  'Visites du site public par rang de passage et écart depuis le précédent. '
  'Aucun identifiant de visiteur : uniquement des compteurs.';

CREATE INDEX audience_visiteurs_jour_idx ON audience_visiteurs (jour);

GRANT SELECT, INSERT, UPDATE ON audience_visiteurs TO nodeos_app;
GRANT SELECT ON audience_visiteurs TO nodeos_admin;
GRANT SELECT ON audience_visiteurs TO nodeos_backup;
