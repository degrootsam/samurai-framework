import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  agentToolsFixture,
  OPTIONS,
  SECRET,
  text,
} from "../../testing/agent-tools.js";
import { OriginPolicy } from "./origins.js";
import { secretSites } from "./secret-sites.js";

const fx = agentToolsFixture(9604);
const { setup } = fx;
const page = fx.page;

test(
  "a secret the caller did not allow is refused, and an unset one says so",
  OPTIONS,
  async () => {
    const run = await setup({
      secrets: {
        allowed: ["PASSWORD", "TOKEN"],
        get: (name) => (name === "PASSWORD" ? SECRET : undefined),
        sites: () => [],
      },
    });
    await run.call("navigate", { url: "/" });
    const refused = await run.call("useSecret", { name: "ADMIN_PASSWORD" });
    assert.match(
      text(refused),
      /ADMIN_PASSWORD is not available to the agent; available: PASSWORD, TOKEN/,
    );
    assert.match(
      text(await run.call("useSecret", { name: "TOKEN" })),
      /TOKEN has no value in this environment/,
    );
    assert.equal(run.steps().length, 1);
  },
);

test(
  "useSecret fills the focused field locally and the value appears nowhere",
  OPTIONS,
  async () => {
    const run = await setup({ vision: true });
    await run.call("navigate", { url: "/" });
    assert.match(
      text(await run.call("useSecret", { name: "PASSWORD" })),
      /no field has focus/,
    );

    const password = await run.ref(/\[(e\d+)\] textbox "Password"/);
    await run.call("act", { kind: "click", target: password });
    const filled = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(filled.ok, true, text(filled));
    assert.equal(await page().getByLabel("Password").inputValue(), SECRET);

    // the typed step reads the secret by name
    assert.match(readFileSync(run.file, "utf8"), /fill\(secrets\.PASSWORD\)/);
    // a password field cannot be filled with text the model typed, nor its value checked
    assert.match(
      text(
        await run.call("act", {
          kind: "fill",
          target: password,
          value: "guess",
        }),
      ),
      /holds a secret/,
    );
    assert.match(
      text(
        await run.call("expect", {
          target: password,
          matcher: "toHaveValue",
          expected: "x",
        }),
      ),
      /holds a secret/,
    );

    // a field the caller marked secret, and one that was typed into with a secret: snapshots show a mask
    const key = await run.ref(/\[(e\d+)\] textbox "API key"/);
    await run.call("act", { kind: "click", target: key });
    await run.call("useSecret", { name: "PASSWORD" });
    const snapshot = text(await run.call("snapshot", {}));
    assert.match(snapshot, /textbox "Password" value="••••"/);
    assert.match(snapshot, /textbox "API key" value="••••"/);

    // the secret is in no tool result and no event, and images are off once it may be on screen
    const everything = JSON.stringify([run.results, run.events]);
    assert.equal(everything.includes(SECRET), false);
    assert.equal(readFileSync(run.file, "utf8").includes(SECRET), false);
    assert.match(
      text(await run.call("screenshot", {})),
      /images are off for this run/,
    );
  },
);

test(
  "a secret in a visible field is masked in the next snapshot even when the caller did not mark it",
  OPTIONS,
  async () => {
    const run = await setup({ answers: ["allow"] });
    await run.call("navigate", { url: "/" });
    await run.call("act", {
      kind: "click",
      target: await run.ref(/\[(e\d+)\] textbox "Email"/),
    });
    await run.call("useSecret", { name: "PASSWORD" });
    const snapshot = text(await run.call("snapshot", {}));
    assert.equal(snapshot.includes(SECRET), false);
    assert.match(snapshot, /textbox "Email" value="••••"/);
  },
);

test(
  "a screenshot is refused while a field the caller marked secret shows its value",
  OPTIONS,
  async () => {
    const run = await setup({ vision: true });
    await run.call("navigate", { url: "/" });
    // the password input draws dots: images stay on
    const password = await run.ref(/\[(e\d+)\] textbox "Password"/);
    await run.call("act", { kind: "click", target: password });
    await run.call("useSecret", { name: "PASSWORD" });
    assert.equal((await run.call("screenshot", {})).ok, true);

    // #key is marked secret and is plain text: with a value in it, no image is taken
    await page().evaluate(
      "document.getElementById('key').value = 'not-for-the-model'",
    );
    const refused = await run.call("screenshot", {});
    assert.equal(refused.ok, false);
    assert.match(
      text(refused),
      /shows the value of a field marked secret \(#key\)/,
    );
    assert.equal(
      JSON.stringify(run.results).includes("not-for-the-model"),
      false,
    );

    await page().evaluate("document.getElementById('key').value = ''");
    assert.equal((await run.call("screenshot", {})).ok, true);
  },
);

test(
  "a secret goes into a plain field only when the person allows it, asked once for each field",
  OPTIONS,
  async () => {
    const run = await setup({ answers: ["deny", "allow"] });
    await run.call("navigate", { url: "/" });
    await run.call("act", {
      kind: "click",
      target: await run.ref(/\[(e\d+)\] textbox "Email"/),
    });
    const refused = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(refused.ok, false);
    assert.match(text(refused), /did not allow the secret PASSWORD in textbox/);
    assert.equal(await page().getByLabel("Email").inputValue(), "");
    assert.match(
      run.questions[0]!,
      /type the secret PASSWORD into textbox "Email" on http.*not a password field\. Allow it\?/,
    );
    for (let i = 0; i < 2; i++)
      assert.equal(
        (await run.call("useSecret", { name: "PASSWORD" })).ok,
        true,
      );
    assert.equal(run.questions.length, 2);
  },
);

test(
  "a secret is not typed on a site the person let the agent onto until they allow that too",
  OPTIONS,
  async () => {
    const run = await setup({ answers: ["allow", "deny"] });
    const opened = await run.call("navigate", { url: fx.otherOrigin() });
    assert.equal(opened.ok, true, text(opened));
    await page().evaluate(
      "document.body.innerHTML = '<input type=password id=p>'; document.getElementById('p').focus()",
    );
    const refused = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(refused.ok, false);
    assert.match(
      run.questions[1]!,
      /which is not a site it belongs to \(http:\/\/[^)]+\)\. Allow it\?/,
    );
  },
);

test(
  "a secret goes by itself only on its own site, even among the sites the run started with",
  OPTIONS,
  async () => {
    const other = fx.otherOrigin();
    const home = fx.appOrigin();
    const run = await setup({
      origins: new OriginPolicy([home, other]),
      secrets: {
        allowed: ["PASSWORD", "CARD"],
        get: () => SECRET,
        sites: secretSites({ CARD: [`${other}/pay`] }, home),
      },
      answers: ["deny"],
    });
    const focusPassword =
      "document.body.innerHTML = '<input type=password id=p>'; document.getElementById('p').focus()";
    // On the other site: CARD belongs there, PASSWORD does not
    await run.call("navigate", { url: other });
    await page().evaluate(focusPassword);
    assert.equal((await run.call("useSecret", { name: "CARD" })).ok, true);
    const refused = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(refused.ok, false);
    assert.equal(run.questions.length, 1);
    assert.match(
      run.questions[0]!,
      /type the secret PASSWORD into .* on http.*which is not a site it belongs to \(http/,
    );
    // On the home site PASSWORD goes without a question
    await run.call("navigate", { url: `${home}/` });
    const password = await run.ref(/\[(e\d+)\] textbox "Password"/);
    await run.call("act", { kind: "click", target: password });
    assert.equal((await run.call("useSecret", { name: "PASSWORD" })).ok, true);
    assert.equal(run.questions.length, 1);
  },
);

const focusPasswordField =
  "document.body.innerHTML = '<input type=password id=p>'; document.getElementById('p').focus()";
const focusPlainField =
  "document.body.innerHTML = '<input id=t>'; document.getElementById('t').focus()";
const ALWAYS = "always allow on this site";

test(
  "with rememberSecretSites, always allowing a site in a password field types the secret, emits secretSite and asks no more there",
  OPTIONS,
  async () => {
    const other = fx.otherOrigin();
    const run = await setup({
      origins: new OriginPolicy([fx.appOrigin(), other]),
      rememberSecretSites: true,
      answers: [ALWAYS],
    });
    await run.call("navigate", { url: other });
    await page().evaluate(focusPasswordField);
    const typed = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(typed.ok, true, text(typed));
    assert.deepEqual(run.choices, [[ALWAYS, "allow", "deny"]]);
    assert.deepEqual(
      run.events.filter((event) => event.type === "secretSite"),
      [{ type: "secretSite", name: "PASSWORD", site: new URL(other).origin }],
    );
    await page().evaluate(focusPasswordField);
    const again = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(again.ok, true, text(again));
    assert.equal(run.questions.length, 1);
    // The site is the secret's own now, but a plain field there is still asked about, with allow or deny only
    await page().evaluate(focusPlainField);
    const plain = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(plain.ok, false);
    assert.deepEqual(run.choices[1], ["allow", "deny"]);
    assert.match(run.questions[1]!, /which is not a password field\. Allow/);
  },
);

test(
  "with rememberSecretSites, always allowing a site in a plain field remembers the site but not the field",
  OPTIONS,
  async () => {
    const other = fx.otherOrigin();
    const run = await setup({
      origins: new OriginPolicy([fx.appOrigin(), other]),
      rememberSecretSites: true,
      answers: [ALWAYS],
    });
    await run.call("navigate", { url: other });
    await page().evaluate(focusPlainField);
    const typed = await run.call("useSecret", { name: "PASSWORD" });
    assert.equal(typed.ok, true, text(typed));
    assert.deepEqual(run.choices, [[ALWAYS, "allow", "deny"]]);
    assert.deepEqual(
      run.events.filter((event) => event.type === "secretSite"),
      [{ type: "secretSite", name: "PASSWORD", site: new URL(other).origin }],
    );
    // A password field on that site goes without a question; the same plain field asks again
    await page().evaluate(focusPasswordField);
    assert.equal((await run.call("useSecret", { name: "PASSWORD" })).ok, true);
    assert.equal(run.questions.length, 1);
    await page().evaluate(focusPlainField);
    assert.equal((await run.call("useSecret", { name: "PASSWORD" })).ok, false);
    assert.deepEqual(run.choices[1], ["allow", "deny"]);
  },
);

test(
  "without rememberSecretSites, or on the secret's own site, the person can only allow or deny",
  OPTIONS,
  async () => {
    const other = fx.otherOrigin();
    const run = await setup({
      origins: new OriginPolicy([fx.appOrigin(), other]),
      answers: [ALWAYS],
    });
    await run.call("navigate", { url: other });
    await page().evaluate(focusPasswordField);
    assert.equal((await run.call("useSecret", { name: "PASSWORD" })).ok, false);
    assert.deepEqual(run.choices, [["allow", "deny"]]);
    // A plain field on the secret's own site never offers it, even with the option
    const own = await setup({ rememberSecretSites: true });
    await own.call("navigate", { url: "/" });
    await own.call("act", {
      kind: "click",
      target: await own.ref(/\[(e\d+)\] textbox "Email"/),
    });
    await own.call("useSecret", { name: "PASSWORD" });
    assert.deepEqual(own.choices, [["allow", "deny"]]);
    assert.equal(
      [...run.events, ...own.events].some((e) => e.type === "secretSite"),
      false,
    );
  },
);

test("a variable is typed and written as env.NAME", OPTIONS, async () => {
  const run = await setup({ variables: { EMAIL: "ann@example.com" } });
  await run.call("navigate", { url: "/" });
  const target = await run.ref(/\[(e\d+)\] textbox "Email"/);
  await run.call("act", { kind: "click", target });
  const filled = await run.call("useVariable", { name: "EMAIL" });
  assert.equal(filled.ok, true, text(filled));
  assert.match(text(filled), /fill\(env\.EMAIL\)/);
  assert.match(readFileSync(run.file, "utf8"), /fill\(env\.EMAIL\)/);
  assert.equal(
    await page().getByLabel("Email").inputValue(),
    "ann@example.com",
  );
});

test(
  "a password the goal itself gives is typed as written; any other text is still refused",
  OPTIONS,
  async () => {
    const run = await setup({
      goal: "Sign in with the wrong password nope, and check the error",
    });
    await run.call("navigate", { url: "/" });
    const password = await run.ref(/\[(e\d+)\] textbox "Password"/);
    const filled = await run.call("act", {
      kind: "fill",
      target: password,
      value: "nope",
    });
    assert.equal(filled.ok, true, text(filled));
    assert.equal(await page().getByLabel("Password").inputValue(), "nope");
    assert.match(readFileSync(run.file, "utf8"), /fill\("nope"\)/);
    for (const value of ["no", "guess"])
      assert.match(
        text(await run.call("act", { kind: "fill", target: password, value })),
        /holds a secret/,
        value,
      );
  },
);
