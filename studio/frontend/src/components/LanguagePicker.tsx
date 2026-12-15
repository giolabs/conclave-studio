import { Check, ChevronDown, Globe } from "lucide-react";
import { LANGS, lang, switchLang, t } from "../lib/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export function LanguagePicker() {
  const current = lang();
  const name = LANGS.find(([code]) => code === current)?.[1];
  return (
    <Popover>
      <PopoverTrigger type="button" aria-label={t("App language: {0}", name ?? current)} className="studio-language-trigger">
        <Globe size={15} aria-hidden /><span>{name}</span><ChevronDown size={13} aria-hidden />
      </PopoverTrigger>
      <PopoverContent aria-label={t("App language")} side="bottom" align="end" className="studio-language-popover">
        <p className="studio-help-caption">{t("App language")}</p>
        <div role="group" aria-label={t("Available languages")}>
          {LANGS.map(([code, label]) => (
            <button key={code} type="button" lang={code} aria-pressed={code === current}
              onClick={() => { if (code !== current) switchLang(code); }}>
              {label}{code === current && <Check size={15} aria-hidden />}
            </button>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-ink-3">{t("Saved on this installation. Studio reloads in the language you pick.")}</p>
      </PopoverContent>
    </Popover>
  );
}
