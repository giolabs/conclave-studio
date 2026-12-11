import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// The app keeps the current screen for a window that loads again; tests start on the board.
afterEach(() => sessionStorage.clear());
