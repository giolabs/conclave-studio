import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [operation, ...args] = process.argv.slice(2);
const state = process.env.CONCLAVE_ACCOUNT_FIXTURE_STATE;
const url = new URL(args.at(-1));
const provider = url.hostname.split(".")[0];
assert.ok(["github", "google"].includes(provider));
assert.equal(url.protocol, "https:");
const issuer = url.origin;

if (operation === "open") {
  assert.equal(url.pathname, "/activate");
  assert.equal(url.searchParams.get("code"), "ABCD-EFGH");
  await writeFile(join(state, "browser.txt"), url.href);
  process.exit(0);
}

assert.equal(operation, "curl");
assert.equal(args[0], "-q");
assert.ok(args.includes("--config"));
assert.ok(args.includes("=https"));
assert.ok(!args.some((arg) => arg.includes("private-fixture")));
let input = "";
for await (const chunk of process.stdin) input += chunk;
const response = (body, status = 200) => process.stdout.write(`${JSON.stringify(body)}\n${status}`);
const config = (key) => {
  const line = input.split("\n").find((line) => line.startsWith(`${key} = `));
  return line ? JSON.parse(line.slice(key.length + 3)) : "";
};

switch (url.pathname) {
  case "/.well-known/openid-configuration":
    response({ issuer, device_authorization_endpoint: issuer + "/device", token_endpoint: issuer + "/token", userinfo_endpoint: issuer + "/userinfo" });
    break;
  case "/device": {
    const body = new URLSearchParams(config("data"));
    assert.equal(body.get("client_id"), `${provider}-desktop`);
    assert.equal(body.get("scope"), "openid profile");
    await writeFile(join(state, "attempt.txt"), "pending");
    response({ device_code: `private-fixture-${provider}`, user_code: "ABCD-EFGH", verification_uri: issuer + "/activate",
      verification_uri_complete: issuer + "/activate?code=ABCD-EFGH", expires_in: 600, interval: 1 });
    break;
  }
  case "/token": {
    const body = new URLSearchParams(config("data"));
    assert.equal(body.get("device_code"), `private-fixture-${provider}`);
    assert.equal(body.get("grant_type"), "urn:ietf:params:oauth:grant-type:device_code");
    const approved = await readFile(join(state, "attempt.txt"), "utf8");
    if (approved === "pending") {
      await writeFile(join(state, "polled.txt"), "pending");
      response({ error: "authorization_pending" }, 400);
    } else if (approved === "denied") {
      response({ error: "access_denied" }, 400);
    } else {
      response({ access_token: `private-fixture-${provider}-access`, token_type: "Bearer" });
    }
    break;
  }
  case "/userinfo":
    assert.equal(config("header"), `Authorization: Bearer private-fixture-${provider}-access`);
    response({ sub: `${provider}-fixture-user`, name: "Fixture Product Owner" });
    break;
  default:
    throw new Error("Unexpected identity request");
}
