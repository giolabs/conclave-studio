import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { skipTourWelcome } from "./tour";

afterEach(() => cleanup());

// The app keeps the current screen for a window that loads again; tests start on the board.
afterEach(() => sessionStorage.clear());

// jsdom's window is 1024 px wide; tests run in the standard desktop layout unless they resize it.
Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1440 });

// The tour's welcome shows once per install; tests start with it already offered.
beforeEach(skipTourWelcome);
