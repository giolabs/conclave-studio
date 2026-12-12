import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Opening } from "./components/RepoStates";

describe("opening a repository", () => {
  it("says which repository is being read", () => {
    render(<Opening name="storefront-web" />);
    expect(screen.getByRole("status")).toHaveTextContent("Opening storefront-web…");
  });
});
