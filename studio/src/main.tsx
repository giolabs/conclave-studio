import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { reportUncaught } from "./lib/errors";
import { applyStoredTheme } from "./lib/theme";
import "./styles.css";

applyStoredTheme();
reportUncaught();

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
