import { Bot, Check, CircleCheck, Eye, FileDiff, FilePlus, FolderPlus, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { SETUP_STEPS, STEP_KEYS } from "../../lib/setup";
import type { InitPreview } from "../../lib/types";
import { plural, t } from "../../lib/i18n";

/** The six steps. A step already reached can be opened again. */
export function SetupStepper({ step, reached, onGo }: { step: number; reached: number; onGo: (step: number) => void }) {
  return (
    <ol aria-label={t("Setup steps")} className="flex flex-wrap items-center justify-center gap-2">
      {SETUP_STEPS.map((label, i) => {
        const state = i < step ? "done" : i === step ? "current" : "todo";
        return (
          <li key={label} aria-current={state === "current" ? "step" : undefined} data-state={state} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-5 bg-line-strong" />}
            <button
              type="button"
              disabled={i > reached || i === step}
              onClick={() => onGo(i)}
              className={`flex h-[34px] items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5 disabled:cursor-default ${state === "current" ? "bg-primary-soft" : ""}`}
            >
              <span className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-2xs font-semibold ${state === "todo" ? "border border-line bg-surface text-ink-3" : "bg-primary text-primary-foreground"}`}>
                {state === "done" ? <Check size={12} /> : i + 1}
              </span>
              <span className={`text-sm ${state === "current" ? "font-semibold text-primary-text" : state === "done" ? "font-medium text-ink" : "font-medium text-ink-3"}`}>{label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A radio or checkbox card: icon, title with badges, one line about it, and a path. */
export function OptionCard(props: { type: "radio" | "checkbox"; name: string; checked: boolean; onChange: () => void; icon: LucideIcon; title: string; about: string; path?: string; badges?: ReactNode; children?: ReactNode }) {
  const { type, name, checked, onChange, icon: Icon, title, about, path, badges, children } = props;
  return (
    <div className={`overflow-hidden rounded-xl border ${checked ? "border-primary bg-primary-soft" : "border-line bg-surface"}`}>
      <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
        <input type={type} name={name} checked={checked} onChange={onChange} className="h-4 w-4 shrink-0 accent-[var(--accent)]" />
        <span className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg ${checked ? "bg-surface text-primary-text" : "bg-subtle text-ink-2"}`}>
          <Icon size={17} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
            {title} {badges}
          </span>
          <span className="text-xs text-ink-2">{about}</span>
        </span>
        {path && <code className="shrink-0 font-mono text-xs text-ink-3">{path}</code>}
      </label>
      {checked && children}
    </div>
  );
}

/** A line of context under a step, with an icon. */
export function Note({ icon: Icon, warn = false, children }: { icon: LucideIcon; warn?: boolean; children: ReactNode }) {
  return (
    <p className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs leading-5 ${warn ? "bg-needs-po-soft text-ink" : "bg-subtle text-ink-2"}`}>
      <Icon size={15} className={`shrink-0 ${warn ? "text-needs-po" : "text-ink-2"}`} />
      <span>{children}</span>
    </p>
  );
}

interface FileRow {
  icon: LucideIcon;
  path: string;
  note: string;
  lit: boolean;
}

function fileRows(preview: InitPreview, step: number, extra: string | null): FileRow[] {
  const folders = step === 3;
  const rows: FileRow[] = [
    { icon: FilePlus, path: ".conclave/config.toml", note: t("new"), lit: step === 5 },
    { icon: FileDiff, path: ".gitignore", note: t("local memory ignored"), lit: step === 5 },
    ...preview.folders.map((f) => ({ icon: FolderPlus, path: `${f.path}/`, note: f.exists ? plural(f.files, "{0} file, kept", "{0} files, kept") : t("new folder"), lit: folders || step === 5 })),
    { icon: Bot, path: ".conclave/team/", note: t("6 bots"), lit: step === 5 },
  ];
  if (extra) rows.push({ icon: FolderPlus, path: extra, note: t("from the framework's setup"), lit: step === 1 });
  return rows;
}

/** Each line of the config with the key it belongs to: an array's items and its closing
 * bracket belong to the key that opened it. */
export function tomlLines(toml: string): { line: string; key: string | null }[] {
  let key: string | null = null;
  return toml.split("\n").filter((line) => line.trim() !== "").map((line) => {
    if (line.startsWith("#")) return { line, key: null };
    const opened = /^([a-z_]+) = /.exec(line);
    if (opened) key = opened[1];
    return { line, key };
  });
}

/** What conclave will write, kept in step with the answers. The lines a step changes are lit. */
export function Preview({ preview, step, done, extra }: { preview: InitPreview | null; step: number; done: boolean; extra: string | null }) {
  if (!preview) return null;
  const keys = STEP_KEYS[step] ?? [];
  return (
    <aside aria-label={t("What conclave will write")} className="hidden w-[400px] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-surface lg:flex">
      <header className="flex items-center gap-2 bg-subtle px-4 py-3">
        {done ? <CircleCheck size={14} className="text-ok" /> : <Eye size={14} className="text-ink-2" />}
        <span className="text-sm font-semibold">{done ? t("Written to the repository") : t("What conclave will write")}</span>
        <span className="flex-1" />
        <span className="text-xs text-ink-3">{done ? t("Uncommitted") : t("Nothing written yet")}</span>
      </header>
      <ul className="flex flex-col gap-0.5 border-y border-line px-2 py-2.5">
        {fileRows(preview, step, extra).map(({ icon: Icon, path, note, lit }) => (
          <li key={path} className={`flex items-center gap-2 rounded-md px-2 py-1 ${lit && !done ? "bg-primary-soft" : ""}`}>
            {done ? <CircleCheck size={14} className="shrink-0 text-ok" /> : <Icon size={14} className={`shrink-0 ${lit ? "text-primary-text" : "text-ink-3"}`} />}
            <code className="min-w-0 flex-1 truncate font-mono text-xs">{path}</code>
            <span className="shrink-0 text-xs text-ink-3">{note}</span>
          </li>
        ))}
      </ul>
      <pre aria-label=".conclave/config.toml" className="overflow-x-auto px-2 py-2.5 font-mono text-[11.5px] leading-5">
        {tomlLines(preview.toml).map(({ line, key }, i) => {
          const lit = key !== null && keys.includes(key);
          return (
            <div key={i} data-lit={lit || undefined} className={`overflow-hidden rounded px-2 text-ellipsis whitespace-pre ${lit ? "bg-primary-soft text-primary-text" : line.startsWith("#") ? "text-ink-3" : "text-ink-2"}`}>
              {line}
            </div>
          );
        })}
      </pre>
    </aside>
  );
}
