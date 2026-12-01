/**
 * NØDE OS — l'application de bureau, pour macOS et Windows.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'ELLE EST
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Une fenêtre sur le produit en ligne, pas une copie du produit. Elle ouvre
 * https://node-os.fr, garde la session d'un lancement à l'autre, rouvre la
 * dernière page, et ajoute ce qu'un onglet ne sait pas faire : une icône dans
 * le Dock ou la barre des tâches, des menus, une fenêtre à soi.
 *
 * Conséquence voulue : chaque livraison du produit est aussitôt dans
 * l'application, sans rien à mettre à jour sur les postes. L'application ne
 * change que pour ce qui touche au poste lui-même — menus, fenêtres, micro.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA RÈGLE DE SÉCURITÉ : LA FENÊTRE NE VA QUE SUR node-os.fr
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Une application qui suivrait n'importe quel lien deviendrait un navigateur
 * SANS BARRE D'ADRESSE : la personne ne verrait plus sur quel site elle tape
 * son mot de passe. Toute navigation hors de node-os.fr est donc annulée, et un
 * lien ordinaire est rouvert dans le navigateur du poste.
 *
 *   • La connexion Microsoft reste dans la fenêtre jusqu'au retour sur
 *     node-os.fr — y compris vers le fournisseur d'identité d'une entreprise
 *     fédérée (Okta, ADFS), vers lequel Microsoft redirige.
 *   • Le paiement Stripe part dans le navigateur : on paie là où l'on voit
 *     l'adresse et le cadenas.
 *   • La connexion Google est IMPOSSIBLE ici. La politique OAuth de Google
 *     interdit d'envoyer une demande de connexion vers un navigateur intégré à
 *     une application. L'application l'explique au lieu d'échouer en silence.
 */

import { app, BrowserWindow, Menu, dialog, session, shell } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const DOMAINE = "node-os.fr";
const ORIGINE_RACINE = `https://${DOMAINE}`;
const PAGE_CONNEXION = `${ORIGINE_RACINE}/login`;

function analyser(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Une page du produit : https, sur node-os.fr ou l'un de ses sous-domaines. */
function estDuProduit(url) {
  const u = analyser(url);
  return Boolean(u) && u.protocol === "https:" && (u.hostname === DOMAINE || u.hostname.endsWith(`.${DOMAINE}`));
}

/** L'espace d'une entreprise : un sous-domaine, pas la vitrine de la racine. */
function estUnEspace(url) {
  const u = analyser(url);
  return estDuProduit(url) && u.hostname !== DOMAINE && u.hostname !== `www.${DOMAINE}`;
}

function estConnexionMicrosoft(u) {
  return u.protocol === "https:" && (u.hostname === "login.microsoftonline.com" || u.hostname.endsWith(".microsoftonline.com"));
}

function ouvrirDansLeNavigateur(url) {
  const u = analyser(url);
  // ⚠️  `https:` et `mailto:` SEULEMENT. `shell.openExternal` sur un `file:` ou
  //     sur le protocole d'une autre application exécute ce qu'il désigne :
  //     c'est la faille la plus répandue des applications Electron.
  if (u && (u.protocol === "https:" || u.protocol === "mailto:")) void shell.openExternal(u.toString());
}

/* ─────────────────────── Ce que l'application retient ────────────────────── */

const cheminEtat = () => path.join(app.getPath("userData"), "etat.json");

function lireEtat() {
  try {
    return JSON.parse(readFileSync(cheminEtat(), "utf8"));
  } catch {
    return {};
  }
}

let etat = {};
let ecriture = null;

function retenir(modification) {
  etat = { ...etat, ...modification };
  if (ecriture) clearTimeout(ecriture);
  ecriture = setTimeout(() => {
    try {
      mkdirSync(app.getPath("userData"), { recursive: true });
      writeFileSync(cheminEtat(), JSON.stringify(etat));
    } catch {
      // Dossier en lecture seule ou disque plein : l'application s'ouvrira sur
      // la page de connexion au prochain lancement, rien de plus.
    }
  }, 500);
}

/**
 * La page à rouvrir au prochain lancement.
 *
 * ⚠️  Origine et chemin SEULEMENT, jamais la chaîne de requête. L'arrivée dans
 *     un espace passe par `/api/auth/sso/finish?ticket=…`, un ticket à usage
 *     unique : le retenir rouvrirait un ticket périmé, et l'écrirait en clair
 *     sur le disque. Et une route d'API n'est jamais une page à rouvrir.
 */
function retenirPage(url) {
  const u = analyser(url);
  if (!u || !estUnEspace(url)) return;
  if (u.pathname.startsWith("/api/") || u.pathname === "/login") return;
  retenir({ page: `${u.origin}${u.pathname}` });
}

/* ─────────────────────────────── La fenêtre ──────────────────────────────── */

function creerFenetre() {
  const fenetre = new BrowserWindow({
    width: etat.largeur ?? 1280,
    height: etat.hauteur ?? 820,
    minWidth: 380,
    minHeight: 560,
    title: "NØDE OS",
    backgroundColor: "#fafafa",
    show: false,
    autoHideMenuBar: true,
    icon: path.join(ICI, "..", "build", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: true,
    },
  });

  if (etat.agrandie) fenetre.maximize();
  fenetre.once("ready-to-show", () => fenetre.show());

  // La taille seulement, pas la position : un écran débranché depuis la
  // dernière fois rouvrirait la fenêtre hors de tout écran visible.
  const memoriserTaille = () => {
    if (fenetre.isFullScreen()) return;
    if (fenetre.isMaximized()) {
      retenir({ agrandie: true });
      return;
    }
    const [largeur, hauteur] = fenetre.getSize();
    retenir({ largeur, hauteur, agrandie: false });
  };
  fenetre.on("resize", memoriserTaille);
  fenetre.on("maximize", memoriserTaille);
  fenetre.on("unmaximize", memoriserTaille);

  const contenu = fenetre.webContents;
  contenu.on("did-navigate", (_evenement, url) => retenirPage(url));
  // Les écrans du produit changent de page sans recharger (navigation côté
  // client) : sans cet événement, on ne retiendrait que la première page.
  contenu.on("did-navigate-in-page", (_evenement, url) => retenirPage(url));

  contenu.on("did-fail-load", (_evenement, code, _description, url, principale) => {
    // -3 : navigation interrompue par une autre (redirection, clic) — pas une panne.
    if (!principale || code === -3 || !estDuProduit(url)) return;
    void fenetre.loadFile(path.join(ICI, "pages", "hors-ligne.html"), { query: { cible: url } });
  });

  void fenetre.loadURL(etat.page && estUnEspace(etat.page) ? etat.page : PAGE_CONNEXION);
  return fenetre;
}

/* ─────────────────────────── Garde de navigation ─────────────────────────── */

async function expliquerGoogle(contenu) {
  const options = {
    type: "info",
    buttons: ["Définir un mot de passe", "Fermer"],
    defaultId: 1,
    cancelId: 1,
    message: "La connexion avec Google n'est pas possible dans l'application",
    detail:
      "Google interdit la connexion à ses comptes depuis une application de bureau. " +
      "Connectez-vous ici avec votre adresse e-mail et votre mot de passe.\n\n" +
      "Si votre compte a été créé avec Google, il n'a peut-être pas encore de mot de passe : " +
      "« Définir un mot de passe » vous en fait choisir un, par e-mail.",
  };
  const fenetre = BrowserWindow.fromWebContents(contenu);
  const { response } = fenetre ? await dialog.showMessageBox(fenetre, options) : await dialog.showMessageBox(options);
  if (response === 0) void contenu.loadURL(`${ORIGINE_RACINE}/mot-de-passe-oublie`);
}

/** Posée sur CHAQUE contenu créé — fenêtre principale et fenêtres ouvertes depuis elle. */
function proteger(contenu) {
  // Vrai entre le départ vers Microsoft et le retour sur node-os.fr.
  let connexionMicrosoft = false;

  const decider = (evenement, urlDepreciee) => {
    const url = evenement.url ?? urlDepreciee;
    const u = analyser(url);
    if (!u) {
      evenement.preventDefault();
      return;
    }
    if (estDuProduit(url)) {
      connexionMicrosoft = false;
      return;
    }
    if (estConnexionMicrosoft(u)) {
      connexionMicrosoft = true;
      return;
    }
    // Une entreprise fédérée : Microsoft renvoie vers SON fournisseur
    // d'identité, qu'aucune liste ne peut connaître d'avance.
    if (connexionMicrosoft && u.protocol === "https:") return;

    evenement.preventDefault();
    if (u.hostname === "accounts.google.com") {
      void expliquerGoogle(contenu);
      return;
    }
    ouvrirDansLeNavigateur(url);
  };

  contenu.on("will-navigate", decider);
  // Les redirections du SERVEUR aussi : le bouton Google part de node-os.fr
  // puis redirige vers Google — un `will-navigate` seul ne le verrait pas.
  contenu.on("will-redirect", decider);
  contenu.on("will-attach-webview", (evenement) => evenement.preventDefault());

  contenu.setWindowOpenHandler(({ url }) => {
    // Un lien du produit ouvert « dans un nouvel onglet » : une fenêtre de
    // l'application, qui partage la session. Dans le navigateur, la personne
    // retomberait sur la page de connexion.
    if (estDuProduit(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1100,
          height: 800,
          autoHideMenuBar: true,
          backgroundColor: "#fafafa",
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false },
        },
      };
    }
    ouvrirDansLeNavigateur(url);
    return { action: "deny" };
  });
}

/* ─────────────────────────────── Permissions ─────────────────────────────── */

function reglerPermissions() {
  const ses = session.defaultSession;
  const AUTRES = new Set(["notifications", "clipboard-sanitized-write", "fullscreen"]);

  ses.setPermissionRequestHandler((contenu, permission, repondre, details) => {
    const origine = details.requestingUrl ?? contenu.getURL();
    if (!estDuProduit(origine)) {
      repondre(false);
      return;
    }
    if (permission === "media") {
      // Le micro — Sessions IA, la dictée —, jamais la caméra : aucun écran du
      // produit ne filme.
      const types = details.mediaTypes ?? [];
      repondre(types.length > 0 && types.every((type) => type === "audio"));
      return;
    }
    repondre(AUTRES.has(permission));
  });

  ses.setPermissionCheckHandler((_contenu, permission, origine, details) => {
    if (!estDuProduit(origine)) return false;
    if (permission === "media") return details?.mediaType !== "video";
    return AUTRES.has(permission);
  });
}

/* ─────────────────────────────────── Menus ───────────────────────────────── */

function construireMenu() {
  const mac = process.platform === "darwin";
  const active = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

  // Un raccourci vers un écran de l'espace courant — ou vers la connexion,
  // quand on n'est pas encore dans un espace.
  const aller = (chemin) => {
    const fenetre = active();
    if (!fenetre) return;
    const actuelle = fenetre.webContents.getURL();
    const origine = estUnEspace(actuelle) ? new URL(actuelle).origin : null;
    void fenetre.webContents.loadURL(origine ? `${origine}${chemin}` : PAGE_CONNEXION);
  };

  const modele = [
    ...(mac
      ? [
          {
            label: "NØDE OS",
            submenu: [
              { role: "about", label: "À propos de NØDE OS" },
              { type: "separator" },
              { role: "services", label: "Services" },
              { type: "separator" },
              { role: "hide", label: "Masquer NØDE OS" },
              { role: "hideOthers", label: "Masquer les autres" },
              { role: "unhide", label: "Tout afficher" },
              { type: "separator" },
              { role: "quit", label: "Quitter NØDE OS" },
            ],
          },
        ]
      : []),
    {
      label: "Fichier",
      submenu: [
        { label: "Tous mes logiciels", accelerator: "CmdOrCtrl+Shift+H", click: () => aller("/apps") },
        // Pas de raccourci vers un module encore « Bientôt » au catalogue : le
        // menu l'annoncerait à chaque utilisateur avant que le propriétaire ne
        // l'ait ouvert. Discussions y viendra le jour où il passe « active ».
        { type: "separator" },
        mac ? { role: "close", label: "Fermer la fenêtre" } : { role: "quit", label: "Quitter" },
      ],
    },
    {
      // ⚠️  Ce menu n'est pas décoratif : sur macOS, sans rôles « copier » et
      //     « coller » dans la barre de menus, Cmd+C et Cmd+V ne font RIEN dans
      //     l'application — y compris dans les champs de saisie.
      label: "Édition",
      submenu: [
        { role: "undo", label: "Annuler" },
        { role: "redo", label: "Rétablir" },
        { type: "separator" },
        { role: "cut", label: "Couper" },
        { role: "copy", label: "Copier" },
        { role: "paste", label: "Coller" },
        { role: "pasteAndMatchStyle", label: "Coller sans la mise en forme" },
        { role: "selectAll", label: "Tout sélectionner" },
      ],
    },
    {
      label: "Affichage",
      submenu: [
        { role: "reload", label: "Actualiser" },
        { role: "forceReload", label: "Actualiser sans le cache" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools", label: "Outils de développement" }]),
        { type: "separator" },
        { role: "resetZoom", label: "Taille réelle" },
        { role: "zoomIn", label: "Agrandir le texte" },
        { role: "zoomOut", label: "Réduire le texte" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Plein écran" },
      ],
    },
    {
      label: "Navigation",
      submenu: [
        {
          label: "Précédent",
          accelerator: mac ? "Cmd+[" : "Alt+Left",
          click: () => {
            const historique = active()?.webContents.navigationHistory;
            if (historique?.canGoBack()) historique.goBack();
          },
        },
        {
          label: "Suivant",
          accelerator: mac ? "Cmd+]" : "Alt+Right",
          click: () => {
            const historique = active()?.webContents.navigationHistory;
            if (historique?.canGoForward()) historique.goForward();
          },
        },
      ],
    },
    {
      label: "Fenêtre",
      submenu: [
        { role: "minimize", label: "Placer dans le Dock" },
        ...(mac
          ? [{ role: "zoom", label: "Agrandir" }, { type: "separator" }, { role: "front", label: "Tout ramener au premier plan" }]
          : [{ role: "close", label: "Fermer" }]),
      ],
    },
    {
      role: "help",
      label: "Aide",
      submenu: [
        { label: "Confiance et conformité", click: () => ouvrirDansLeNavigateur(`${ORIGINE_RACINE}/confiance`) },
        { label: "Le site de NØDE OS", click: () => ouvrirDansLeNavigateur(ORIGINE_RACINE) },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(modele));
}

/* ──────────────────────────────── Démarrage ──────────────────────────────── */

// Une seule instance : relancer l'application ramène la fenêtre existante au
// lieu d'en ouvrir une seconde sur la même session.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  etat = lireEtat();

  app.on("second-instance", () => {
    const fenetre = BrowserWindow.getAllWindows()[0];
    if (!fenetre) return;
    if (fenetre.isMinimized()) fenetre.restore();
    fenetre.focus();
  });

  app.on("web-contents-created", (_evenement, contenu) => proteger(contenu));

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.whenReady().then(() => {
    if (process.platform === "win32") app.setAppUserModelId("fr.node-os.desktop");
    app.setAboutPanelOptions({
      applicationName: "NØDE OS",
      applicationVersion: app.getVersion(),
      copyright: "© 2026 NØDE OS",
      website: ORIGINE_RACINE,
    });
    reglerPermissions();
    construireMenu();
    creerFenetre();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) creerFenetre();
    });
  });
}
