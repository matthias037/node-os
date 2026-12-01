# Afficher ses rendez-vous — Google Agenda et Outlook

> Ce que fait l'affichage des rendez-vous, comment l'éprouver sur un vrai
> compte, comment l'ouvrir, et quoi regarder quand il casse.
>
> Il réutilise le parcours de liaison décrit dans
> [`AGENDAS-RELIES.md`](AGENDAS-RELIES.md) — même application, même adresse de
> retour, même accord de l'administrateur chez Microsoft — avec un autre usage
> (`rendezvous`) et une autre autorisation.

---

## Ce que c'est

Une **personne** — Dirigeant ou salarié, chacun pour soi — ouvre **IA →
Connecteurs**, touche la tuile **« Vos rendez-vous »**, et demande l'affichage
chez Google ou chez Microsoft. À partir de là, en haut de son **accueil**, un
bloc « Vos rendez-vous » montre ceux d'**aujourd'hui** et de **demain** : l'heure,
l'intitulé, le lieu.

C'est le **sens inverse** du miroir d'agenda. Le miroir écrit NOS échéances chez
la personne ; ici, NØDE OS **lit** ce qui est chez elle. Les deux sont
indépendants : on peut avoir l'un sans l'autre.

| | L'autorisation demandée | Ce qu'elle permet |
|---|---|---|
| **Google Agenda** | `calendar.events.readonly` | voir les événements des agendas. Ni créer, ni modifier, ni supprimer. Google la classe « sensible ». |
| **Outlook** | `Calendars.ReadBasic` | lire les événements **sans** leur texte, leurs pièces jointes ni leurs extensions. Qui a déjà relié son agenda (`Calendars.ReadWrite`) n'a rien à redonner : un clic suffit. |

**Ce que ce n'est pas** — à dire tel quel à un client :

- **pas un agenda dans NØDE OS** : deux jours, sur l'accueil. Pas d'écran
  d'agenda, pas de semaine, pas de création de rendez-vous ;
- **pas l'agenda de l'équipe** : chacun voit les siens. Le Dirigeant ne voit
  pas ceux de ses salariés, et il n'existe aucun réglage pour le lui permettre ;
- **pas pour l'assistant** : aucun assistant n'a accès aux rendez-vous. Un
  intitulé d'invitation est écrit par un tiers — c'est exactement ce qu'on ne
  glisse pas dans une conversation avec un modèle qui a des outils en main ;
- **rien n'est enregistré** : voir plus bas.

---

## Comment cela tourne

```
la personne ouvre son accueil
  └─ la page demande à la base : a-t-elle demandé la lecture ?   (aucun agenda n'est lu ici)
       └─ oui → le bloc s'affiche, puis appelle GET /api/rendezvous
            ├─ jeton du compte relié (renouvelé sous verrou s'il le faut)
            ├─ UNE demande à l'agenda principal : aujourd'hui 0 h → après-demain 0 h, heure de Paris
            ├─ relecture de chaque rendez-vous contre la fenêtre, tri, mise en forme
            └─ réponse `no-store` → affichée → plus rien n'en reste chez nous
```

- **Aucune passe de fond.** Rien n'est lu tant que la personne n'ouvre pas son
  accueil. L'ordonnanceur n'a pas été touché.
- **L'agenda principal, et lui seul** : c'est là que sont les rendez-vous, et le
  calendrier « NØDE OS » du miroir n'y est pas — les échéances ne reviennent
  donc pas en double.
- **On ne demande que ce qu'on affiche** : l'intitulé, les heures, le lieu, et
  de quoi savoir si la personne a refusé l'invitation. Ni le texte, ni les
  pièces jointes, ni les adresses des autres participants (`fields=` chez
  Google avec `maxAttendees=1`, `$select=` chez Microsoft).
- **Ce qui n'est pas montré** : un rendez-vous annulé, une invitation refusée,
  et chez Google le « lieu de travail » du jour et les anniversaires du carnet.
- **Un rendez-vous privé** (`visibility` / `sensitivity`) s'affiche « Rendez-vous
  privé », sans intitulé ni lieu : ni l'un ni l'autre ne quittent le serveur.
- **Huit secondes** : passé ce délai, l'agenda est dit « n'a pas répondu ».
  L'accueil, lui, ne l'a jamais attendu.
- **Cinquante rendez-vous** au plus par agenda ; au-delà, le bloc le dit.

### Ce qui est gardé — et ce qui ne l'est pas

`rendezvous_lectures` (migration 066), une ligne par compte relié qui a demandé
la lecture :

| Colonne | Ce qu'elle porte |
|---|---|
| `demande_le` | quand la personne l'a demandé |
| `lu_le`, `nombre` | la dernière lecture qui a abouti, et combien de rendez-vous elle a rendus |
| `refus`, `refus_le` | le **mot** qui dit pourquoi la dernière tentative n'a pas abouti |

Aucun intitulé, aucune heure, aucun lieu. Aucun journal non plus : les
`console.error` de ce chemin n'écrivent que le **nom** d'une erreur. Le rôle
d'exploitation ne lit pas cette table.

### Les mots du refus

| Mot | Ce qu'il veut dire | Qui agit |
|---|---|---|
| `a_relier` | la liaison ne vaut plus (révoquée, expirée) | la personne : « Demander de nouveau » |
| `autorisation` | le compte n'a pas — ou plus — de quoi lire | la personne ; chez Microsoft, parfois son administrateur |
| `sans_agenda` | compte Microsoft sans boîte Exchange Online | personne : il n'y a pas d'agenda |
| `indisponible` | l'agenda n'a pas répondu, ou demande d'attendre | personne : cela reprend seul |
| `reglage` | c'est chez nous — API non activée, identifiants | **nous** |

Seuls les trois premiers font passer la tuile à « À vérifier ».

---

## Ce qu'il y a à faire dans les consoles

### Google

- **« Google Calendar API »** doit être activée dans le projet : elle l'est
  depuis le 07/10/2026 (le miroir d'agenda s'en sert).
- L'autorisation `calendar.events.readonly` est **sensible**. Tant que
  l'application n'est pas validée pour elle, Google affiche « Google n'a pas
  validé cette application » : on passe par « Paramètres avancés », puis
  « Accéder à NØDE OS ». C'est acceptable pour un espace d'essai, **pas pour un
  client** — d'où le réglage fermé par défaut. La faire valider se demande dans
  la console (écran de consentement OAuth → ajouter la portée → vérification).

### Microsoft

Rien à déclarer. `Calendars.ReadBasic` est une autorisation déléguée : comme
pour l'agenda, l'**administrateur** du Microsoft 365 de l'entreprise peut avoir
à approuver NØDE OS une fois. Le lien d'approbation de l'écran la demande dès
que la fonction est ouverte à l'espace.

---

## L'ouverture — fermée par défaut

Deux réglages, un par fournisseur, à part de tous les autres :

```
GOOGLE_RENDEZVOUS_ESPACES=
MICROSOFT365_RENDEZVOUS_ESPACES=
```

Même grammaire que le reste : vide = personne ; des identifiants d'entreprise
séparés par des virgules = elles (et l'essai) ; `*` = tous. Ils se posent avec :

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh
```

⚠️  **Relier son agenda n'ouvre pas la lecture**, et l'inverse. Ce sont deux
décisions : écrire des échéances dans un calendrier à part, et lire les
rendez-vous de quelqu'un.

Fermée à un espace : pas de tuile, pas de bloc sur l'accueil, plus aucune
lecture — même pour qui l'avait demandée. « Pas encore » en parle à la place.
Chacun peut toujours **retirer** sa demande.

---

## L'éprouver sur un vrai compte — avant de l'ouvrir à qui que ce soit

Rien ici n'a encore tourné sur un vrai agenda. À faire, dans l'ordre, sur
l'espace de l'exploitant :

1. **IA → Connecteurs → « Vos rendez-vous » → « Afficher mes rendez-vous
   Google »**. Sur l'écran de Google, laisser cochée la ligne des agendas.
2. Au retour, la carte doit dire **« Dernière lecture le … : N rendez-vous »**. C'est la
   preuve : la première lecture a lieu avant de revenir.
3. Ouvrir l'**accueil** : le bloc doit montrer les mêmes, aux bonnes heures.
   À vérifier en particulier, parce que seul un vrai compte le dit :
   - un rendez-vous **à heure dite** s'affiche à l'heure de Paris ;
   - une **journée entière** d'aujourd'hui s'affiche aujourd'hui — et celle
     d'**hier** ne s'affiche pas ;
   - un rendez-vous marqué **privé** s'affiche sans intitulé ;
   - une invitation **refusée** ne s'affiche pas ;
   - une **répétition** (réunion hebdomadaire) s'affiche le bon jour ;
   - les échéances du calendrier « NØDE OS » ne s'affichent **pas**.
4. **« Ne plus les lire »** : le bloc disparaît de l'accueil. Si le compte ne
   servait qu'à cela, il n'est plus relié — et NØDE OS a disparu des
   applications du compte Google.
5. Chez Microsoft, les mêmes points, plus un : pour une **journée entière**,
   relever la forme exacte de `start` (minuit « tout court », ou l'heure
   universelle du minuit de Paris). Le code accepte les deux ; la documentation
   ne tranche pas.

---

## Les essais sans compte

```bash
cd "chemin/vers/node-os/launcher" && npm test
```

```bash
cd "chemin/vers/node-os" && ESSAIS=rendezvous ./ops/essai-connecteurs.sh
```

Le premier éprouve la lecture contre de fausses réponses de Google et de
Microsoft (fuseaux, changement d'heure, journées entières, privé, refusé,
liens). Le second joue le vrai code contre une base jetable : la demande, le
cloisonnement par personne, ce que le rôle d'exploitation ne lit pas, et ce qui
part quand on délie.

---

## Les pannes et leur cause

| Ce qu'on voit | La cause la plus probable |
|---|---|
| « cela ne vient pas de vous » (`reglage`) chez Google | « Google Calendar API » désactivée dans le projet, ou nos identifiants refusés |
| « n'a pas — ou plus — l'autorisation » | la ligne des agendas décochée sur l'écran de Google ; chez Microsoft, l'accord de l'administrateur manque ou a été retiré |
| « n'a pas répondu » qui dure | l'agenda du fournisseur est en panne, ou notre quota est atteint (`trop`) |
| Le bloc n'apparaît pas sur l'accueil | la personne n'a rien demandé, ou la fonction est fermée à son espace |
| Une heure décalée d'une ou deux heures | un fuseau mal lu : c'est un défaut, à corriger dans `lib/agenda/rendezvous.ts` — pas un réglage |
| Des 429 dans le journal de Caddy sur `/api/rendezvous` | impossible par construction : la route répond 200 « patientez ». Si cela arrive, quelqu'un a remis un 429 — le pare-feu bannira des clients |

---

## Ce qui tient la sécurité — à ne pas défaire

- **La demande** (`rendezvous_lectures`) est relue à CHAQUE lecture. Un compte
  Microsoft relié pour l'agenda porte de quoi lire l'agenda entier : c'est
  cette ligne, et elle seule, qui tient la promesse de ne pas le lire.
- **Chaque requête porte la personne** (`user_id`). La base cloisonne par
  entreprise, pas par personne.
- **Aucun paramètre ne choisit la personne** : `GET /api/rendezvous` répond à la
  session, pour elle.
- **Rien n'est gardé, rien n'est journalisé, rien ne va à un assistant.** La
  réponse est `no-store`.
- **Un autre compte = une nouvelle demande** : relier un compte différent
  efface la demande (`enregistrerCompte`). Décocher l'autorisation chez Google
  l'efface aussi.
- **Cesser, c'est tout rendre** : un compte qui ne servait qu'à cela est délié,
  son jeton détruit, et révoqué chez Google.
- **Jamais de 429** sur la route de lecture (voir plus haut).
- **Les textes d'un agenda viennent de tiers** : ramenés à une ligne, sans
  caractères de commande ni de renversement d'écriture ; les liens ne sont
  gardés que s'ils mènent, en https, à l'agenda du fournisseur.
