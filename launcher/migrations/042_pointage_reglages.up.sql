-- 042 — Ce que le Dirigeant règle sur son pointage.
--
-- ⚠️  LA LONGUEUR DU CODE EST UN ARBITRAGE, PAS UN DÉTAIL. Deux chiffres font
--     CENT combinaisons : c'est confortable à taper devant une borne, et c'est
--     aussi cent essais pour tomber juste. Le blocage après dix échecs reste la
--     vraie protection, mais l'écran doit dire ce que le choix implique — et
--     au-delà de cent salariés, deux chiffres ne peuvent même plus être uniques.
--
--     La borne lit ce réglage au démarrage : elle envoie le code dès qu'il
--     atteint la longueur voulue, sans bouton « valider ».
CREATE TABLE pointage_reglages (
  tenant_id         uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  longueur_code     smallint NOT NULL DEFAULT 6 CHECK (longueur_code BETWEEN 2 AND 6),
  -- Le pointage de production est distinct de la présence : on peut vouloir
  -- l'un sans l'autre. Un atelier suit ses affaires ; un bureau non.
  production_active boolean NOT NULL DEFAULT false,
  maj_le            timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE pointage_reglages ENABLE ROW LEVEL SECURITY;
ALTER TABLE pointage_reglages FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pointage_reglages
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON pointage_reglages TO nodeos_app;

-- ── La longueur du code de CHAQUE salarié ───────────────────────────────────
--
-- ⚠️  POURQUOI LA STOCKER, alors que le réglage la donne déjà. Parce qu'un
--     réglage change et que les codes déjà distribués, eux, ne changent pas :
--     passer de six à quatre chiffres ferait taper quatre chiffres à la borne,
--     donc refuserait tous les codes en circulation, un lundi matin, sans que
--     personne comprenne. Cette colonne permet à l'écran de réglages de nommer
--     exactement QUI doit recevoir un nouveau code.
--
-- ⚠️  Elle affaiblit très légèrement le scellement : connaître la longueur
--     réduit l'espace à essayer. C'est assumé — la longueur est de toute façon
--     visible sur la borne (le nombre de points), et ce qui protège réellement
--     est le blocage après dix échecs, pas le secret de la longueur.
--
-- 6 par défaut : c'est ce qui a été distribué avant l'existence du réglage.
ALTER TABLE pointage_codes
  ADD COLUMN longueur smallint NOT NULL DEFAULT 6 CHECK (longueur BETWEEN 2 AND 6);
