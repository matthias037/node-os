# Brief de la page publique NØDE OS

> Document de travail. Il sert de consigne à toute personne — ou tout agent —
> qui reprend `launcher/src/app/page.tsx`. Il est écrit pour être **collé tel
> quel** comme instruction.

---

## 0. La règle qui prime sur toutes les autres

**On ne présente que ce qui est livrable, et on cite d'où ça vient.**

La page porte le SIRET de l'éditeur. Une fonction annoncée mais absente n'est pas
une approximation commerciale : c'est une pratique commerciale trompeuse
(art. L121-2 du code de la consommation). Un faux avis client coûte jusqu'à
300 000 € et deux ans (art. L132-2).

Avant d'écrire une phrase sur la page, poser la question : **où, dans le code,
puis-je pointer ce que je viens d'affirmer ?** Si la réponse est « nulle part »,
la phrase ne s'écrit pas.

Cette discipline a déjà rattrapé six affirmations fausses :

| Affirmation | Réalité |
|---|---|
| « Utilisateurs illimités » | `plans.ts` plafonne Enterprise à **500** sièges |
| « Factures au format Factur-X » | `lib/erp/facturx.ts` construit le XML mais **pas** le PDF/A-3 |
| « 200 crédits par mois » (Freemium) | `grantPlanCredits` n'est appelée que par le webhook Stripe : les crédits sont donnés **une fois** |
| « Les tâches se déplacent à la souris » | Le diagramme **affiche**, il ne se manipule pas |
| « Dépendances entre tâches », « charge par personne » | **N'existent nulle part** |
| « Contrats et documents » (RH) | Le registre a Nom, Poste, Service, Entrée, Statut, absences |

---

## 1. Ce qu'est le logiciel, exactement

À écrire sans emphase, comme on l'expliquerait à un dirigeant sceptique.

**NØDE OS est un logiciel de gestion pour PME françaises**, vendu par
abonnement, par siège, à prix dégressifs par tranches depuis le 29/09/2026 :
chaque personne paie le prix de sa tranche (Starter 39 € la 1re, 33 € de la 2e à
la 4e, 28 € au-delà), et la page le montre au curseur « Combien êtes-vous ? ».
Deux périodicités : au mois, sans engagement, ou à l'année, avec deux mois
offerts (−17 %). Chaque entreprise cliente reçoit **son
propre espace, à sa propre adresse**, avec **sa propre base de données**.

> ⚠️  **« Sans engagement » n'est plus vrai de toute l'offre.** La phrase doit
> désormais être portée par le mensuel — « au mois sans engagement », « sans
> engagement au mois » — et jamais énoncée seule à côté d'un prix annuel. Un
> engagement de douze mois présenté comme « sans engagement » est une pratique
> commerciale trompeuse (art. L121-2 du code de la consommation), pas une
> approximation de rédaction.

> **Les crédits ne suivent pas la périodicité de paiement.** Un client annuel
> reçoit ses crédits CHAQUE MOIS, comme un client mensuel : c'est ce que dit la
> page, et c'est ce que sert le travail périodique `renouvelerCreditsAnnuels`.
> Toute phrase qui lie la recharge de crédits à « l'échéance » ou au
> « renouvellement de l'abonnement » devient fausse pour eux.

> **Aucun prix n'est écrit en toutes lettres.** `−17 %`, les montants annuels,
> l'économie, le total d'une équipe : tout se dérive de `MOIS_OFFERTS_ANNUEL` et
> de la grille `GRILLES` de `config/plans`, y compris dans les réponses de
> `QUESTIONS`, dans les CGV et dans le curseur des tarifs. `tests/annuel.test.mts` vérifie que la remise annoncée est celle
> réellement consentie, et que chaque périodicité a bien son prix au catalogue
> Stripe — sans quoi le client paierait douze mois pour rester au Freemium.

### Les onze logiciels livrables — état du 7 septembre 2026

La liste de référence est `LOGICIELS` dans `config/vitrine.ts`, et son en-tête
porte la date et la preuve de chaque vérification. Au 7 septembre 2026 : CRM,
ERP, Ressources humaines, Projets & planning, NØDE Mail, Conversation IA,
Sessions IA, NØDE Autopilot, NØDE MarketSeek, NØDE Growth Engine, Pointage &
atelier. Tous `status: "active"` au catalogue (`config/apps.config.ts`) — sauf
le pointage, qui est une borne ouverte avec les RH et non une application.

⚠️  **Les connecteurs : ce qui se vend, et ce qui ne se vend pas** (constat du
6 octobre 2026, qui remplace celui du 8 septembre). Relevé sur les six espaces
en service : aucun connecteur n'avait jamais été relié, et aucune des cartes
d'origine ne pouvait aboutir — Google Agenda, Contacts et Drive (jeton émis par
la plateforme, rafraîchi par le site qui n'a pas les identifiants), mais aussi
**Slack** (l'adresse s'enregistrait, rien n'écrivait jamais dessus) et
**Dropbox** (deux clés sans l'autorisation qui va avec). La vitrine a donc
vendu « notifications Slack, sauvegardes sur Dropbox » pendant un mois sans
que rien ne parte.

Ce qui se vend depuis : l'agenda **par abonnement** (Google Agenda, Outlook,
Apple — un seul sens, au rythme de l'agenda), un message dans un salon (Slack,
Discord, Google Chat), les automatisations par webhook (Zapier, Make, n8n).

**Depuis le 7 octobre 2026**, trois choses de plus existent dans le code, et
aucune n'a encore été vue sur un vrai compte — d'où un quatrième état sur la
page de confiance, **« à l'essai »**, entre « en préparation » et « en
service » :

- **Microsoft Teams** (un message dans un canal, par un flux « Workflows ») :
  « à l'essai ». Microsoft répond « accepté » même quand le flux jette le
  message ; l'écran demande donc à la personne si elle l'a vu arriver ;
- **l'agenda Outlook par le compte Microsoft 365** et **Google Agenda par le
  compte Google** (tenus à jour toutes les cinq minutes, dans un calendrier à
  part) : **« en préparation », fermés à tous par défaut**
  (`MICROSOFT365_ESPACES`, `GOOGLE_AGENDA_ESPACES`). Ils ne passent « à
  l'essai » puis « en service » qu'après l'essai décrit dans
  `ops/AGENDAS-RELIES.md` ;
- **le bouton WhatsApp** d'une fiche ouvre une conversation avec le numéro du
  contact : c'est un lien, pas un envoi. On ne vend pas « WhatsApp intégré » ;
- **WhatsApp pour prévenir l'équipe** (écrit le 8 octobre 2026) : **« en
  préparation », fermé à tous par défaut** (`WHATSAPP_ESPACES`), tant qu'il n'a
  pas tenu l'essai de `ops/WHATSAPP.md`. Ce qui s'annonce dans les salons
  arrive aussi sur le téléphone des membres de l'équipe qui s'y sont inscrits
  EUX-MÊMES, depuis le numéro de NØDE OS. On ne vend jamais « écrivez à vos
  clients sur WhatsApp », ni « vos relances par WhatsApp » : aucun message ne
  part vers un client, et rien ne part du numéro de l'entreprise.

- **l'envoi depuis une boîte Microsoft 365** (devis, factures, relances partent
  de l'adresse du client, par son compte Microsoft ; écrit le 7 octobre 2026) :
  **« en préparation », fermé à tous par défaut**
  (`MICROSOFT365_COURRIER_ESPACES`, à part de l'agenda), tant qu'il n'a pas tenu
  l'essai de `ops/COURRIER-MICROSOFT-365.md`. C'est un ENVOI : on ne vend
  jamais « votre messagerie Outlook dans NØDE OS » — sans la réception
  (ci-dessous) les réponses arrivent dans Outlook, il n'y a ni envoi programmé
  ni boîte partagée, et les pièces jointes sont plafonnées à 1,8 Mo.

- **la réception des messages d'une boîte Microsoft 365** (les messages reçus,
  copiés dans la messagerie de NØDE OS toutes les cinq minutes, à la demande du
  titulaire de la boîte ; écrite le 8 octobre 2026) : **« en préparation »,
  fermée à tous par défaut** (`MICROSOFT365_RECEPTION_ESPACES`, à part de
  l'envoi — et qui le suppose), tant qu'elle n'a pas tenu l'essai de
  `ops/RECEPTION-MICROSOFT-365.md`. C'est une COPIE de la boîte de réception :
  on ne vend jamais « votre messagerie Outlook synchronisée », ni « Outlook dans
  NØDE OS ». Ce qu'on fait ici (lire, classer, jeter) ne change rien dans
  Outlook, et l'inverse ; ni les autres dossiers, ni ce qui est envoyé depuis
  Outlook ne sont copiés ; pas de boîte partagée ; les pièces jointes de plus de
  10 Mo restent dans Outlook, et le message le dit.

- **l'import des contacts** (Google Contacts, Outlook ; écrit le 7 octobre
  2026) : **« en préparation », fermé à tous par défaut**
  (`GOOGLE_CONTACTS_ESPACES`, `MICROSOFT365_CONTACTS_ESPACES`), tant qu'il n'a
  pas tenu l'essai de `ops/IMPORT-CONTACTS.md`. C'est une LECTURE UNIQUE, à la
  demande de la personne, qui coche ensuite les contacts qui deviennent des
  pistes : on ne vend jamais « vos contacts synchronisés ». Rien n'est gardé de
  l'accès, le carnet relu s'efface en vingt-quatre heures au plus, et ce qui
  change ensuite dans le carnet ne revient pas dans NØDE OS.

- **le rangement des documents** (Google Drive, OneDrive ; écrit le 7 octobre
  2026 — Dropbox ; écrit le 8) : **« en préparation », fermé à tous par défaut**
  (`GOOGLE_DRIVE_ESPACES`, `MICROSOFT365_FICHIERS_ESPACES`, `DROPBOX_ESPACES`),
  tant qu'il n'a pas tenu l'essai de `ops/RANGEMENT-DOCUMENTS.md`. C'est un DÉPÔT : le PDF de
  chaque devis et de chaque facture validés, dans un dossier du stockage du
  Dirigeant. On ne vend jamais « vos sauvegardes sur votre Drive », ni « vos
  fichiers synchronisés », ni « l'assistant lit votre Drive » : pour ranger,
  NØDE OS n'y voit que son dossier, et n'y fait que déposer. (Lire des
  dossiers est une AUTRE fonction, ci-dessous, avec une autre autorisation.)

- **l'affichage des rendez-vous** (Google Agenda, Outlook ; écrit le 7 octobre
  2026) : **« en préparation », fermé à tous par défaut**
  (`GOOGLE_RENDEZVOUS_ESPACES`, `MICROSOFT365_RENDEZVOUS_ESPACES`), tant qu'il
  n'a pas tenu l'essai de `ops/RENDEZ-VOUS.md`. C'est un AFFICHAGE : les
  rendez-vous d'aujourd'hui et de demain de la personne, lus dans son agenda
  quand elle ouvre son accueil, à SA demande, et jamais enregistrés. On ne vend
  jamais « votre agenda dans NØDE OS », ni « l'agenda de l'équipe », ni
  « l'assistant connaît vos rendez-vous » : il n'y a pas d'écran d'agenda, le
  Dirigeant ne voit pas ceux de ses salariés, et aucun assistant n'y a accès.

- **la lecture des dossiers par l'assistant** (Google Drive, OneDrive ; écrite
  le 10 octobre 2026) : **« en préparation », fermée à tous par défaut**
  (`GOOGLE_DOSSIERS_ESPACES`, `MICROSOFT365_DOSSIERS_ESPACES`), tant qu'elle n'a
  pas tenu l'essai de `ops/LECTURE-DOSSIERS.md` — et, chez Google, tant qu'il
  n'a pas validé l'application pour une autorisation qu'il classe
  « restreinte ». Chacun coche les dossiers de SON stockage où son assistant
  peut chercher et lire ; rien d'autre ne lui est montré. On ne vend jamais
  « l'assistant connaît votre Drive », ni « tous vos documents indexés », ni
  « recherche dans tous vos fichiers » : il ne voit que les dossiers cochés,
  rien n'est indexé ni copié, le Dirigeant ne voit pas ceux de ses salariés, et
  il faut toujours dire que l'autorisation donnée à Google ou à Microsoft, elle,
  couvre tout le stockage.

Ce qui ne se vend PAS : la lecture de vos dossiers DROPBOX par l'assistant
(« absent » : NØDE OS n'y voit que son propre dossier) ; « vos sauvegardes sur
Dropbox » (Dropbox ne reçoit que des devis
et des factures, comme les deux autres stockages) ; l'envoi automatique de
messages WhatsApp aux CLIENTS d'une entreprise (« absent » : Meta n'a pas
habilité NØDE OS à gérer le compte WhatsApp d'autres entreprises).
La liaison de l'agenda est **à sens unique** et il faut le dire tel quel : ce
que la personne déplace dans son agenda ne revient pas dans NØDE OS. Registres :
`config/connecteurs.ts`, `config/confiance.ts`.

⚠️  **Une phrase publique ne dit jamais « en cours d'essai » avant que l'essai
ait commencé.** Tant que rien n'a tourné sur un vrai compte, la page dit « pas
encore éprouvé sur un vrai compte » — c'est vrai le jour de la livraison, et
cela le reste jusqu'au jour où l'on change l'état.

⚠️  **Le test `tests/vitrine.test.mts` tient les deux listes ensemble** : une
application active au catalogue mais absente de la vitrine, ou l'inverse, fait
échouer `npm test`. Un module qui repasserait en `coming_soon` doit sortir de
`LOGICIELS` et entrer dans `A_VENIR`, sans date.

(La version précédente de ce brief, du 6 août 2026, n'en comptait que cinq :
NØDE Mail, Sessions IA, Autopilot, MarketSeek et Growth Engine étaient alors des
maquettes. Chacun a depuis été livré et éprouvé de bout en bout — les dates sont
dans l'en-tête de `config/vitrine.ts`.)

**Jamais présentée du tout** : la paie. Le module porte, dans le produit, un
avertissement réglementaire non refermable — le bulletin produit ressemble à un
bulletin sans barèmes URSSAF, sans prélèvement à la source et sans DSN, et c'est
le client qui répond devant l'administration.

### Les trois différenciateurs réels

Ils existent, ils sont vérifiables, et la plupart des concurrents ne les ont pas.
Ce sont eux qui doivent porter l'accroche, pas « tout dans un seul outil » — qui
est mot pour mot le positionnement d'Axonaut, Sellsy et Odoo.

1. **L'assistant lit les données du client**, pas le web. Poser une question sur
   ses devis obtient une réponse fondée sur ses documents.
2. **L'accès se règle écran par écran.** Pas trois rôles génériques : le
   Dirigeant coche les écrans, un par un, pour chaque personne.
3. **Hébergement en France, une base par entreprise**, trois barrières
   indépendantes, export libre à tout moment.

---

## 2. Comment ça marche — le récit à tenir

Un dirigeant n'achète pas une fonction, il achète la fin d'un agacement.
L'ordre de la page suit donc l'ordre de sa pensée, pas l'organigramme du produit.

1. **L'agacement**, nommé précisément. Le client saisi trois fois. Le devis parti
   d'une boîte personnelle, que personne d'autre ne retrouve. Les congés dans un
   tableur et les heures dans un autre. L'export réglementaire qu'aucun outil ne
   produit.
2. **Le principe** : ce n'est pas une suite d'applications vendues ensemble,
   c'est un seul logiciel dont les écrans changent selon le métier.
3. **La démonstration** : les modules, chacun avec un extrait réel.
4. **La preuve** : des faits contrôlables, avec des liens vers les pages qui les
   documentent.
5. **La mise en route** : trois étapes, dont la reprise de données par l'IA.
6. **Le prix**, sans surprise ni astérisque.
7. **Les objections**, traitées franchement.

---

## 3. Les extraits d'écran — la règle de fidélité

Ce sont les éléments les plus convaincants de la page, et les plus dangereux.

**Ils sont reconstruits en HTML**, jamais photographiés : une vraie capture
contiendrait les données d'un client.

**Chaque colonne, onglet, libellé et bouton doit exister dans le registre.** Un
audit adversarial a relevé 20 pièges sur le seul écran des devis. Les principaux :

- la liste des devis a **six colonnes**, pas une de plus : N°, Client, Date,
  Valable jusqu'au, État, Montant. La colonne « Montant » affiche le TTC ;
- **six onglets** : Tous, Brouillons, En attente, Acceptés, Perdus, Annulés.
  Aucune recherche, aucun filtre de période, aucune pagination ;
- les états forment une **liste fermée** : Brouillon, Envoyé, Réponse reçue,
  Partiellement accepté, Accepté, Perdu, Expiré, Annulée. Ni « Refusé », ni
  « Signé », ni « En négociation » ;
- les lignes d'un devis ont **quatre colonnes de saisie** : Article, Qté,
  Prix unit., Remise %. Pas de TVA par ligne, pas d'entrepôt, pas de total
  par ligne ;
- les trois totaux (HT / TVA / TTC) n'existent que sur la **fiche enregistrée** ;
  l'écran de saisie n'affiche que « Total HT » ;
- aucun bouton Exporter, Imprimer ou Aperçu PDF ;
- la seule conversion offerte est **« Convertir en facture »**. Il n'existe pas
  d'écran « Commandes de vente ».

**Règle de placement** : un module sans écran n'en reçoit pas un emprunté à un
autre. Le tableau de bord d'encaissement a été affiché à côté des ressources
humaines — il racontait une fonction inexistante. Mieux vaut aucune image qu'une
image qui ment.

**Accessibilité** : chaque maquette porte `role="img"` et un libellé ; son
contenu est `aria-hidden`. Sinon un lecteur d'écran épelle de faux devis comme
s'ils étaient réels.

---

## 4. Les illustrations — ce qu'elles doivent apprendre

Un schéma qui n'apprend rien alourdit la page ; du texte vaut mieux. Chaque
figure existante répond à une question précise :

| Figure | Question à laquelle elle répond |
|---|---|
| `AvantApres` | Pourquoi cinq outils reliés à la main coûtent plus qu'un seul |
| `CheminDevis` | Que veut dire « sans double saisie », concrètement |
| `Isolement` | Ce qui sépare mes données de celles du voisin |

**Contraintes** : SVG écrit à la main, en `currentColor`, avec `role="img"` et
une alternative textuelle qui porte la même affirmation que la figure. Pas de
banque d'images — sous licence, datées, et elles ne montrent jamais le produit.
Pas de visage inventé.

**À surveiller** : sur mobile, le texte d'un SVG en `viewBox` fixe descend sous
7 px. Prévoir une variante ou grossir les libellés.

---

## 5. Le dessin

### Palette

Jetons existants uniquement (`globals.css`). Carmin `#e11d48` en aplat ne porte
que du blanc et ne sert qu'aux actions principales et aux points du fil. Sur fond
clair, le texte carmin est `--color-accent-strong` `#be123c`. Sur fond de nuit,
utiliser la famille `--color-nuit-*` — jamais des blancs translucides, qui
grisonnent au-dessus du halo et dont on ne peut pas mesurer le contraste.

**Interdits** : dégradé de fond de section, dégradé de texte, ombre colorée
(le marqueur n° 1 d'une page générée), mode sombre.

### Typographie

Plus Jakarta Sans, la seule police. ⚠️ Vérifier que `--font-sans` pointe bien sur
`var(--font-jakarta)` : Tailwind garde sinon sa pile système, et la police est
téléchargée puis ignorée — dans tout le produit.

La hiérarchie se lit en **corps et en valeur**, pas en graisse. Deuxième
proposition d'un titre en teinte atténuée.

⚠️ **Les capitales sont réservées à l'intérieur des extraits de logiciel.** La
page n'en a aucune. C'est ce qui fait lire les extraits comme des objets
étrangers posés dessus — donc comme des captures.

### Mouvement

**L'état par défaut est l'état d'arrivée.** Le CSS ne masque jamais rien ; c'est
le composant qui arme le masquage, et seulement pour ce qui est hors écran, et
seulement après avoir créé l'observateur. Plus un filet à quatre secondes.

Cette règle n'est pas théorique : la page a déjà été **entièrement blanche** un
jour où le script n'a pas fait son travail. Le visiteur ne revient pas dire qu'il
n'a rien vu.

`prefers-reduced-motion` neutralise tout. Le suivi du pointeur ne s'arme qu'à la
**souris** : au doigt, la maquette pivote pendant qu'on fait défiler.

---

## 6. Les défauts connus, à ne pas réintroduire

Relevés par une relecture adverse. Ils sont subtils, et tous déjà commis.

1. **Le tic de l'antithèse.** « X, pas Y » revenait douze fois. Une figure de
   style répétée devient une signature de machine. Varier la construction.
2. **La pastille partout.** Neuf sections sur onze s'ouvraient par la même
   pastille à point carmin — l'équivalent typographique de l'emoji en marqueur.
3. **Le rythme plat.** Onze fois `max-w-6xl px-6 py-20`, dix titres à la même
   taille. Une page de studio a un crescendo : des sections plus denses, des
   respirations, une mesure qui change.
4. **Les trous.** `items-center` sur des colonnes de hauteurs inégales fabrique
   du vide. Aligner en haut, et regrouper ce qui n'a pas d'image.
5. **Les cartes toutes identiques.** Cinq pastilles d'icône pastel de même
   taille se lisent comme un composant généré.
6. **Personne.** Aucun visage, aucun nom, aucune ville, aucun client sur toute
   la page. C'est ce qui manque le plus — et cela ne se règle pas en inventant :
   cela se règle en obtenant un vrai témoignage, avec accord écrit.

---

## 7. La structure de la page — refonte du 7 septembre 2026

La page suit désormais le plan d'une page de vente de **système**, et non
d'une suite d'applications : la promesse, la preuve visuelle, l'agacement, le
principe, les logiciels un par un, le moteur, les métiers, les preuves, les
limites, la mise en route, les prix, les questions. Dans l'ordre :

| Section | Ancre | Composant | Ce qu'elle doit faire |
|---|---|---|---|
| En-tête | — | `vitrine/entete.tsx` (client) | Méga-menu « Logiciels » : les onze, chacun avec sa phrase et son forfait, et une seule conclusion — « les composantes d'un seul système ». Ouverture au survol (souris) ou au clic, Échap, clic hors. Tiroir sous 1024 px, accroché `top-full` (sous 768 px à l'origine : entre 768 et 1024, la barre complète ne tenait pas). Chaque libellé est `whitespace-nowrap` — une barre trop pleine doit DÉBORDER, pas replier « Se / connecter » en silence, ce qui est arrivé en production le 12/09/2026 ; conteneur élargi à `xl`, là où le numéro (icône seule jusqu'à `2xl`) et « Télécharger l'app » apparaissent. |
| Héros | — | `page.tsx` | H1 unique, quatre chiffres **comptés** dans la configuration (`Compteur`), deux boutons. |
| Le bureau | — | `vitrine/bureau.tsx` (client) | Les onze tuiles aux couleurs exactes du catalogue, deux vrais écrans posés devant, suivi du pointeur à 3°. Les extraits arrivent en `children`, rendus côté serveur. |
| Le problème | `#probleme` | `page.tsx` | `FRICTIONS` + `AvantApres`. |
| Le système | `#systeme` | `vitrine/noyau.tsx` | Une base au centre, onze nœuds reliés directement à elle, flux animé (`.flux`). Puis les trois `PILIERS`, numérotés. |
| Les logiciels | `#logiciels`, puis `#<id>` | `page.tsx` | Grille de onze cartes, puis un article par logiciel avec son extrait, ses points, et un accordéon « Ses n écrans » lu dans `DETAILS`. |
| Le socle | `#socle`, `#formations` | `page.tsx` | `SOCLE` (quatre) + le nombre de formations, lu dans `config/courses`. |
| Le moteur | `#ia` | `page.tsx` | `IA_CAPACITES`, `IA_GARANTIES`. |
| Les métiers | `#metiers` | `vitrine/secteurs.tsx` (client) | Six `SECTEURS` en onglets ; tout est dans le DOM, les cinq inactifs sont `hidden`. |
| La confiance | `#preuves` | `page.tsx` | `PREUVES` + `CONTROLES` + `Isolement`. |
| Franchise, mise en route, tarifs, questions, dernier appel | `#tarifs`, `#questions` | `page.tsx` | Inchangés sur le fond ; les questions sont des `<details>` natifs. |

### Une page par logiciel — `/logiciels` et `/logiciels/<id>` (8 septembre 2026)

Quelqu'un qui cherche « logiciel de pointage atelier » ne cherche pas un
système : il cherche une borne. Chaque logiciel a donc sa page
(`app/logiciels/[id]/page.tsx`), qui répond à sa question puis montre que la
borne fait partie d'un ensemble — l'accueil fait l'inverse. La liste
(`app/logiciels/page.tsx`) les tient ensemble.

Tout y est **lu** dans la vitrine, rien n'y est écrit : l'accroche, le détail,
les points, l'extrait (`vitrine/extraits.tsx`), les écrans du registre
(`ecransDe`), les métiers qui le citent (`secteursDe`), le forfait qui l'ouvre
et son prix (`config/plans`), ce qu'il consomme en crédits (`coutsDe` — la borne
ne consomme rien), la formation intégrée (`coursDe`, convention
`logiciel-<app>`), les dix autres. Fil d'Ariane et `SoftwareApplication` en
données structurées, `canonical`, entrée dans `sitemap.ts` par la même liste.

⚠️  **Trois pièges, déjà rencontrés** : `/logiciels` doit figurer dans
`PUBLIC_PATHS` (`proxy.ts`), sans quoi un visiteur sans compte est renvoyé vers
/login ; l'en-tête sert aussi ces pages, donc ses liens sont **absolus**
(`/#systeme`, jamais `#systeme`) ; l'extrait du CRM fait 640 px au moins, et un
enfant de grille vaut `min-width: auto` — sans `minmax(0, …)` et `min-w-0`, il
écrase la colonne de texte puis fait déborder la page sur un téléphone.

### Confiance et conformité — `/confiance` (8 septembre 2026)

Trois chapitres — vos outils (les connecteurs, chacun avec son état réel :
en service, en préparation, absent), vos données (le RGPD, engagement par
engagement, chacun avec le lien vers la page légale qui l'atteste), l'IA (le
règlement 2024/1689, article par article, **y compris ce qui reste à faire**).
Contenu dans `config/confiance.ts`, où la règle est plus stricte encore :
une affirmation de conformité fausse engage.

⚠️  Ce que l'inventaire de cette page a corrigé sur la vitrine :
- le bouclier masque e-mails, téléphones, IBAN et clés d'API — **pas le
  SIRET** (`lib/privacy/pii.ts`), qui y figurait ;
- « chaque réponse porte le drapeau généré par IA » n'est vrai que des agents
  métier (`agents/base_agent.py::_mark_ai_generated`) — la conversation, les
  comptes rendus et les études n'ont pas encore de marqueur, et la page le dit ;
- la politique de confidentialité promettait des sauvegardes quotidiennes :
  aucune n'était planifiée (une seule, du 31/08). `ops/backup.sh` tourne
  désormais chaque nuit par cron, rotation 14 jours.

La réserve en clair (`IA_ACT_RESERVE`) — « ce n'est pas un avis juridique » —
n'est pas une précaution de style : le client est déployeur au sens du
règlement, et son usage lui appartient.

Les briques communes vivent dans `vitrine/gabarit.tsx` (`Chapeau`, `Titre`,
`BoutonPrincipal`, `CarteLogiciel`, `PlanDuSite`, `prixAffiche`) : une seule
voix pour les trois pages.

**Les nombres sont comptés, jamais écrits** : `LOGICIELS.length`, les écrans
métier depuis `DETAILS`, les formations depuis `config/courses`, la remise
maximale depuis `CREDIT_PACKS`. Un nombre écrit à la main dérive au premier
module ajouté — et la page en affiche assez pour qu'une dérive se voie.

⚠️  **Ce qui a été attrapé pendant la refonte** : l'ERP annonçait « seize
écrans » et l'accordéon en comptait quinze — « Clients & fournisseurs » était
un seul écran dans la vitrine, deux dans le registre. Le test compare désormais
les noms d'écrans de `DETAILS` à `RESSOURCES_ERP`, un par un.

**Les métiers ne promettent aucune fonction sectorielle**, il n'en existe pas.
Chaque exemple est un écran réel décrit avec les mots d'un métier : un chantier
se suit comme un projet parce que c'en est un.

**Le fond animé du héros** (`components/ui/halftone-flow.tsx`, 8 septembre
2026) : un shader WebGL en demi-teinte, repris d'un composant tiers dont on a
**jeté l'emballage** — l'original est une iframe qui charge Tailwind, GSAP et
Iconify depuis trois CDN et des avatars depuis un serveur tiers. Trois tiers de
plus recevant l'IP de chaque visiteur, sur un site dont `/confiance` nomme ses
sous-traitants un par un : le shader seul est gardé, ses couleurs deviennent
des uniformes. Il s'arrête hors écran, se fige en une image sous
`prefers-reduced-motion`, et se retire proprement sans WebGL.

⚠️  Trois pièges, tous rencontrés : un **style en ligne bat une classe** (le
composant pose `height: 100%`, donc `h-[44rem]` n'a aucun effet — la hauteur
passe par `style`) ; **une bande, pas toute la section** (étalé sur 1 800 px, le
champ s'étire et la partie visible tombe dans une zone creuse — mesuré, +13 de
rouge, c'est-à-dire rien) ; et **un voile radial sous le texte**, sans quoi le
sous-titre en teinte atténuée devient illisible. Une animation ne rend jamais
un texte illisible : c'est elle qui cède.

**Le mouvement, en plus des règles du § 5** : les entrées du héros et du bureau
sont des animations CSS (`animate-rise`) qui se terminent visibles ; le flux du
noyau et la bande défilante sont continus mais sans mise en page touchée ;
`prefers-reduced-motion` neutralise tout, et c'est dans ce mode que les
captures de recette sont prises (`capturer.mjs`, `CLIC=<sélecteur>` pour
ouvrir un menu avant la capture).

### L'application de bureau — `/telecharger` (11 septembre 2026)

Une page publique et un bandeau sur l'accueil, entre les tarifs et les
questions. Le bandeau mène à la page, jamais au fichier : c'est la page qui
explique l'avertissement du système à la première ouverture.

- **La page présente ce qui est construit, rien d'autre.** Version, noms de
  fichiers, tailles et empreintes vivent dans `config/bureau.ts`, qu'un test
  compare à `desktop/package.json` et à `desktop/electron-builder.yml`. Le
  système minimal est LU dans l'application construite — macOS 13, et non le
  macOS 12 d'abord supposé.
- **Tant que les installateurs ne sont pas signés** (`signee: false`), l'encart
  « À la première ouverture » dit ce que macOS et Windows vont afficher, et
  comment passer outre. Sans lui, la première chose qu'un client lirait de
  l'application serait « logiciel malveillant ».
- **« Ce qu'elle ne fait pas » est tenu à jour** : ni hors connexion, ni
  connexion Google (interdite par Google dans une application), ni
  notifications du système. Aucun raccourci vers un module encore « Bientôt ».
- Les fichiers sont servis par Caddy depuis `/opt/nodeos/telechargements`, pas
  par le launcher ; `/telecharger` figure dans `PUBLIC_PATHS`, et la page dans
  le méga-menu, le plan du site et `sitemap.ts`.

## 7 bis. Refonte du 12 septembre 2026 — le pourquoi avant le quoi

Relecture extérieure : « logiciel de gestion PME, six métiers, onze logiciels »
plaçait NØDE OS en concurrence frontale avec Odoo, Axonaut, Sellsy et Pennylane
sur leurs propres mots ; les modules IA se lisaient comme ceux de n'importe
quelle suite ; le vrai différenciateur — la gestion quotidienne (devis,
factures, FEC, RH, pointage) et une IA qui lit CES données — arrivait au tiers
de la page ; et la page était trop longue, surtout sur mobile. Ce qui a changé :

| Avant | Après |
|---|---|
| Héros centré, quatre compteurs, le bureau sous la ligne de flottaison | Héros en deux colonnes : la promesse à gauche, **un vrai écran de devis** (`EcranLignes`) à droite, visible sans défiler. Plus de compteurs : le nombre de logiciels n'est plus l'argument |
| Les trois piliers au milieu de « Le système » | Section **« Pourquoi NØDE OS »** juste sous le héros, `#pourquoi` : l'IA qui lit vos dossiers, un prix par personne tout compris, des données dont on reste maître |
| Onze articles détaillés sur l'accueil | **Retirés** : ils vivent à l'identique sur `/logiciels/<id>`. La grille de onze cartes y mène. À elle seule, cette coupe enlève près de la moitié de la page sur un téléphone |
| Le noyau SVG dans « Le système » | Le **bureau** (onze tuiles, deux vrais écrans), descendu du héros |
| — | **Comparatif** en tête des tarifs (`REMPLACEMENTS`) : huit besoins, l'outil payé à part aujourd'hui, le logiciel et le forfait qui le couvrent — **calculés**, jamais écrits. Aucun prix de concurrent (art. L122-1 : une comparaison doit rester objective et vérifiable) |
| Un éditeur seul, en franchise de TVA, et rien pour répondre à « et s'il arrête ? » | Bloc **« Et si l'éditeur s'arrêtait ? »** dans la confiance (`REVERSIBILITE`) et question dans la FAQ : sauvegarde chaque nuit gardée quatorze jours **et rejouée dans une base à part**, export des listes et du FEC par le client lui-même (« sauvegardes du client sur son Dropbox » y figurait jusqu'au 6 octobre 2026, et c'était faux), ERPNext libre sous la gestion, trente jours de récupération (CGV art. 8). Chaque ligne vérifiée sur le serveur ce jour-là |
| Descriptions des modules IA interchangeables avec celles d'autres suites | Réécrites depuis la donnée du client : « la réunion finit avec un compte rendu qu'on peut vérifier », « les relances et le point du lundi, faits avant que vous n'arriviez » |

**Ce qui n'a pas changé, et pourquoi** : le Freemium (CRM + conversation, deux
personnes) est une décision de forfait, pas de rédaction ; la page le présente
désormais comme un point de départ vers la gestion complète, au prix du Starter
(calculé, jamais écrit).

> **16/10/2026 — le Freemium n'est plus proposé** (décision de Matthias). Sa place
> est prise par **Essentiel** : le même contenu, 10 € par mois pour l'entreprise,
> **le premier mois à 1 €** (`OFFRE_ESSENTIEL`, lue dans la grille et la remise —
> jamais écrite). Plus aucune page ne dit « gratuit », « 0 € pour toujours » ni
> « sans carte bancaire » : c'est devenu faux. Seules les conditions générales
> gardent l'offre gratuite, pour les entreprises inscrites avant cette date. Les
prix des concurrents ne sont pas cités. Aucun témoignage, aucun logo, aucun
chiffre client : il n'y en a pas (§ 8).

## 7 ter. La facture électronique — section du 18 septembre 2026

Demandée par l'éditeur le jour de la mise en production : « préciser qu'il y a
la facturation électronique, et bien la mettre en avant ».

**Où** : section `#facture-electronique`, juste sous « Pourquoi NØDE OS ».
C'est la seule OBLIGATION datée de la page : un dirigeant qui arrive avec « il
faut que je m'y mette » la trouve sans ouvrir la fiche d'un logiciel. Elle
figure aussi dans le héros (une proposition), les points de l'ERP, une friction,
le comparatif, la preuve « Conforme à l'administration », le tableau des
forfaits, une question (donc en `FAQPage`), le titre et les mots-clés.

**Ce n'est pas un douzième logiciel** : c'est une fonction de l'ERP
(`LOGICIEL_FACTURE`), ouverte par le forfait qui ouvre l'ERP. Le nombre de
logiciels ne bouge pas.

**Tout vient de `FACTURE_ELECTRONIQUE`** (`config/vitrine.ts`). Les deux
extraits (`EcranFactureElectronique`, `EcranFacturesRecues`) reprennent mot pour
mot le panneau de la fiche et la liste des paramètres ; leurs libellés d'étapes
ne sont PAS écrits : ce sont des codes traduits par `decrireEtat`, la fonction
qui sert l'écran réel. `tests/vitrine.test.mts` refuse un code inconnu et une
suite d'étapes qui n'avance pas.

**Ce qu'on n'écrit jamais** (le test le garde) :

- « agréé », « certifié », « plateforme agréée NØDE OS ». Ce statut est celui
  des opérateurs IMMATRICULÉS par l'administration ; NØDE OS est RELIÉ à l'un
  d'eux. La phrase « NØDE OS n'est pas une plateforme agréée » doit rester sur
  la page, en clair.
- La déclaration des ventes aux particuliers (e-reporting) : elle n'est pas
  écrite. `LIMITES` le dit, avec les devises étrangères, les avoirs reçus, et
  le cas des entreprises en diffusion restreinte à l'INSEE, que l'assistant
  d'inscription de la plateforme ne trouve pas.

⚠️ **La ligne de `LIMITES` disait l'INVERSE de la réalité** jusqu'au
18/09/2026 (« le fichier qu'imposera la réforme n'est pas encore généré ») :
une page honnête qui n'est pas tenue à jour finit par mentir dans l'autre sens.

⚠️ **La fonction doit être OUVERTE pour être vendue** (§ 0). Elle ne l'était
qu'à l'espace de l'éditeur (`SUPERPDP_ESPACES`) ; la liste a été vidée le jour
où la page l'a annoncée, sur décision de l'éditeur. Tant qu'une fonction est en
ouverture progressive, elle n'a rien à faire ici.

**Le prix** : « comprise dans l'abonnement, aucun coût par facture » est un
engagement commercial pris par l'éditeur le 18/09/2026, qui a relevé le Starter
pour l'absorber. Le forfait cité est CALCULÉ (`forfaitEnPhrase`) — et garde sa
majuscule : la page a affiché « dès starter » le temps d'une relecture.

### Le logotype « Solution compatible – Facturation électronique »

Affiché le 18/09/2026, sur décision de l'éditeur (« ajoute le logo solution
compatible sur la page »), puis agrandi le lendemain (« un peu plus grand et
plus visible ») : une carte BLANCHE sur le fond gris de la section, qui porte le
logotype, sa mention et la phrase qui nomme la plateforme — le logotype n'est
légitime que par ce raccordement, les deux se lisent ensemble. Son usage
est **libre** — aucune demande à déposer — mais tenu par la charte de la DGFiP du
30/07/2025 (lien dans `LABEL_SOLUTION_COMPATIBLE.charte`). Ce qu'elle impose, et
où c'est tenu :

| La charte dit | Ici |
| --- | --- |
| Émettre et recevoir dans les formats de la réforme, être raccordé à une plateforme agréée immatriculée | Vrai en production depuis le 18/09/2026 (SUPER PDP ; immatriculation définitive donnée au 22/12/2025 par des sites tiers — la seule liste qui fasse foi est celle d'impots.gouv.fr, à relire de temps en temps : une immatriculation peut être retirée). **Si le raccordement cesse, le logotype sort de la page le jour même** : le droit n'est pas permanent |
| Le label s'apprécie fonction par fonction | La légende dit « pour l'envoi et la réception » ; la déclaration des ventes aux particuliers reste dans `LIMITES` |
| Logotype « unique et non modifiable », reproduit dans son intégralité | Le fichier est celui de l'État, extrait tel quel de la charte ; son empreinte SHA-256 est gardée par `tests/vitrine.test.mts` |
| Toujours dans son fond blanc ; pas de transparence, d'ombre, d'inclinaison, de déformation | Carte `bg-white` sans jeton de thème ni ombre : c'est le contraste avec la section qui le rend visible, pas un effet. Aucune classe d'effet sur l'image (le test le refuse) ; largeur et hauteur du fichier passées telles quelles |
| Zone de protection = « X », la hauteur du bandeau | Comprise dans le fichier (48 px de blanc pour un X de 48 px) ; la carte ajoute 16 à 20 px |
| Taille minimale : X ≥ 12 px | Affiché à 340 px de large, soit X ≈ 21,7 px ; plancher à 189 px, gardé par le test |
| (rien sur une taille maximale) | **Plafond à 376 px, qu'on s'impose** : le seul fichier officiel fait 753 px, et un écran à double densité en demande le double de la largeur affichée. Plus grand, le logotype de l'État serait flou — et on ne le redessine pas. Gardé par le test |
| Toujours accompagné de la mention « Solution compatible facturation électronique » | C'est le début de la légende |

**Ce que l'éditeur ne doit jamais faire** (charte, p. 18) : déposer une marque,
un dessin ou un nom de domaine qui reprenne le logotype ou lui ressemble ;
l'utiliser à une autre fin que l'information. L'État contrôle et poursuit. En
cas de changement des règles, l'éditeur est réputé informé sous 30 jours.

Le logotype « Plateforme agréée » (bandeau rouge, mention République française)
n'est **pas** le nôtre : c'est une marque de garantie réservée aux opérateurs
immatriculés. Il ne figure nulle part, pas même pour désigner SUPER PDP.

### Les nouveautés — `/nouveautes` (16 octobre 2026)

Demandée par l'éditeur : « une page qui annonce les nouvelles fonctionnalités
ajoutées au logiciel, en fait une newsletter où on mélange l'actualité du
logiciel avec les mises à jour ». Un fil daté, trois types d'entrées
(Nouveauté, Amélioration, Actualité) filtrables par l'adresse (`?type=`), une
page par entrée, un flux RSS (`/nouveautes/rss.xml`), et l'inscription à la
lettre d'information qui existe déjà.

Le contenu est dans `launcher/src/config/nouveautes.ts`. **Chaque livraison y
ajoute son entrée en tête — c'est une consigne de l'éditeur (« pour toutes les
prochaines mises à jour »), reprise dans `CLAUDE.md` à la racine — à trois
conditions** :

1. c'est en production ;
2. c'est ouvert à TOUS les espaces que le forfait concerne — une fonction
   ouverte au seul espace de l'éditeur (`…_ESPACES`) n'y entre pas, et y entre
   le jour où elle s'ouvre à tous, à la date de CE jour ;
3. la date est celle de la mise en ligne, relevée dans la notice de livraison.

Chaque entrée porte une ou deux phrases de description. Une illustration, quand
il y en a une, est un extrait de `components/vitrine/ecrans.tsx` (données
d'exemple, et la légende le dit) — jamais la capture d'un espace client. Ce
qu'elle ne fait pas va dans `limites` (« Bon à savoir »). Mêmes interdits
que la vitrine, testés (`tests/nouveautes.test.mts`) : ni « agréé » ni
« certifié » pour NØDE OS, aucun superlatif, jamais la paie. La page est dans
`OUVERTES_A_TOUS` : un client connecté la lit aussi. Chaque entrée s'ajoute
aussi, à la main, dans `lib/audience/chemins.ts` (le test le rappelle).

## 7 quater. La page symétrique — refonte du 16 octobre 2026

Demande de l'éditeur : « quelque chose de plus visuel et symétrique ». L'ordre
des sections et leur contenu n'ont pas changé ; c'est la MISE EN PAGE qui
change.

| Avant | Après |
|---|---|
| Héros en deux colonnes, la promesse à gauche, le devis à droite | Héros **centré**, sans pastille au-dessus du titre (retirée le 16/10 à sa demande) : la promesse, six pastilles (ce que la phrase énumérait), les deux boutons, puis **trois écrans en éventail** — le devis au centre, les affaires et le planning derrière, inclinés en miroir, coupés à la même hauteur. Les côtés sont un décor (`aria-hidden`, absents sous 1 024 px). Le haut du devis reste au premier écran d'un ordinateur (648 px du haut, mesuré) |
| En-têtes de section alignés à gauche, de longueurs diverses | `EnTete` (`vitrine/gabarit.tsx`) : chapeau, titre, une phrase — **centrés**, partout |
| Listes en colonnes de texte (raisons, garanties de la facture, frictions, IA, preuves, contrôles) | **Tuiles** en grilles égales, chacune avec son icône et une teinte du produit (`TEINTES`) — jamais deux voisines pareilles |
| Grille des logiciels à trous (onze cartes sur quatre colonnes) | Rangées **centrées** : quatre, quatre, trois |
| Bureau : tuiles à gauche, deux écrans de hauteurs inégales | Tuiles en rangées centrées, deux écrans de hauteurs voisines (la borne, l'automatisation) inclinés en miroir |
| Les six limites déployées, à côté de la carte de l'éditeur | Limites **repliées** en une colonne (« Les intégrations » fait 1 600 caractères), la carte de l'éditeur centrée dessous |
| Étapes numérotées en colonnes | Quatre cercles numérotés reliés par un fil |

**Les icônes sont trouvées par le titre**, pas par le rang (`iconeDe`, tables
dans `vitrine/icones.ts`) : réordonner une liste ne donne pas à « Hébergé en
France » l'icône d'une clé. Un test refuse une entrée sans icône ou deux
icônes pareilles dans une même liste.

**Deux pièges de la symétrie**, rencontrés en la faisant :

1. Une grille égale révèle les longueurs inégales. Une entrée trois fois plus
   longue que ses voisines creuse un trou sous chacune : elle passe en pleine
   largeur (le socle) ou la grille passe à deux colonnes (les preuves).
2. Deux écrans « en miroir » n'en sont un que s'ils ont la même proportion.
   Le tableau de bord (0,35 de sa largeur) faisait la moitié de
   l'automatisation (0,73) : il a cédé la place à la borne (0,66).

## 7 quinquies. Les pages de vente des logiciels — 16 octobre 2026

Demande de l'éditeur : « que les pages qui décrivent les logiciels soient plus
jolies et détaillées sur ce que fait et propose le logiciel en détail, soient
vraiment vendeuses ». `app/logiciels/[id]/page.tsx` suit désormais l'ordre de
la pensée d'un dirigeant : la promesse et trois écrans en éventail (centrés,
comme l'accueil) ; ce que ça règle (trois agacements) ; ce qu'il fait (tuiles,
nombre COMPTÉ) ; les fonctions phares, chacune avec son écran ; une journée
avec lui (moments reliés par un fil) ; ce qui le relie aux autres ; ses écrans
du registre (repliés) ; les métiers ; l'offre ; les questions (`FAQPage`) et
« Bon à savoir » ; le dernier appel (essai, démo, tarifs, WhatsApp).

**Le contenu de vente vit dans `config/pages-logiciels.ts`**, logiciel par
logiciel, avec en commentaire où chaque fonction a été relevée. Même règle que
partout : en production ET ouvert à tous. Écartés le 16/10/2026 parce que
fermés aux clients : le tableau de bord d'un marché et l'explication des
marchés (`MARCHES_TABLEAU_ESPACES`), « Ajouter à l'agenda »
(`MAIL_PROPOSITIONS_ESPACES`), Microsoft 365 et Outlook.com, le rangement dans
Drive / OneDrive / Dropbox, les visites guidées (`VISITES_GUIDEES_ESPACES`),
« Créer un devis » depuis une affaire (pont CRM → ERP pas allumé partout).
`tests/pages-logiciels.test.mts` refuse ces mots, « agréé » / « certifié » pour
NØDE OS, la paie, les superlatifs, et un nombre de logiciels écrit.

**Nouveaux extraits** (`vitrine/ecrans.tsx`) : le pilotage de l'atelier et le
calcul des besoins (GPAO), les marchés publics, le registre des entreprises,
les congés, la boîte de réception rangée. `ecranDe(clé)` les sert par clé ;
une clé sans dessin ne compile pas.

⚠️  **Ce que la recension a corrigé** : la Conversation IA était vendue comme
lisant « vos documents d'entreprise déposés » — or l'écran « Documents
d'entreprise » de l'espace IA dit lui-même « annoncé, pas encore livré », et
la conversation n'accepte qu'une image jointe. Accroche, détail, points,
extrait et comparatif réécrits. Les assistants de CHAQUE logiciel lisent les
données du client ; la conversation, non. Restent à corriger hors vitrine :
les formations `conversation-course` et `ia-comprendre`, et le mot de
l'éditeur (`EDITEUR_MOT`, « qui lit vos documents »), qui sont SES phrases.
Le diagramme des projets a deux vues, « Chronologie » et « Calendrier »
(et non « mois ») ; Hostinger rejoint la liste des messageries.

## 8. Ce qui reste à obtenir de l'éditeur

Ces éléments ne peuvent pas être fabriqués. Ils manquent, et ils comptent.

- **Un premier témoignage réel**, avec le nom, la fonction, l'entreprise et
  l'accord écrit. La section existe et s'affiche dès que `TEMOIGNAGES` est
  rempli.
- **Des photos** : l'éditeur, son bureau, un client au travail. Une photo vraie,
  même imparfaite, vaut mieux que trois illustrations.
- **Un chiffre mesuré** : temps gagné sur un devis, nombre de documents traités.
  Pas un « +290 % de productivité » que personne n'a mesuré.
