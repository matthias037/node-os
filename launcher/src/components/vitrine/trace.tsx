"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Un trait qui se dessine de gauche à droite quand il entre à l'écran
 * (20/10/2026 : « mets d'autres animations sur le site »). Sert au fil qui
 * relie les quatre étapes de la mise en route. Décor : `aria-hidden`.
 * Sans mouvement demandé, il est dessiné d'emblée (`.trace`, globals.css).
 */
export function Trace({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vu, setVu] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setVu(true);
    const o = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setVu(true);
        o.disconnect();
      }
    }, { threshold: 0.5 });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return <div ref={ref} aria-hidden className={`trace ${vu ? "trace-vue" : ""} ${className}`} />;
}
