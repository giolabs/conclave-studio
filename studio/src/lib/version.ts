import cargo from "../../src-tauri/Cargo.toml?raw";

/** Reads the version from the Studio crate, which the release workflow checks against the rest. */
export function crateVersion(manifest: string): string {
  const version = /^version = "([^"]+)"/m.exec(manifest)?.[1];
  if (!version) throw new Error("src-tauri/Cargo.toml has no version");
  return version;
}

/** The version this build of Studio was released as. */
export const APP_VERSION: string = crateVersion(cargo);

const REPO = "https://github.com/giolabs/conclave-studio";

/** The project's page and the notes of this release. */
export const LINKS = {
  repo: REPO,
  release: `${REPO}/releases/tag/v${APP_VERSION}`,
};
