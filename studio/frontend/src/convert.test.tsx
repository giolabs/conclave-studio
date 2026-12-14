import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConvertDialog, ConvertScreen, ConvertedToast } from "./components/convert/Convert";
import { useConvert, type Run } from "./lib/convert";
import { SAMPLE_SCAN, sampleConvert } from "./lib/sampleConvert";

describe("converting a project when it opens", () => {
  it("scans a set-up project and offers what it found", async () => {
    const api = sampleConvert();
    const { result } = renderHook(() => useConvert("/p/flowstore", true, api, async () => {}));
    expect(result.current.state.phase).toBe("scanning");
    await waitFor(() => expect(result.current.state.phase).toBe("offer"));
  });

  it("does not scan before setup, nor offer when there is nothing to convert", async () => {
    const api = sampleConvert({ offer: false });
    const { result, rerender } = renderHook(({ ready }) => useConvert("/p/empty", ready, api, async () => {}), { initialProps: { ready: false } });
    expect(api.calls).toEqual([]);
    rerender({ ready: true });
    await waitFor(() => expect(api.calls).toEqual(["scan"]));
    await waitFor(() => expect(result.current.state.phase).toBe("idle"));
  });

  it("converts with progress, reopens the project and reports the result", async () => {
    const api = sampleConvert();
    const reopen = vi.fn(async () => {});
    const { result } = renderHook(() => useConvert("/p/flowstore", true, api, reopen));
    await waitFor(() => expect(result.current.state.phase).toBe("offer"));
    await act(() => result.current.start("/p/flowstore", 3));
    expect(api.calls).toContain("run /p/flowstore");
    expect(reopen).toHaveBeenCalledWith("/p/flowstore");
    expect(result.current.state).toMatchObject({ phase: "done", branch: "conclave-import-scrum", checked: { documents: 3, grey_zones: 10 } });
  });

  it("keeps the error on screen and can open the project without converting", async () => {
    const api = sampleConvert({ fail: "ADR-0001 already exists" });
    const reopen = vi.fn(async () => {});
    const { result } = renderHook(() => useConvert("/p/flowstore", true, api, reopen));
    await act(() => result.current.start("/p/flowstore", 3));
    expect(result.current.state).toMatchObject({ phase: "running", run: { error: "Error: ADR-0001 already exists", branch: "conclave-import-scrum" } });
    expect(reopen).not.toHaveBeenCalled();
    await act(() => result.current.giveUp());
    expect(reopen).toHaveBeenCalledWith("/p/flowstore");
    expect(result.current.state.phase).toBe("idle");
  });

  it("the dialog lists each source and turns Not now into Don't ask again", () => {
    const onLater = vi.fn();
    const onNever = vi.fn();
    render(<ConvertDialog repo="flowstore" scan={SAMPLE_SCAN} onConvert={() => {}} onLater={onLater} onNever={onNever} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("flowstore isn't in Conclave format yet");
    expect(screen.getByText("Scrum Conclave plugin").closest("li")).toHaveTextContent("7 ADRs · 7 stories · 1 sprint");
    expect(screen.getByText("Product docs (mvp-idea)").closest("li")).toHaveTextContent("Keep as context");
    expect(screen.getByRole("dialog")).toHaveTextContent("Writes 15 conclave documents");
    fireEvent.click(screen.getByText("Not now"));
    expect(onLater).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Don't ask again for flowstore"));
    fireEvent.click(screen.getByText("Not now"));
    expect(onNever).toHaveBeenCalled();
  });

  it("the screen shows each step and the converted files", () => {
    const run: Run = { path: "/p/flowstore", branch: "conclave-import-scrum", files: [{ step: "file", done: 1, total: 2, from: "conclave/product/adr/ADR-001-x.md", to: "docs/adr/ADR-0001-x.md", id: "ADR-0001", grey_zones: 2 }], total: 2, checked: null, reopening: false, error: null };
    render(<ConvertScreen run={run} repo="flowstore" onRetry={() => {}} onGiveUp={() => {}} />);
    const states = [...document.querySelectorAll("[data-state]")].map((n) => n.getAttribute("data-state"));
    expect(states).toEqual(["done", "done", "run", "todo", "todo"]);
    expect(screen.getByLabelText("Converted files")).toHaveTextContent("ADR-001-x.md→ ADR-00012 grey zones");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the done toast says where the documents are and what waits", () => {
    const onAnswer = vi.fn();
    render(<ConvertedToast repo="flowstore" checked={{ step: "checked", documents: 15, errors: 0, grey_zones: 57 }} branch="conclave-import-scrum" onAnswer={onAnswer} onChanges={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId("convert-done")).toHaveTextContent("15 documents written on branch conclave-import-scrum. 57 grey zones waiting for you.");
    fireEvent.click(screen.getByText("Answer grey zones"));
    expect(onAnswer).toHaveBeenCalled();
  });
});
