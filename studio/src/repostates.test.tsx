import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Opening, SetupRepo } from "./components/RepoStates";

describe("opening a repository", () => {
  it("says which repository is being read", () => {
    render(<Opening name="storefront-web" />);
    expect(screen.getByRole("status")).toHaveTextContent("Opening storefront-web…");
  });
});

describe("a repository without conclave", () => {
  it("explains what setup writes and how to run the wizard instead", () => {
    render(<SetupRepo repo="acme" onInit={() => Promise.resolve()} />);
    expect(screen.getByRole("heading", { name: "Set up conclave in acme" })).toBeInTheDocument();
    const writes = within(screen.getByLabelText("What setup writes"));
    expect(writes.getByText(".conclave/config.toml")).toBeInTheDocument();
    expect(screen.getByText("conclave init")).toBeInTheDocument();
  });

  it("sets the repository up on click and shows why when it fails", async () => {
    let calls = 0;
    const onInit = () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error("cannot write .conclave")) : Promise.resolve();
    };
    render(<SetupRepo repo="acme" onInit={onInit} />);
    fireEvent.click(screen.getByRole("button", { name: "Set up conclave" }));
    expect(screen.getByRole("button", { name: "Setting up…" })).toBeDisabled();
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot write .conclave");
    fireEvent.click(screen.getByRole("button", { name: "Set up conclave" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(calls).toBe(2);
  });
});
