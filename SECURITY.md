# Security policy

## Supported versions

Only the latest release gets security fixes.

## Reporting a vulnerability

Please report vulnerabilities privately through [GitHub's private vulnerability reporting](https://github.com/giolabs/conclave-studio/security/advisories/new), not in a public issue. Include what is affected (Conclave Studio, the `conclave` CLI, the plugin or the installer), the version and the steps to reproduce.

You will get an answer within 7 days. Once a fix is released, the advisory is published with credit to you, unless you prefer otherwise.

## Scope

Conclave Studio runs the `claude` and `codex` CLIs on your machine under the login you already have in them; it never stores or sees those credentials. The `conclave` binary makes no network requests (ADR-0001). Reports about either of these guarantees are especially welcome.
