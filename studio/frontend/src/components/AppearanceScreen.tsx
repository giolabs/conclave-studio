import { ArrowUpRight, Check, FileCog, Globe, Minus } from "lucide-react";
import { useEffect, useState } from "react";
import { inDesktop, repoDocumentLanguage, revealRepoConfig } from "../lib/backend";
import { LANGS, lang, switchLang, t } from "../lib/i18n";
import { setThemePreference, type ThemePreference, useThemePreference } from "../lib/theme";
import { LanguagePicker } from "./LanguagePicker";

const CONFIG_PATH = ".conclave/config.toml";

export function AppearanceScreen({ repo }: { repo: string }) {
  const [documentLanguage, setDocumentLanguage] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const theme = useThemePreference();
  const choices: [ThemePreference, string][] = [["system", t("System")], ["light", t("Light")], ["dark", t("Dark")]];
  const desktop = inDesktop();
  useEffect(() => {
    let active = true;
    const load = desktop ? repoDocumentLanguage() : Promise.resolve(null);
    void load.then(
      (value) => { if (active) setDocumentLanguage(value); },
      () => {
        if (!active) return;
        setDocumentLanguage(null);
        setError(t("Could not read the repository configuration."));
      },
    );
    return () => { active = false; };
  }, [desktop]);
  const languageName = LANGS.find(([code]) => code === documentLanguage)?.[1] ?? documentLanguage;
  return (
    <main className="studio-support-screen" data-testid="appearance-language">
      <header className="studio-support-heading">
        <p>{repo} / {t("Settings")}</p>
        <h1>{t("Appearance and language")}</h1>
        <p>{t("How Studio looks and which language it uses.")}</p>
      </header>
      <div className="studio-appearance-layout">
        <div className="studio-appearance-panels">
          <section className="studio-support-panel">
            <h2>{t("Appearance")}</h2>
            <p>{t("The theme changes immediately.")}</p>
            <div role="group" aria-label={t("Appearance")} className="studio-appearance-themes">
              {choices.map(([value, label]) => (
                <button type="button" key={value} aria-pressed={theme === value} onClick={() => setThemePreference(value)}>{label}</button>
              ))}
            </div>
          </section>
          <section className="studio-support-panel">
            <h2>{t("App language")}</h2>
            <p>{t("Saved on this installation. Studio reloads in the language you pick.")}</p>
            <div className="studio-appearance-controls">
              <LanguagePicker />
              {lang() === "es" && <button type="button" className="studio-support-button" lang="en" onClick={() => switchLang("en")}><Globe size={14} />Use English</button>}
            </div>
          </section>
          <section className="studio-support-panel">
            <h2>{t("Document language")}</h2>
            <p>{t("Defined by each repository and independent of the app language.")}</p>
            <div className="studio-appearance-config">
              <FileCog size={15} aria-hidden />
              <strong>{repo}</strong>
              <code>{CONFIG_PATH}{documentLanguage && ` · lang = "${documentLanguage}"`}</code>
              <span className="studio-appearance-language-name">{documentLanguage === undefined ? t("Loading…") : languageName ?? t("Not configured")}</span>
              {documentLanguage && desktop && <button type="button" className="studio-support-button" onClick={() => {
                setError(null);
                void revealRepoConfig().catch(() => setError(t("Could not show the repository configuration.")));
              }}><ArrowUpRight size={14} />{t("View configuration")}</button>}
            </div>
            {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
          </section>
        </div>
        <aside className="studio-support-panel">
          <h2>{t("What the language setting changes")}</h2>
          <ul className="studio-appearance-details">
            {([
              [Check, t("Menus, buttons and Studio messages"), t("Follow the app language.")],
              [Check, t("Tour, Help and shortcuts"), t("Follow the app language.")],
              [Minus, t("ADRs, SPECs, ideas and notes"), t("Keep the repository language.")],
            ] as const).map(([Icon, label, description]) => (
              <li key={label}><Icon size={14} /><div>{label}<small>{description}</small></div></li>
            ))}
          </ul>
        </aside>
      </div>
    </main>
  );
}
