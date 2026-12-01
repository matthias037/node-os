-- ═══════════════════════════════════════════════════════════════════════════
-- Vérification d'adresse à l'inscription
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Ce que la vérification empêche réellement ───────────────────────────────
--
-- Sans elle, `POST /api/auth/register` crée un espace complet pour n'importe
-- quelle adresse saisie : un site Frappe, sa base MariaDB, une société ERPNext,
-- des applications installées. C'est plusieurs minutes de travail serveur et
-- plusieurs centaines de mégaoctets, déclenchés par un formulaire anonyme.
--
-- Deux conséquences, et la seconde est la pire :
--
--   • un script peut saturer la machine en provisionnant des espaces vides ;
--   • surtout, on peut créer un espace AU NOM d'une adresse qui ne vous
--     appartient pas — et le propriétaire légitime de cette adresse ne pourra
--     plus jamais s'inscrire, `email_already_used` lui étant opposé.
--
-- ── Pas de tenant, donc pas de RLS ──────────────────────────────────────────
--
-- Cette table précède l'existence du tenant : elle n'a pas de `tenant_id`, et
-- ne relève donc pas de l'allowlist de `phase1-check.mjs`, qui ne surveille que
-- les tables qui en portent un.
--
-- ── Le code n'est pas stocké ────────────────────────────────────────────────
--
-- Seule son empreinte SHA-256 l'est. Un code à six chiffres est court : le
-- garder en clair rendrait toute lecture de la base immédiatement exploitable
-- sur les inscriptions en cours.

CREATE TABLE email_verifications (
  email       varchar(320) PRIMARY KEY,

  -- SHA-256 hexadécimal du code à six chiffres.
  code_hash   char(64) NOT NULL,

  -- ── Compteur d'essais ─────────────────────────────────────────────────────
  --
  -- Six chiffres = un million de combinaisons. C'est confortable pour un
  -- humain et dérisoire pour un script : sans plafond d'essais, le code se
  -- devine. La limitation de débit par IP ne suffit pas — elle se contourne en
  -- changeant d'adresse source, pas ce compteur, qui est attaché à l'ADRESSE
  -- visée.
  essais      smallint NOT NULL DEFAULT 0,

  -- Quinze minutes : le temps d'aller chercher un e-mail, pas davantage.
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '15 minutes',

  -- Horodatage de la vérification réussie. Tant qu'il est NULL, l'adresse
  -- n'est pas prouvée. `/api/auth/register` exige une ligne vérifiée récente,
  -- puis la supprime.
  verifie_le  timestamptz,

  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Purge des expirées.
CREATE INDEX email_verifications_expire_idx ON email_verifications (expire_le);

-- UPDATE est nécessaire ici, contrairement aux jetons de réinitialisation :
-- le compteur d'essais s'incrémente, et la vérification s'horodate.
GRANT SELECT, INSERT, UPDATE, DELETE ON email_verifications TO nodeos_app;
