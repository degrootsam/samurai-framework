import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { agentFiles, MCP_PACKAGES } from "./agent-files.js";
import { PACKAGE_NAME } from "../project/index.js";
import { frameworkVersion } from "./version.js";

/** The files `samurai init` writes, by path relative to the project folder */
export function scaffold(
  name: string,
  /** Address of the site to test */
  site = "http://localhost:3000",
): Record<string, string> {
  return {
    "package.json":
      JSON.stringify(
        {
          name,
          version: "0.1.0",
          private: true,
          type: "module",
          scripts: { test: "samurai run" },
          dependencies: { [PACKAGE_NAME]: `^${frameworkVersion()}` },
          devDependencies: { ...MCP_PACKAGES, tsx: "^4.21.0" },
        },
        null,
        2,
      ) + "\n",
    "samurai.config.ts": `import { defineConfig } from "${PACKAGE_NAME}";

export default defineConfig({
  srcDir: "./tests",
  browsers: ["firefox"],
  timeout: 30000,
  environments: {
    local: { baseURL: ${JSON.stringify(site)} },
  },
  defaultEnvironment: "local",
});
`,
    "tests/example.spec.ts": `import { expect, test } from "${PACKAGE_NAME}";

test("the button says hello", async ({ page }) => {
  // A page made here, so this runs without a site. On your own site, start with: await page.goto("/");
  await page.setContent(
    '<button onclick="this.nextSibling.hidden = false">Say hello</button><p hidden>Hello!</p>',
  );
  await page.getByRole("button", { name: "Say hello" }).click();
  await expect(page.getByText("Hello!")).toBeVisible();
});
`,
    ".env.example": `# Copy to .env.<environment>, e.g. .env.local. Never commit real values.
# Tests read these as secrets.TEST_PASSWORD; real environment variables win over this file.
SAMURAI_SECRET_TEST_PASSWORD=
`,
    ".gitignore":
      "node_modules\nresult\nlogs\nbrowsers\n.env\n.env.*\n!.env.example\n",
    ...agentFiles(),
  };
}

/** Writes the scaffold into `dir`, never overwriting a file. Returns what was written and what was left alone */
export function initProject(
  dir: string,
  site?: string,
): {
  written: string[];
  skipped: string[];
} {
  const root = path.resolve(dir);
  const written: string[] = [];
  const skipped: string[] = [];
  for (const [file, content] of Object.entries(
    scaffold(
      path
        .basename(root)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-") || "samurai-tests",
      site,
    ),
  )) {
    const target = path.join(root, file);
    if (existsSync(target)) {
      skipped.push(file);
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    written.push(file);
  }
  return { written, skipped };
}
