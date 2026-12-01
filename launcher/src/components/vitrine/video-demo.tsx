"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Play, Volume2, VolumeX } from "lucide-react";

/**
 * Le film de lancement, sous le titre de l'accueil (21/10/2026).
 *
 * Demandé par Matthias : « met cette vidéo sur la page d'accueil ». Source :
 * `Projet Node/publicites/nodeos-cinetic/lancement` (Remotion, méthode cinetic),
 * 33 s, avec sa bande son ; réencodé en 1280 × 720 pour le site (3 Mo). Ce que
 * montre chaque image est dit dans `livraison-lancement/VERITE.md` : les vrais
 * libellés du logiciel, les données FICTIVES de l'espace démo, une vraie réponse
 * de l'assistant (son attente de 9,6 s coupée au montage), et une facture
 * ACC-SINV-2026-00108 mise en scène. D'où la mention sous la vidéo.
 *
 * ── Le son ──────────────────────────────────────────────────────────────────
 *
 * Un navigateur ne lance seule qu'une vidéo MUETTE : le film démarre sans le
 * son, et un bouton le rend. Le bouton dit ce qu'il fera, pas l'état.
 *
 * ── Le mouvement ────────────────────────────────────────────────────────────
 *
 * En boucle, arrêtée hors de l'écran. Si le visiteur a demandé moins
 * d'animations, rien ne démarre seul : l'affiche et un bouton « Lire le film ».
 */
const REDUIT = "(prefers-reduced-motion: reduce)";
const abonner = (rappel: () => void) => {
  const m = window.matchMedia(REDUIT);
  m.addEventListener("change", rappel);
  return () => m.removeEventListener("change", rappel);
};

export function VideoDemo({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muet, setMuet] = useState(true);
  const [lu, setLu] = useState(false);
  // Côté serveur : pas de préférence connue, la vidéo est rendue comme d'habitude.
  const reduit = useSyncExternalStore(abonner, () => window.matchMedia(REDUIT).matches, () => false);
  const enAttente = reduit && !lu;

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (enAttente) {
      video.pause();
      return;
    }
    const observateur = new IntersectionObserver(
      ([entree]) => {
        if (entree?.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.15 },
    );
    observateur.observe(video);
    return () => observateur.disconnect();
  }, [enAttente]);

  const basculerSon = () => {
    const video = ref.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuet(video.muted);
    if (!video.muted && video.paused) video.play().catch(() => {});
  };

  const lire = () => {
    const video = ref.current;
    if (!video) return;
    setLu(true);
    video.play().catch(() => {});
  };

  return (
    <figure className={className}>
      {/* Un cadre clair (6 px de blanc à 70 %) entre la nappe organique et le film :
          la fenêtre se pose dessus au lieu d'y être découpée. Ombre teintée du corail. */}
      <div className="rounded-[26px] bg-white/70 p-1.5 shadow-[0_44px_90px_-34px_rgba(190,70,80,0.38),0_14px_32px_-20px_rgba(16,24,40,0.3)] ring-1 ring-white/80">
      <div className="relative overflow-hidden rounded-[20px] bg-surface">
        <video
          ref={ref}
          className="block aspect-video w-full"
          src="/videos/nodeos-lancement.mp4"
          poster="/videos/nodeos-lancement.jpg"
          width={1280}
          height={720}
          muted
          loop
          playsInline
          autoPlay={!enAttente}
          preload="metadata"
          aria-label="Film de présentation de NØDE OS : un devis converti en facture sans rien ressaisir, l'assistant qui lit les factures en retard, les onze logiciels reliés"
        />
        {enAttente ? (
          // eslint-disable-next-line @next/next/no-img-element -- the poster over a paused video: the browser shows the first frame instead
          <img src="/videos/nodeos-lancement.jpg" alt="" width={1280} height={720} className="absolute inset-0 h-full w-full object-cover" />
        ) : null}
        {enAttente ? (
          <button
            type="button"
            onClick={lire}
            className="absolute inset-x-0 bottom-6 mx-auto inline-flex h-14 w-fit items-center gap-2 rounded-full bg-surface px-6 text-[15px] font-semibold text-ink shadow-[var(--shadow-carte-hover)]"
          >
            <Play className="size-4" />
            Lire le film
          </button>
        ) : (
          <button
            type="button"
            onClick={basculerSon}
            aria-pressed={!muet}
            className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full bg-surface/90 px-3.5 py-2 text-[13px] font-medium text-ink shadow-[0_6px_16px_-8px_rgba(16,24,40,0.4)] backdrop-blur transition-colors hover:bg-surface"
          >
            {muet ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            {muet ? "Activer le son" : "Couper le son"}
          </button>
        )}
      </div>
      </div>
      <figcaption className="relative mt-3 text-center text-[12px] text-ink-muted">
        Écrans du logiciel NØDE OS, données fictives de l&apos;espace démo
      </figcaption>
    </figure>
  );
}
