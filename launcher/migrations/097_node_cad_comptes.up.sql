-- ═════════════════════════════════════════════════════════════════════════════
-- 097 — Les comptes NØDE CAD (24/10/2026).
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- NØDE CAD, le logiciel de CAO gratuit, se télécharge depuis node-os.fr/cad avec
-- un compte. Demande de Matthias : un compte LÉGER — une adresse prouvée par un
-- code à six chiffres, sans mot de passe et surtout sans espace. L'inscription
-- de NØDE OS crée un site Frappe et une base par compte : la réutiliser pour un
-- téléchargement gratuit chargerait le serveur pour rien.
--
-- ── Ce que la table porte ────────────────────────────────────────────────────
--
-- Une ligne par adresse. Comme `newsletter_abonnes`, elle n'appartient à aucune
-- entreprise : pas de `tenant_id`, pas de RLS, et seuls deux gestes publics y
-- écrivent (`lib/node-cad/compte`) : ouvrir le compte, compter un
-- téléchargement. Le consentement à la liste de diffusion n'est PAS ici : il
-- reste dans `newsletter_abonnes`, coché ou non par la personne.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS node_cad_comptes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             varchar(255) NOT NULL,
  cree_le           timestamptz NOT NULL DEFAULT now(),
  -- La dernière fois que l'adresse a été prouvée (un nouveau code recopié).
  verifie_le        timestamptz NOT NULL DEFAULT now(),
  telechargements   integer NOT NULL DEFAULT 0 CHECK (telechargements >= 0),
  dernier_le        timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS node_cad_comptes_email ON node_cad_comptes (LOWER(email));

GRANT SELECT, INSERT, UPDATE ON node_cad_comptes TO nodeos_app;
