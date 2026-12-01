# NØDE OS — consignes pour toute session

## Chaque livraison en production ajoute son entrée aux Nouveautés

Demande de l'éditeur (16/10/2026) : « il faut que pour toutes les prochaines
mises à jour ce soit mis là ». La page publique `/nouveautes` est le fil de ce
qui change dans le logiciel ; elle ne vaut que si elle est tenue à jour.

Quand une fonction part en production, la même livraison ajoute son entrée en
tête de `launcher/src/config/nouveautes.ts` — titre, résumé (160 caractères au
plus), une ou deux phrases de description, trois points au plus, ce qu'elle ne
fait pas (`limites`), les commits (`preuves`), et un `extrait` d'écran s'il en
existe un — puis sa ligne et son libellé dans `launcher/src/lib/audience/chemins.ts`.
`npm test` (`tests/nouveautes.test.mts`) refuse une entrée incomplète.

Trois conditions, sans exception (la page porte le SIRET de l'éditeur) :

1. **en production** — pas sur une branche, pas « prêt à livrer » ;
2. **ouverte à tous** les espaces que le forfait concerne : une fonction
   ouverte à un seul espace (réglage `…_ESPACES`) attend le jour où elle
   s'ouvre à tous, et prend la date de CE jour ;
3. **datée du jour de sa mise en ligne**.

Un correctif invisible pour le client ne fait pas d'entrée ; une amélioration
qu'il remarque, oui (type « Amélioration »). Les règles de rédaction sont en
tête de `nouveautes.ts` et dans `docs/brief-vitrine.md`.
