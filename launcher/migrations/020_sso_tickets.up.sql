-- ═══════════════════════════════════════════════════════════════════════════
-- Tickets de passage SSO — de l'adresse principale au sous-domaine du client
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le problème que cette table résout ──────────────────────────────────────
--
-- Google ne revient que sur UNE adresse (`app.node-os.fr`), parce qu'il refuse
-- les jokers et qu'en déclarer une par client serait ingérable. Mais la session
-- Frappe, elle, appartient au SOUS-DOMAINE du client : un cookie posé sur
-- l'adresse principale ne serait jamais renvoyé à `client.node-os.fr`.
--
-- Il faut donc transporter l'identifiant de session d'un hôte à l'autre.
--
-- ── Pourquoi pas simplement `?sid=…` dans l'URL ─────────────────────────────
--
-- Parce qu'un identifiant de session dans une URL finit dans l'historique du
-- navigateur, dans l'en-tête `Referer` envoyé aux tiers, et dans les journaux
-- du proxy. Il vaut mot de passe : il n'a rien à faire là.
--
-- On transporte donc un TICKET à usage unique et de courte durée, échangé
-- côté serveur contre le `sid` réel.
--
-- ── Pas de RLS, et c'est délibéré ───────────────────────────────────────────
--
-- Cette table se lit AVANT qu'un tenant ne soit établi — c'est justement son
-- rôle. Comme les tables `*_lookup` (migration 003), elle est donc hors RLS.
-- Elle ne contient rien d'exploitable seul : un ticket consommé est supprimé,
-- et un ticket volé expire en soixante secondes.

CREATE TABLE sso_tickets (
  -- Le ticket lui-même : 32 octets aléatoires en base64url. C'est la seule
  -- chose qui circule dans l'URL.
  ticket      text PRIMARY KEY,

  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  frappe_site varchar(200) NOT NULL,

  -- Identifiant de session Frappe, à poser en cookie sur le sous-domaine.
  sid         text NOT NULL,

  -- E-mail authentifié, conservé pour la journalisation d'un échec.
  email       varchar(320) NOT NULL,

  -- Soixante secondes : le temps d'une redirection, pas davantage. Un ticket
  -- qui traîne est un ticket qu'on peut voler.
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '60 seconds',
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Purge : l'index rend le balayage des expirés immédiat.
CREATE INDEX sso_tickets_expire_idx ON sso_tickets (expire_le);

GRANT SELECT, INSERT, DELETE ON sso_tickets TO nodeos_app;
