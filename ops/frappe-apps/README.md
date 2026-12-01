# Applications Frappe maison

## `nodeos_sso`

Ouvre une session Frappe pour une identité **déjà vérifiée** par NØDE OS.
C'est la pièce qui rend possible la connexion par compte Google : Frappe
n'offre aucun moyen d'ouvrir une session sans mot de passe.

### Pourquoi une application sur disque

Un *Server Script* aurait évité l'installation, mais :

- il vit en base, donc **modifiable par tout System Manager** depuis le Desk —
  inacceptable pour un point d'entrée qui ouvre des sessions ;
- l'activer impose `server_script_enabled`, qui autorise l'exécution de code
  arbitraire par tout System Manager. **Nos Dirigeants ont ce rôle** : ce serait
  une élévation de privilèges offerte à chaque client.

### Installation sur un site existant

```bash
docker cp ops/frappe-apps/nodeos_sso crm-frappe-1:/home/frappe/frappe-bench/apps/nodeos_sso
docker exec -u root crm-frappe-1 chown -R frappe:frappe /home/frappe/frappe-bench/apps/nodeos_sso
docker exec crm-frappe-1 bash -lc "cd /home/frappe/frappe-bench && env/bin/pip install -e apps/nodeos_sso"
docker exec crm-frappe-1 bash -lc "cd /home/frappe/frappe-bench && bench --site <SITE> install-app nodeos_sso"
docker restart crm-frappe-1
```

⚠️  **Le redémarrage du conteneur est obligatoire.** Un `pkill -HUP` sur
gunicorn ne suffit pas : les workers gardent leur chemin d'import et répondent
`ModuleNotFoundError` sur **toutes** les requêtes, pas seulement les nôtres —
Frappe devient indisponible.

⚠️  `sites/apps.txt` n'a pas de retour à la ligne final. Y ajouter une ligne avec
`>>` colle le nom au précédent (`erpnextnodeos_sso`). Réécrire le fichier
entier.

### Nouveaux sites

Automatique : `SITE_APPS` (compose) et `ALLOWED_APPS` (provisionneur) incluent
`nodeos_sso`.

### La garde

`ouvrir_session` n'est appelable que par le compte de service
(`nodeos-service@nodeos.local`), vérifié sur `frappe.session.user` — jamais sur
un paramètre. Une méthode `@frappe.whitelist()` est sinon appelable par **tout
utilisateur connecté** : un salarié deviendrait son Dirigeant.

Refusés aussi : `Administrator`, `Guest`, les comptes désactivés et les
« Website User ».
