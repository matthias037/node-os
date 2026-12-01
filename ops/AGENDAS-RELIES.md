# Agendas reliés — Outlook (Microsoft 365) et Google Agenda

> Ce que fait la liaison d'un compte, comment l'éprouver sur un vrai compte,
> comment l'ouvrir, et quoi regarder quand elle casse.
>
> La **connexion** par compte Google ou Microsoft (les boutons de `/login`) est
> décrite à part : [`CONNEXION-GOOGLE.md`](CONNEXION-GOOGLE.md),
> [`CONNEXION-MICROSOFT.md`](CONNEXION-MICROSOFT.md). La liaison se sert de la
> même application et de la même adresse de retour que la connexion.

---

## Ce que c'est

Une personne relie **son** compte depuis **IA → Connecteurs**. NØDE OS crée
dans son agenda un calendrier à part, nommé « NØDE OS », y écrit ses relances,
ses tâches et ses congés, et le tient à jour **toutes les cinq minutes**.

C'est ce que l'abonnement d'agenda par lien ne sait pas faire : Outlook et
Google relisent un lien quand ils veulent, parfois le lendemain.

| | Abonnement par lien | Compte Microsoft 365 | Compte Google |
|---|---|---|---|
| Délai | celui de l'agenda (heures) | cinq minutes | cinq minutes |
| Qui consent | personne | **l'administrateur, une fois par entreprise** | chacun pour soi |
| Ce que NØDE OS peut toucher | rien | l'agenda entier (Microsoft n'a pas plus étroit) — il n'écrit que dans le sien | **seulement l'agenda qu'il a créé** |
| Comptes personnels | oui | non (comptes professionnels) | oui |

**Ce que ce n'est pas** — à dire tel quel à un client :

- **à sens unique** : ce qu'il déplace dans son agenda ne revient pas dans NØDE OS ;
- la mise à jour de ses échéances **ne lit pas** ses rendez-vous : les afficher
  sur son accueil est une autre fonction, qu'il demande lui-même, avec ses
  propres réglages — [`RENDEZ-VOUS.md`](RENDEZ-VOUS.md) ;
- la liaison de l'agenda ne touche pas à la **messagerie** : l'envoi depuis une
  boîte Microsoft 365 est une autre fonction, avec son propre réglage —
  [`COURRIER-MICROSOFT-365.md`](COURRIER-MICROSOFT-365.md) ;
- les **contacts** ne sont pas synchronisés : ils s'importent, une fois, à la
  demande de la personne — une autre fonction, avec ses propres réglages,
  [`IMPORT-CONTACTS.md`](IMPORT-CONTACTS.md) ;
- **Google Drive** et **OneDrive** ne servent qu'à une chose, et c'est une autre
  fonction encore, réglée par le Dirigeant, avec ses propres réglages : le
  rangement des devis et des factures —
  [`RANGEMENT-DOCUMENTS.md`](RANGEMENT-DOCUMENTS.md). L'agenda n'y donne aucun accès.

---

## Ce qu'il y a à faire dans les consoles

### Microsoft — rien

La liaison se sert de l'application de la connexion et de son adresse de retour,
`https://node-os.fr/api/auth/microsoft/callback`. Aucune autorisation n'est à
déclarer d'avance : elle est demandée au moment de la liaison
(`Calendars.ReadWrite`). Registre : `launcher/src/config/microsoft365.ts`.

### Google — **activer une API** (deux minutes, une seule fois)

Même application et même adresse de retour que la connexion
(`https://node-os.fr/api/auth/google/callback`). Mais Google exige que l'API
soit **activée pour le projet** :

1. <https://console.cloud.google.com/apis/library/calendar-json.googleapis.com>,
   avec le projet qui porte les identifiants de la connexion Google ;
2. cliquer **Activer**.

Sans cela, chaque écriture répond `accessNotConfigured` : le miroir ne s'arrête
pas chez le client (ce n'est pas sa faute), mais l'alerte `agendas-en-echec`
part chez nous, et l'essai technique le montre à la première ligne.

**La validation par Google** vient ensuite, avant d'ouvrir aux clients : écran
de consentement → *Accès aux données* → ajouter
`https://www.googleapis.com/auth/calendar.app.created`, puis demander la
validation. Tant qu'elle n'est pas faite, Google peut afficher « Google n'a pas
validé cette application » et limiter à cent comptes : acceptable pour l'essai
(l'écran des connecteurs dit quoi cliquer), pas pour un client.

Vérifiez au passage que l'écran de consentement est **« En production »** et
non « Test » (*Audience*) : en « Test », Google ne donne que des jetons de sept
jours, et chaque liaison se romprait au bout d'une semaine. La connexion par
Google fonctionnant déjà pour vos clients, il l'est très probablement.

---

## L'ouverture — fermée par défaut

Deux réglages dans le `.env` du serveur, un par fournisseur :
`MICROSOFT365_ESPACES` et `GOOGLE_AGENDA_ESPACES`.

| Valeur | Effet |
|---|---|
| *(vide)* ou `ferme` | **fermée à tous** : aucun bouton, « Pas encore » en parle |
| `id,id` | ouverte à ces entreprises (leur identifiant) — et l'**essai technique** y est proposé |
| `*` | ouverte à tous |

⚠️ **L'inverse de `SUPERPDP_ESPACES`**, où vide veut dire « tous ». C'est voulu :
tant qu'une liaison n'a pas tenu sur un vrai compte, l'oubli d'un réglage doit
donner l'état le plus sûr.

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh GOOGLE_AGENDA_ESPACES
```

```bash
cd "chemin/vers/node-os" && ./ops/set-vps-keys.sh MICROSOFT365_ESPACES
```

L'identifiant d'une entreprise se lit dans `/admin` → Entreprises. Laisser la
saisie vide ne modifie pas la ligne : pour **refermer**, saisir `ferme`.

---

## L'éprouver sur un vrai compte — avant de l'ouvrir à qui que ce soit

Les liaisons ont été écrites contre la documentation de Microsoft et de Google,
et éprouvées contre des doubles. **Cela ne prouve pas que les vrais services
répondent comme le code le suppose.** L'essai ci-dessous le constate.

**Avec Google** — n'importe quel compte Google fait l'affaire :

1. activer l'API (plus haut), poser l'identifiant de l'espace dans
   `GOOGLE_AGENDA_ESPACES` ;
2. **IA → Connecteurs** → « Relier mon compte Google » ;
3. sur l'écran de Google : choisir le compte ; si « Google n'a pas validé cette
   application » s'affiche, *Paramètres avancés* → *Accéder à NØDE OS* ; laisser
   **cochée** l'autorisation de l'agenda ;
4. de retour : « Votre compte Google est relié », puis, après rechargement,
   **« Dernière mise à jour le … : N échéances à jour dans votre calendrier »** ;
5. dans Google Agenda : l'agenda « NØDE OS » existe, avec les échéances ;
6. **« Essai technique de la liaison » → « Lancer l'essai »** : dix lignes,
   toutes cochées. **Une croix = ne pas ouvrir, et me montrer la ligne** ;
7. créer une relance dans le CRM, « Mettre à jour maintenant » : elle apparaît.
   La marquer faite, mettre à jour : elle disparaît ;
8. supprimer l'agenda « NØDE OS » dans Google Agenda, attendre cinq minutes :
   l'écran dit que la mise à jour s'est arrêtée, et propose de la remettre.

**Avec Microsoft** — il faut un compte Microsoft 365 **professionnel**, avec une
boîte Exchange Online (toute licence « Business » en a une), et pouvoir approuver
une application pour son organisation. Les mêmes étapes, avec
`MICROSOFT365_ESPACES` ; à l'étape 3, **cocher la case de consentement « pour le
compte de votre organisation »**. L'écran affiche « éditeur non vérifié » :
c'est attendu (voir plus bas).

Ensuite seulement : `*`, et les pages publiques passent de « en préparation » à
« à l'essai » puis « en service » (`launcher/src/config/confiance.ts`).

---

## Ce que Microsoft exige de chaque entreprise cliente

**L'administrateur de son Microsoft 365 doit approuver NØDE OS, une fois.**
Deux règles de Microsoft, relevées dans sa documentation le 06/10/2026 :

- depuis novembre 2025, le réglage par défaut des organisations (« Laisser
  Microsoft gérer vos paramètres de consentement ») **interdit aux personnes
  d'autoriser seules** un logiciel tiers à toucher à leur agenda
  (`Calendars.ReadWrite`), à leur courrier ou à leurs contacts en écriture ;
- une application multi-locataires dont l'éditeur n'est pas « vérifié » ne peut
  de toute façon recevoir des personnes que la simple connexion.

L'écran des connecteurs le dit **avant** le clic, et donne le lien à
transmettre : `https://node-os.fr/api/microsoft365/approbation?e=…`. Ce lien
est signé, vaut trente jours, s'ouvre **sans compte NØDE OS** (le prestataire
informatique du client n'en a pas), et mène à l'écran d'approbation de
Microsoft. Au retour, NØDE OS note l'approbation — **comme une information pour
l'écran, jamais comme une autorisation** : c'est Microsoft qui accepte ou refuse
chaque jeton.

Dans une petite entreprise, l'administrateur est souvent le dirigeant
lui-même : il clique « Relier », coche la case de consentement pour
l'organisation, et ses collègues n'ont plus rien à approuver.

**« Éditeur non vérifié »** s'affiche tant que Node-tech n'est pas un éditeur
vérifié (gratuit ; voir `CONNEXION-MICROSOFT.md`, 1.6). Cela n'empêche rien.
**La vérification ne lève pas l'exigence d'approbation** pour l'agenda.

---

## Les pannes et leur cause

| Ce qu'on voit | Cause | Correction |
|---|---|---|
| Pas de bloc pour ce fournisseur sur l'écran | l'espace n'est pas dans son réglage, ou les clés de la connexion sont vides | le réglage ci-dessus ; `./ops/set-vps-keys.sh` |
| **Alerte `agendas-en-echec`**, journal « accessNotConfigured » | l'API Google Agenda n'est pas activée pour le projet | « Ce qu'il y a à faire dans les consoles » |
| **Alerte `agendas-en-echec`**, journal « application refusée » | **le secret de l'application a expiré** (Microsoft : 24 mois au plus) | nouveau secret : `CONNEXION-MICROSOFT.md`, 1.4 puis étape 2 |
| Google : « L'autorisation de l'agenda n'a pas été donnée » | la personne a décoché la ligne de l'agenda | recommencer en la laissant cochée |
| Google : « l'administrateur de votre Google Workspace bloque… » | réglage de l'organisation | son administrateur autorise NØDE OS |
| Microsoft : « Approbation requise » (`AADSTS90094`, `AADSTS65001`) | l'administrateur n'a pas approuvé | lui transmettre le lien d'approbation |
| Chez le fournisseur : adresse de réponse refusée (`AADSTS50011`, `redirect_uri_mismatch`) | `NODE_OS_PUBLIC_URL` ne vaut pas exactement `https://node-os.fr` | corriger le `.env`, recréer le launcher |
| Au retour : « La liaison doit se terminer dans le navigateur où elle a commencé » | le témoin du navigateur manque : autre navigateur, navigation privée, cookies bloqués | recommencer dans le même navigateur |
| Dans l'application de bureau, pas de bouton Google | Google refuse son écran de connexion dans une application | relier depuis un navigateur ; la liaison vaut ensuite partout |
| « Ce compte Microsoft est un compte personnel » | adresse outlook.com / hotmail | compte professionnel exigé ; sinon Google, ou l'abonnement par lien |
| « … ne reconnaît plus cette liaison » | accès retiré, mot de passe réinitialisé, ou des mois sans usage | « Relier de nouveau » |
| Google : la liaison se rompt **au bout de sept jours**, chez tout le monde | l'écran de consentement du projet Google est en état « Test » : Google y limite les jetons de renouvellement à sept jours | console Google → *Écran de consentement OAuth* → *Audience* → **Publier l'application** (« En production ») |
| « Ce compte n'a pas de boîte Exchange Online » | licence Microsoft sans messagerie | une licence avec Exchange Online |
| « Le calendrier « NØDE OS » a été supprimé… » | la personne l'a supprimé — le miroir ne le recrée pas dans son dos | « Remettre mes échéances dans … » |

⚠️ **Un secret expiré arrête tout d'un coup** : plus aucun jeton ne se
renouvelle, pour aucun client. Les liaisons ne sont **pas** marquées rompues
pour autant — elles repartent d'elles-mêmes dès le nouveau secret posé. C'est
voulu (`lib/comptes-relies/depot.ts`).

Les journaux, sans jamais un jeton ni une adresse de compte :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker logs --since 30m node-os-launcher 2>&1 | grep -E "\[comptes-relies\]|\[agenda-miroir\]|\[microsoft365\]" | tail -20'
```

Combien de comptes reliés, de miroirs en service, de liaisons à refaire — les
seules colonnes que le rôle d'exploitation peut lire :

```bash
ssh -i ~/.ssh/cle_serveur root@IP_DU_SERVEUR 'docker exec node-os-postgres psql -U nodeos_admin -d nodeos -c "SELECT fournisseur, count(*) AS comptes, count(rompue_le) AS a_refaire FROM comptes_relies GROUP BY 1" -c "SELECT count(*) FILTER (WHERE actif) AS miroirs_en_service, max(derniere_passe_le) AS derniere_passe FROM agenda_miroirs"'
```

---

## Ce qui tient la sécurité — à ne pas défaire

- **Les jetons** sont chiffrés en base (clé hors de la base), ne sortent jamais
  vers le navigateur, et le rôle d'exploitation ne peut pas les lire : la
  migration 061 lui retire tout, puis lui rend quelques colonnes.
- **Le jeton ne part que chez son fournisseur** : toute adresse est revérifiée
  avant chaque appel (`adresseSure`), y compris la « page suivante » que
  Microsoft Graph renvoie.
- **L'état d'une liaison** est à usage unique, expire en trente minutes, ne vaut
  que chez SON fournisseur, et ne vaut rien sans le témoin posé dans le
  navigateur qui l'a demandée. Sans ce témoin, on pourrait faire relier son
  propre compte à la session NØDE OS de quelqu'un d'autre.
- **Chacun relie le sien.** Le Dirigeant ne relie pas le compte d'un salarié et
  ne lit pas ce qui y transite ; chaque requête porte la personne.
- **Le miroir n'efface que ce qu'il a écrit** : chaque événement porte une
  marque invisible, et un événement sans marque — celui que la personne a
  ajouté à la main — n'est jamais touché. ⚠️ Ne jamais changer `MARQUE`
  (`lib/microsoft365/agenda-outlook.ts`, `lib/google-agenda/agenda-google.ts`) :
  tout ce qui est déjà écrit chez les clients deviendrait orphelin.
- **Chez Google, l'agenda n'est supprimé en déliant que s'il est vide** une fois
  nos échéances retirées : Google ne nous laisserait pas le retrouver, mais un
  agenda où la personne a écrit n'est jamais supprimé.

Tout cela est tenu par des tests : `npm test` (liaison, miroir, doubles des deux
fournisseurs) et `./ops/essai-connecteurs.sh` (le vrai code contre un vrai
PostgreSQL).
