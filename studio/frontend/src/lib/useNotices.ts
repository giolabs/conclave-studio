// The open repository's notifications: kept per repository between launches, shown as toasts,
// in the bell, and as macOS notifications while Studio is in the background.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import * as backend from "./backend";
import type { Bots, Envelope } from "./bots";
import { report } from "./errors";
import type { Target } from "./nextSteps";
import type { HistoryEntry } from "./history";
import { permissionRecord } from "./permissions";
import { stillPending, KEEP, type Notice, TOAST_MS, cardNotices, noticeFor, toasts as visibleToasts } from "./notices";
import type { Activity, BoardCard } from "./types";

const NATIVE_KEY = "conclave-studio-native-notices";
const listKey = (path: string) => `conclave-studio-notices:${path}`;

export interface Notices {
  all: Notice[];
  toasts: Notice[];
  unread: number;
  closedPermission?: (notice: Notice) => "Permission closed" | "Permission answered" | undefined;
  /** The clock the times are shown against. */
  now: number;
  /** Whether macOS shows notifications that arrive while Studio is in the background. */
  native: boolean;
  setNative: (on: boolean) => void;
  open: (n: Notice) => void;
  close: (n: Notice) => void;
  readAll: () => void;
  /** Feed one live bot event, with the bot state from before it. */
  onEvent: (bots: Bots, env: Envelope) => void;
}

export const NoticesContext = createContext<Notices | null>(null);

export function useNoticesContext(): Notices | null {
  return useContext(NoticesContext);
}

function load(path: string): Notice[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(listKey(path)) ?? "[]");
    return Array.isArray(kept) ? (kept as Notice[]) : [];
  } catch (e) {
    report(`could not read the saved notifications, starting empty: ${String(e)}`);
    return [];
  }
}

/** Notifications kept per repository; switching repositories reads that one's list. */
function useStore(path: string | undefined): [Notice[], (change: (all: Notice[]) => Notice[]) => void] {
  const [all, setAll] = useState<Notice[]>(() => (path ? load(path) : []));
  useEffect(() => setAll(path ? load(path) : []), [path]);
  const update = useCallback(
    (change: (all: Notice[]) => Notice[]) =>
      setAll((before) => {
        const next = change(before).slice(0, KEEP);
        if (path) localStorage.setItem(listKey(path), JSON.stringify(next));
        return next;
      }),
    [path],
  );
  return [all, update];
}

/** Re-render when the oldest showing toast that fades is due to go. */
function useFadeTick(all: Notice[], now: number): number {
  const [tick, setTick] = useState(now);
  const due = all.filter((n) => n.kind !== "needs_you" && !n.read && tick - n.at < TOAST_MS).map((n) => n.at + TOAST_MS);
  const next = due.length ? Math.min(...due) : null;
  useEffect(() => {
    if (next === null) return;
    const timer = setTimeout(() => setTick(Date.now()), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [next]);
  return Math.max(tick, now);
}

/** macOS notifications while the window is in the background; focusing it opens the last one. */
function useNative(open: (notice: Notice) => void, path?: string): [boolean, (on: boolean) => void, (n: Notice) => void] {
  const [native, setNativeState] = useState(() => localStorage.getItem(NATIVE_KEY) !== "off");
  const last = useRef<{ path: string | undefined; notice: Notice } | null>(null);
  useEffect(() => {
    const back = () => {
      if (last.current?.path === path && last.current) open(last.current.notice);
      last.current = null;
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [open, path]);
  const setNative = (on: boolean) => {
    localStorage.setItem(NATIVE_KEY, on ? "on" : "off");
    setNativeState(on);
  };
  const send = (n: Notice) => {
    if (!native || !backend.inDesktop() || document.hasFocus()) return;
    last.current = { path, notice: n };
    backend.notifyNative(n.title, n.body).catch((e: unknown) => report(`could not show a macOS notification: ${String(e)}`));
  };
  return [native, setNative, send];
}

export function useNotices(path: string | undefined, cards: BoardCard[], activity: Activity[], bots: Bots, now: number, go: (target: Target) => void, redirect?: (n: Notice) => boolean, history: HistoryEntry[] = []): Notices {
  const [all, update] = useStore(path);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const navigate = useCallback((n: Notice) => {
    if (!redirect?.(n)) go(n.target);
  }, [go, redirect]);
  const [native, setNative, sendNative] = useNative(navigate, path);
  const add = useCallback(
    (fresh: Notice[]) => {
      if (!fresh.length) return;
      update((before) => [...fresh, ...before.filter((n) => !fresh.some((f) => f.id === n.id))]);
      fresh.forEach(sendNative);
    },
    [update, sendNative],
  );
  // A document that starts to wait for the PO; the first board of a repository only sets the base.
  const seen = useRef<{ path: string | undefined; cards: BoardCard[] } | null>(null);
  useEffect(() => {
    const before = seen.current;
    seen.current = { path, cards };
    if (before && before.path === path) add(cardNotices(before.cards, cards, activity, Date.now()));
  }, [path, cards, activity, add]);
  const tick = useFadeTick(all, now);
  const read = (ids: (n: Notice) => boolean) => update((list) => list.map((n) => (ids(n) ? { ...n, read: true } : n)));
  return {
    all,
    closedPermission: (notice) => {
      if (!notice.approval || stillPending(notice, bots, cards)) return undefined;
      const record = permissionRecord({ role: notice.from, id: notice.approval.requestId, sessionId: notice.approval.sessionId }, history);
      return record?.answered ? "Permission answered" : "Permission closed";
    },
    toasts: visibleToasts(all, dismissed, bots, cards, tick),
    unread: all.filter((n) => !n.read).length,
    now: tick,
    native,
    setNative,
    open: (n) => {
      read((m) => m.id === n.id);
      navigate(n);
    },
    close: (n) => {
      setDismissed((d) => new Set(d).add(n.id));
      read((m) => m.id === n.id);
    },
    readAll: () => read(() => true),
    onEvent: (before, env) => {
      const n = noticeFor(before, env, Date.now());
      if (n) add([n]);
    },
  };
}
