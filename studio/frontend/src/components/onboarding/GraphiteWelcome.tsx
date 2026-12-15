import { ArrowRight, Globe } from "lucide-react";
import { lang, t } from "../../lib/i18n";
import { LegalLinks } from "./LegalLinks";
import { LanguagePicker } from "../LanguagePicker";
import { Logo } from "../home/Logo";

export function GraphiteWelcome({ onContinueLocally, onSignIn, busy, error, languageChanged }: {
  onContinueLocally: () => void;
  onSignIn?: () => void;
  busy: boolean;
  error: string | null;
  languageChanged: boolean;
}) {
  const steps = [
    [t("Connect your runtimes"), t("Studio uses the agent CLIs already on this Mac.")],
    [t("How Studio works"), t("Bots propose. Only you accept.")],
    [t("Open your first repository"), t("Everything stays in files in your repo.")],
  ];
  return (
    <section className="graphite-welcome">
      <div className="graphite-welcome-language">
        <span className="studio-help-caption">{t("Language")}</span>
        <LanguagePicker />
      </div>
      <div className="graphite-welcome-copy">
        <Logo size={112} decorative />
        <p className="graphite-welcome-eyebrow">{t("Welcome")}</p>
        <h1>{t("Welcome to")}<br />Conclave Studio.</h1>
        <p className="max-w-[430px] text-ink-2">{t("A team of AI agents proposes ADRs, specs and code in your repo. You make the calls.")}</p>
        <div className="graphite-welcome-actions">
          <button className="graphite-primary graphite-launch-button" onClick={onContinueLocally} disabled={busy}>
            {t("Continue locally")} <ArrowRight size={16} />
          </button>
          {onSignIn && <button className="graphite-launch-button text-ink-2 hover:bg-hover" onClick={onSignIn} disabled={busy}>{t("Sign in to Studio")}</button>}
        </div>
        <LegalLinks />
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>
      <aside className="graphite-welcome-preview" aria-label={t("What happens next")}>
        <h2>{t("What happens next")}</h2>
        <p className="text-sm text-ink-2">{t("Three short steps before your first repository.")}</p>
        <ol>
          {steps.map(([label, detail], index) => (
            <li key={label}>
              <span aria-hidden>{index + 1}</span>
              <div><strong>{label}</strong><p>{detail}</p></div>
            </li>
          ))}
        </ol>
        {languageChanged && <p className="graphite-language-notice" role="status">{lang() === "es" ? t("Studio is now in Spanish.") : t("Studio is now in English.")}</p>}
        <p className="graphite-welcome-language-hint"><Globe size={14} />{t("You can change the language later in Settings → Appearance and language.")}</p>
      </aside>
    </section>
  );
}
