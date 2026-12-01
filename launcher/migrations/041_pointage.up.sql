-- 041 — Le pointage en mode borne.
--
-- ════════════════════════════════════════════════════════════════════════════
-- CE QU'UNE BORNE N'EST PAS
-- ════════════════════════════════════════════════════════════════════════════
--
-- ⚠️  UNE BORNE N'EST PAS UNE SESSION, C'EST UN APPAREIL. La tentation était
--     d'ouvrir `/rh/pointage` avec la session du Dirigeant sur le PC de
--     l'entrée. N'importe qui aurait alors pu, depuis ce poste sans
--     surveillance, ouvrir la fiche de paie de ses collègues ou la comptabilité.
--
--     Une borne porte donc son PROPRE jeton, qui n'ouvre qu'une chose :
--     enregistrer un pointage. Il ne donne accès à aucun écran, aucune donnée,
--     aucune autre route.
--
-- ── ⚠️  POURQUOI LES CODES SONT SCELLÉS PAR HMAC, ET NON HACHÉS ────────────
--
-- Un code de pointage fait six chiffres : un million de possibilités. Un hachage
-- ordinaire — même SHA-256 — se renverse en quelques secondes sur un ordinateur
-- portable. Une sauvegarde égarée livrerait donc tous les codes.
--
-- Un hachage LENT (scrypt) le règlerait, mais la borne ne sait pas QUI pointe :
-- elle n'a que le code. Il faudrait essayer la ligne de chaque salarié, soit
-- autant de calculs lents par tentative — inutilisable.
--
-- Le sceau HMAC résout les deux : il est déterministe (donc indexable, une seule
-- lecture par tentative) et sa clé vit dans `LAUNCHER_ENCRYPTION_KEY`, HORS de
-- la base. Un dump PostgreSQL seul ne suffit pas à retrouver un code.
--
-- ── Le blocage vit en base, et c'est délibéré ─────────────────────────────
--
-- Un million de codes se parcourt en une nuit si rien ne compte les échecs.
-- Le compteur est donc PERSISTANT : un redémarrage ne remet pas le compteur à
-- zéro, et il vaut pour tous les processus. Le tenir en mémoire aurait offert
-- une remise à zéro à qui sait provoquer un redéploiement.

CREATE TABLE pointage_bornes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nom                 varchar(120) NOT NULL,

  -- ⚠️  Le jeton n'est JAMAIS stocké en clair : seul son sceau l'est. Il est
  --     montré une fois, à la création, et ne peut plus être relu — même par
  --     nous. Une borne perdue se remplace, elle ne se récupère pas.
  jeton_sceau         varchar(64) NOT NULL UNIQUE,

  -- ⚠️  RESTRICT, comme pour une automatisation : les pointages sont écrits
  --     AVEC LES DROITS de cette personne, et la trace de qui a installé la
  --     borne doit survivre à son départ. Retirer un collaborateur qui a posé
  --     une borne doit demander une décision, pas se faire en silence.
  installee_par       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,

  active              boolean NOT NULL DEFAULT true,
  -- Compteur d'échecs consécutifs et blocage. Voir l'en-tête.
  echecs              integer NOT NULL DEFAULT 0,
  bloquee_jusqua      timestamptz,
  derniere_activite   timestamptz,
  cree_le             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX pointage_bornes_tenant ON pointage_bornes (tenant_id) WHERE active;

CREATE TABLE pointage_codes (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Le nom Frappe du salarié (« HR-EMP-00001 »). On ne le lie PAS à `users` :
  -- tous les salariés n'ont pas de compte NØDE OS, et pointer ne demande pas
  -- d'en avoir un.
  employe     varchar(140) NOT NULL,
  employe_nom varchar(200) NOT NULL,
  code_sceau  varchar(64) NOT NULL,
  cree_le     timestamptz NOT NULL DEFAULT now(),
  maj_le      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, employe)
);

-- ⚠️  Deux salariés ne peuvent pas partager un code : la borne ne saurait pas
--     lequel vient de pointer, et l'assiduité de l'un compterait pour l'autre.
CREATE UNIQUE INDEX pointage_codes_unicite ON pointage_codes (tenant_id, code_sceau);

ALTER TABLE pointage_bornes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pointage_bornes FORCE  ROW LEVEL SECURITY;
ALTER TABLE pointage_codes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE pointage_codes  FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON pointage_bornes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON pointage_codes
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON pointage_bornes TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON pointage_codes  TO nodeos_app;

-- ⚠️  RIEN pour `nodeos_worker` : aucun traitement de fond ne touche au
--     pointage. Le droit s'ajoutera avec le code qui en aura besoin.
--
-- ⚠️  ET AUCUN `GRANT … TO nodeos_admin`, contrairement à la plupart des tables.
--     Ce rôle porte BYPASSRLS en lecture et sert l'écran d'exploitation : il
--     verrait donc les codes de TOUS les clients. Ce sont des secrets de
--     salariés, et l'exploitant n'a aucune raison d'y accéder — même scellés.
--     L'absence de ligne EST la décision ; ne pas en ajouter une « pour le
--     tableau de bord ».
