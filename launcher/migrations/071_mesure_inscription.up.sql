-- ═════════════════════════════════════════════════════════════════════════════
-- 071 — Mesurer l'inscription JUSTE : ce qui a été tenté, ce qui a été refusé,
--       et d'où viennent les visiteurs.
--
-- ── Ce que l'écran d'exploitation affichait, et qui trompait ─────────────────
--
-- « 0. Adresse e-mail : 39, −74 % ». Lu le 11/10/2026 comme « 29 personnes sur
-- 39 abandonnent à la saisie de leur adresse ». Or l'étape 0 est notée à
-- l'OUVERTURE de la page : ce chiffre mélangeait les curieux, nos propres
-- visites et des robots avec ceux qui avaient réellement essayé. Les refus
-- (« adresse déjà prise », « envoi impossible ») n'étaient comptés nulle part,
-- et un retour de Google, qui saute l'écran du code, y était compté quand même.
--
-- ── Ce que cette migration ajoute, et ce qu'elle n'ajoute pas ────────────────
--
-- Trois faits par visite (une ligne anonyme de `parcours_inscription`) : a-t-on
-- envoyé une adresse, a-t-on cliqué le bouton d'un fournisseur, et d'où
-- venait-on. Deux compteurs par JOUR, sans aucune ligne par visiteur : les
-- refus par motif, et les visites par provenance.
--
-- Toujours aucune identité : ni adresse e-mail, ni adresse réseau, ni
-- identifiant qui survive à l'onglet. La provenance est le SITE d'où l'on
-- arrive (« linkedin », « google », le nom d'un annuaire) ou l'étiquette d'un
-- lien que nous avons nous-mêmes diffusé — jamais la page, jamais la recherche
-- tapée.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE parcours_inscription
  -- La personne a cliqué « Continuer » avec une adresse, que le serveur l'ait
  -- acceptée ou non. C'est ce qui sépare « a regardé » de « a essayé ».
  ADD COLUMN adresse_envoyee   boolean NOT NULL DEFAULT false,
  -- Elle a cliqué « Continuer avec Google » ou « … Microsoft » — qu'elle en
  -- soit revenue ou non (`via` ne se pose qu'au retour).
  ADD COLUMN fournisseur_tente varchar(16)
    CONSTRAINT parcours_inscription_fournisseur_check CHECK (fournisseur_tente IN ('google', 'microsoft')),
  -- D'où venait la visite. La PREMIÈRE provenance connue reste : c'est elle
  -- qui a amené la personne.
  ADD COLUMN source            varchar(40)
    CONSTRAINT parcours_inscription_source_check CHECK (source ~ '^[a-z0-9][a-z0-9.:-]{0,39}$');

-- ── Ce que l'historique permet d'affirmer, et rien de plus ───────────────────
--
-- Qui a vu l'écran du code avait envoyé une adresse : il ne s'affiche qu'après.
-- Qui porte `via` revenait d'un fournisseur, donc avait cliqué son bouton.
-- Pour les autres, on ne sait pas : ils restent « n'a pas essayé », et l'écran
-- dit depuis quand la mesure distingue vraiment les deux.
UPDATE parcours_inscription SET adresse_envoyee = true WHERE etape_max >= 1 AND via IS NULL;
UPDATE parcours_inscription SET fournisseur_tente = via WHERE via IN ('google', 'microsoft');

-- ── Les refus rencontrés pendant l'inscription, par jour ─────────────────────
--
-- Un compteur, pas un journal : (jour, écran, motif) → combien. Savoir que
-- « adresse déjà utilisée » est tombé sept fois cette semaine désigne quoi
-- corriger ; savoir À QUI ne servirait qu'à tenir un fichier de gens qui ne se
-- sont pas inscrits.
CREATE TABLE IF NOT EXISTS inscription_refus (
  jour   date        NOT NULL DEFAULT current_date,
  etape  varchar(16) NOT NULL CHECK (etape IN ('adresse', 'code', 'espace', 'fournisseur')),
  motif  varchar(40) NOT NULL CHECK (motif ~ '^[a-z][a-z0-9_]{1,39}$'),
  n      integer     NOT NULL DEFAULT 0 CHECK (n >= 0),
  PRIMARY KEY (jour, etape, motif)
);

-- ── D'où viennent les visites du site public, par jour ───────────────────────
--
-- `audience_publique` compte les pages ; elle ne dit rien de l'origine. Ici :
-- (jour, provenance) → combien de visites sont ARRIVÉES de là. Une visite n'est
-- comptée qu'à sa première page, comme `visites_entrantes`.
CREATE TABLE IF NOT EXISTS audience_sources (
  jour    date        NOT NULL DEFAULT current_date,
  source  varchar(40) NOT NULL CHECK (source ~ '^[a-z0-9][a-z0-9.:-]{0,39}$'),
  visites integer     NOT NULL DEFAULT 0 CHECK (visites >= 0),
  PRIMARY KEY (jour, source)
);

-- Ni entreprise, ni personne : rien à cloisonner (comme `audience_publique` et
-- `parcours_inscription`). L'application compte ; elle ne supprime pas — c'est
-- la purge planifiée qui retire ce qui a passé son délai.
GRANT SELECT, INSERT, UPDATE ON inscription_refus TO nodeos_app;
GRANT SELECT, INSERT, UPDATE ON audience_sources TO nodeos_app;
