/** Tiny classname joiner — avoids pulling in clsx for the handful of uses here. */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
