import { LANGS, lang, switchLang, t } from "../lib/i18n";

/** Switches the app between English and Spanish. It shows the language in use and names the other. */
export function LangToggle() {
  const current = lang();
  const [other, name] = LANGS.find(([code]) => code !== current) ?? LANGS[0];
  const label = t("Switch language to {0}", name);
  return (
    <button onClick={() => switchLang(other)} aria-label={label} title={label} className="rounded px-1 py-0.5 font-mono text-[10.5px] font-semibold uppercase text-ink-3 hover:bg-hover hover:text-ink">
      {current}
    </button>
  );
}
