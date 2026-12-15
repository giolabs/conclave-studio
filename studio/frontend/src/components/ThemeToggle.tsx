import { Moon, Sun } from "lucide-react";
import { t } from "../lib/i18n";
import { useTheme } from "../lib/theme";

export function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const label = theme === "dark" ? t("Switch to light theme") : t("Switch to dark theme");
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className="rounded p-0.5 text-ink-3 hover:bg-hover hover:text-ink">
      {theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
    </button>
  );
}
