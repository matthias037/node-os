-- ═════════════════════════════════════════════════════════════════════════════
-- 092 — Les Documents d'entreprise : ce qu'une entreprise dépose pour que ses
-- assistants le lisent (`docs/documents-entreprise.md`).
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Décision de Matthias du 20/10/2026 : la page « Documents d'entreprise »
-- n'était qu'une annonce. Le Dirigeant y dépose ses conditions générales, ses
-- grilles tarifaires, ses procédures ; les assistants y cherchent les passages
-- utiles et citent le document d'où vient leur réponse.
--
-- ── Ce que les tables portent ────────────────────────────────────────────────
--
--   • `documents_entreprise` : un document — son nom, ce qui en a été lu, où
--     son ORIGINAL est rangé sur le volume `documents_entreprise` (le fichier
--     lui-même n'est jamais en base).
--   • `documents_passages` : son texte, découpé en passages d'environ 1 500
--     caractères, chacun avec sa page et son index de recherche.
--   • `documents_ocr_mois` : les pages lues par le service de lecture, par
--     mois. À part, et non une somme sur les documents : retirer un document
--     ne doit pas rendre les pages qu'il a coûté.
--
-- ── La recherche, sans extension ─────────────────────────────────────────────
--
-- `recherche` est calculé par l'application (`to_tsvector('french', …)` sur un
-- texte dont elle a retiré les accents) et non par une colonne générée :
-- `unaccent()` n'est pas IMMUTABLE, et l'installer demanderait un droit que le
-- rôle des migrations n'a pas. La question est désaccentuée de la même façon.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS documents_entreprise (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nom           varchar(200) NOT NULL CHECK (length(trim(nom)) > 0),
  nature        varchar(8) NOT NULL CHECK (nature IN ('pdf', 'word', 'tableur', 'csv', 'texte', 'image')),
  type          varchar(120) NOT NULL,
  octets        integer NOT NULL CHECK (octets > 0),
  -- sha-256 de l'original : un même fichier ne se dépose pas deux fois.
  empreinte     char(64) NOT NULL CHECK (empreinte ~ '^[0-9a-f]{64}$'),
  -- Relatif à la racine du volume : `<tenant_id>/<id>`, jamais le nom du fichier.
  chemin        varchar(80) NOT NULL CHECK (chemin ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  etat          varchar(10) NOT NULL DEFAULT 'en_lecture' CHECK (etat IN ('en_lecture', 'lu', 'illisible')),
  -- Pourquoi il est illisible, ou ce qui n'a pas été lu — écrit pour la personne.
  motif         varchar(300),
  pages         integer CHECK (pages IS NULL OR pages >= 0),
  pages_lues    integer NOT NULL DEFAULT 0 CHECK (pages_lues >= 0),
  caracteres    integer NOT NULL DEFAULT 0 CHECK (caracteres >= 0),
  depose_par    uuid,
  depose_le     timestamptz NOT NULL DEFAULT now(),
  maj_le        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, empreinte),
  UNIQUE (id, tenant_id),
  -- La personne qui a déposé peut partir : le document reste à l'entreprise.
  CONSTRAINT documents_entreprise_auteur_fk
    FOREIGN KEY (depose_par, tenant_id) REFERENCES users(id, tenant_id) ON DELETE SET NULL (depose_par)
);

CREATE INDEX IF NOT EXISTS documents_entreprise_tenant_idx ON documents_entreprise (tenant_id, depose_le DESC);

CREATE TABLE IF NOT EXISTS documents_passages (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  document_id   uuid NOT NULL,
  rang          integer NOT NULL CHECK (rang >= 0),
  -- La page d'un PDF, à partir de 1 ; NULL pour les autres formats.
  page          integer CHECK (page IS NULL OR page >= 1),
  texte         text NOT NULL CHECK (length(texte) BETWEEN 1 AND 4000),
  recherche     tsvector NOT NULL,
  UNIQUE (document_id, rang),
  -- Un passage ne peut appartenir au document d'une AUTRE entreprise.
  CONSTRAINT documents_passages_document_fk
    FOREIGN KEY (document_id, tenant_id) REFERENCES documents_entreprise(id, tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS documents_passages_recherche_idx ON documents_passages USING gin (recherche);

CREATE TABLE IF NOT EXISTS documents_ocr_mois (
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Le premier jour du mois.
  mois          date NOT NULL CHECK (extract(day FROM mois) = 1),
  pages         integer NOT NULL DEFAULT 0 CHECK (pages >= 0),
  PRIMARY KEY (tenant_id, mois)
);

ALTER TABLE documents_entreprise ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents_entreprise FORCE ROW LEVEL SECURITY;
ALTER TABLE documents_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents_passages FORCE ROW LEVEL SECURITY;
ALTER TABLE documents_ocr_mois ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents_ocr_mois FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON documents_entreprise
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON documents_passages
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON documents_ocr_mois
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON documents_entreprise TO nodeos_app;
GRANT SELECT, INSERT, DELETE ON documents_passages TO nodeos_app;
-- Pas de DELETE : un mois compté reste compté.
GRANT SELECT, INSERT, UPDATE ON documents_ocr_mois TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. De
-- quoi savoir qui s'en sert et combien cela coûte — jamais le nom d'un
-- document ni son texte, qui peuvent être confidentiels.
REVOKE ALL ON documents_entreprise FROM nodeos_admin;
GRANT SELECT (tenant_id, nature, octets, etat, pages, pages_lues, caracteres, depose_le) ON documents_entreprise TO nodeos_admin;
REVOKE ALL ON documents_passages FROM nodeos_admin;
REVOKE ALL ON documents_ocr_mois FROM nodeos_admin;
GRANT SELECT ON documents_ocr_mois TO nodeos_admin;
