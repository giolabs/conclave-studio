import { ArrowLeft, ArrowRight, Check, ExternalLink, GitFork } from "lucide-react";
import { useEffect, useState } from "react";
import type { AccountDevice, AccountProvider, AccountStatus, StudioAccountApi } from "../../data/account";
import { t } from "../../lib/i18n";
import { GraphiteTitleBar } from "../graphite/TitleBar";

const providerName: Record<AccountProvider, string> = { github: "GitHub", google: "Google" };

function ProviderIcon({ provider }: { provider: AccountProvider }) {
  return provider === "github" ? <GitFork size={16} aria-hidden /> : <span className="studio-sign-in-google" aria-hidden />;
}

function Grants() {
  return <section className="studio-sign-in-grants">
    <h3>{t("What each one grants")}</h3>
    {(["github", "google"] as const).map((provider) => <div key={provider}>
      <span><ProviderIcon provider={provider} /></span>
      <div><strong>{providerName[provider]}</strong> <code>openid · profile</code>
        <p>{t("Identity for Studio. Repository access comes from your local Git and GitHub CLI setup.")}</p>
      </div>
    </div>)}
  </section>;
}

export function StudioSignIn({ api, onBack, onNext }: { api: StudioAccountApi; onBack: () => void; onNext: () => void }) {
  const [status, setStatus] = useState<AccountStatus>();
  const [device, setDevice] = useState<AccountDevice>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState<"privacy" | "terms">();

  useEffect(() => {
    let active = true;
    api.status().then(
      (value) => { if (active) setStatus(value); },
      (failure: unknown) => { if (active) setError(String(failure)); },
    );
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!device) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const result = await api.poll();
        if (!active) return;
        if (result.status === "waiting") {
          timer = setTimeout(() => void check(), result.poll_ms);
          return;
        }
        setDevice(undefined);
        if (result.status === "signed_in") {
          setStatus((previous) => previous && { ...previous, identity: result.identity });
          setError("");
        } else {
          setError(result.status === "denied" ? t("Sign-in was declined in your browser.") : t("The verification code expired. Start again."));
        }
      } catch (failure) {
        if (active) {
          setDevice(undefined);
          setError(String(failure));
        }
      }
    }
    timer = setTimeout(() => void check(), device.poll_ms);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, device]);

  async function openBrowser() {
    try {
      await api.open();
      setError("");
    } catch (failure) {
      setError(String(failure));
    }
  }

  async function start(provider: AccountProvider) {
    setBusy(true);
    setError("");
    try {
      setDevice(await api.start(provider));
      await openBrowser();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(next?: () => void) {
    setBusy(true);
    setDevice(undefined);
    setError("");
    try {
      await api.cancel();
      next?.();
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  return <main className="studio-sign-in" data-testid="studio-sign-in">
    <GraphiteTitleBar title="Conclave Studio" section={t("Sign in")} themeControl />
    <div className="studio-sign-in-layout">
      <section className="studio-sign-in-copy">
        <p className="studio-sign-in-eyebrow">{t("Account")}</p>
        <h1>{t("Sign in to")}<br />Conclave Studio.</h1>
        <p>{t("Link your Product Owner identity. You confirm decisions in Studio with your existing repository access.")}</p>
        <footer>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => setInfo((old) => old === "privacy" ? undefined : "privacy")} aria-expanded={info === "privacy"}>{t("Privacy")}</button>
            <button type="button" onClick={() => setInfo((old) => old === "terms" ? undefined : "terms")} aria-expanded={info === "terms"}>{t("Provider terms")}</button>
          </div>
          {info === "privacy" && <p>{t("Studio keeps your linked profile on this device. Your password stays with your identity provider.")}</p>}
          {info === "terms" && <p>{t("Your identity provider shows its terms when you authorize Studio in the browser.")}</p>}
        </footer>
      </section>
      <section className="studio-sign-in-card" aria-label={t("Studio account")}>
        <header><h2>{t("Continue with")}</h2><p>{t("Sign-in opens in your browser.")}</p></header>
        {status?.identity && !device && <div className="studio-sign-in-result" role="status">
          <Check size={17} /><span>{t("Linked as {0}", status.identity.name)}</span>
        </div>}
        {device ? <div className="studio-sign-in-device" data-testid="studio-account-challenge">
          <p role="status">{t("Approve the sign-in in your browser. Enter this code if asked.")}</p>
          <code>{device.user_code}</code>
          <span>{device.verification_uri}</span>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="graphite-launch-button graphite-primary" onClick={() => void openBrowser()}>{t("Open browser")}<ExternalLink size={14} /></button>
            <button type="button" className="graphite-launch-button" disabled={busy} onClick={() => void cancel()}>{t("Cancel sign-in")}</button>
          </div>
        </div> : <div className="studio-sign-in-providers">
          {(["github", "google"] as const).map((provider) => <button type="button" key={provider}
            className={provider === "github" ? "graphite-launch-button graphite-primary" : "graphite-launch-button"}
            disabled={busy || !status?.providers.includes(provider)} onClick={() => void start(provider)}>
            <ProviderIcon provider={provider} /> {t("Continue with {0}", providerName[provider])}
          </button>)}
          {status && !status.providers.length && <p role="status">{t("Studio sign-in is unavailable in this installation. You can continue locally.")}</p>}
          {!status && !error && <p role="status">{t("Checking account providers…")}</p>}
        </div>}
        {error && <p role="alert" className="text-bad">{error}</p>}
        <Grants />
        <div className="studio-sign-in-actions">
          <button className="graphite-launch-button" disabled={busy} onClick={() => void cancel(onBack)}><ArrowLeft size={14} />{t("Back")}</button>
          <button className="graphite-launch-button" disabled={busy} onClick={() => void cancel(onNext)}>
            {status?.identity ? t("Continue to runtimes") : t("Continue locally")}<ArrowRight size={14} />
          </button>
        </div>
      </section>
    </div>
  </main>;
}
