import { NodeMark } from "@/components/brand/node-mark";
import { cn } from "@/lib/cn";

/** NØDE wordmark: the mark + product name. Used in the sidebar and on /login. */
export function Wordmark({
  size = "md",
  className,
}: {
  size?: "md" | "lg";
  className?: string;
}) {
  const mark = size === "lg" ? "size-10" : "size-8";
  const label = size === "lg" ? "text-xl" : "text-base";

  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <NodeMark className={mark} />
      <span className={cn("font-semibold tracking-tight text-ink", label)}>
        NØDE<span className="font-normal text-ink-faint">/OS</span>
      </span>
    </div>
  );
}
