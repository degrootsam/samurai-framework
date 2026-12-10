---
title: "Install and run a first test"
description: "Make a project and run its example test"
---

Install SAMURAI, run a first test and write one for your own site. You need [Node.js](https://nodejs.org) 24 or newer.

## 1. Create a project

```sh
npx -p @revektory/samurai-framework samurai init my-tests
cd my-tests
npm install
npx samurai browsers install firefox
```

The last command downloads the Firefox that the tests run in. You need it once per computer; the Firefox you browse with is not used.

The project now has these files:

| File                    | What it is for                                                |
| ----------------------- | ------------------------------------------------------------- |
| `samurai.config.ts`     | The settings, such as which site to test and in which browser |
| `tests/example.spec.ts` | A first test                                                  |
| `package.json`          | The dependencies; `npm test` runs your tests                  |
| `.env.example`          | Shows how to give a test a password or another secret         |
| `.gitignore`            | Keeps results and secrets out of Git                          |

## 2. Run the first test

```sh
npx samurai run
```

Firefox opens, the test runs and the window closes. The test makes a small page, clicks its button and checks the text that appears:

```ts title="tests/example.spec.ts"
import { expect, test } from "@revektory/samurai-framework";

test("the button says hello", async ({ page }) => {
  // A page made here, so this runs without a site.
  // On your own site, start with: await page.goto("/");
  await page.setContent(
    '<button onclick="this.nextSibling.hidden = false">Say hello</button><p hidden>Hello!</p>',
  );
  await page.getByRole("button", { name: "Say hello" }).click();
  await expect(page.getByText("Hello!")).toBeVisible();
});
```

Add `--headless` to run without a window.

## 3. Test your own site

Put the address of your site in `samurai.config.ts`, as the `baseURL` of the `local` environment:

```ts title="samurai.config.ts"
import { defineConfig } from "@revektory/samurai-framework";

export default defineConfig({
  srcDir: "./tests",
  browsers: ["firefox"],
  timeout: 30000,
  environments: {
    local: { baseURL: "http://localhost:3000" },
  },
  defaultEnvironment: "local",
});
```

Then add a test as `tests/home.spec.ts`. A path that starts with `/` opens on the `baseURL`:

```ts title="tests/home.spec.ts"
import { expect, test } from "@revektory/samurai-framework";

test("the home page has a heading", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
```

Start your site, then run only this test:

```sh
npx samurai run --file tests/home.spec.ts
```

Or let SAMURAI write the test while you click through your site:

```sh
npx samurai record tests/first.spec.ts --new "my first recording"
```

## 4. Read the result

Each test is listed as it finishes, with the reason when it fails. The full report is in `result/report.json`.

## Where to go next

- [Organise tests](/framework/write-tests/organise/): group tests, share set-up between them and skip some.
- [Find elements](/framework/write-tests/find/): find the button, field or text a test needs.
- [Check results](/framework/write-tests/check/): check what is on the page.
- [Environments and secrets](/framework/write-tests/environments/): run the same tests on staging, and sign in without a password in your code.
- [Command line](/framework/reference/cli/): every command and option.
- [Come from Playwright](/framework/get-started/from-playwright/): bring the tests you already have.
