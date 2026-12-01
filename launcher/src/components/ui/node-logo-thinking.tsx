"use client";

import React, { useId } from "react";

const R = 37;
const C = 2 * Math.PI * R;

export interface NodeLogoThinkingProps {
  size?: number;
  className?: string;
  variant?: "pong" | "pong-split" | "orbit";
  speed?: number;
  active?: boolean;
  ringColor?: string;
  slashColor?: string;
  showWalls?: boolean;
  label?: string;
}

export function NodeLogoThinking({
  size = 28,
  className,
  variant = "pong",
  speed = 1,
  active = true,
  ringColor = "#525252",
  slashColor = "#e56e6e",
  showWalls = false,
  label = "Réflexion en cours",
}: NodeLogoThinkingProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const maskId = `nodeCut-${uid}`;
  const s = Math.max(speed, 0.1);
  const rally = (2.2 / s).toFixed(3);
  const split = (1.5 / s).toFixed(3);
  const orbit = (1.6 / s).toFixed(3);

  const css = `
.nl-${uid} * { transform-box: view-box; transform-origin: 50% 50%; }

@keyframes nl-ball-${uid} {
  0%   { transform: translate(-26px,-26px) scale(.4); }
  50%  { transform: translate(26px,26px) scale(.4); }
  100% { transform: translate(-26px,-26px) scale(.4); }
}
@keyframes nl-paddle-${uid} {
  0%   { transform: translate(4px,-4px); }
  20%  { transform: translate(1px,-1px); }
  25%  { transform: translate(4px,4px); }
  34%  { transform: translate(-2px,2px); }
  50%  { transform: translate(-4px,4px); }
  70%  { transform: translate(-1px,1px); }
  75%  { transform: translate(-4px,-4px); }
  84%  { transform: translate(2px,-2px); }
  100% { transform: translate(4px,-4px); }
}
@keyframes nl-hit-${uid} {
  0%,21%,32%,71%,82%,100% { stroke-width: 13; }
  25%,75%                 { stroke-width: 16.5; }
}
@keyframes nl-wallA-${uid} { 0% { opacity:.75 } 12%,88% { opacity:.13 } 100% { opacity:.75 } }
@keyframes nl-wallB-${uid} { 0%,38% { opacity:.13 } 50% { opacity:.75 } 62%,100% { opacity:.13 } }

.nl-${uid} .nl-ball   { animation: nl-ball-${uid} ${rally}s linear infinite; }
.nl-${uid} .nl-paddle { animation: nl-paddle-${uid} ${rally}s ease-in-out infinite, nl-hit-${uid} ${rally}s linear infinite; }
.nl-${uid} .nl-mpaddle{ animation: nl-paddle-${uid} ${rally}s ease-in-out infinite; }
.nl-${uid} .nl-wall-a { animation: nl-wallA-${uid} ${rally}s linear infinite; }
.nl-${uid} .nl-wall-b { animation: nl-wallB-${uid} ${rally}s linear infinite; }

@keyframes nl-ball2-${uid} {
  0%   { transform: translate(-16px,-16px) scale(.26); }
  50%  { transform: translate(16px,16px) scale(.26); }
  100% { transform: translate(-16px,-16px) scale(.26); }
}
@keyframes nl-padA-${uid} {
  0%   { transform: translate(-11.5px,-50.5px); }
  10%  { transform: translate(-8.5px,-47.5px); }
  50%  { transform: translate(-7px,-46px); }
  90%  { transform: translate(-8.5px,-47.5px); }
  100% { transform: translate(-11.5px,-50.5px); }
}
@keyframes nl-padB-${uid} {
  0%   { transform: translate(7px,46px); }
  40%  { transform: translate(8.5px,47.5px); }
  50%  { transform: translate(11.5px,50.5px); }
  60%  { transform: translate(8.5px,47.5px); }
  100% { transform: translate(7px,46px); }
}
@keyframes nl-hitA-${uid} { 0% { stroke-width:16.5 } 12%,88% { stroke-width:13 } 100% { stroke-width:16.5 } }
@keyframes nl-hitB-${uid} { 0%,40% { stroke-width:13 } 50% { stroke-width:16.5 } 62%,100% { stroke-width:13 } }

.nl-${uid} .nl-ball2 { animation: nl-ball2-${uid} ${split}s linear infinite; }
.nl-${uid} .nl-pad-a { animation: nl-padA-${uid} ${split}s ease-out infinite, nl-hitA-${uid} ${split}s linear infinite; }
.nl-${uid} .nl-pad-b { animation: nl-padB-${uid} ${split}s ease-out infinite, nl-hitB-${uid} ${split}s linear infinite; }
.nl-${uid} .nl-mpad-a { animation: nl-padA-${uid} ${split}s ease-out infinite; }
.nl-${uid} .nl-mpad-b { animation: nl-padB-${uid} ${split}s ease-out infinite; }

@keyframes nl-tail-${uid} { from { stroke-dashoffset: 0 } to { stroke-dashoffset: ${-C} } }
@keyframes nl-head-${uid} { from { stroke-dashoffset: ${-C * 0.18} } to { stroke-dashoffset: ${-C * 1.18} } }
.nl-${uid} .nl-tail { stroke-dasharray: ${C * 0.3} ${C * 0.7}; animation: nl-tail-${uid} ${orbit}s linear infinite; }
.nl-${uid} .nl-head { stroke-dasharray: ${C * 0.1} ${C * 0.9}; animation: nl-head-${uid} ${orbit}s linear infinite; }

@media (prefers-reduced-motion: reduce) {
  .nl-${uid} * { animation: none !important; transform: none !important; }
  .nl-${uid} .nl-wall-a, .nl-${uid} .nl-wall-b { opacity: 0; }
}
`;

  const ring = { cx: 50, cy: 50, r: R, fill: "none", stroke: ringColor, strokeWidth: 13 };
  const slash = { stroke: slashColor, strokeWidth: 13, strokeLinecap: "round" as const };

  const isPong = active && variant === "pong";
  const isSplit = active && variant === "pong-split";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={[`nl-${uid}`, className].filter(Boolean).join(" ")}
      role={active ? "status" : "img"}
      aria-label={active ? label : "NØDE"}
    >
      <style>{css}</style>

      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        <rect width="100" height="100" fill="#fff" />
        {isSplit ? (
          <>
            <line x1="11" y1="89" x2="50" y2="50" stroke="#000" strokeWidth="21" strokeLinecap="round" className="nl-mpad-a" />
            <line x1="50" y1="50" x2="89" y2="11" stroke="#000" strokeWidth="21" strokeLinecap="round" className="nl-mpad-b" />
          </>
        ) : (
          <line x1="11" y1="89" x2="89" y2="11" stroke="#000" strokeWidth="21" strokeLinecap="round" className={isPong ? "nl-mpaddle" : undefined} />
        )}
      </mask>

      {isPong && showWalls && (
        <g stroke={ringColor} strokeWidth="3" strokeLinecap="round" opacity="0.13">
          <line x1="22" y1="2" x2="2" y2="22" className="nl-wall-a" />
          <line x1="98" y1="78" x2="78" y2="98" className="nl-wall-b" />
        </g>
      )}

      <g mask={`url(#${maskId})`}>
        {isPong && (
          <>
            <circle {...ring} className="nl-ball" opacity={0.16} style={{ animationDelay: `-${(Number(rally) - 0.11).toFixed(3)}s` }} />
            <circle {...ring} className="nl-ball" opacity={0.32} style={{ animationDelay: `-${(Number(rally) - 0.055).toFixed(3)}s` }} />
            <circle {...ring} className="nl-ball" />
          </>
        )}
        {isSplit && (
          <>
            <circle {...ring} className="nl-ball2" opacity={0.3} style={{ animationDelay: `-${(Number(split) - 0.05).toFixed(3)}s` }} />
            <circle {...ring} className="nl-ball2" />
          </>
        )}
        {active && variant === "orbit" && (
          <>
            <circle {...ring} opacity={0.15} />
            <circle {...ring} opacity={0.4} className="nl-tail" strokeLinecap="round" />
            <circle {...ring} className="nl-head" strokeLinecap="round" />
          </>
        )}
        {!active && <circle {...ring} />}
      </g>

      {isSplit ? (
        <>
          <line x1="11" y1="89" x2="50" y2="50" {...slash} className="nl-pad-a" />
          <line x1="50" y1="50" x2="89" y2="11" {...slash} className="nl-pad-b" />
        </>
      ) : (
        <line x1="11" y1="89" x2="89" y2="11" {...slash} className={isPong ? "nl-paddle" : undefined} />
      )}
    </svg>
  );
}
