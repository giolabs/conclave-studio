import { FileText, type LucideIcon, Terminal, UserRoundCheck, Workflow } from "lucide-react";
import { CARD, NextButton } from "./Frame";
import { t } from "../../lib/i18n";

const POINTS: [LucideIcon, string, string][] = [
  [UserRoundCheck, t("You stay in charge"), t("Bots never accept an ADR or mark a spec ready. That takes your click.")],
  [Terminal, t("Runs on your own CLIs"), t("Claude Code and Codex, with the login you already have. Studio never sees credentials.")],
  [FileText, t("Your repo is the source of truth"), t("ADRs, specs and tasks are markdown files in git. Nothing lives only in the app.")],
];

/** Step 1: what Studio is and the three things that hold everywhere in it. */
export function Welcome({ onNext }: { onNext: () => void }) {
  return (
    <section className="flex w-full max-w-[560px] flex-col gap-7 pt-10">
      <header className="flex flex-col items-center gap-3 text-center">
        <span className="mb-1.5 flex h-16 w-16 items-center justify-center rounded-[18px] bg-accent text-on-accent">
          <Workflow size={30} />
        </span>
        <h1 className="text-[28px] leading-9 font-semibold">{t("Welcome to Conclave Studio")}</h1>
        <p className="text-sm leading-[21px] text-ink-2">{t("Your software team of bots. You are the Product Owner: they propose ADRs, specs and code, and only you decide what gets accepted.")}</p>
      </header>
      <ul className="flex flex-col gap-2.5">
        {POINTS.map(([Icon, title, body]) => (
          <li key={title} className={`flex items-center gap-3.5 px-4 py-3.5 ${CARD} rounded-xl`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-accent-text">
              <Icon size={18} />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[13.5px] font-semibold text-ink">{title}</span>
              <span className="text-[12.5px] leading-[19px] text-ink-2">{body}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-3">
        <NextButton onClick={onNext} wide>
          {t("Get started")}
        </NextButton>
        <p className="text-center text-[11.5px] text-ink-3">{t("Takes about two minutes. Nothing is written to a repo until you confirm.")}</p>
      </div>
    </section>
  );
}
