import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import {
  CHAPITRES,
  CONDITIONS,
  ECRANS_SANS_ETAPE,
  ETAPES,
  ecranDe,
  etapesDuParcours,
  type ConditionEtape,
  type EtapeAccompagnement,
} from "@/config/accompagnement";
import { planAllows, type PlanId } from "@/config/plans";
import { GUIDES } from "@/config/accompagnement-guides";
import { ALL_COURSES, exercicesDe } from "@/config/courses";
import { VISITES } from "@/config/visites";
import { RESSOURCES_ERP } from "@/config/erp";
import { RESSOURCES_CRM } from "@/config/crm";
import { RESSOURCES_RH } from "@/config/rh";
import { RESSOURCES_GANTT } from "@/config/gantt";

/**
 * L'accompagnement de la mise en route (sa demande du 19/10/2026) : ce qu'il
 * dit, ce qu'il montre, à qui.
 *
 * Une étape qui mène à un écran qui n'existe pas, cite un bouton d'un autre
 * temps ou promet une fonction fermée ferait l'inverse de ce qu'on lui demande :
 * le nouveau client suivrait la consigne, et se perdrait.
 */

const SRC = path.resolve(import.meta.dirname, "../src");
const lire = (f: string) => readFileSync(path.join(SRC, f), "utf8");
const texteDe = (e: EtapeAccompagnement) => [e.titre, e.pourquoi, ...e.gestes, ...(e.details ?? [])].join(" ");

/** Une adresse du produit a-t-elle sa page ? Les groupes `(shell)` ne comptent pas dans l'adresse. */
function pageExiste(href: string): boolean {
  const morceaux = href.split(/[?#]/)[0].split("/").filter(Boolean);
  const chercher = (dossier: string, reste: string[]): boolean => {
    if (reste.length === 0) return existsSync(path.join(dossier, "page.tsx"));
    for (const nom of readdirSync(dossier, { withFileTypes: true })) {
      if (!nom.isDirectory()) continue;
      const sous = path.join(dossier, nom.name);
      if (nom.name.startsWith("(") && chercher(sous, reste)) return true;
      if (nom.name === reste[0] && chercher(sous, reste.slice(1))) return true;
      if (/^\[[^\]]+\]$/.test(nom.name) && chercher(sous, reste.slice(1))) return true;
    }
    return false;
  };
  return chercher(path.join(SRC, "app"), morceaux);
}

const parcoursDe = (plan: PlanId, retires: string[] = [], conditions: ConditionEtape[] = []) =>
  etapesDuParcours((f) => planAllows(plan, f), retires, new Set(conditions)).map((e) => e.id);

describe("les étapes — leur forme", () => {
  test("des noms uniques, que la base accepte, et moins que ce qu'elle retient", () => {
    const ids = ETAPES.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length, "une étape en double");
    for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]{1,39}$/, id);
    assert.ok(ids.length <= 100, "la table retient 100 étapes cochées au plus");
  });

  test("⚠️  pas trop de texte : un titre et UNE phrase ; le détail se replie", () => {
    for (const e of ETAPES) {
      assert.ok(e.titre.length > 0 && e.titre.length <= 70, `${e.id} : titre de ${e.titre.length}`);
      assert.ok(e.pourquoi.length >= 40 && e.pourquoi.length <= 140, `${e.id} : « pourquoi » de ${e.pourquoi.length} caractères`);
      assert.ok(e.gestes.length >= 1 && e.gestes.length <= 6, `${e.id} : ${e.gestes.length} gestes`);
      assert.ok((e.details ?? []).length <= 4, `${e.id} : trop de détails`);
    }
  });

  test("une étape qui se lit seulement ne se constate pas ; les autres se constatent ou se cochent", () => {
    for (const e of ETAPES) if (e.lecture) assert.equal(e.constat, undefined, e.id);
  });

  test("le parcours s'ouvre sur la bienvenue et se ferme sur « Votre espace est prêt »", () => {
    assert.equal(ETAPES[0].id, "bienvenue");
    assert.equal(ETAPES[ETAPES.length - 1].id, "fin");
  });
});

describe("les étapes — ce qu'elles montrent", () => {
  test("chaque bouton mène à une page qui existe", () => {
    for (const e of ETAPES) if (e.ecran) assert.ok(pageExiste(e.ecran.href), `${e.id} : ${e.ecran.href} n'a pas de page`);
    assert.ok(pageExiste("/onboarding"), "« Importer un fichier » mène au paramétrage assisté");
  });

  test("⚠️  chaque étape où il y a quelque chose à faire a son « Montrez-moi »", () => {
    for (const e of ETAPES) {
      if (!e.lecture) assert.ok(GUIDES[e.id], `${e.id} : sans guide sur l'écran`);
    }
    // Un guide sans étape ne sert qu'aux exercices des formations : il doit y servir.
    const desExercices = new Set(ALL_COURSES.flatMap((c) => exercicesDe(c.course).map((x) => x.guide)));
    for (const id of Object.keys(GUIDES)) assert.ok(ETAPES.some((e) => e.id === id) || desExercices.has(id), `guide sans étape : ${id}`);
  });

  test("une fiche comptée dans le logiciel l'est dans un chapitre qui a ce logiciel", () => {
    // Un espace sans ERP n'a pas les types de fiches d'ERPNext : les compter y échouerait.
    for (const c of CHAPITRES) {
      for (const e of c.etapes) {
        if (e.constat && "frappe" in e.constat) assert.ok(c.feature, `${e.id} : compte « ${e.constat.frappe} » sans logiciel`);
      }
    }
  });

  test("« Importer un fichier » ne se propose que pour ce que le paramétrage assisté sait créer", () => {
    const importables = ETAPES.filter((e) => e.importer).map((e) => e.id).sort();
    assert.deepEqual(importables, ["articles", "clients", "fournisseurs", "salaries"]);
  });

  test("⚠️  rien de ce qui n'est pas ouvert à tous n'est promis", () => {
    const fermes = [/Outlook\.com|hotmail/i, /Dropbox/i, /OneDrive|Google Drive/i, /WhatsApp/i, /import des contacts/i, /Discussions/i, /\bcertifi/i];
    for (const e of ETAPES) for (const f of fermes) assert.ok(!f.test(texteDe(e)), `${e.id} : ${f}`);
  });

  test("les mots des boutons sont ceux des écrans — pas ceux d'une ancienne version", () => {
    const anciens = [/«\s*Créer\s*»/, /«\s*Nouveau\s*»/, /Attributions de congés/, /Organisations/, /\/app\//];
    for (const e of ETAPES) for (const a of anciens) assert.ok(!a.test(texteDe(e)) && !(e.ecran?.href ?? "").startsWith("/app/"), `${e.id} : ${a}`);
  });
});

describe("le parcours de chacun", () => {
  test("Essentiel : le CRM et l'assistant, sans l'ERP, les RH, les projets ni la messagerie", () => {
    const ids = parcoursDe("essentiel");
    for (const id of ["bienvenue", "equipe", "pistes", "affaires", "relances", "assistant", "fin"]) assert.ok(ids.includes(id), id);
    for (const id of ["entreprise", "clients", "salaries", "projets", "messagerie", "planning", "pointage", "autopilot"]) assert.ok(!ids.includes(id), id);
  });

  test("Starter : la gestion, les RH, les projets et la messagerie s'ajoutent — pas Autopilot", () => {
    const ids = parcoursDe("starter");
    for (const id of ["entreprise", "metier", "messagerie", "clients", "devis", "factures", "salaries", "conges", "pointage", "projets", "planning", "sessions"]) {
      assert.ok(ids.includes(id), id);
    }
    assert.ok(!ids.includes("autopilot"));
    assert.ok(parcoursDe("pro_business").includes("autopilot"));
  });

  test("un écran retiré par le métier retire son étape", () => {
    assert.ok(parcoursDe("starter").includes("articles"));
    assert.ok(!parcoursDe("starter", ["erp/articles"]).includes("articles"));
    assert.equal(ecranDe("/erp/articles?vue=liste"), "erp/articles");
  });

  test("une étape sous condition n'est proposée qu'à l'espace qui la remplit", () => {
    assert.ok(!parcoursDe("starter").includes("facturation-electronique"), "plateforme non branchée");
    assert.ok(parcoursDe("starter", [], ["plateforme-agreee"]).includes("facturation-electronique"));
    assert.ok(!parcoursDe("starter").includes("carrosserie"), "pas de dossiers véhicules hors carrosserie");
    assert.ok(parcoursDe("starter", [], ["dossiers-vehicules"]).includes("carrosserie"));
  });

  test("⚠️  la route tranche chaque condition — aucune ne reste à jamais fausse", () => {
    const route = lire("lib/accompagnement/parcours-de.ts");
    for (const c of CONDITIONS) assert.match(route, new RegExp(`remplies\\.add\\("${c}"\\)`), c);
    for (const e of ETAPES) if (e.seulementSi) assert.ok(CONDITIONS.includes(e.seulementSi), e.id);
    assert.match(route, /plateformeDisponible\(session\.tenantId\)/);
    assert.match(route, /marchesOuvertsA\(session\.tenantId\)/);
    assert.match(route, /aDesDossiers\(await metierDeLEntreprise\(session\.tenantId\)\)/);
  });

  test("le métier retire les étapes de ce qu'il n'affiche pas — et rien de ce qu'il garde", async () => {
    const { METIERS } = await import("@/config/metiers");
    const { ecransCaches } = await import("@/lib/metier/composition");
    for (const m of METIERS) {
      const ids = parcoursDe("starter", ecransCaches({ metier: m.id, ajoutes: [], retires: [] }), m.id.startsWith("carrosserie") ? ["dossiers-vehicules"] : []);
      const fabrique = ids.includes("ordres-fabrication");
      assert.equal(ids.includes("postes-travail"), fabrique, m.id);
      assert.equal(ids.includes("nomenclatures"), fabrique, m.id);
      for (const base of ["clients", "articles", "devis", "factures", "paiements", "factures-achat"]) assert.ok(ids.includes(base), `${m.id} : ${base}`);
    }
  });
});

describe("à qui, et où", () => {
  test("⚠️  le Dirigeant seulement, et pas avant le choix du forfait", () => {
    const route = lire("lib/accompagnement/parcours-de.ts");
    assert.match(route, /return session\.isManager && session\.plan !== "en_attente" && accompagnementOuvertA\(session\.tenantId\);/);
    // La route s'en sert, et s'en sert seule pour garder ses deux portes.
    assert.match(lire("app/api/accompagnement/route.ts"), /const ouvertA = accompagnementPour;/);
  });

  test("montée à la racine, sous la session — avant la visite guidée", () => {
    assert.match(lire("app/layout.tsx"), /<AuthProvider>[\s\S]*?<Accompagnement \/>[\s\S]*?<VisiteGuidee \/>[\s\S]*?<LanceurDeGuides \/>\s+<\/AuthProvider>/);
  });

  test("le réglage atteint le conteneur, et il est fermé dans le modèle", () => {
    for (const fichier of ["../../docker-compose.yml", "../../docker-compose.prod.yml"]) {
      assert.match(lire(fichier), /ACCOMPAGNEMENT_ESPACES: \$\{ACCOMPAGNEMENT_ESPACES:-\}/, fichier);
    }
    assert.match(lire("../../.env.example"), /^ACCOMPAGNEMENT_ESPACES=$/m);
  });

  test("jamais sur la borne de pointage ni sur le site public", () => {
    const fenetre = lire("components/accompagnement/accompagnement.tsx");
    const produit = fenetre.slice(fenetre.indexOf("const PRODUIT = ["), fenetre.indexOf("];", fenetre.indexOf("const PRODUIT = [")));
    assert.ok(!/"\/pointage"/.test(produit));
    assert.ok(!/"\/"(?!\w)/.test(produit.replace(/"\/[a-z]/g, "")));
  });
});

// ── Les guides : le voile et la bulle sur le vrai écran ─────────────────────

/** Tout le code de l'application, pour chercher où un repère est posé. */
function toutLeCode(dossier = SRC): string {
  return readdirSync(dossier, { withFileTypes: true })
    .map((f) => {
      const chemin = path.join(dossier, f.name);
      if (f.isDirectory()) return toutLeCode(chemin);
      // Le décor du témoin porte les mêmes repères : il ne doit pas cacher un
      // repère disparu d'un vrai écran. Les guides, eux, les NOMMENT : s'y
      // chercher, c'est se trouver soi-même.
      if (f.name.startsWith("temoin-") || f.name === "accompagnement-guides.ts") return "";
      return /\.(tsx|ts)$/.test(f.name) ? readFileSync(chemin, "utf8") : "";
    })
    .join("\n");
}

const RESSOURCES = [...RESSOURCES_ERP, ...RESSOURCES_CRM, ...RESSOURCES_RH, ...RESSOURCES_GANTT];

describe("les guides de l'accompagnement", () => {
  const code = toutLeCode();

  test("des noms à eux : jamais celui d'une visite, qui se proposerait d'elle-même", () => {
    for (const g of Object.values(GUIDES)) {
      assert.match(g.id, /^accompagnement-[a-z0-9-]+$/);
      assert.ok(!VISITES.some((v) => v.id === g.id), g.id);
    }
  });

  test("chaque guide commence sur une page qui existe", () => {
    for (const g of Object.values(GUIDES)) assert.ok(g.ouvre && pageExiste(g.ouvre), `${g.id} : ${g.ouvre}`);
  });

  test("⚠️  chaque bulle montre un repère posé sur l'écran — rien d'imaginé", () => {
    for (const g of Object.values(GUIDES)) {
      const ressource = RESSOURCES.find((r) => g.ouvre === `/${r.base}/${r.slug}`);
      for (const b of g.etapes) {
        for (const cible of typeof b.cible === "string" ? [b.cible] : (b.cible ?? [])) {
          const champ = /^champ-(.+)$/.exec(cible);
          const onglet = /^liste-onglet-(.+)$/.exec(cible);
          if (onglet) {
            // L'onglet d'état d'une liste : sa clé doit être celle d'un vrai onglet.
            assert.ok(code.includes("`liste-onglet-${onglet.cle}`"), "les onglets des listes portent leur repère");
            assert.ok(ressource?.filtreEtat?.onglets.some((o) => o.cle === onglet[1]), `${g.id} : pas d'onglet « ${onglet[1]} »`);
          } else if (champ) {
            // Les champs du formulaire portent `champ-<nom>` ; seuls les champs
            // DÉPLIÉS — ceux d'« Options » sont repliés à l'ouverture.
            assert.ok(ressource, `${g.id} : ${cible} hors d'une liste de gestion`);
            assert.ok(ressource.champs.some((c) => c.nom === champ[1]), `${g.id} : ${cible} n'est pas un champ déplié`);
          } else {
            assert.ok(
              code.includes(`"${cible}"`) || code.includes(`\`${cible.replace(/-[a-z-]+$/, "")}-\${`),
              `${g.id} : le repère ${cible} n'est posé nulle part`,
            );
          }
        }
      }
    }
  });

  test("⚠️  un champ montré se remplit : jamais « suivant » sur ce qu'il faut saisir", () => {
    // « suivant » laisse la cible sous la vitre : un champ montré ainsi ne se
    // remplit pas, et l'enregistrement qui suit est refusé.
    for (const g of Object.values(GUIDES)) {
      for (const b of g.etapes) {
        const c = typeof b.cible === "string" ? b.cible : "";
        if (/^champ-|lignes|contexte|saisie|-nom$|-champs$|creneau|vehicule|^entreprise-(siren|tva|coordonnees)$/.test(c)) {
          assert.notEqual(b.avance, "suivant", `${g.id} : ${c}`);
        }
      }
    }
  });

  test("« saisie » attend qu'on écrive : jamais dans un champ déjà rempli", () => {
    for (const g of Object.values(GUIDES)) {
      const ressource = RESSOURCES.find((r) => g.ouvre === `/${r.base}/${r.slug}`);
      for (const b of g.etapes) {
        const champ = typeof b.cible === "string" ? /^champ-(.+)$/.exec(b.cible) : null;
        if (b.avance !== "saisie" || !champ || !ressource) continue;
        const c = ressource.champs.find((x) => x.nom === champ[1])!;
        // Une date obligatoire est pré-remplie au jour même ; un défaut est déjà là.
        assert.ok(c.defaut === undefined && c.type !== "date", `${g.id} : ${b.cible} n'est pas vide à l'ouverture`);
      }
    }
  });

  test("des bulles courtes : un titre, une phrase", () => {
    for (const g of Object.values(GUIDES)) {
      assert.ok(g.etapes.length >= 1 && g.etapes.length <= 7, g.id);
      for (const b of g.etapes) {
        assert.ok(b.titre.length <= 32, `${g.id} : « ${b.titre} »`);
        assert.ok(b.texte.length <= 110, `${g.id} : bulle de ${b.texte.length} caractères`);
      }
    }
  });

  test("⚠️  le guide se joue même quand les visites guidées sont fermées à l'espace", () => {
    const fenetre = lire("components/accompagnement/accompagnement.tsx");
    assert.match(fenetre, /<MoteurDeVisite\s+visite=\{guide\}\s+directe/);
    assert.ok(!/suiviDesVisites|VISITES_GUIDEES_ESPACES/.test(fenetre));
  });
});

// ── Tout ce qui se renseigne a son étape ────────────────────────────────────

/** Les sous-dossiers d'une page (`app/erp/maintenance`…), sans les routes à paramètre. */
function pagesSous(dossier: string): string[] {
  return readdirSync(path.join(SRC, "app", dossier), { withFileTypes: true })
    .filter((f) => f.isDirectory() && !f.name.startsWith("[") && !f.name.startsWith("("))
    .map((f) => f.name);
}

describe("⚠️  tout ce qui se renseigne dans le logiciel a son étape — ou la raison de ne pas en avoir", () => {
  // Sa demande du 19/10/2026 : « qu'il permette de renseigner tout ce que doit
  // être fait dans le logiciel ». Un écran ajouté demain sans étape ni raison
  // fait échouer ce test.
  const ecrans = [
    ...RESSOURCES.map((r) => `${r.base}/${r.slug}`),
    ...pagesSous("erp").map((d) => `erp/${d}`),
    ...pagesSous("crm").map((d) => `crm/${d}`),
    ...pagesSous("gantt").map((d) => `gantt/${d}`),
    ...pagesSous("(shell)/settings").map((d) => `settings/${d}`),
    ...pagesSous("(shell)/ia").map((d) => `ia/${d}`),
    ...["mail", "sessions", "marketseek", "growth", "autopilot", "discussions", "conversation"],
  ];
  const couverts = new Set<string>();
  for (const e of ETAPES) {
    for (const href of [e.ecran?.href, GUIDES[e.id]?.ouvre]) {
      if (!href) continue;
      couverts.add(ecranDe(href));
      couverts.add(ecranDe(href).split("/")[0]);
    }
  }

  test("chaque écran : une étape, ou une raison écrite", () => {
    const orphelins = [...new Set(ecrans)].filter((e) => !couverts.has(e) && !(e in ECRANS_SANS_ETAPE));
    assert.deepEqual(orphelins, [], "écrans sans étape ni raison");
  });

  test("pas de raison pour un écran qui a son étape, ni pour un écran qui n'existe plus", () => {
    for (const e of Object.keys(ECRANS_SANS_ETAPE)) {
      assert.ok(ecrans.includes(e), `${e} : n'existe plus`);
      assert.ok(!couverts.has(e), `${e} : a déjà son étape`);
      assert.ok(ECRANS_SANS_ETAPE[e].length > 10 && ECRANS_SANS_ETAPE[e].length <= 140, e);
    }
  });

  test("les achats, le stock, la fabrication et le temps passé ont leurs étapes", () => {
    for (const id of ["factures-achat", "commandes", "commandes-fournisseur", "stock-initial", "postes-travail", "operations", "gammes", "nomenclatures", "ordres-fabrication", "notes-frais", "temps"]) {
      assert.ok(ETAPES.some((e) => e.id === id), id);
    }
  });
});
