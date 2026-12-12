import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";
import { OpenRepo } from "./components/OpenRepo";
import { Sidebar } from "./components/Sidebar";
import type { Project } from "./lib/types";

const PROJECTS: Project[] = [
  { path: "/code/acme", name: "acme", exists: true },
  { path: "/code/shop", name: "shop", exists: true },
  { path: "/code/gone", name: "gone", exists: false },
];

describe("other repositories", () => {
  it("lists the repos that are not open, switches to one and adds another", () => {
    const calls: string[] = [];
    render(
      <Sidebar
        repo="acme"
        path="/code/acme"
        projects={PROJECTS}
        onSwitch={(p) => calls.push(`switch ${p}`)}
        onAdd={() => calls.push("add")}
        onForget={(p) => calls.push(`forget ${p}`)}
        inbox={0}
        bots={{}}
        screen="board"
        onNavigate={() => {}}
      />,
    );
    const others = within(screen.getByRole("list", { name: "Other repositories" }));
    expect(others.queryByText("acme")).toBeNull();
    fireEvent.click(others.getByText("shop"));
    fireEvent.click(others.getByText("Add repository…"));
    fireEvent.click(others.getByRole("button", { name: "Remove gone from the list" }));
    expect(calls).toEqual(["switch /code/shop", "add", "forget /code/gone"]);
  });

  it("does not open a repo whose folder is gone", () => {
    render(<Sidebar repo="acme" path="/code/acme" projects={PROJECTS} onSwitch={() => {}} inbox={0} bots={{}} screen="board" onNavigate={() => {}} />);
    expect(screen.getByText("gone").closest("button")).toBeDisabled();
    expect(screen.getByText("shop").closest("button")).toBeEnabled();
  });

  it("offers recent repos before any is open", () => {
    const opened: string[] = [];
    render(<OpenRepo onOpen={() => {}} error={null} projects={PROJECTS} onSwitch={(p) => opened.push(p)} />);
    const recent = within(screen.getByRole("list", { name: "Recent repositories" }));
    expect(recent.getByText("Folder not found")).toBeInTheDocument();
    fireEvent.click(recent.getByText("shop"));
    expect(opened).toEqual(["/code/shop"]);
  });

  it("switches the open repo from the sidebar and goes back to its board", () => {
    render(<App />);
    fireEvent.click(screen.getByText("Documents"));
    fireEvent.click(screen.getByText("storefront-web"));
    expect(screen.getByRole("heading", { name: "Team board" })).toBeInTheDocument();
    const others = within(screen.getByRole("list", { name: "Other repositories" }));
    expect(others.getByText("checkout-api")).toBeInTheDocument();
    expect(others.queryByText("storefront-web")).toBeNull();
  });

  it("switches between light and dark and remembers the choice", () => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    const { unmount } = render(<Sidebar repo="acme" path="/code/acme" inbox={0} bots={{}} screen="board" onNavigate={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    unmount();
    fireEvent.click(render(<Sidebar repo="acme" path="/code/acme" inbox={0} bots={{}} screen="board" onNavigate={() => {}} />).getByRole("button", { name: "Switch to dark theme" }));
    expect(localStorage.getItem("conclave-studio-theme")).toBe("dark");
  });
});

describe("closing a repository", () => {
  it("goes back to the picker, with the repos opened before", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Close checkout-api" }));
    expect(screen.getByRole("heading", { name: "Open a repository" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose folder…" })).toBeInTheDocument();
    expect(screen.getAllByText("checkout-api").length).toBeGreaterThan(0);
  });
});
