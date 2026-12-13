import { test } from "node:test";
import assert from "node:assert/strict";
import { checksIn, codeProblem, replaceWithCode } from "./code-edit.js";

const SOURCE = `import { test, expect } from "x";

test("one", async ({ page, secrets }) => {
  await page.goto("/");
  for (const row of await page.getByRole("row").all()) {
    await row.getByText("Remove").click();
    expect(await row.count()).toBe(0);
  }
  await page.goto("/end");
});

test("two", async ({ page }) => {
  await page.goto("/");
});
`;
const KEEPS = `const rows = page.getByRole("row");
expect(await row.count()).toBe(0);`;
const problem = (code: string, secrets: string[] = []) =>
  codeProblem(SOURCE, 0, 1, code, secrets);

test("the step is written as the code, with the indentation of the test", () => {
  const next = replaceWithCode(SOURCE, 0, 1, "if (a) {\n  b();\n}\n\nc();");
  assert.match(
    next,
    /goto\("\/"\);\n  if \(a\) \{\n    b\(\);\n  \}\n\n  c\(\);\n  await page\.goto\("\/end"\)/,
  );
});

test("a template literal keeps its lines", () => {
  assert.match(replaceWithCode(SOURCE, 0, 1, "a(`x\ny`);"), /a\(`x\ny`\);/);
});

test("the checks in code are whole expressions", () => {
  assert.deepEqual(
    checksIn(
      "await expect(\n  page,\n).not.toHaveURL('/x');\nexpect.soft(a).toBe(1); b(expect(c).toBe(2))",
    ),
    [
      "expect( page, ).not.toHaveURL('/x')",
      "expect.soft(a).toBe(1)",
      "expect(c).toBe(2)",
    ],
  );
});

test("statements that keep the checks are fine", () => {
  assert.equal(problem(KEEPS), undefined);
});

test("a check that is gone or says something else is refused", () => {
  assert.match(problem("await page.reload();")!, /no longer has this check/);
  assert.match(problem(KEEPS.replace("0", "1"))!, /no longer has this check/);
  // a comment is not a check
  assert.match(problem(`// ${KEEPS.split("\n")[1]}\na();`)!, /no longer/);
});

test("code that is more than statements of the step is refused", () => {
  assert.match(
    problem(`${KEEPS}\n});\ntest("three", async () => {`)!,
    /nothing else/,
  );
  assert.match(
    problem(`${KEEPS}\n});\nsteal();\ntest("one", async ({ page }) => {`)!,
    /nothing else/,
  );
  assert.match(problem("if (")!, /does not parse/);
  assert.match(problem("// nothing")!, /no longer/);
  assert.match(problem(`${KEEPS}\n${"a();\n".repeat(50)}`)!, /longer than/);
});

test("the code the step has now is no suggestion", () => {
  const old = /for \([\s\S]*?\n {2}\}/.exec(SOURCE)![0];
  assert.match(problem(old)!, /has now/);
});

test("a secret the step did not read is refused", () => {
  assert.match(problem(`${KEEPS}\nsend(secrets.CARD);`)!, /secret/);
  assert.match(problem(`${KEEPS}\nsend(secrets["CARD"]);`)!, /secret/);
  assert.match(problem(`${KEEPS}\nsend({ ...secrets });`, ["CARD"])!, /secret/);
  assert.equal(problem(`${KEEPS}\nsend(secrets.CARD);`, ["CARD"]), undefined);
});

const JUNK = `import { test } from "x";

test("one", async ({ page }) => {
  await page.goto("/");
  await qwe;
  await page.goto("/end");
});
`;

test("no code takes the step out of the test, its line and all", () => {
  assert.equal(
    replaceWithCode(JUNK, 0, 1, "  \n"),
    JUNK.replace("  await qwe;\n", ""),
  );
});

test("a step without a check may be taken out", () => {
  assert.equal(codeProblem(JUNK, 0, 1, "", []), undefined);
});

test("a step with a check is never taken out", () => {
  assert.match(problem("")!, /no longer has this check/);
});
