import type { Capture } from "@/config/pages-logiciels";

/**
 * Une vraie capture du logiciel, dans un cadre de navigateur (21/10/2026).
 *
 * Les écrans dessinés en code disent ce que fait le logiciel ; une capture
 * prouve qu'il le fait. Prises sur l'espace de démonstration, avec ses données
 * fictives — c'est dit sous l'image, pour qu'aucun nom d'entreprise n'y passe
 * pour un client.
 */
export function CaptureReelle({ capture, className = "" }: { capture: Capture; className?: string }) {
  return (
    <figure className={`min-w-0 ${className}`}>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_30px_70px_-40px_rgba(16,24,40,0.45)]">
        <div aria-hidden className="flex items-center gap-1.5 border-b border-line bg-surface-2 px-3.5 py-2.5">
          <span className="size-2.5 rounded-full bg-[#ff5f57]" />
          <span className="size-2.5 rounded-full bg-[#febc2e]" />
          <span className="size-2.5 rounded-full bg-[#28c840]" />
          <span className="ml-3 truncate rounded-md bg-surface px-2.5 py-0.5 text-[11px] text-ink-faint">
            votre-entreprise.node-os.fr
          </span>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- image statique déjà en WebP, aux bonnes dimensions */}
        <img
          src={capture.src}
          alt={capture.alt}
          width={1512}
          height={781}
          loading="lazy"
          decoding="async"
          className="block h-auto w-full"
        />
      </div>
      <figcaption className="mt-2.5 text-center text-[12px] text-ink-faint">
        Écran réel de NØDE OS · données fictives de l&apos;espace de démonstration
      </figcaption>
    </figure>
  );
}
