// The language of the app's own text: English or Spanish. This is separate from the language
// of a repository's documents, which is `lang` in its conclave config.
//
// English text is the key: `t("Check again")`. A text with values names them by position,
// `t("{0} of {1} bots", 4, 6)`, so a translation can put them in another order. The choice is
// kept in localStorage and read once when the app loads; switching reloads the window.
// Text that comes from the Rust side with values in it is matched by the patterns in i18n.es.ts.
import { desktopBridge } from "./desktop";
import { ES, ES_PATTERNS } from "./i18n.es";

export type Lang = "en" | "es";

const KEY = "conclave-studio-lang";

export const LANGS: [Lang, string][] = [["en", "English"], ["es", "Español"]];

function stored(): Lang {
  // Tests and tools that load modules without a window get English.
  if (typeof localStorage === "undefined") return "en";
  return localStorage.getItem(KEY) === "es" ? "es" : "en";
}

const current: Lang = stored();
const RELOADED_IN_LANGUAGE = "conclave-studio-language-reloaded";

export function reloadedForLanguage(): boolean {
  return typeof sessionStorage !== "undefined" && sessionStorage.getItem(RELOADED_IN_LANGUAGE) === current;
}

export function clearLanguageReload(): void {
  sessionStorage.removeItem(RELOADED_IN_LANGUAGE);
}

export function lang(): Lang {
  return current;
}

function fill(template: string, args: (string | number)[]): string {
  return template.replace(/\{(\d+)\}/g, (whole, index: string) => String(args[Number(index)] ?? whole));
}

/** Spanish for `text`: its own entry, or a pattern whose groups are translated in turn. */
function spanish(text: string): string {
  const exact = ES[text];
  if (exact !== undefined) return exact;
  for (const [pattern, template] of ES_PATTERNS) {
    const found = pattern.exec(text);
    if (found) return template.replace(/\$(\d)/g, (_, group: string) => spanish(found[Number(group)]));
  }
  return text;
}

/** `text` in `to`, with `{0}`, `{1}`… replaced by `args`. Text without a translation stays as it is. */
export function translate(to: Lang, text: string, ...args: (string | number)[]): string {
  return fill(to === "es" ? spanish(text) : text, args);
}

/** `text` in the app's language. */
export function t(text: string, ...args: (string | number)[]): string {
  return translate(current, text, ...args);
}

/** Keep the choice and load the app again in that language. */
export function switchLang(to: Lang): void {
  localStorage.setItem(KEY, to);
  sessionStorage.setItem(RELOADED_IN_LANGUAGE, to);
  const electron = desktopBridge();
  if (electron) void electron.reload();
  else window.location.reload();
}

/** The text for a count: `one` when it is 1, `many` otherwise; both get the count as `{0}`. */
export function plural(count: number, one: string, many: string): string {
  return t(count === 1 ? one : many, count);
}
