-- ═══════════════════════════════════════════════════════════════════════════
-- Relier l'entreprise qui DÉTIENT l'application, sans passer par l'assistant
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le cas que cette migration ouvre ───────────────────────────────────────
--
-- Un client relie son entreprise par le parcours d'autorisation de la
-- plateforme (OAuth, code d'autorisation). Ce parcours identifie l'entreprise
-- par une RECHERCHE de SIREN — et cette recherche ne voit pas une entreprise en
-- diffusion restreinte à l'INSEE. Relevé le 18/09/2026 : l'entreprise de
-- l'exploitant, pourtant inscrite chez la plateforme avec ses lignes d'annuaire
-- en règle, y répondait « ne figure pas dans l'annuaire », sous la bonne adresse
-- comme sous la mauvaise.
--
-- Or l'application OAuth de NØDE OS a été créée SOUS cette entreprise-là. La
-- plateforme donne à une application un accès propre à l'entreprise qui la
-- détient (« client credentials ») : pas de consentement, pas de jeton de
-- rafraîchissement — on redemande un jeton d'accès quand il expire.
--
-- ⚠️  Cet accès ouvre l'entreprise de l'EXPLOITANT. Il n'est donc donné qu'à
--     l'espace que l'exploitant désigne sur le serveur
--     (`SUPERPDP_ESPACE_PROPRIETAIRE`), jamais sur la foi d'une donnée que le
--     client saisit lui-même — un SIREN se recopie.

ALTER TABLE fe_connexions
  ADD COLUMN mode varchar(12) NOT NULL DEFAULT 'autorisation'
  CHECK (mode IN ('autorisation', 'application'));

-- Une connexion « par l'application » n'a pas de jeton de rafraîchissement ;
-- une connexion « par autorisation » continue d'en exiger un.
ALTER TABLE fe_connexions ALTER COLUMN jeton_rafraichissement DROP NOT NULL;
ALTER TABLE fe_connexions
  ADD CONSTRAINT fe_connexions_jeton_selon_mode
  CHECK (mode = 'application' OR jeton_rafraichissement IS NOT NULL);
