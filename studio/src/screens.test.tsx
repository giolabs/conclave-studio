import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DocumentScreen } from "./components/DocumentScreen";
import { InboxScreen } from "./components/InboxScreen";
import { ApiContext } from "./lib/api";
import { SAMPLE_NOW } from "./lib/sample";
import { sampleApi } from "./lib/sampleApi";

function withApi(ui: React.ReactNode) {
  const api = sampleApi();
  render(<ApiContext.Provider value={api}>{ui}</ApiContext.Provider>);
  return api;
}

describe("Decision inbox", () => {
  it("lists what waits for the PO with the questions and the recommended options", async () => {
    withApi(<InboxScreen now={SAMPLE_NOW} onOpen={() => {}} />);
    const list = await screen.findByRole("region", { name: "Needs your decision" });
    expect(within(list).getByText("Auth with Clerk")).toBeInTheDocument();
    expect(within(list).getByText("2 grey zones")).toBeInTheDocument();
    expect(within(list).getByText("4m")).toBeInTheDocument();
    expect(screen.getByText("Where does the user record of truth live?")).toBeInTheDocument();
    expect(screen.getAllByText("Recommended")).toHaveLength(2);
  });

  it("keeps Accept disabled while grey zones are open, and saves picked options with the note", async () => {
    const api = withApi(<InboxScreen now={SAMPLE_NOW} onOpen={() => {}} />);
    const accept = await screen.findByRole("button", { name: /Accept ADR-0005/ });
    expect(accept).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Session lookup on every request/));
    fireEvent.change(screen.getByPlaceholderText(/Add a note/), { target: { value: "Revocation matters more" } });
    fireEvent.click(screen.getByRole("button", { name: "Save 1 answer" }));
    await waitFor(() => expect(api.calls).toContain("answer ADR-0005 34 b Revocation matters more"));
    await waitFor(() => expect(screen.queryByText("Which session strategy does the API use?")).not.toBeInTheDocument());
  });

  it("takes a written answer for a grey zone without options and lists the other ones", async () => {
    const api = sampleApi();
    const [item] = await api.inbox();
    const converted = { ...item, since_ms: null, questions: [{ line: 89, text: "When do we enable the remote cache?", options: [] }], unresolved: [{ line: 63, field: null, text: "Options considered." }, { line: 7, field: "applies_to", text: "" }] };
    render(<ApiContext.Provider value={{ ...api, inbox: async () => [converted] }}>{<InboxScreen now={SAMPLE_NOW} onOpen={() => {}} />}</ApiContext.Provider>);
    fireEvent.change(await screen.findByLabelText("Your answer"), { target: { value: "When CI takes over 10 minutes" } });
    fireEvent.change(screen.getByLabelText("Line 63"), { target: { value: "Auth0: no free organizations tier." } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save" })[0]);
    await waitFor(() => expect(api.calls).toContain('resolve ADR-0005 63 "Auth0: no free organizations tier."'));
    fireEvent.click(screen.getByRole("button", { name: "Ask the Tech Lead bot to fill them in" }));
    await waitFor(() => expect(api.calls.some((c) => c.startsWith("run tech_lead Fill in the grey zones of ADR-0005"))).toBe(true));
    expect(screen.getByText(/only you answer its grey zones/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save 1 answer" }));
    await waitFor(() => expect(api.calls).toContain('answer ADR-0005 89 "When CI takes over 10 minutes"'));
  });

  it("needs a note to request changes", async () => {
    const api = withApi(<InboxScreen now={SAMPLE_NOW} onOpen={() => {}} />);
    const button = await screen.findByRole("button", { name: "Request changes" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/Add a note/), { target: { value: "Compare Auth0 pricing" } });
    fireEvent.click(button);
    await waitFor(() => expect(api.calls).toContain("changes ADR-0005 Compare Auth0 pricing"));
  });

  it("asks the backend to accept once every grey zone is answered", async () => {
    const api = withApi(<InboxScreen now={SAMPLE_NOW} onOpen={() => {}} />);
    await screen.findByText("Where does the user record of truth live?");
    fireEvent.click(screen.getByLabelText(/Clerk is the source/));
    fireEvent.click(screen.getByLabelText(/Short-lived JWT/));
    fireEvent.click(screen.getByRole("button", { name: "Save 2 answers" }));
    const accept = await screen.findByRole("button", { name: /Accept ADR-0005/ });
    await waitFor(() => expect(accept).toBeEnabled());
    fireEvent.click(accept);
    await waitFor(() => expect(api.calls).toContain("accept ADR-0005"));
    expect(await screen.findByText(/Nothing waits for you/)).toBeInTheDocument();
  });
});

describe("Document detail", () => {
  it("renders the markdown, shows the source and the diff", async () => {
    const api = withApi(<DocumentScreen id="ADR-0005" />);
    expect(await screen.findByRole("heading", { level: 1, name: "ADR-0005: Auth with Clerk" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Status" })).getByText("proposed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Source" }));
    expect(screen.getByText(/kind: adr/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Diff vs a1b2c3d" }));
    expect(await screen.findByText(/\+- \[x\] Where does the user record/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run conclave check ADR-0005" }));
    await waitFor(() => expect(api.calls).toContain("check ADR-0005"));
  });

  it("does not render raw HTML from a document", async () => {
    const api = sampleApi();
    const doc = await api.document("ADR-0005");
    render(
      <ApiContext.Provider value={{ ...api, document: async () => ({ ...doc, body: '# T\n\n<img src=x onerror="alert(1)">' }) }}>
        <DocumentScreen id="ADR-0005" />
      </ApiContext.Provider>,
    );
    await screen.findByRole("heading", { name: "T" });
    expect(document.querySelector("img")).toBeNull();
  });

  it("shows a Scrum plugin document read-only, with nothing to accept", async () => {
    const api = sampleApi();
    const doc = await api.document("ADR-0005");
    const scrum = { ...doc, id: "ADR-001", kind: null, owner: "scrum" as const, status: "proposed", steps: ["proposed", "accepted"], questions: [], grey_zones: 0 };
    render(
      <ApiContext.Provider value={{ ...api, document: async () => scrum }}>
        <DocumentScreen id="ADR-001" />
      </ApiContext.Provider>,
    );
    expect(await screen.findByRole("note")).toHaveTextContent("The Scrum Conclave plugin owns this document");
    expect(within(screen.getByRole("list", { name: "Status" })).getByText("proposed")).toBeInTheDocument();
    expect(screen.queryByText("Accept")).toBeNull();
  });
});
