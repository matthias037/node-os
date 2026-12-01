"use client";

import { useEffect, useState } from "react";

/** Same ease-out family as the CSS motion tokens. */
function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Counts from 0 up to `target` once the value arrives.
 *
 * Returns `null` while there is nothing to show, so callers keep rendering
 * their placeholder. Jumps straight to the final value when the user asked for
 * reduced motion — a ticking number is exactly the kind of thing that setting
 * exists for.
 *
 * The displayed number is *derived* from the animation progress rather than
 * mirrored into state, so the effect never calls setState synchronously. The
 * progress is tagged with the target it belongs to: a new target restarts from
 * zero instead of inheriting the previous run's end frame.
 */
export function useCountUp(target: number | null, duration = 700): number | null {
  const [tick, setTick] = useState<{ for: number | null; progress: number }>({
    for: null,
    progress: 0,
  });

  useEffect(() => {
    if (target === null || target === 0 || prefersReducedMotion()) return;

    let frame = 0;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setTick({ for: target, progress });
      if (progress < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  if (target === null) return null;
  if (target === 0 || prefersReducedMotion()) return target;

  const progress = tick.for === target ? tick.progress : 0;
  return Math.round(easeOut(progress) * target);
}
