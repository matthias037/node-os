-- ═══════════════════════════════════════════════════════════════════════════
-- Un seul traitement à la fois par session
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Ce que cette colonne empêche, et ce qu'il en coûtait ────────────────────
--
-- `POST /api/sessions/[id]/traiter` ne refusait que le statut « brouillon » :
-- rien n'interdisait deux exécutions simultanées sur la même session.
--
-- Et le déclencher deux fois n'exigeait aucune mauvaise volonté. L'écran
-- arrivait sur `/sessions/<id>?traiter=1`, ce paramètre n'était jamais retiré
-- de l'URL, et la garde côté navigateur était une `ref` React — remise à zéro
-- à chaque montage. Un simple rechargement pendant la transcription, que
-- l'écran invite désormais à faire (« vous pouvez fermer cet onglet »),
-- relançait donc tout.
--
-- Coût réel : les deux exécutions voyaient une transcription encore vide, donc
-- DEUX appels à Voxtral facturés au fournisseur ; puis deux débits d'analyse de
-- 2 crédits, ce dernier étant volontairement non idempotent — une relance est
-- un acte voulu, et se facture. Le client payait 4 crédits pour un seul
-- compte-rendu, le second écrasant le premier.
--
-- ── Pourquoi une date, et non un booléen ────────────────────────────────────
--
-- Un booléen resterait à « vrai » pour toujours si le serveur redémarre en
-- plein traitement : la session serait alors définitivement bloquée, sans
-- moyen de la relancer. Une DATE se périme — au-delà du budget de la route
-- (300 s), le verrou est considéré comme abandonné et repris.
--
-- ── Pourquoi ce n'est pas une garde de sécurité ─────────────────────────────
--
-- Elle protège l'argent du client et le nôtre, pas ses données. Le
-- cloisonnement reste `withTenant` et la RLS, comme partout ailleurs.

ALTER TABLE ia_sessions
  ADD COLUMN IF NOT EXISTS traitement_debute_le timestamptz;

COMMENT ON COLUMN ia_sessions.traitement_debute_le IS
  'Début du traitement en cours. NULL si aucun. Périmé au-delà de 10 minutes.';
