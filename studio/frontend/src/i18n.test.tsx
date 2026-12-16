/// <reference types="vite/client" />
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { LangToggle } from "./components/LangToggle";
import { translate } from "./lib/i18n";
import { ES } from "./lib/i18n.es";

const STRING = '"((?:[^"\\\\]|\\\\.)*)"';

// The source of every module of the app, tests and the dictionary aside.
const SOURCES = import.meta.glob<string>(["./**/*.{ts,tsx}", "!./**/*.test.*", "!./lib/i18n*"], { query: "?raw", import: "default", eager: true });

/** Every text the code passes to `t` or `plural`. */
function keys(): string[] {
  const found = new Set<string>();
  for (const code of Object.values(SOURCES)) {
    for (const m of code.matchAll(new RegExp(`\\bt\\(\\s*${STRING}`, "g"))) found.add(JSON.parse(`"${m[1]}"`));
    for (const m of code.matchAll(new RegExp(`\\bplural\\(\\s*[^,]+,\\s*${STRING},\\s*${STRING}`, "g"))) {
      found.add(JSON.parse(`"${m[1]}"`));
      found.add(JSON.parse(`"${m[2]}"`));
    }
  }
  return [...found];
}

const placeholders = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();

describe("app language", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("has Spanish for every text the app shows", () => {
    const all = keys();
    expect(all.length).toBeGreaterThan(300);
    expect(all.filter((key) => ES[key] === undefined)).toEqual([]);
  });

  it("keeps the same values in a text and its translation", () => {
    expect(Object.entries(ES).filter(([en, es]) => placeholders(en) !== placeholders(es)).map(([en]) => en)).toEqual([]);
  });

  it("leaves English as written and fills in the values", () => {
    expect(translate("en", "Day {0} of {1}", 3, 10)).toBe("Day 3 of 10");
    expect(translate("es", "Day {0} of {1}", 3, 10)).toBe("Día 3 de 10");
    expect(translate("es", "A text nobody translated")).toBe("A text nobody translated");
  });

  it("translates text from the Rust side that carries values", () => {
    expect(translate("es", "codex 0.174.0 · Studio needs 0.175.0 or newer")).toBe("codex 0.174.0 · Studio necesita 0.175.0 o más nuevo");
    expect(translate("es", ".conclave/team/ has 4 of 6 bots (missing designer, qa)")).toBe(".conclave/team/ tiene 4 de 6 bots (faltan designer, qa)");
    expect(translate("es", "Install the conclave plugin")).toBe("Instalar el plugin de conclave");
    expect(translate("es", "Coding bots use gh to open pull requests. Studio found Homebrew on this Mac.")).toBe("Los bots que programan usan gh para abrir pull requests. Studio encontró Homebrew en esta Mac.");
  });

  it("comes back to the same screen after the window loads again", async () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Project/ }));
    fireEvent.click(screen.getByRole("button", { name: /Requirements/ }));
    expect(await screen.findByText("What Studio needs to run")).toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(await screen.findByText("What Studio needs to run")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Project/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /Requirements/ })).toHaveAttribute("aria-current", "page");
    sessionStorage.clear();
  });

  it("stores the other language and reloads the window", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(<LangToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Switch language to Español" }));
    expect(localStorage.getItem("conclave-studio-lang")).toBe("es");
    expect(reload).toHaveBeenCalledOnce();
  });
});
