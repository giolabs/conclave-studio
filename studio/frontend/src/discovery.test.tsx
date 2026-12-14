// The document map, the start page and the PM's guided discovery.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Design } from "./components/discovery/Design";
import { Discovery } from "./components/discovery/Discovery";
import { DocMapScreen } from "./components/discovery/DocMapScreen";
import { StartProject } from "./components/start/StartProject";
import { ApiContext } from "./lib/api";
import { sampleDesign, sampleDesignApi } from "./lib/design";
import { currentStep, SAMPLE_MAP, sampleDiscovery, sampleState } from "./lib/discovery";
import { sampleApi } from "./lib/sampleApi";

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("Document map", () => {
  it("lists every markdown file by what Studio does with it and passes the chosen ones to the discovery", async () => {
    const onDiscovery = vi.fn();
    render(<DocMapScreen api={sampleDiscovery()} repo="vetbook" onDiscovery={onDiscovery} onContinue={() => undefined} />);
    const readiness = await screen.findByRole("region", { name: "Readiness" });
    expect(within(readiness).getByText("Who it is for")).toBeInTheDocument();
    expect(screen.getByText("vetbook has little to plan from")).toBeInTheDocument();
    const unread = screen.getByRole("region", { name: "Found, not read yet" });
    expect(within(unread).getByText("wiki/booking-flow.md")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Skipped on purpose" })).toHaveTextContent("CHANGELOG.md");
    fireEvent.click(within(unread).getAllByRole("button", { name: /Use/ })[0]);
    click("Start discovery");
    expect(onDiscovery).toHaveBeenCalledWith(["docs/notes/clinics.md"]);
  });

  it("offers to continue when the repo already says enough", async () => {
    const onContinue = vi.fn();
    render(<DocMapScreen api={sampleDiscovery({ ...SAMPLE_MAP, score: 5, ready: true })} repo="vetbook" onDiscovery={() => undefined} onContinue={onContinue} />);
    await screen.findByRole("button", { name: "Run a discovery anyway" });
    click("Continue");
    expect(onContinue).toHaveBeenCalled();
  });

  it("shows why the map could not be read", async () => {
    const api = sampleDiscovery();
    api.map = async () => Promise.reject(new Error("permission denied"));
    render(<DocMapScreen api={api} repo="vetbook" onDiscovery={() => undefined} onContinue={() => undefined} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("permission denied");
  });
});

describe("Start page", () => {
  it("opens an existing repository or creates a new one in the projects folder", async () => {
    const onChoose = vi.fn();
    const onCreate = vi.fn();
    render(<StartProject api={sampleDiscovery()} title="Start a project" busy={false} error={null} onChoose={onChoose} onCreate={onCreate} />);
    click("Choose folder…");
    expect(onChoose).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Start a new project from an idea" }));
    const create = screen.getByRole("button", { name: /Create and start discovery/ });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "vet book" } });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "vetbook" } });
    await waitFor(() => expect(create).toBeEnabled());
    expect(screen.getByText("~/Code/vetbook")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(create);
    expect(onCreate).toHaveBeenCalledWith("~/Code", "vetbook", false);
  });
});

describe("Discovery", () => {
  const renderDiscovery = (props: Partial<Parameters<typeof Discovery>[0]> = {}) =>
    render(
      <ApiContext.Provider value={sampleApi()}>
        <Discovery api={sampleDiscovery()} bots={{}} started={false} inputs={["wiki/booking-flow.md"]} onStarted={() => undefined} onBoard={() => undefined} onInbox={() => undefined} onDesign={() => undefined} {...props} />
      </ApiContext.Provider>,
    );

  it("sends the brief with the chosen files to the PM", async () => {
    const api = sampleDiscovery();
    const start = vi.spyOn(api, "start");
    const onStarted = vi.fn();
    renderDiscovery({ api, onStarted });
    expect(screen.getByText("Also reads: wiki/booking-flow.md")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Start discovery/ })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Online booking for small vet clinics" } });
    fireEvent.click(screen.getByRole("button", { name: /Not technical/ }));
    click(/Start discovery/);
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ idea: "Online booking for small vet clinics", profile: "not technical", inputs: ["wiki/booking-flow.md"] }));
  });

  it("keeps a partially written discovery in the research phase", async () => {
    const api = sampleDiscovery();
    const partial = sampleState(1);
    partial.tracks[1].done = false;
    api.state = async () => partial;
    renderDiscovery({ api, started: true });
    expect(await screen.findByRole("heading", { name: "Looking at the market" })).toBeInTheDocument();
  });

  it("ends with what the PM left and a way to the board", async () => {
    const api = sampleDiscovery();
    api.state = async () => sampleState(6);
    const onBoard = vi.fn();
    renderDiscovery({ api, started: true, onBoard });
    await screen.findByText("Discovery finished");
    click(/Open the board/);
    expect(onBoard).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Design the screens/ })).toBeInTheDocument();
  });

  it("follows the documents the PM has written", () => {
    expect(currentStep(null)).toBe(1);
    expect(currentStep(sampleState(0))).toBe(2);
    expect(currentStep(sampleState(3))).toBe(5);
    expect(currentStep(sampleState(6))).toBe(8);
  });
});

describe("Design", () => {
  it("starts the Designer with the tool and the starting point the PO picked", async () => {
    const api = sampleDesignApi();
    const start = vi.spyOn(api, "start");
    const onStarted = vi.fn();
    render(<Design api={api} bots={{}} started={false} onStarted={onStarted} onBoard={() => undefined} />);
    expect(await screen.findByText("Pencil app found")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Claude Design" }));
    fireEvent.click(screen.getByRole("button", { name: "Light only" }));
    click(/Start design/);
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(start).toHaveBeenCalledWith({ tool: "claude-design", platform: "Both", dark: false, references: "" });
  });

  it("shows the screens and the prompt of the one picked", async () => {
    const api = sampleDesignApi();
    api.state = async () => sampleDesign(2);
    render(<Design api={api} bots={{}} started onStarted={() => undefined} onBoard={() => undefined} />);
    const gallery = await screen.findByRole("list", { name: "Screens" });
    expect(screen.getByText("Screens · 2 of 5 approved")).toBeInTheDocument();
    expect(within(gallery).getAllByText("Approved")).toHaveLength(2);
    expect(within(gallery).getByText("Your review")).toBeInTheDocument();
    fireEvent.click(within(gallery).getByRole("button", { name: /Clinic agenda/ }));
    expect(await screen.findByText("docs/design/prompts/clinic-agenda.md")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy prompt/ })).toBeInTheDocument();
  });

  it("ends when every screen is approved", async () => {
    const api = sampleDesignApi();
    api.state = async () => sampleDesign(5);
    const onBoard = vi.fn();
    render(<Design api={api} bots={{}} started onStarted={() => undefined} onBoard={onBoard} />);
    await screen.findByText("Design finished");
    click(/Open the board/);
    expect(onBoard).toHaveBeenCalled();
  });
});
