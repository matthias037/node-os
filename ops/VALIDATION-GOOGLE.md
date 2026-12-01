# Faire valider l'application « Node OS » par Google

Tant que Google n'a pas validé l'application, relier un compte Google pour une
fonction « sensible » affiche l'écran **« Google n'a pas validé cette
application »**. Ce document dit où en est la démarche, ce qui reste à faire, et
comment tourner la vidéo que Google demande.

Console : <https://console.cloud.google.com/auth/overview?project=gen-lang-client-0856561151>
(projet « Default Gemini Project », compte `contact@node-tech.eu`).

## Ce que Google distingue

| Ce que NØDE OS demande | Autorisation Google | Classe chez Google | Écran d'avertissement |
|---|---|---|---|
| Se connecter | `openid`, `email`, `profile` | libre | jamais |
| Écrire vos échéances dans un agenda « NØDE OS » | `calendar.app.created` | libre | jamais |
| Déposer devis et factures dans le Drive | `drive.file` | libre | jamais |
| Afficher vos rendez-vous | `calendar.events.readonly` | **sensible** | jusqu'à la validation |
| Importer vos contacts | `contacts.readonly` | **sensible** | jusqu'à la validation |
| Lecture de vos dossiers par l'assistant | `drive.readonly` | **restreinte** | tant qu'elle n'est pas validée |

La classe se lit dans la console (Accès aux données → Ajouter ou supprimer des
niveaux d'accès : un cadenas = sensible ou restreinte). Relevée le 11/10/2026.

**La lecture des dossiers n'est pas dans la demande** (décision du 11/10/2026) :
une autorisation « restreinte » impose un audit de sécurité annuel par un
laboratoire agréé (environ 500 € par an au minimum, plusieurs semaines,
acceptation non garantie). Elle reste fermée par défaut, ouverte au seul espace
de l'éditeur, avec l'avertissement.

## Où on en est

Fait le 11/10/2026, dans la console et la Search Console :

- les trois liens de la marque : accueil `https://node-os.fr`, confidentialité
  `/politique-confidentialite`, conditions `/conditions-generales` ;
- `https://node-os.fr/` ajouté à la **Search Console** et sa propriété validée
  par la balise de la page d'accueil (`src/app/page.tsx`, `verification.google` —
  **ne jamais la retirer**) ; plan du site envoyé (`sitemap.xml`) ;
- l'application passée de « Test » à **« En production »** : les autorisations
  accordées n'expirent plus au bout de sept jours ;
- les sept autorisations du tableau déclarées (sans `drive.readonly`), avec la
  justification en anglais des deux sensibles ;
- **la marque validée par Google et publiée** : le nom et le logo s'affichent sur
  son écran de consentement.

Dans le code, la politique de confidentialité a sa section « Les données reçues
de Google », avec l'engagement que Google demande (ses règles sur les données
des utilisateurs, « Limited Use »). Les tests `validation-google.test.mts`
gardent trois choses : cette section, la balise, et la liste des autorisations
que le code demande — une autorisation de plus doit d'abord être écrite dans la
politique et déclarée chez Google.

**Reste :** la vidéo de démonstration, puis l'envoi de la demande. Google
annonce ensuite « 3 à 5 jours ouvrés » pour des autorisations sensibles, et
écrit à `matthias.vandewalle@node-tech.eu` s'il lui manque quelque chose : la
demande est en pause tant qu'on ne lui répond pas.

À faire une fois de votre côté : **relier de nouveau** votre compte Google pour
l'agenda et les rendez-vous. Les autorisations données pendant le mode « Test »
gardent leur échéance de sept jours.

## La vidéo de démonstration

Ce que Google exige (relu le 11/10/2026) : une vidéo sur YouTube, visibilité
« Non répertoriée », qui montre l'écran de consentement de Google **en anglais**,
avec le nom de l'application, **l'adresse complète visible dans la barre du
navigateur** (elle porte l'identifiant de l'application,
`client_id=207246197464-…`), puis ce que NØDE OS fait de chaque autorisation
sensible. L'écran « Google hasn't verified this app » y apparaît : c'est normal
et Google demande de le montrer.

Deux à trois minutes suffisent. Avant de commencer : un rendez-vous d'essai
aujourd'hui dans votre Google Agenda, et deux contacts d'essai dans Google
Contacts.

1. Lancez l'enregistrement de l'écran (`Cmd + Maj + 5` → « Enregistrer la
   fenêtre », en gardant la barre d'adresse de Chrome dans l'image).
2. Ouvrez `https://node-tech.node-os.fr/ia/connecteurs`.
3. Tuile **« Vos rendez-vous »** → si elle est déjà active, « Cesser » d'abord →
   **« Afficher mes rendez-vous Google »**.
4. Sur l'écran de Google : cliquez dans la barre d'adresse, ajoutez `&hl=en` à
   la fin, validez — l'écran passe en anglais. Laissez la barre d'adresse
   visible deux secondes.
5. « Advanced » → « Go to node-os.fr » → l'écran « Node OS wants to access your
   Google Account » → cochez « View events on all your calendars » →
   « Continue ».
6. De retour dans NØDE OS : ouvrez l'accueil. Le bloc « Vos rendez-vous »
   montre le rendez-vous d'essai. C'est tout ce que l'autorisation sert à faire.
7. Retour aux connecteurs → tuile **« Vos contacts »** → « Importer vos
   contacts » depuis Google → même geste (`&hl=en`, « Advanced », « Continue »).
8. NØDE OS affiche votre carnet : cochez deux contacts → « Ajouter à mes
   pistes ». Montrez-les dans le CRM.
9. Arrêtez l'enregistrement. Sur YouTube : Créer → Importer une vidéo →
   visibilité **« Non répertoriée »**. Copiez le lien.

Puis, dans la console : Accès aux données → « Lien YouTube » → Save ; Centre de
validation → « Prepare for verification » → dans « Informations
supplémentaires », collez le texte ci-dessous → « Confirmer ».

```
The application interface is in French. In the video: "Vos rendez-vous" =
"Your appointments" (calendar.events.readonly); "Vos contacts" / "Importer vos
contacts" = "Import your contacts" (contacts.readonly); "Ajouter a mes pistes" =
"Add to my leads". The app also requests drive.readonly for a feature that is
closed by default and reserved to the publisher's own workspace; it is not part
of this request. Test account: the developer's own Google account.
```

## Si Google refuse ou demande autre chose

- **« Le nom de l'application ne correspond pas »** : la console dit « Node OS »,
  la page d'accueil « NØDE OS ». La validation automatique de la marque l'a
  accepté le 11/10 ; si un relecteur le relève, mettre « NØDE OS » dans la
  console (Branding), revalider la marque, republier.
- **Une autorisation de trop** : si Google relève que l'application demande
  aussi `drive.readonly`, répondre qu'elle est fermée par défaut et hors de la
  demande (texte ci-dessus) ; à défaut, la retirer du code le temps de la
  validation.
- **Un changement de marque est interdit pendant l'examen** : ne pas toucher au
  nom, au logo ni aux liens tant que la demande est en cours.
