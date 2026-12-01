/**
 * Illustrations de la page publique.
 *
 * ── Un schéma doit expliquer, pas décorer ───────────────────────────────────
 *
 * Chacune de ces figures dit une chose qu'une phrase mettrait trois lignes à
 * dire : le chemin d'un devis, l'isolement des bases, la différence entre cinq
 * outils reliés à la main et un seul. Une illustration qui n'apprend rien
 * alourdit la page — mieux vaut du texte.
 *
 * ── Pourquoi du SVG écrit à la main ─────────────────────────────────────────
 *
 * Pas de banque d'images : les photos d'ambiance sont sous licence, datées, et
 * ne montrent jamais le produit. Du SVG en `currentColor` suit la couleur du
 * texte, pèse quelques centaines d'octets, reste net à tout zoom, et se relit.
 */

/**
 * Cinq outils reliés à la main, contre une seule base.
 *
 * C'est l'argument central du produit. Le montrer épargne le paragraphe qui
 * l'explique — et il se comprend avant d'être lu.
 */
export function AvantApres({ className = "" }: { className?: string }) {
  const outils = ["CRM", "Devis", "Compta", "RH", "Planning"];
  return (
    <figure className={className}>
      <svg
        viewBox="0 0 520 210"
        role="img"
        aria-label="À gauche, cinq outils séparés reliés par des flèches en tous sens. À droite, les cinq mêmes posés sur une base commune."
        className="w-full"
      >
        {/* ── Avant : cinq îlots, et les liaisons qu'il faut tenir ────────── */}
        <text x="0" y="14" className="fill-current text-[11px] opacity-45">
          Cinq abonnements
        </text>
        {[
          [22, 46],
          [128, 34],
          [96, 108],
          [18, 140],
          [140, 150],
        ].map(([x, y], i) => (
          <g key={outils[i]}>
            <rect
              x={x}
              y={y}
              width="74"
              height="34"
              rx="7"
              className="fill-none stroke-current opacity-35"
              strokeWidth="1"
            />
            <text
              x={x + 37}
              y={y + 22}
              textAnchor="middle"
              className="fill-current text-[10px] opacity-70"
            >
              {outils[i]}
            </text>
          </g>
        ))}
        {/* Les liaisons : nombreuses, croisées, et à maintenir une par une. */}
        <g className="stroke-current opacity-25" strokeWidth="1" fill="none">
          <path d="M96 63 L128 51" strokeDasharray="3 3" />
          <path d="M59 80 L96 108" strokeDasharray="3 3" />
          <path d="M165 68 L133 108" strokeDasharray="3 3" />
          <path d="M96 142 L92 157" strokeDasharray="3 3" />
          <path d="M170 142 L177 150" strokeDasharray="3 3" />
          <path d="M55 140 L59 80" strokeDasharray="3 3" />
        </g>

        {/* ── Après : les mêmes, sur une base ─────────────────────────────── */}
        <text x="300" y="14" className="fill-current text-[11px] opacity-45">
          Un seul outil
        </text>
        {outils.map((o, i) => (
          <g key={`a-${o}`}>
            <rect
              x={300}
              y={34 + i * 25}
              width="200"
              height="19"
              rx="4"
              className="fill-none stroke-current opacity-35"
              strokeWidth="1"
            />
            <text
              x={310}
              y={47 + i * 25}
              className="fill-current text-[10px] opacity-70"
            >
              {o}
            </text>
          </g>
        ))}
        {/* La base commune : le seul trait plein, et le seul en carmin. */}
        <rect
          x="300"
          y="166"
          width="200"
          height="22"
          rx="5"
          className="fill-[var(--color-accent)]"
          opacity="0.12"
        />
        <rect
          x="300"
          y="166"
          width="200"
          height="22"
          rx="5"
          className="fill-none stroke-[var(--color-accent)]"
          strokeWidth="1.2"
        />
        <text
          x="400"
          y="181"
          textAnchor="middle"
          className="fill-[var(--color-accent)] text-[10px] font-medium"
        >
          Vos données, une seule fois
        </text>
        {/* Les liaisons deviennent inutiles : un simple filet vertical. */}
        <path
          d="M296 44 L296 166"
          className="stroke-[var(--color-accent)]"
          strokeWidth="1"
          opacity="0.35"
          fill="none"
        />
      </svg>
    </figure>
  );
}

/**
 * Le chemin d'un devis, du CRM à l'écriture comptable.
 *
 * Montre que rien n'est ressaisi — l'argument que « sans double saisie » énonce
 * sans le démontrer.
 */
export function CheminDevis({ className = "" }: { className?: string }) {
  const etapes = ["Affaire", "Devis", "Facture", "Écriture", "FEC"];
  return (
    <figure className={className}>
      <svg
        viewBox="0 0 520 92"
        role="img"
        aria-label="Un devis né dans une affaire devient facture, puis écriture comptable, puis ligne d'export FEC, sans ressaisie."
        className="w-full"
      >
        {etapes.map((e, i) => {
          const x = i * 106;
          return (
            <g key={e}>
              <rect
                x={x}
                y="24"
                width="88"
                height="34"
                rx="7"
                className="chemin-etape fill-none stroke-current opacity-35"
                strokeWidth="1"
                // L'étape s'allume à son tour : le document avance (globals.css).
                style={{ animationDelay: `${i * 0.7}s` }}
              />
              <text
                x={x + 44}
                y="45"
                textAnchor="middle"
                className="fill-current text-[11px] opacity-80"
              >
                {e}
              </text>
              {i < etapes.length - 1 ? (
                <>
                  <path
                    d={`M${x + 88} 41 L${x + 100} 41`}
                    className="chemin-fleche stroke-[var(--color-accent)]"
                    style={{ animationDelay: `${i * 0.7 + 0.35}s` }}
                    strokeWidth="1.2"
                    fill="none"
                  />
                  <path
                    d={`M${x + 97} 38 L${x + 101} 41 L${x + 97} 44 Z`}
                    className="fill-[var(--color-accent)]"
                  />
                </>
              ) : null}
            </g>
          );
        })}
        <text x="0" y="80" className="fill-current text-[10px] opacity-45">
          Aucune ressaisie entre deux étapes : c&apos;est le même document qui
          avance.
        </text>
      </svg>
    </figure>
  );
}

/**
 * L'isolement des données, barrière par barrière.
 *
 * Un dirigeant qui confie sa comptabilité veut savoir ce qui sépare ses données
 * de celles du voisin. La figure le MONTRE : son espace et celui d'une autre
 * entreprise, côte à côte, chacun avec son adresse et sa base, et entre les deux
 * le cloisonnement que le moteur applique à chaque lecture.
 *
 * ── Refaite le 23/10/2026 ───────────────────────────────────────────────────
 *
 * Demande de Matthias : les schémas « font vraiment générés par IA ». L'ancienne
 * figure emboîtait trois rectangles autour d'une pastille rose : rien n'y
 * montrait le voisin, qui est pourtant toute la question. Elle est désormais en
 * HTML plutôt qu'en SVG : ses libellés gardent leur taille au téléphone, où le
 * texte d'un `viewBox` fixe descendait sous 7 px (brief § 4).
 *
 * Ce qui est vrai : chaque entreprise a son sous-domaine de node-os.fr et son
 * propre site ERPNext, donc sa propre base ; les tables communes du launcher
 * sont cloisonnées par la sécurité au niveau des lignes de PostgreSQL ; les
 * serveurs sont en France (`config/legal.ts`).
 */
export function Isolement({ className = "" }: { className?: string }) {
  const espace = (vous: boolean) => (
    <div
      className={`min-w-0 rounded-2xl border p-3.5 text-left ${
        vous ? "border-line-strong bg-surface" : "border-dashed border-line opacity-60"
      }`}
    >
      <p className="text-[12.5px] font-medium">{vous ? "Votre entreprise" : "Une autre entreprise"}</p>
      <p className="mt-2.5 flex items-baseline gap-1.5 rounded-md border border-line bg-canvas px-2 py-1 text-[11px] opacity-80">
        <span className="font-mono text-[10px] opacity-60">1</span>
        <span className="min-w-0 [overflow-wrap:anywhere]">{vous ? "atelier-du-pont.node-os.fr" : "voisine.node-os.fr"}</span>
      </p>
      <div className="mt-2 rounded-lg border border-line px-2 py-2">
        <p className="flex items-center gap-1.5 text-[11px] opacity-80">
          <span className="font-mono text-[10px] opacity-60">2</span>
          Sa propre base de données
        </p>
        <p
          className={`mt-2 rounded-md px-2 py-2 text-center text-[11.5px] font-medium ${
            vous
              ? "bg-[color-mix(in_oklab,var(--color-accent)_9%,transparent)] text-[var(--color-accent-strong)]"
              : "bg-surface-2"
          }`}
        >
          {vous ? "Vos données" : "Les siennes"}
        </p>
      </div>
    </div>
  );

  return (
    <figure
      role="img"
      aria-label="Trois barrières séparent les données d'une entreprise de celles des autres : son adresse, sa base de données, et un cloisonnement appliqué par le moteur à chaque lecture. Les serveurs sont en France."
      className={className}
    >
      <div aria-hidden className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2.5 sm:gap-4">
        {espace(true)}
        {/* La paroi : le cloisonnement que le moteur applique à chaque lecture. */}
        <div className="flex flex-col items-center">
          <span className="w-px flex-1 border-l border-dashed border-line-strong" />
          <span className="my-2 grid size-7 place-items-center rounded-full border border-line-strong bg-surface font-mono text-[10px]">
            3
          </span>
          <span className="w-px flex-1 border-l border-dashed border-line-strong" />
        </div>
        {espace(false)}
      </div>
      <figcaption aria-hidden className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[12px] opacity-70">
        <span>
          <span className="font-mono text-[10.5px]">1</span> une adresse à vous
        </span>
        <span>
          <span className="font-mono text-[10.5px]">2</span> une base à vous
        </span>
        <span>
          <span className="font-mono text-[10.5px]">3</span> le moteur vérifie chaque lecture
        </span>
        <span>serveurs en France</span>
      </figcaption>
    </figure>
  );
}
