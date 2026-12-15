import { invoke } from "../lib/desktop";

export type AccountProvider = "github" | "google";

export interface StudioIdentity { provider: AccountProvider; name: string }
export interface AccountStatus { providers: AccountProvider[]; identity: StudioIdentity | null }
export interface AccountDevice { user_code: string; verification_uri: string; poll_ms: number }

export type AccountPoll =
  | { status: "waiting"; poll_ms: number }
  | { status: "signed_in"; identity: StudioIdentity }
  | { status: "denied" | "expired" };

export const studioAccount = {
  status: () => invoke<AccountStatus>("studio_account_status"),
  start: (provider: AccountProvider) => invoke<AccountDevice>("studio_account_start", { provider }),
  open: () => invoke<void>("studio_account_open"),
  poll: () => invoke<AccountPoll>("studio_account_poll"),
  cancel: () => invoke<void>("studio_account_cancel"),
};

export type StudioAccountApi = typeof studioAccount;
