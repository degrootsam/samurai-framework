---
title: "Environments and secrets"
description: "A base URL and variables per environment, and secrets that are masked in logs and reports"
---

One spec runs against several targets (local, staging, production) by choosing an environment when you start the run.

## Environments

Declare them in `samurai.config.ts`:

```ts
export default defineConfig({
  baseURL: "https://example.com",
  timeout: 30000,
  environments: {
    dev: {
      baseURL: "http://localhost:3000",
      variables: {
        testUser: "dev@example.com",
        pageSize: 5,
        betaFeatures: true,
      },
    },
    staging: {
      baseURL: "https://staging.example.com",
      timeout: 60000,
      expect: { timeout: 10000 },
      variables: {
        testUser: "qa@example.com",
        pageSize: 20,
        betaFeatures: false,
      },
    },
  },
  defaultEnvironment: "dev",
});
```

```sh
npx samurai run                 # dev
npx samurai run --env staging   # staging
SAMURAI_ENV=staging npx samurai run
```

Which setting wins is in [Configuration](/framework/reference/configuration/#precedence).

## Variables

`variables` hold **test data** that differs per environment: account names, page sizes, feature flags. Values are strings, numbers or booleans. In a test they are on the read-only `env` fixture:

```ts
test("search", async ({ page, env }) => {
  await page.goto("/search");
  await page.getByLabel("Account").fill(String(env.testUser));
  await expect(page.getByCss("li.result")).toHaveCount(Number(env.pageSize));
});
```

A name that isn't defined fails the test, so a typo can't test the wrong thing.

**Never put secrets in `variables`.** They are not masked.

## Secrets

Secrets are credentials and tokens. They come from, in order of priority:

1. **Real environment variables** named `SAMURAI_SECRET_<NAME>`
2. **`.env.<environment>`** in the working directory, same variable names

```sh
# .env.staging  (git-ignored)
SAMURAI_SECRET_ADMIN_PASSWORD=correct-horse
SAMURAI_SECRET_API_TOKEN=abc123
```

```ts
test("admin login", async ({ page, secrets }) => {
  await page.getByLabel("Password").fill(secrets.ADMIN_PASSWORD!);
});
```

- Names are `UPPER_SNAKE_CASE`. An empty value counts as unset.
- A secret that isn't set fails only the tests that read it: `Secret ADMIN_PASSWORD has no value for staging.`
- Printing `secrets` shows `••••`. Only reading a property gives the value.
- `.env` files are git-ignored. Commit only `.env.example`.

In CI, set the secrets as repository or environment secrets and expose them as `SAMURAI_SECRET_*` environment variables.

## Masking

Every secret of the environment is replaced with `••••` in:

- the logs;
- `result/report.json`: errors, expected and actual values, page logs.

Not masked: screenshots and anything the page shows on screen. See the [known limits](/framework/releases/known-limits/).
