---
title: "Runners"
description: "Run SAMURAI's scheduled jobs on your own machine: pair a runner, start it, and what to allow through the firewall"
---

A runner runs the jobs your company schedules in SAMURAI on a machine of yours, with the browsers on that machine, and sends the results back. It only makes outbound HTTPS calls and opens no port, so it works behind a firewall and a company proxy.

## What it needs

- Node.js 24 or newer, with npm.
- A normal user account (not root) and about 1 GB of free disk space per job.
- The browsers, installed once:

  ```sh
  npx @revektory/samurai-framework browsers install
  ```

## Pair and start

In SAMURAI, open **Company › Runners › Add a runner** and run the command it shows on the machine:

```sh
npx @revektory/samurai-runner pair --server https://app.samuraitesting.com smr_...
```

The code works once, for 15 minutes. Then:

```sh
npx @revektory/samurai-runner doctor     # checks Node, the server, the browsers and the disk
npx @revektory/samurai-runner start      # takes jobs until stopped
```

Keep `start` running with your service manager (systemd, launchd, a Windows service). Ctrl+C lets the current job finish first. For CI or a short-lived container, `run-once` takes at most one job and exits.

On Linux, run `npx @revektory/samurai-runner isolate` once to run every job as its own system user, so a test can't read the runner's token.

## Network: what to allow

The runner opens no port, so nothing needs to come in. Allow these outbound connections, all HTTPS on port 443:

| Host                     | Needed for                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `app.samuraitesting.com` | Always: pairing, taking jobs, status, secrets and the results                       |
| `s3.nl-ams.scw.cloud`    | Every job: downloading the project and uploading screenshots and reports            |
| `registry.npmjs.org`     | The first job on a new framework version, the project's dependencies, pnpm/Yarn/Bun |
| `registry.yarnpkg.com`   | Yarn projects whose lockfile points there                                           |
| `storage.googleapis.com` | `browsers install`: Chrome for Testing and its chromedriver                         |
| `archive.mozilla.org`    | `browsers install`: Firefox                                                         |
| Your git host            | Projects that run from git: the repository's host (`github.com`, `gitlab.com`, …)   |

The tests also reach the sites they test, on those sites' own ports.

Some setups change the list:

- **Your own SAMURAI server:** its address instead of `app.samuraitesting.com`, and the storage address it uses instead of `s3.nl-ams.scw.cloud`.
- **Your company's own bucket:** also that bucket's address.
- **A registry mirror** named in the project's `.npmrc`: that mirror instead of the public registries.
- **Your company's secret vault:**

  | Vault                      | Allow                                                                    |
  | -------------------------- | ------------------------------------------------------------------------ |
  | HashiCorp Vault or OpenBao | The vault's address and port (often 8200)                                |
  | Azure Key Vault            | `login.microsoftonline.com` and `<your-vault>.vault.azure.net`, port 443 |
  | AWS Secrets Manager        | `secretsmanager.<region>.amazonaws.com`, port 443                        |

  A managed identity or instance role signs in through the cloud machine's own metadata address, which needs no rule.

Behind a company proxy, set `HTTPS_PROXY` (and `NO_PROXY` for addresses that skip it) before you start the runner. The runner, npm and the tests all use it. `doctor` tells you whether the server answers.

## What a job can reach

A job runs your project's code on the runner's machine: the tests, and the `webServer` command that starts your app. Plan the machine with that in mind.

- **The environment is cleaned.** The tests and the `webServer` command get the path, home, locale, proxy and browser settings, and your project's secrets. The runner's token and the job's token never reach them.
- **Every process of the job ends with it.** After the tests the runner ends what the job started, also a server that detached from its parent. On Linux and macOS it finds them by a mark in their environment; a program that starts another one with an emptied environment drops that mark. Windows can only end the process tree.
- **A server the job didn't start is never used.** When something already listens on a `webServer` address, the run fails, even with `reuseExistingServer: true`. It may be another job's server, or not your app at all.
- **On Linux, isolate jobs** (`--isolation user`, see the runner's README): each job runs as its own user, and its clean-up ends every process of that user and removes its files.
- **macOS and Windows have no per-job user.** The job runs as the runner's own user, so its code can read what that user can, the runner's pairing file and token included. Use a dedicated user or machine for the runner, and run only projects you trust on it.
- **Several runners on one machine** share the user they run as. A job can then see, and stop, another runner's processes. Give each runner its own user, or isolate jobs on Linux.
