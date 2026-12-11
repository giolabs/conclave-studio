import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The theme adds a `2xs` text size; without this, tailwind-merge would read `text-2xs` as a color.
const merge = extendTailwindMerge({ extend: { theme: { text: ["2xs"] } } });

/** Joins class names and lets the last Tailwind class of a kind win. */
export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
