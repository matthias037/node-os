-- ═══════════════════════════════════════════════════════════════════════════
-- Réinitialisation de mot de passe
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le jeton n'est PAS stocké ───────────────────────────────────────────────
--
-- Contrairement aux invitations, cette table ne garde que l'EMPREINTE SHA-256
-- du jeton. La différence compte : un jeton de réinitialisation vaut le compte
-- entier, sans rien connaître de l'utilisateur. Une sauvegarde égarée, un
-- accès en lecture à la base, un journal de requêtes trop bavard — et qui les
-- lit prend tous les comptes dont un jeton est en cours.
--
-- Avec l'empreinte, le contenu de la table ne permet plus rien : le jeton
-- n'existe en clair que dans l'e-mail du destinataire.
--
-- ── Pas de RLS, et c'est le même motif que `sso_tickets` ────────────────────
--
-- La demande arrive d'une personne qui, par construction, N'EST PAS connectée.
-- Aucun contexte de tenant n'existe donc au moment de la lecture — c'est
-- justement le tenant qu'on cherche. La table rejoint les index d'amorçage de
-- la migration 003, et doit être déclarée dans l'allowlist de
-- `scripts/phase1-check.mjs`, faute de quoi la vérification échoue.
--
-- Elle ne contient rien d'exploitable seul : ni e-mail, ni empreinte de mot de
-- passe, ni jeton utilisable.

CREATE TABLE password_resets (
  -- SHA-256 du jeton, en hexadécimal. Clé primaire : la recherche se fait par
  -- empreinte, jamais par balayage.
  token_hash  char(64) PRIMARY KEY,

  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- ── Une heure, pas quatorze jours ─────────────────────────────────────────
  --
  -- Une invitation attend qu'un collaborateur trouve le temps de s'inscrire.
  -- Une réinitialisation répond à quelqu'un qui est DEVANT son écran, bloqué.
  -- Au-delà d'une heure le lien ne sert plus à rien d'utile, et il reste une
  -- clé du compte dans une boîte e-mail que son propriétaire ne surveille plus
  -- forcément.
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Purge des expirés, et invalidation en masse des jetons d'un utilisateur
-- lorsqu'il vient d'en consommer un.
CREATE INDEX password_resets_expire_idx ON password_resets (expire_le);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);
-- La clé étrangère vers `tenants` est ON DELETE CASCADE : PostgreSQL n'indexe
-- jamais la colonne référençante, et sans cet index la suppression d'un tenant
-- balaie la table entière. Même correction qu'en migration 022.
CREATE INDEX password_resets_tenant_idx ON password_resets (tenant_id);

-- Pas d'UPDATE : un jeton se crée, se lit et se supprime. Autoriser sa
-- modification ouvrirait la porte à un déplacement d'échéance.
GRANT SELECT, INSERT, DELETE ON password_resets TO nodeos_app;
