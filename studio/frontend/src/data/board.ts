import type { Board } from "../lib/types";
import { invoke, listen } from "../lib/desktop";

export interface BoardData {
  openedPath(): Promise<string | null>;
  snapshot(): Promise<Board | null>;
  subscribe(update: (board: Board) => void, fail: (message: string) => void): Promise<() => void>;
}

export const desktopBoard: BoardData = {
  openedPath: () => invoke("repo_path"),
  snapshot: () => invoke("board_snapshot"),
  async subscribe(update, fail) {
    const stopBoard = await listen<Board>("board", ({ payload }) => update(payload));
    try {
      const stopError = await listen<string>("board-error", ({ payload }) => fail(payload));
      return () => {
        stopBoard();
        stopError();
      };
    } catch (error) {
      stopBoard();
      throw error;
    }
  },
};
