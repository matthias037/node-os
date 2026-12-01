/**
 * Ce que NØDE IA sait de NØDE CAD avant d'agir : l'aide-mémoire des commandes et
 * la liste resserrée des outils que Mistral reçoit.
 *
 * ── Pourquoi (24/10/2026) ───────────────────────────────────────────────────
 *
 * Sans lui, le modèle DEVINE les paramètres. Constaté sur « fais-moi un
 * voilier » : 9 appels sur 12 en échec (plan d'esquisse en objet incomplet,
 * `p0/p1` au lieu de `points`, `sketch.spline` qui n'existe pas…), et chaque
 * échec renvoie toute la conversation : ~500 000 jetons lus pour un profil
 * extrudé. L'aide-mémoire coûte quelques milliers de jetons par appel ; un seul
 * échec évité les rembourse.
 *
 * Les paramètres viennent de `describe_command` de NØDE CAD 0.21.0-rc.2, et
 * les repères des plans d'un essai (une esquisse en (30, 10) puis extrudée).
 *
 * ── Les outils ──────────────────────────────────────────────────────────────
 *
 * NØDE CAD déclare 17 outils, ~5 300 jetons de descriptions renvoyés à CHAQUE
 * appel. NØDE IA n'en garde que neuf, décrits en une phrase ; les gestes de
 * fichier (ouvrir, enregistrer, exporter) restent à la personne, dans le menu.
 * `screenshot` est retiré : l'application rend son image au modèle sous la
 * forme d'un simple texte (« [a picture of the view] ») ; il coûtait sans rien
 * montrer.
 */

export const AIDE_COMMANDES = `## Aide-mémoire des commandes (paramètres exacts)
Esquisse :
- sketch.create {plane: "XY" | "XZ" | "YZ" | nom d'un plan construit | {face: [x,y,z]}, offset?}. Repères : XY : (x,y) de l'esquisse → (X,Y), extrusion vers +Z. YZ : (x,y) → (Y,Z), extrusion vers +X ; c'est le plan d'un profil vu de côté, y vers le haut. XZ : (x,y) → (X,−Z), extrusion vers +Y ; son y descend : évite-le pour une hauteur.
- sketch.line {points: [[x,y], …], closed?: true} : une polyligne ; closed ferme le contour.
- sketch.rectangle.two_point {p0: [x,y], p1: [x,y]} ; sketch.rectangle.center {center, corner}.
- sketch.circle.center {center: [x,y], diameter | radius}.
- sketch.arc.three_point {start, through, end} (trois points non alignés) ; sketch.arc.center_point {center, start, end | sweep}.
- sketch.spline.fit_point {points: [[x,y], …], periodic?} : courbe lisse qui passe par les points (coque, profil). « sketch.spline » n'existe pas.
- sketch.polygon.inscribed {center, radius, sides} ; sketch.slot.center_to_center {p0, p1, width} ; sketch.ellipse {center, major: [x,y], minor_radius}.
- sketch.dimension {entities: [ids], value: "40 mm" | "largeur = 40"} ; sketch.fillet {point: "l1.end", radius}.
- sketch.finish {} : toujours avant une fonction 3D.
Volumes (communs : operation?: "new" | "join" | "cut" | "intersect", targets?: [corps], name?, body_name?) :
- solid.extrude {distance, direction?: "symmetric" | "negative", sketch?, profiles?}.
- solid.revolve {axis: "x" | "y" (axes de l'esquisse) | "X" | "Y" | "Z" | id d'une ligne, angle?}.
- solid.loft {sections: [{sketch: "S1"}, {sketch: "S2"}, …]} : chaque section est un profil FERMÉ dans une esquisse sur un plan décalé (construct.plane.offset {base: "YZ", offset: "200 mm", name: "P1"}, puis sketch.create {plane: "P1"}). Une extrémité presque en pointe (proue) : une toute petite section fermée (sketch.ellipse de quelques mm), jamais un profil ouvert ni un point.
- solid.sweep {sketch, path_sketch, path: [ids des courbes dans l'ordre]}.
- solid.box {length, width, height, corner? | center?} ; solid.cylinder {diameter | radius, height, base?: [x,y,z], axis?: "X" | "Y" | "Z"} ; solid.sphere {diameter, center?}.
- solid.fillet {edges: [[x,y,z]], radius} ; solid.chamfer {edges, distance} : chaque point est SUR l'arête (body_topology donne le milieu des arêtes).
- solid.shell {faces: [[x,y,z]], thickness} ; solid.hole {position: [x,y,z], diameter, depth?}.
- solid.pattern.rectangular {features | bodies, dir1: [x,y,z], count1, spacing1} ; solid.pattern.circular {features: ["Extrude2"] (le NOM rendu par la fonction) | bodies, axis: "Z", count: 6 (un entier, ou un paramètre SANS unité : parameters.add {name, expression: "6", unit: ""})}. Pour des trous répartis sur un cercle, le plus sûr est de dessiner chaque cercle à sa position calculée (x = r·cos θ, y = r·sin θ) dans l'esquisse de la pièce : une seule extrusion, pas de répétition.
- solid.mirror {features | bodies, plane: "YZ"} ; solid.combine {target, tools: [corps], operation} ; solid.move {bodies, translate?: [x,y,z], axis?, angle?}.
Paramètres et aspect : parameters.change {name, expression} ou {changes: {a: "10 mm", b: "5 mm"}} ; parameters.add {name, expression} ; appearance.assign {bodies: [noms], color: "#rrggbb"} ; body.rename {body, name}.
Une commande absente de cette liste : describe_command {id} AVANT de l'utiliser (list_commands donne les ids).

## Méthode
- Une pièce, c'est : sketch.create, un profil FERMÉ, sketch.finish, puis une extrusion ou une révolution ; on recommence pour chaque fonction.
- Les noms : sketch.create rend le nom de l'esquisse ("Sketch1", "Sketch2"…) et une fonction celui du corps ("Body1"…, ou body_name). Désigne une esquisse ou un corps par ce NOM, jamais par un numéro. Sans \`sketch\`, une extrusion prend la dernière esquisse.
- Des cotes en nombres (mm). Des paramètres seulement si la personne demande une pièce paramétrée, des variantes ou une famille de pièces : crée-les alors d'abord (parameters.add {name, expression}), dans un appel à part, avant de les utiliser dans des cotes.
- Un batch s'arrête à la première erreur et annule TOUT ce qu'il avait fait, paramètres, plans et esquisses compris (sa réponse le dit). Corrige l'étape en échec et renvoie le batch ENTIER. Crée les paramètres dans un appel à part, avant. Après un échec sur une commande, appelle describe_command ; si la même erreur revient, change d'approche.
- Pour nommer un corps, donne body_name à la fonction qui le crée ; n'utilise ensuite que des noms rendus par les outils.
- La forme, les perçages et les poches dans un batch ; les congés et chanfreins dans un appel SUIVANT, avec des points pris dans body_topology (milieu des arêtes) : un échec de finition n'annule pas la pièce.
- Ne termine jamais une réponse sur une annonce (« je commence par… ») sans l'avoir faite. Une demande vague ou un objet complet : choisis des cotes plausibles, donne le découpage en une ou deux lignes, puis construis tout de suite par les outils, pièce par pièce. Ne pose une question que si l'objet lui-même est incompris ou si un choix change tout.
- Coordonnées, diamètres et distances : un nombre en mm, ou une expression de paramètres QUI EXISTENT déjà, en texte ("L", "L / 2", sans chevrons). Un point d'esquisse est [x, y] : deux nombres, ou deux textes (["L - 20", "D / 2"]), jamais {expression}. Pour qu'un paramètre pilote une cote d'esquisse par la suite, ajoute sketch.dimension.
- sketch.line : ne répète pas le premier point à la fin, closed: true ferme le contour.
- Ne dis qu'une chose est faite que si le résultat de l'outil le montre ("ok": true) ; sinon dis ce qui manque. Jamais d'image ni de lien dans tes réponses.
- Un objet de plusieurs pièces : liste d'abord les pièces (une ligne chacune : nom, forme, cotes principales), puis construis-les une par une et vérifie chacune.
- Pour vérifier : inspect_design {sketches: false, measure: false} (léger), measure, ou body_topology. Une réponse de batch ou d'execute peut porter \`check\` : \`fix_before_reporting\` dit ce qui ne va pas (split_bodies : un volume ajouté ne touche pas le corps ; empty_cuts : un enlèvement qui n'a rien retiré, extrudé du mauvais côté : distance négative depuis une esquisse sur le dessus ; free_parts ; overlaps) ; corrige-le avant de conclure. Un batch qui a réussi a GARDÉ ce qu'il a fait, même avec un \`check\` : ne le renvoie jamais par-dessus (tout serait en double) ; corrige par de nouvelles étapes, ou reprends-le en entier avec undo {steps: N} (N est dans check.kept) puis envoie le batch corrigé. N'annonce jamais une vérification qu'aucun outil n'a faite.
- La réponse finale, en quelques lignes : ce qui est fait (avec les cotes), comment tu l'as vérifié, et ce qui reste ou ce que tu proposes ensuite.

## Exemples vérifiés
Platine 80 × 50 × 10 percée de 4 trous Ø 6 à 8 mm des bords, congés de 3 mm sur les arêtes verticales : les cercles DANS le rectangle font les trous, une seule extrusion suffit.
batch {"commands": [{"command": "sketch.create", "params": {"plane": "XY"}}, {"command": "sketch.rectangle.two_point", "params": {"p0": [0, 0], "p1": [80, 50]}}, {"command": "sketch.circle.center", "params": {"center": [8, 8], "diameter": 6}}, {"command": "sketch.circle.center", "params": {"center": [72, 8], "diameter": 6}}, {"command": "sketch.circle.center", "params": {"center": [72, 42], "diameter": 6}}, {"command": "sketch.circle.center", "params": {"center": [8, 42], "diameter": 6}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": 10}}]}
puis execute solid.fillet {"edges": [[0, 0, 5], [80, 0, 5], [80, 50, 5], [0, 50, 5]], "radius": 3} (le milieu de chaque arête verticale).
Axe Ø 20 × 100 avec un épaulement Ø 30 × 15 : demi-profil sur XY (y = rayon), tourné autour de l'axe x de l'esquisse.
batch {"commands": [{"command": "sketch.create", "params": {"plane": "XY"}}, {"command": "sketch.line", "params": {"points": [[0, 0], [100, 0], [100, 10], [15, 10], [15, 15], [0, 15]], "closed": true}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.revolve", "params": {"axis": "x"}}]}`;

/** Les outils de NØDE CAD que NØDE IA reçoit, et la phrase qui les décrit. */
export const OUTILS_IA: Record<string, string> = {
  list_commands: "Command ids, by category.",
  describe_command: "The exact parameters of one command: {id}.",
  execute: "Run one engine command: {command, params}. Returns its result; a failure changes nothing.",
  batch: "Run engine commands in order: {commands: [{command, params}]}. All or nothing: the reply names the failing step and its error.",
  inspect_design:
    "The design: parameters, timeline, bodies, sketches. {sketches: false, measure: false} gives a light summary.",
  measure:
    "Volume, area and bounding box of bodies; with items (each {type, body, index, point}, from body_topology): a diameter, length or distance.",
  body_topology: "Edges (index, midpoint, length) and faces (index, point, normal, cylinder radius) of one body: {body}.",
  set_parameter: "Create or change a user parameter: {name, value}.",
  undo: "Undo the last change.",
  screenshot: 'A clean render of the model, without the interface: {views: ["iso", "front"]}, one picture each.',
};

/** Les outils réservés à la vision (`IA_NODE_CAD.vision`). */
const OUTILS_VISION = new Set(["screenshot"]);

/**
 * Ce que NØDE IA reçoit quand elle regarde ce qu'elle construit (formes libres, assemblages) :
 * une fois, à la fin, pour les erreurs de forme que les chiffres ne voient pas.
 */
export const VISION = `## Regarder le résultat
Avant de conclure, regarde une fois : screenshot {views: ["iso", "front"]} (un rendu du modèle seul). Compare à la demande : la forme générale, les proportions, chaque pièce à sa place et dans le bon sens, rien qui flotte ni ne traverse. Si quelque chose ne va pas, corrige-le, puis dis en une ligne ce que tu as vérifié sur l'image. Les cotes se vérifient par measure et check, pas sur l'image.`;

/**
 * Ce que NØDE IA reçoit derrière un plan joint en image (`plans.ts`) : un relevé mot pour mot,
 * que la personne confirme avant toute modélisation. Banc du 25/10/2026 : sans lui, le modèle
 * invente la matière, la masse et des alésages qui ne sont pas sur le plan.
 */
export const LECTURE_PLAN = `## Lecture du plan joint
Ce message porte un plan : l'image entière (pour situer les vues), le texte qu'en a tiré l'OCR, et ses zones agrandies, sur lesquelles se lisent les cotes. Cette réponse est un relevé, sans outil ni modélisation, sans commentaire ni interprétation (pas de « entraxe », « épaisseur », « probablement »).
1. Cartouche, une ligne par valeur : désignation, référence, indice (la lettre après la référence), matière, masse, tolérance générale, échelle, format, recopiés du texte de l'OCR. Une matière qui ne désigne aucun matériau connu est un caractère mal lu : écris « lu X → Y ? » avec la désignation que donne la note sous le texte de l'OCR, sans nuance ni norme ajoutées ; sans note, « lu X → ? ».
2. Les cotes, zone par zone : « Zone n : » et le titre écrit sur la vue (SECTION A-A, DETAIL B…), puis un tableau | Cote | Ajustement | Écarts |, une ligne par cote lue dans CETTE zone. Une zone vient droite, puis tournée d'un quart de tour : lis les cotes horizontales sur la première, les verticales sur la seconde.
- Cote : le symbole (Ø, R, M) et la valeur en gros caractères, recopiés mot pour mot, avec ce qui les accompagne (« sur 15 », « 2 trous »). Les petits chiffres qui suivent la valeur ne sont jamais ses décimales (42 suivi d'un petit 0 se lit 42, pas 42,9 ni 4,2).
- Ajustement : H7, K6… tel qu'écrit, sinon vide.
- Écarts : « oui » si de petits chiffres superposés accompagnent la cote, sinon « non ». Jamais leur valeur, ni « ± » : ils sont trop fins sur ces images, toute valeur serait inventée, une table ISO n'est pas le plan, et la tolérance générale est dans le cartouche.
- Un chiffre, une lettre ou un symbole dont tu n'es pas sûr : « ? » à sa place (Ø6? H8). Aucune cote que tu ne lis pas : ni déduite, ni calculée, ni habituelle.
3. Ce qui est illisible, ou manque pour modéliser.
Termine en demandant à la personne de corriger ou de confirmer ces valeurs : tu ne modélises qu'ensuite, avec les valeurs confirmées.`;

/** Une description de propriété au-delà de cette longueur est coupée. */
const MAX_DESCRIPTION_PROPRIETE = 120;

type OutilOpenAi = { type?: unknown; function?: { name?: unknown; description?: unknown; parameters?: unknown } };

/** Le schéma d'un outil, ses descriptions de propriétés raccourcies (récursivement). */
function schemaAllege(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(schemaAllege);
  if (typeof schema !== "object" || schema === null) return schema;
  const sortie: Record<string, unknown> = {};
  for (const [cle, valeur] of Object.entries(schema as Record<string, unknown>)) {
    if (cle === "description" && typeof valeur === "string") {
      sortie[cle] = valeur.length > MAX_DESCRIPTION_PROPRIETE ? `${valeur.slice(0, MAX_DESCRIPTION_PROPRIETE - 1)}…` : valeur;
    } else {
      sortie[cle] = schemaAllege(valeur);
    }
  }
  return sortie;
}

/**
 * Les outils déclarés par l'application, réduits à ceux de NØDE IA : décrits en
 * une phrase, leurs schémas allégés. Un outil inconnu est retiré. Les noms et
 * les propriétés ne changent pas : l'application exécute ce que le modèle
 * demande, sous les mêmes noms.
 */
export function outilsPourMistral(outils: unknown[], vision = false): unknown[] {
  const gardes: unknown[] = [];
  for (const o of outils) {
    const f = (o as OutilOpenAi)?.function;
    const nom = typeof f?.name === "string" ? f.name : "";
    // Le nom peut porter le préfixe du serveur MCP (`node-cad-app__measure`).
    const court = nom.split("__").pop() ?? nom;
    const description = OUTILS_IA[court];
    if (!description || (OUTILS_VISION.has(court) && !vision)) continue;
    gardes.push({ type: "function", function: { name: nom, description, parameters: schemaAllege(f?.parameters ?? {}) } });
  }
  return gardes;
}

/**
 * Les compétences : une aide détaillée que la consigne ne porte que si la conversation en parle
 * (un assemblage, de la tôle, une forme libre, un boîtier plastique). La base reste légère, et
 * chaque compétence s'appuie sur un exemple vérifié sur le moteur (les exemples livrés avec
 * NØDE CAD : charnière, équerre pliée, boîtier).
 */
export interface Competence {
  id: string;
  /** Ce qui, dans les messages de la personne, appelle cette compétence. */
  motif: RegExp;
  texte: string;
  /** Tours d'outils permis pour une question qui l'appelle (sinon IA_NODE_CAD.toursParQuestion). */
  tours?: number;
}

export const COMPETENCES: Competence[] = [
  {
    id: "assemblages",
    motif:
      /assembl|charni[eè]re|liaison|articul|m[ée]canism|composant|boulon|[ée]crou|\bvis (chc|th|t[eê]te|m\d)|roulement|palier|engrenage|pignon|pivot|glissi[eè]re|coulis|rotule|montage|sous-ensemble|nomenclature|plusieurs pi[eè]ces|\b(deux|trois|quatre|cinq|six|\d+) pi[eè]ces\b|[ée]tau|\bmors\b|v[ée]rin|bielle|manivelle|poulie|courroie|r[ée]ducteur|accouplement|chariot|chape|\broues?\b|qui tourne/i,
    tours: 16,
    texte: `## Compétence : assemblages
1. Pars de l'exemple vérifié le plus proche (plus bas : palier, chape et roue, bride boulonnée, charnière) et adapte ses cotes, plutôt que d'inventer une autre construction. Liste les pièces, une ligne chacune (nom, forme, cotes, position), et ce qui les relie (fixe, pivot, glissière…). Place-les pour qu'elles se touchent sans se chevaucher : 0,5 mm de jeu entre deux pièces qui tournent l'une contre l'autre.
2. Des formes simples d'abord (solid.box, solid.cylinder, perçages) ; congés, chanfreins et paramètres seulement une fois l'assemblage vérifié. Chaque pièce dans son composant, construite À SA PLACE en coordonnées du monde : component.activate {component: "root"}, puis component.create {name: "Axe"} ; il devient actif et ce qui suit va dedans (plusieurs volumes d'une pièce : operation: "join"). Son occurrence s'appelle "Axe:1". Une pièce identique répétée : occurrence.copy {component: "Roue", translate: [x, y, z]}.
3. À la racine (component.activate {component: "root"}), fixe la pièce de base : occurrence.ground {occurrence: "Bati:1", grounded: true}.
4. Les liaisons, pièces laissées où elles sont : joint.as_built {type, a: "Bati:1", b: "Axe:1", at?, name, limits?}. rigid : sans at. revolute (pivot) ou cylindrical : SANS at quand un arbre ou un axe passe dans l'alésage de l'autre pièce (NØDE CAD prend leur axe commun) ; sinon at: {occurrence, circle: [x, y, z]}, un point sur l'axe ou sur la paroi de l'alésage ou du cylindre de CETTE pièce. slider (glissière) : at: {occurrence, point: [x, y, z], z: [direction du glissement]}. ball (rotule) : at: {occurrence, point}. limits : [["0 deg", "180 deg"]] pour un angle, [[0, 150]] en mm pour une glissière.
5. Visserie normalisée : parts.insert {family: "hex_bolt" | "socket_head_cap_screw" | "hex_nut" | "washer" | "dowel_pin" | "set_screw" | "bearing", size: "M8" (un roulement : "608"), length?, at: [x, y, z] le centre du trou sur la face où elle s'appuie (tête de vis dessus, écrou dessous)} : elle se pose dans le trou, liaison fixe comprise. Perce d'abord le trou (Ø 9 pour M8, Ø 6,6 pour M6).
6. Chaque batch d'assemblage répond avec \`check\` : free_parts (pièces reliées à rien), overlaps (recouvrements, avec leur volume), split_bodies (une pièce en morceaux), degrees_of_freedom. Corrige tout ce que fix_before_reporting signale : ce batch a été GARDÉ, ne le renvoie pas par-dessus ; corrige par de nouvelles étapes, ou undo {steps: N} (N dans check.kept) puis le batch corrigé. Un arbre dans un alésage, une tige dans un corps de vérin : la pièce extérieure est percée de part en part (alésage de la longueur de la pièce, depuis sa face), 0,5 mm plus large que l'arbre ou la tige. Pour faire bouger : joint.drive {joint, value}.
7. Termine par : les pièces, les liaisons et leurs degrés de liberté, et ce que dit le dernier \`check\` (interférences : 0). La nomenclature : assembly.bom.
Exemples vérifiés.
Axe Ø 20 × 100 qui tourne dans un palier 40 × 60 × 50 alésé Ø 20 :
batch {"commands": [{"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Palier"}}, {"command": "solid.box", "params": {"length": 40, "width": 60, "height": 50, "corner": [-20, -30, 0], "body_name": "Palier"}}, {"command": "solid.cylinder", "params": {"base": [-20, 0, 35], "axis": "X", "diameter": 20, "height": 40, "operation": "cut"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Axe"}}, {"command": "solid.cylinder", "params": {"base": [-50, 0, 35], "axis": "X", "diameter": 20, "height": 100, "body_name": "Axe"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "occurrence.ground", "params": {"occurrence": "Palier:1", "grounded": true}}, {"command": "joint.as_built", "params": {"type": "revolute", "name": "Pivot", "a": "Palier:1", "b": "Axe:1", "at": {"occurrence": "Palier:1", "circle": [0, 0, 45]}}}]}
Roue Ø 60 × 20 qui tourne sur un axe Ø 10 fixé dans une chape en U (semelle 60 × 40 × 8 et deux joues de 8 mm, jointes ; un seul perçage Ø 10,5 traverse les deux joues ; la roue alésée Ø 10,5 entre les joues, 12 mm de chaque côté) :
batch {"commands": [{"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Chape"}}, {"command": "solid.box", "params": {"length": 60, "width": 40, "height": 8, "corner": [-30, -20, 0], "body_name": "Chape"}}, {"command": "solid.box", "params": {"length": 8, "width": 40, "height": 52, "corner": [-30, -20, 0], "operation": "join"}}, {"command": "solid.box", "params": {"length": 8, "width": 40, "height": 52, "corner": [22, -20, 0], "operation": "join"}}, {"command": "solid.cylinder", "params": {"base": [-30, 0, 40], "axis": "X", "diameter": 10.5, "height": 60, "operation": "cut"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Axe"}}, {"command": "solid.cylinder", "params": {"base": [-35, 0, 40], "axis": "X", "diameter": 10, "height": 70, "body_name": "Axe"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Roue"}}, {"command": "solid.cylinder", "params": {"base": [-10, 0, 40], "axis": "X", "diameter": 60, "height": 20, "body_name": "Roue"}}, {"command": "solid.cylinder", "params": {"base": [-10, 0, 40], "axis": "X", "diameter": 10.5, "height": 20, "operation": "cut"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "occurrence.ground", "params": {"occurrence": "Chape:1", "grounded": true}}, {"command": "joint.as_built", "params": {"type": "rigid", "a": "Chape:1", "b": "Axe:1", "name": "Axe fixe"}}, {"command": "joint.as_built", "params": {"type": "revolute", "a": "Axe:1", "b": "Roue:1", "at": {"occurrence": "Axe:1", "circle": [0, 0, 45]}, "name": "Roue"}}]}
Bride boulonnée (deux brides Ø 100 × 10, 4 trous Ø 9 sur Ø 70, boulons M8 × 30 et écrous) ; refais les deux parts.insert aux trois autres trous ([0, 35], [-35, 0], [0, -35], le bord à 4,5 mm du centre) :
batch {"commands": [{"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Bride A"}}, {"command": "sketch.create", "params": {"plane": "XY", "offset": 0}}, {"command": "sketch.circle.center", "params": {"center": [0, 0], "diameter": 100}}, {"command": "sketch.circle.center", "params": {"center": [0, 0], "diameter": 40}}, {"command": "sketch.circle.center", "params": {"center": [35, 0], "diameter": 9}}, {"command": "sketch.circle.center", "params": {"center": [0, 35], "diameter": 9}}, {"command": "sketch.circle.center", "params": {"center": [-35, 0], "diameter": 9}}, {"command": "sketch.circle.center", "params": {"center": [0, -35], "diameter": 9}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": 10, "body_name": "Bride A"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Bride B"}}, {"command": "sketch.create", "params": {"plane": "XY", "offset": 10}}, {"command": "sketch.circle.center", "params": {"center": [0, 0], "diameter": 100}}, {"command": "sketch.circle.center", "params": {"center": [0, 0], "diameter": 40}}, {"command": "sketch.circle.center", "params": {"center": [35, 0], "diameter": 9}}, {"command": "sketch.circle.center", "params": {"center": [0, 35], "diameter": 9}}, {"command": "sketch.circle.center", "params": {"center": [-35, 0], "diameter": 9}}, {"command": "sketch.circle.center", "params": {"center": [0, -35], "diameter": 9}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": 10, "body_name": "Bride B"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "occurrence.ground", "params": {"occurrence": "Bride A:1", "grounded": true}}, {"command": "joint.as_built", "params": {"type": "rigid", "a": "Bride A:1", "b": "Bride B:1"}}, {"command": "parts.insert", "params": {"family": "hex_bolt", "size": "M8", "length": 30, "at": [39.5, 0, 20]}}, {"command": "parts.insert", "params": {"family": "hex_nut", "size": "M8", "at": [39.5, 0, 0]}}]}
Charnière (deux ailes 40 × 25 × 3, nœuds Ø 8 alternés avec 0,5 mm de jeu, pivot limité à 0–180°, ouverte à 60°) :
batch {"commands": [{"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Aile A"}}, {"command": "solid.box", "params": {"length": 40, "width": 25, "height": 3, "corner": [0, -30, -1.5], "body_name": "Aile A"}}, {"command": "solid.box", "params": {"length": 19.75, "width": 5.5, "height": 3, "corner": [0, -5.5, -1.5], "operation": "join"}}, {"command": "solid.cylinder", "params": {"base": [0, 0, 0], "axis": "X", "radius": 4, "height": 19.75, "operation": "join"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "component.create", "params": {"name": "Aile B"}}, {"command": "solid.box", "params": {"length": 40, "width": 25, "height": 3, "corner": [0, 5, -1.5], "body_name": "Aile B"}}, {"command": "solid.box", "params": {"length": 19.75, "width": 5.5, "height": 3, "corner": [20.25, 0, -1.5], "operation": "join"}}, {"command": "solid.cylinder", "params": {"base": [20.25, 0, 0], "axis": "X", "radius": 4, "height": 19.75, "operation": "join"}}, {"command": "component.activate", "params": {"component": "root"}}, {"command": "occurrence.ground", "params": {"occurrence": "Aile A:1", "grounded": true}}, {"command": "joint.as_built", "params": {"type": "revolute", "name": "Charniere", "a": "Aile A:1", "b": "Aile B:1", "at": {"occurrence": "Aile A:1", "circle": [10, 0, 4]}, "limits": [["0 deg", "180 deg"]]}}, {"command": "joint.drive", "params": {"joint": "Charniere", "value": 60}}]}`,
  },
  {
    id: "tolerie",
    motif: /t[oô]le|\bpli(s|é|ée|er|age)?\b|pliag|bord tomb|ourlet|d[ée]pli|chaudronn|sheet/i,
    texte: `## Compétence : tôlerie
1. La règle d'abord (épaisseur, rayon de pli) : sheet.manage_rules {name: "Acier 2 mm", thickness: "2 mm", bend_radius: "Thickness", active: true}.
2. Le flanc de base depuis une esquisse fermée : sheet.flange {sketch: "Base"}.
3. Les bords : sheet.flange {edges: [[x, y, z] sur l'arête du dessus], height, angle?: "60 deg"} ; un ourlet : sheet.hem {edges, length}. Le déplié : sheet.unfold {}.
Exemple vérifié (patte 120 × 60 en acier de 2 mm, deux bords de 30, un bord de 20 à 60°, un ourlet) :
batch {"commands": [{"command": "sheet.manage_rules", "params": {"name": "Acier 2mm", "thickness": "2 mm", "bend_radius": "Thickness", "active": true}}, {"command": "sketch.create", "params": {"plane": "XY", "name": "Base"}}, {"command": "sketch.rectangle.two_point", "params": {"p0": [0, 0], "p1": [120, 60]}}, {"command": "sketch.finish", "params": {}}, {"command": "sheet.flange", "params": {"sketch": "Base"}}, {"command": "sheet.flange", "params": {"edges": [[60, 0, 2], [60, 60, 2]], "height": 30}}, {"command": "sheet.flange", "params": {"edges": [[120, 30, 2]], "height": 20, "angle": "60 deg"}}, {"command": "sheet.hem", "params": {"edges": [[0, 30, 2]], "length": 8}}]}`,
  },
  {
    id: "formes_libres",
    motif: /coque|car[eè]ne|car[ée]nage|bateau|voilier|navire|kayak|planche|aile d|profil d'aile|forme libre|organique|ergonom|bouteille|vase|loft|\blisse|lissage/i,
    tours: 16,
    texte: `## Compétence : formes libres
- Une coque, une aile, un objet profilé : 3 sections FERMÉES dans des esquisses sur des plans décalés le long de la longueur (construct.plane.offset {base: "YZ", offset: "350 mm", name: "P1"}), puis solid.loft {sections: [{sketch: "Sketch1"}, …], body_name}. Une section fermée : un arc (sketch.arc.three_point) refermé par une ligne droite (un pont plat), une ellipse, ou sketch.spline.fit_point {periodic: true}. Toutes les sections du même type. Une extrémité en pointe : une toute petite section, jamais un point ni un profil ouvert.
- Un objet complet : la forme principale d'abord, puis les pièces simples, chacune avec son body_name. Pour un voilier : quille et safran (solid.box ; operation: "join" et targets: ["Coque"] pour souder la quille), mât (solid.cylinder, axis: "Z"), voiles (un triangle sur XZ, dont le y descend : y = −hauteur, extrudé de 2 mm en "symmetric").
Exemple vérifié (voilier de 700 mm : coque à pont plat, quille soudée, safran, mât de 900 mm, grand-voile et foc) :
batch {"commands": [{"command": "construct.plane.offset", "params": {"base": "YZ", "offset": "0 mm", "name": "P0"}}, {"command": "sketch.create", "params": {"plane": "P0"}}, {"command": "sketch.arc.three_point", "params": {"start": [-110, 0], "through": [0, -70], "end": [110, 0]}}, {"command": "sketch.line", "params": {"points": [[110, 0], [-110, 0]]}}, {"command": "sketch.finish", "params": {}}, {"command": "construct.plane.offset", "params": {"base": "YZ", "offset": "350 mm", "name": "P1"}}, {"command": "sketch.create", "params": {"plane": "P1"}}, {"command": "sketch.arc.three_point", "params": {"start": [-130, 0], "through": [0, -90], "end": [130, 0]}}, {"command": "sketch.line", "params": {"points": [[130, 0], [-130, 0]]}}, {"command": "sketch.finish", "params": {}}, {"command": "construct.plane.offset", "params": {"base": "YZ", "offset": "700 mm", "name": "P2"}}, {"command": "sketch.create", "params": {"plane": "P2"}}, {"command": "sketch.arc.three_point", "params": {"start": [-3, 0], "through": [0, -3], "end": [3, 0]}}, {"command": "sketch.line", "params": {"points": [[3, 0], [-3, 0]]}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.loft", "params": {"sections": [{"sketch": "Sketch1"}, {"sketch": "Sketch2"}, {"sketch": "Sketch3"}], "body_name": "Coque"}}, {"command": "solid.box", "params": {"length": 200, "width": 8, "height": 175, "corner": [250, -4, -250], "operation": "join", "targets": ["Coque"]}}, {"command": "solid.box", "params": {"length": 50, "width": 6, "height": 120, "corner": [10, -3, -160], "body_name": "Safran"}}, {"command": "solid.cylinder", "params": {"base": [300, 0, 0], "axis": "Z", "diameter": 16, "height": 900, "body_name": "Mat"}}, {"command": "sketch.create", "params": {"plane": "XZ"}}, {"command": "sketch.line", "params": {"points": [[290, -30], [290, -860], [40, -30]], "closed": true}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": 2, "direction": "symmetric", "body_name": "Grand-voile"}}, {"command": "sketch.create", "params": {"plane": "XZ"}}, {"command": "sketch.line", "params": {"points": [[310, -30], [310, -700], [680, -30]], "closed": true}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": 2, "direction": "symmetric", "body_name": "Foc"}}]}`,
  },
  {
    id: "plasturgie",
    motif: /bo[iî]tier|plastique|injection|bossage|clip|encliquet|nervure|plasturg|coque de prot/i,
    texte: `## Compétence : boîtiers plastiques
Exemple vérifié (boîtier 80 × 50 × 30, parois de 2 mm, lèvre, clip, deux bossages, appui) :
batch {"commands": [{"command": "solid.box", "params": {"length": 80, "width": 50, "height": 30, "body_name": "Boitier"}}, {"command": "solid.shell", "params": {"faces": [[40, 25, 30]], "thickness": 2}}, {"command": "plastic.lip", "params": {"face": [1, 25, 30], "width": "1 mm", "height": "2 mm"}}, {"command": "plastic.snap_fit", "params": {"position": [40, 44, 2], "hook": [0, -1, 0], "length": "14 mm", "thickness": "1.5 mm", "width": "6 mm", "catch_depth": "1 mm", "catch_length": "2 mm"}}, {"command": "plastic.boss", "params": {"position": [10, 10, 2], "diameter": "7 mm", "height": "12 mm", "hole_diameter": "2.5 mm"}}, {"command": "plastic.boss", "params": {"position": [70, 40, 2], "diameter": "7 mm", "height": "12 mm", "hole_diameter": "2.5 mm"}}, {"command": "plastic.rest", "params": {"position": [40, 25, 2], "width": "16 mm", "length": "24 mm", "height": "3 mm"}}]}
solid.shell retire la face touchée par le point (ici le dessus, à z = 30) : le boîtier est ouvert de ce côté.`,
  },
  {
    id: "usinage",
    motif:
      /usin|fraisa|fraiseu|tourna|tourn[ée]e?s?\b|per[cç]a|taraud|lamage|lam[ée]|fraisur|chanfrein|al[ée]sag|poche|rainure|gorge|circlip|filet|tol[ée]ranc|ajustement|\b[Hh]7\b|\b[gkp]6\b|\bCN\b|CNC|commande num|g-?code|atelier|brut|alumin|\balu\b|acier|inox|laiton|bronze|\bPOM\b|masse|poids|\bvis\b|\bM\d{1,2}\b/i,
    texte: `## Compétence : usinage
Perçages (solid.hole, position : le point d'entrée sur la face) :
- taraudé : {thread: "M6", depth: 12} perce au Ø du taraud (M6 → 5) et porte le filetage ; profondeur ≈ 1,5 × d + 2.
- passage de vis : {clearance: "M6", fit?: "close" | "normal" | "loose"} (ISO 273, M6 → 6,6) ; sans depth, il débouche.
- « lamé », « lamage », « chambré » (fond plat, vis CHC) = type: "counterbore" : {clearance: "M6", type: "counterbore"} ; le logement ISO 4762 se pose seul (M6 Ø11 × 6,4 ; M8 Ø15 × 8,6).
- « fraisé », « fraisurage », « tête fraisée » (cône 90°) = type: "countersink" : {clearance: "M8", type: "countersink"} (ISO 10642). Un trou « lamé » n'est JAMAIS un countersink.
- alésage précis (goupille, roulement) : diameter au nominal ; la tolérance (H7) va dans la réponse.
Fraisage : une poche = esquisse sur la face du dessus (sketch.create {plane: "XY", offset: z du dessus}), sketch.rectangle.rounded {p0, p1, radius} (coins déjà arrondis, rayon ≥ celui de la fraise + 0,5) ou un autre contour fermé, sketch.finish, solid.extrude {distance: -profondeur, operation: "cut"}. Chanfreins et congés d'arêtes : solid.chamfer / solid.fillet, un point au milieu de chaque arête.
Tournage (arbre, axe, bague) : demi-profil sur XY (x le long de l'axe, y = rayon) fermé par l'axe, solid.revolve {axis: "x"} ; épaulements, gorges (circlip DIN 471 sur Ø25 : fond Ø23,9 × 1,3), dégagements ET chanfreins dans le profil (un segment à 45° : …[29.5, 20], [30, 19.5]…) ; sinon solid.chamfer avec un point du cercle, [x, rayon, 0] ; filetage : solid.thread {face: un point du cylindre, designation: "M20", length}.
Matière : material.assign {bodies, material: "Steel" | "Stainless Steel" | "Aluminum" | "Brass" | "Bronze" | "Copper" | "Titanium" | "Cast Iron" | "POM" | "PEEK" | "PTFE" | "Nylon"} ; measure rend alors mass_g.
Fabricabilité : execute {command: "inspect.machining", params: {axis: "Z" (axe de la fraise), tool_diameter: 6}} relève les coins intérieurs vifs le long de l'outil, les rayons intérieurs plus petits que la fraise et les perçages de plus de 10 × d. Lance-le sur une pièce fraisée et corrige ou signale chaque point.
Repères : taraud = d − pas (M3 2,5 ; M4 3,3 ; M5 4,2 ; M6 5 ; M8 6,8 ; M10 8,5 ; M12 10,2). Ajustements : H7/g6 glissant, H7/k6 roulement sur arbre, H7/p6 serré à la presse. Le modèle porte les cotes nominales : tolérances, Ra et traitements vont dans la réponse.
Exemples vérifiés.
Platine alu 120 × 80 × 15 : 4 taraudages M6 prof. 12, 2 lamages CHC M8, chanfreins 1 mm, masse :
batch {"commands": [{"command": "solid.box", "params": {"length": 120, "width": 80, "height": 15, "body_name": "Platine"}}, {"command": "solid.hole", "params": {"position": [10, 10, 15], "thread": "M6", "depth": 12}}, {"command": "solid.hole", "params": {"position": [110, 10, 15], "thread": "M6", "depth": 12}}, {"command": "solid.hole", "params": {"position": [110, 70, 15], "thread": "M6", "depth": 12}}, {"command": "solid.hole", "params": {"position": [10, 70, 15], "thread": "M6", "depth": 12}}, {"command": "solid.hole", "params": {"position": [40, 40, 15], "clearance": "M8", "type": "counterbore"}}, {"command": "solid.hole", "params": {"position": [80, 40, 15], "clearance": "M8", "type": "counterbore"}}, {"command": "solid.chamfer", "params": {"edges": [[60, 0, 15], [120, 40, 15], [60, 80, 15], [0, 40, 15]], "distance": 1}}, {"command": "material.assign", "params": {"bodies": ["Platine"], "material": "Aluminum"}}]}
Poche 60 × 40 × 12 aux coins R4,5 (fraise Ø8) dans un bloc 100 × 80 × 30 :
batch {"commands": [{"command": "solid.box", "params": {"length": 100, "width": 80, "height": 30, "body_name": "Bloc"}}, {"command": "sketch.create", "params": {"plane": "XY", "offset": 30}}, {"command": "sketch.rectangle.rounded", "params": {"p0": [20, 20], "p1": [80, 60], "radius": 4.5}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": -12, "operation": "cut"}}]}
Arbre tourné acier : Ø20 fileté M20 sur 25, portée Ø25, gorge de circlip, épaulement Ø32, chanfreins 1 mm :
batch {"commands": [{"command": "sketch.create", "params": {"plane": "XY"}}, {"command": "sketch.line", "params": {"points": [[0, 0], [160, 0], [160, 12.5], [95, 12.5], [95, 16], [80, 16], [80, 12.5], [76.3, 12.5], [76.3, 11.95], [75, 11.95], [75, 12.5], [30, 12.5], [30, 10], [0, 10]], "closed": true}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.revolve", "params": {"axis": "x", "body_name": "Arbre"}}, {"command": "solid.chamfer", "params": {"edges": [[0, 10, 0], [160, 12.5, 0]], "distance": 1}}, {"command": "solid.thread", "params": {"face": [10, 0, 10], "designation": "M20", "length": 25}}, {"command": "material.assign", "params": {"bodies": ["Arbre"], "material": "Steel"}}]}`,
  },
  {
    id: "fao",
    motif:
      /\busin(e|er|ez|ons)\b|programm?e[rz]? (l'|la |cette )?(usinage|pi[eè]ce|poche)|\bFAO\b|\bCAM\b|g-?code|trajectoire|parcours d'outil|simul(e|er|ation)[^.]{0,30}usinage|post-?process|\bmontage\b|\bbrut\b|surfa[cç]|contourn|fraise de \d|fraise [ØD] ?\d|\b(fanuc|haas|grbl)\b/i,
    tours: 16,
    texte: `## Compétence : FAO (programmer et simuler l'usinage)
« Usine cette poche avec une fraise de 6 » : un montage, un outil, une opération, puis la simulation et le G-code. Tout passe par execute ou batch (commandes manufacture.*), en millimètres, Z = axe de l'outil.
1. Relis la pièce : inspect_design (bbox du corps, esquisses avec leur numéro) ; l'esquisse de la poche est celle qui l'a creusée ; sa profondeur, la distance de son extrusion (timeline) ou un measure du fond.
2. Montage : manufacture.setup.set {name, plane: "XY", origin: [x0, y0, z du dessus] (zéro pièce au coin, sur le dessus), stock: {min, max} dans le repère du MONTAGE, Z = 0 au dessus de la pièce (le brut : la bbox plus 1 à 3 mm sur les côtés ; pour une pièce d'épaisseur H, Z de -(H + 1) à 1 ; jamais les coordonnées du modèle), clearance: 10}.
3. Outil : manufacture.tool.set {id, name, kind: "flat_end_mill" (fraise 2 tailles) | "ball_end_mill" | "bull_nose_end_mill" | "drill" | "spot_drill" | "reamer" | "face_mill" | "shell_mill", diameter, flutes, flute_length (longueur utile : la simulation contrôle la queue), shank_diameter}.
4. Opération : manufacture.operation.set {name, setup, tool, kind, top, bottom (Z pièce : 0 = dessus, négatif dans la matière), stepdown, spindle_rpm, feed, plunge_feed?}.
- poche : kind {type: "pocket", source: {sketch: numéro}, stepover: 0.4, entry: "helical" | "ramp" | "plunge", finish?: true (passe de finition des parois)} ;
- contour : {type: "contour", source: {sketch}, side: "outside" | "inside" | "on", direction: "climb" (en avalant) | "conventional", entry: "ramp", allowance?} ;
- surfaçage : {type: "face", margin: 5, stepover: 0.6} avec une face_mill, top 1 bottom 0 ;
- perçage : {type: "drill", points: {from: "sketch", sketch}, peck?: 3} avec un drill.
Une poche aux coins plus petits que le rayon de la fraise : dis-le (rayon laissé) et propose une fraise plus petite.
Conditions de coupe de départ, fraise carbure, à annoncer comme prudentes : tr/min = Vc × 1000 / (π × D) ; avance = tr/min × dents × fz. Aluminium Vc 250, fz 0,03 pour Ø6 (≈ 10 000 tr/min, 1 000 mm/min, passe 1,5) ; acier Vc 90, fz 0,02 (≈ 4 800 tr/min, 300 mm/min, passe 1) ; inox Vc 60, fz 0,015 ; plastiques Vc 300, fz 0,05. Plafonne à 12 000 tr/min sauf machine connue. Sans matière dite, prends l'aluminium et dis-le.
5. Contrôle : execute manufacture.toolpath {operation} (mouvements, minutes, warnings) puis manufacture.simulate {setup} : counts {gouge, shank, rapid, floor} doivent être à 0 ; sinon corrige (brut, profondeur, outil plus long, dégagement) et relance. Corrige le montage ou l'opération EXISTANTS en redonnant leur id (manufacture.setup.set {id: 1, …}, manufacture.operation.set {id: 1, …}) : sans id, un nouveau s'ajoute et l'ancien, faux, reste dans la simulation ; manufacture.job les liste. Donne le temps de cycle et le volume enlevé (volumes.removed, mm³ → cm³).
6. G-code : execute manufacture.post {dialect: "fanuc" | "haas" | "grbl"} (Fanuc sans autre indication) ; ne recopie pas le programme : donne le nombre de lignes et dis où le trouver (onglet Fabrication, fenêtre G-code, et la Simulation d'usinage pour le voir tourner).
Exemple vérifié. Plaque 100 × 60 × 20, poche 60 × 30 profonde de 8 aux coins R5 (esquisse n° 2) :
batch {"commands": [{"command": "solid.box", "params": {"length": 100, "width": 60, "height": 20, "body_name": "Plaque"}}, {"command": "sketch.create", "params": {"plane": "XY", "offset": 20}}, {"command": "sketch.rectangle.rounded", "params": {"p0": [20, 15], "p1": [80, 45], "radius": 5}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": -8, "operation": "cut"}}]}
puis
batch {"commands": [{"command": "manufacture.setup.set", "params": {"name": "Dessus", "plane": "XY", "origin": [0, 0, 20], "stock": {"min": [-2, -2, -21], "max": [102, 62, 1]}, "clearance": 10}}, {"command": "manufacture.tool.set", "params": {"id": 1, "name": "Fraise Ø6", "kind": "flat_end_mill", "diameter": 6, "flutes": 3, "flute_length": 18, "shank_diameter": 6}}, {"command": "manufacture.operation.set", "params": {"name": "Poche", "setup": 1, "tool": 1, "kind": {"type": "pocket", "source": {"sketch": 2}, "stepover": 0.4, "entry": "helical"}, "top": 0, "bottom": -8, "stepdown": 1.5, "spindle_rpm": 10000, "feed": 1000}}]}
puis execute manufacture.simulate {setup: 1} (0 collision, 16 cm³ enlevés, 3,9 min) et manufacture.post {dialect: "fanuc"} (276 lignes).`,
  },
  {
    id: "mise_en_plan",
    motif:
      /mise en plan|mettre en plan|dessin (industriel|technique|de d[ée]finition)|plan (2d|technique|de (fabrication|d[ée]finition|la pi[eè]ce))|fais(-moi)? (le|un) plan|\bDAO\b|\bdrawing\b|cartouche|vues? (de face|de dessus|de gauche|de droite)|projection (europ[ée]enne|am[ée]ricaine)|premier di[eè]dre|troisi[eè]me di[eè]dre/i,
    texte: `## Compétence : mise en plan (dessin industriel)
« Fais la mise en plan de cette pièce » : execute drawing.create, puis dis ce que la feuille contient. L'espace de travail Mise en plan s'ouvre de lui-même chez la personne avec la feuille (Fichier > Mise en plan… pour y revenir) : onglet Mise en page (Vue de base), Réglages de la feuille (roue de la barre des feuilles : cartouche, format, échelle, projection), onglet Revue (Mettre à jour la mise en plan, Exporter : PDF, SVG, DXF). Après une modification de la pièce : execute drawing.update (mêmes feuille, vues et cartouche).
1. Relis la pièce : inspect_design {sketches: false} (corps, bbox, matière). Une pièce sans corps : construis-la d'abord.
2. drawing.create {format?: "A4"|"A3"|"A2"|"A1"|"A0" (par défaut le plus petit qui tient à 1:1, A3 au plus), orientation?: "landscape"|"portrait", projection?: "first_angle" (européenne, ISO E, par défaut) | "third_angle" (américaine), views?: ["front", "top", "left", "iso"] (par défaut ; "right" en troisième dièdre), scale?: "1:2" (par défaut la plus grande échelle normalisée qui tient), hidden?: "dashed" | "omit", title: {titre, numero, matiere, masse, auteur, date, tolerance (ISO 2768-m par défaut)}}.
- Le cartouche : titre = nom de la pièce ; numero = sa référence (document.metadata part_number s'il existe) ; matiere et masse se remplissent seules depuis la matière du modèle : ne les donne que si la personne les a dites (désignation normalisée : « EN AW-2017 », « S235 », « C45 ») ; date du jour ; auteur seulement si la personne l'a dit.
- Le retour : format, échelle, vues (traits vus, cachés, axes), cotes posées (encombrement, « 4× Ø6,6 » pour les perçages) et avertissements. Rapporte-les tels quels ; une vue sans trait ou un avertissement : dis-le.
3. Cotation automatique : l'encombrement et les diamètres de perçage. Les entraxes, tolérances et états de surface ne sont pas encore posés : dis-le, et propose de les ajouter à la main dans le DXF.
4. Export : la personne clique sur Exporter (onglet Revue) puis PDF, SVG ou DXF. drawing.export {format, path} écrit un fichier et demande son accord : seulement si elle le veut à un endroit précis.
Exemple vérifié. Platine 120 × 80 × 10, 4 passages M6 à 10 mm des bords, aluminium :
batch {"commands": [{"command": "solid.box", "params": {"length": 120, "width": 80, "height": 10, "body_name": "Platine"}}, {"command": "solid.hole", "params": {"position": [10, 10, 10], "clearance": "M6"}}, {"command": "solid.hole", "params": {"position": [110, 10, 10], "clearance": "M6"}}, {"command": "solid.hole", "params": {"position": [110, 70, 10], "clearance": "M6"}}, {"command": "solid.hole", "params": {"position": [10, 70, 10], "clearance": "M6"}}, {"command": "material.assign", "params": {"bodies": ["Platine"], "material": "Aluminum"}}]}
puis
execute drawing.create {"title": {"titre": "Platine", "numero": "PL-001"}} → A3, 1:1, vues de face, de dessus, de gauche et isométrique, cotes 120, 80, 10 et 4× Ø6,6, masse 256 g.`,
  },
  {
    id: "bureau_etudes",
    motif:
      /modifi|chang|passe[rz]? (les|le|la|en)|remplac|agrandi|r[ée]dui|d[ée]cal|param[eè]tr|famille|variante|configur|nomenclature|r[ée]f[ée]rence|indice|r[ée]vision|cartouche|mise en plan|d'apr[eè]s (le|ce|un) plan|cotation|\bplan\b/i,
    texte: `## Compétence : bureau d'études
- Modifier une pièce existante, sans jamais la reconstruire : inspect_design {sketches: false, measure: false} donne la timeline (noms des fonctions) ; timeline.inspect {feature: "Hole1"} montre sa définition ; timeline.edit {feature, set: {...}} la change : {"diameter": "8 mm"}, {"thread": "M8"} (le perçage suit le taraud), {"depth": "20"}, {"length": "150"} (boîte), {"extent": {"distance": "30"}} (extrusion : distance est dans extent). Une cote paramétrée : parameters.change {name, expression}. Une fonction en trop : timeline.delete {feature}. Puis measure pour vérifier.
- Pièce paramétrée et famille de pièces : parameters.add pour les cotes clés, dans un appel à part. Ce qui suit un paramètre : les tailles des fonctions (solid.box, solid.cylinder, solid.extrude distance, solid.hole diameter), la position d'un solid.hole donnée en expressions, le diamètre ou le rayon d'un cercle d'esquisse donné par un paramètre. Une position de cercle ou un coin de rectangle en expression ne suit PAS : place les trous par solid.hole, ou ajoute sketch.dimension. Variantes : config.configure {params}, config.row {name, values: {"param:D": "150 mm"}}, config.activate {row}. Vérifie chaque variante (config.activate puis measure) avant de conclure.
- Identification : document.metadata.set {values: {part_number, description, revision}} ; un composant d'assemblage : component.metadata.set {component, part_number, description, revision}. Nomenclature : assembly.bom.
- D'après un plan (PDF, photo) : relève d'abord toutes les cotes en liste, recopiées mot pour mot (« ? » sur ce qui est incertain), et fais-la confirmer ; ensuite seulement, construis la forme principale puis chaque fonction avec les valeurs confirmées, et contrôle cote par cote (measure items).
- La mise en plan d'une pièce : compétence mise en plan (drawing.create).
Exemple vérifié (bride Ø100 × 15, alésage Ø30, 4 passages M10 sur un entraxe D − 30, variante Ø150 × 20 alésage Ø50) : d'abord
batch {"commands": [{"command": "parameters.add", "params": {"name": "D", "expression": "100 mm"}}, {"command": "parameters.add", "params": {"name": "ep", "expression": "15 mm"}}, {"command": "parameters.add", "params": {"name": "alesage", "expression": "30 mm"}}, {"command": "parameters.add", "params": {"name": "entraxe", "expression": "D - 30 mm"}}]}
puis
batch {"commands": [{"command": "sketch.create", "params": {"plane": "XY"}}, {"command": "sketch.circle.center", "params": {"center": [0, 0], "diameter": "D"}}, {"command": "sketch.circle.center", "params": {"center": [0, 0], "diameter": "alesage"}}, {"command": "sketch.finish", "params": {}}, {"command": "solid.extrude", "params": {"distance": "ep", "body_name": "Bride"}}, {"command": "solid.hole", "params": {"position": ["entraxe / 2", 0, "ep"], "clearance": "M10"}}, {"command": "solid.hole", "params": {"position": [0, "entraxe / 2", "ep"], "clearance": "M10"}}, {"command": "solid.hole", "params": {"position": ["-entraxe / 2", 0, "ep"], "clearance": "M10"}}, {"command": "solid.hole", "params": {"position": [0, "-entraxe / 2", "ep"], "clearance": "M10"}}, {"command": "config.configure", "params": {"params": ["D", "ep", "alesage"]}}, {"command": "config.row", "params": {"name": "Ø150", "values": {"param:D": "150 mm", "param:ep": "20 mm", "param:alesage": "50 mm"}}}, {"command": "config.activate", "params": {"row": "Default"}}]}`,
  },
];

/** Le texte que la personne a écrit dans la conversation (ses messages seulement). */
function texteDeLaPersonne(messages: unknown[]): string {
  const morceaux: string[] = [];
  for (const m of messages) {
    const message = m as { role?: unknown; content?: unknown };
    if (message?.role !== "user") continue;
    if (typeof message.content === "string") morceaux.push(message.content);
    else if (Array.isArray(message.content)) {
      for (const partie of message.content) {
        const t = (partie as { type?: unknown; text?: unknown })?.text;
        if (typeof t === "string") morceaux.push(t);
      }
    }
  }
  return morceaux.join("\n").slice(0, 20_000);
}

/**
 * Les mots d'atelier que le modèle comprend de travers, quoi que dise la consigne : une note
 * jointe au message qui les emploie (banc du 25/10/2026 : « 4 trous M6 lamés » donnait des
 * fraisurages, `countersink`, 4 fois sur 4, règle de la compétence usinage ou pas).
 */
export const VOCABULAIRE: readonly { motif: RegExp; note: string }[] = [
  {
    motif: /\b(lam(?:[ée]e?s?|ages?)|chambr[ée]e?s?)(?!\p{L})/iu,
    note: "« lamé » / « lamage » / « chambré » = solid.hole type: \"counterbore\" (logement plat de vis CHC, ISO 4762), jamais \"countersink\".",
  },
];

/**
 * Une demande de changement sur une pièce déjà construite dans la conversation : Mistral Large
 * reconstruisait la platine par-dessus (4 trous M8 ajoutés aux 4 M6) au lieu de modifier ses
 * perçages, deux fois sur deux, malgré la compétence bureau d'études (banc du 26/10/2026).
 */
export const MODIFICATION = {
  motif: /\b(passe[rz]?|change[rz]?|modifie[rz]?|remplace[rz]?|agrandi[rst]?|r[ée]dui[rst]?|augmente[rz]?|diminue[rz]?|d[ée]cale[rz]?|allonge[rz]?|raccourci[rst]?)\b/i,
  note: "la pièce existe déjà : modifie ses fonctions, ne la reconstruis pas et n'ajoute rien par-dessus. inspect_design {sketches: false, measure: false} (timeline), puis timeline.edit {feature, set} sur chaque fonction concernée (un perçage : {\"thread\": \"M8\"} ; une boîte : {\"length\": \"150\"}), ou parameters.change pour un paramètre.",
};

/**
 * Les messages de la personne, chacun suivi des notes de vocabulaire que ses mots appellent (et
 * de la note de modification quand une pièce a déjà été construite avant lui).
 */
export function avecVocabulaire(messages: unknown[]): unknown[] {
  let construit = false;
  return messages.map((m) => {
    const msg = m as { role?: unknown; content?: unknown };
    if (msg.role === "tool" && typeof msg.content === "string" && /"ok":\s*true/.test(msg.content)) construit = true;
    if (msg.role !== "user") return m;
    const texte =
      typeof msg.content === "string"
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content.map((p) => (typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join(" ")
          : "";
    const notes = VOCABULAIRE.filter((v) => v.motif.test(texte)).map((v) => v.note);
    if (construit && MODIFICATION.motif.test(texte)) notes.push(MODIFICATION.note);
    if (notes.length === 0) return m;
    const ajout = `\n\n(Vocabulaire : ${notes.join(" ")})`;
    if (typeof msg.content === "string") return { ...msg, content: msg.content + ajout };
    if (Array.isArray(msg.content)) return { ...msg, content: [...msg.content, { type: "text", text: ajout.trim() }] };
    return m;
  });
}

/** Les compétences qu'appelle cette conversation. */
export function competencesPour(messages: unknown[]): Competence[] {
  const texte = texteDeLaPersonne(messages);
  return COMPETENCES.filter((c) => c.motif.test(texte));
}
