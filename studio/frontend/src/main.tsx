import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { desktopBridge, inDesktop } from "./lib/desktop";
import { reportUncaught } from "./lib/errors";
import { lang } from "./lib/i18n";
import { applyStoredTheme } from "./lib/theme";
import "./styles.css";
import "./graphite.css";

const electron = !!desktopBridge();
if (electron) document.documentElement.dataset.host = "electron";
const graphite = electron || (!inDesktop() && new URLSearchParams(window.location.search).has("graphite"));
if (graphite) document.documentElement.dataset.ui = "graphite";
document.documentElement.lang = lang();
applyStoredTheme(graphite ? "dark" : undefined);
reportUncaught();

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
