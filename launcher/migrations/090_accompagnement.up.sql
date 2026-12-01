-- ═════════════════════════════════════════════════════════════════════════════
-- 090 — L'accompagnement : où en est chaque Dirigeant dans la mise en route.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 19/10/2026 : quand une entreprise se crée, un
-- accompagnement — une fenêtre en bas à droite, une étape à la fois — explique
-- comment paramétrer chaque logiciel et le remplir. On peut le mettre en pause
-- et y revenir à tout moment : sur un autre appareil, une semaine plus tard,
-- il reprend où on l'a laissé. Un stockage du navigateur ne sait pas cela.
--
-- ── Ce que la table porte, et rien d'autre ───────────────────────────────────
--
-- Une ligne par personne : l'état de la fenêtre (ouverte, en pause, terminée),
-- l'étape à l'écran, les étapes que la personne a déclarées faites ou passées
-- À LA MAIN, et celles qu'on a CONSTATÉES faites dans ses données. Des noms
-- d'étapes tels que le code les nomme (`config/accompagnement.ts`), rien de ce
-- qu'elle a saisi dans ses logiciels.
--
-- ── Pourquoi retenir ce qui a été constaté ───────────────────────────────────
--
-- Constater, c'est compter : les clients, les articles, les devis… une
-- vingtaine de lectures dans le logiciel de gestion, au chargement de chaque
-- page, en même temps que les lectures de la page elle-même. Un premier client
-- créé reste un premier client créé : une fois vu, l'étape est retenue ici et
-- ne se recompte plus. Au fil du parcours, il ne reste à compter que ce qui
-- n'est pas encore fait.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS accompagnement (
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL,
  -- « ouvert » : la fenêtre est dépliée. « pause » : repliée en pastille, elle
  -- attend qu'on la reprenne. « termine » : fermée — finie, ou « je n'en ai plus
  -- besoin » ; elle se rouvre depuis le menu.
  etat          varchar(8) NOT NULL DEFAULT 'ouvert' CHECK (etat IN ('ouvert', 'pause', 'termine')),
  -- L'étape à l'écran : on y revient en reprenant.
  etape         varchar(40) CHECK (etape IS NULL OR etape ~ '^[a-z][a-z0-9-]{1,39}$'),
  -- Les étapes déclarées faites à la main (« C'est fait »), et celles passées.
  faites        text[] NOT NULL DEFAULT '{}',
  passees       text[] NOT NULL DEFAULT '{}',
  -- Constatées faites dans les données (le premier client, le SIREN…).
  constatees    text[] NOT NULL DEFAULT '{}',
  commence_le   timestamptz NOT NULL DEFAULT now(),
  maj_le        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id),
  -- Le parcours compte une cinquantaine d'étapes au plus.
  CONSTRAINT accompagnement_tailles
    CHECK (cardinality(faites) <= 100 AND cardinality(passees) <= 100 AND cardinality(constatees) <= 100),
  -- La ligne ne peut pas être rattachée à la personne d'une AUTRE entreprise,
  -- même si la politique était contournée.
  CONSTRAINT accompagnement_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE accompagnement ENABLE ROW LEVEL SECURITY;
ALTER TABLE accompagnement FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON accompagnement
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Pas de DELETE : « recommencer » remet la ligne à zéro, elle ne l'efface pas.
-- La ligne part avec la personne.
GRANT SELECT, INSERT, UPDATE ON accompagnement TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. De
-- quoi savoir qui s'en sert et où il en est — pas quelles étapes il a passées.
REVOKE ALL ON accompagnement FROM nodeos_admin;
GRANT SELECT (tenant_id, etat, commence_le, maj_le) ON accompagnement TO nodeos_admin;
