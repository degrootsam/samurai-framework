import type { BrowserPermission } from "../flows/core/permissions.js";
import type { SupportedBrowser } from "../types/browser.js";
import type { Modifier, TestAnnotation } from "../types/test.js";

/**
 * One call of a locator expression, as written in a spec: `page.getByRole("button", { name: "Save" })`.
 * A RegExp text or name is tested as written, so it never comes with `exact`, `match` or `ignoreCase`.
 * `nth`, `first`, `last` and `filter` narrow the calls before them, so they never start a chain
 */
export type LocatorCall =
  | { method: "locator"; xpath: string }
  | { method: "getByCss"; css: string }
  | {
      method: "getByText" | "getByLabel";
      text: TextMatcher;
      /** `false`: a case-insensitive substring. Absent: the framework's default, a full case-sensitive match */
      exact?: boolean;
      match?: "full" | "partial";
      ignoreCase?: boolean;
    }
  | {
      method: "getByPlaceholder" | "getByAltText" | "getByTitle";
      text: TextMatcher;
      exact?: boolean;
    }
  | {
      method: "getByRole";
      role: string;
      name?: TextMatcher;
      exact?: boolean;
      /** The heading level */
      level?: number;
      checked?: boolean | "mixed";
      pressed?: boolean | "mixed";
      expanded?: boolean;
      selected?: boolean;
      disabled?: boolean;
      includeHidden?: boolean;
    }
  | { method: "getByTestId"; testId: string }
  /** The n-th match, 0-based; a negative index counts from the end */
  | { method: "nth"; index: number }
  | { method: "first" }
  | { method: "last" }
  /** Keeps the matches whose text contains the string (case-insensitive) or matches the RegExp */
  | { method: "filter"; hasText: TextMatcher };

/** A chain of locator calls on `page`, and the locators `withFallbacks` falls back to, most preferred first */
export interface LocatorSpec {
  chain: LocatorCall[];
  fallbacks: LocatorCall[][];
  /**
   * The iframes the element is in, outermost first, as `page.frameLocator(…)` takes them: every chain (the fallbacks
   * too) searches inside the last one. Absent for an element of the page itself
   */
  frames?: string[];
}

/** A text to type or compare with */
export type TextValue =
  | { kind: "literal"; value: string }
  | { kind: "env"; name: string }
  | { kind: "secret"; name: string }
  /** One of the test's declared `inputs`, `inputs.name` */
  | { kind: "input"; name: string }
  /** A variable an earlier step of the test stored, `const name = await …` */
  | { kind: "variable"; name: string }
  /** An output of a fixture the test destructures, `order.id` */
  | { kind: "fixture"; fixture: string; path: string };

/**
 * An output of a fixture the test destructures, `order.id`: the fixture's name and the dotted key in its value
 * (`"id"`, `"address.city"`). Each key is a plain identifier
 */
export interface FixtureOutputRef {
  fixture: string;
  path: string;
}

/** What an assertion expects of text: a string or a regular expression */
export type TextMatcher = string | { regex: { source: string; flags: string } };

/**
 * What a text check expects: a text, a regular expression, a variable an earlier step of the test stored, or an
 * output of a fixture the test destructures
 */
export type ExpectedText =
  TextMatcher | { variable: string } | FixtureOutputRef;

export type Expectation =
  | {
      matcher:
        | "toBeVisible"
        | "toBeHidden"
        | "toBeEnabled"
        | "toBeChecked"
        | "toBeFocused"
        | "toBeDisabled"
        | "toBeEditable"
        | "toBeAttached"
        | "toBeInViewport"
        | "toBeEmpty";
    }
  | { matcher: "toHaveClass"; expected: TextMatcher }
  | { matcher: "toHaveCSS"; name: string; expected: TextMatcher }
  | {
      matcher:
        | "toHaveText"
        | "toContainText"
        | "toHaveValue"
        | "toHaveId"
        | "toHaveAccessibleName"
        | "toHaveAccessibleDescription";
      expected: ExpectedText;
    }
  | { matcher: "toHaveAttribute"; name: string; expected: ExpectedText }
  | { matcher: "toHaveCount"; expected: number };

/** What an assertion expects of the page itself: its URL or title */
export interface PageExpectation {
  matcher: "toHaveURL" | "toHaveTitle";
  expected: ExpectedText;
}

/** A file generated when the step runs: seeded random bytes of `size`, never stored in the project */
export interface GeneratedFileSpec {
  name: string;
  /** Bytes */
  size: number;
  /** MIME type; `dropFiles` gives it to the page, `setInputFiles` gets it from the name's extension */
  type?: string;
  /** How the size is written in the source (`"60 MB"`, `1048576`); written back while it still means `size` */
  sizeSource?: string;
}

/** A file a step sets or drops: one stored in the project (relative to the project folder), or a generated one */
export type FileEntry = { path: string } | { generate: GeneratedFileSpec };

/**
 * The option `selectOption` chooses: a string (the option's value or its label), or exactly one of its `value`,
 * `label` or position
 */
export type SelectChoice =
  string | { value: string } | { label: string } | { index: number };

/**
 * What a `store` step reads: an element's text (`innerText`), a field's value (`inputValue`), an element's attribute
 * (`getAttribute`), or the page's URL or title
 */
/** A pattern as written in a regex literal */
export interface Pattern {
  source: string;
  flags: string;
}

/**
 * A URL with stored values, environment variables or fixture outputs in it,
 * `` `/orders/${orderId}?as=${env.customerEmail}&id=${order.id}` ``: its text and the values, in order
 */
export interface UrlTemplate {
  parts: (string | { variable: string } | { env: string } | FixtureOutputRef)[];
}

export type StoreSource =
  | { from: "text" | "value"; locator: LocatorSpec }
  | { from: "attribute"; locator: LocatorSpec; attribute: string }
  | { from: "url" | "title" };

/** The statements the codec reads and writes, each of which may be limited to some browsers */
type KnownStep =
  /** `url` is a template when it holds stored values */
  | { kind: "goto"; url: string | UrlTemplate }
  | { kind: "click"; locator: LocatorSpec }
  /** An action on an element with no argument: ticks or unticks it, moves the pointer over it, double-clicks it, empties a field */
  | {
      kind: "check" | "uncheck" | "hover" | "dblclick" | "clear";
      locator: LocatorSpec;
    }
  /** Chooses one option of a `<select>`; a list of options is `custom` */
  | { kind: "selectOption"; locator: LocatorSpec; option: SelectChoice }
  /** `output` saves the typed value as that output, `{ output: "name" }` */
  | { kind: "fill"; locator: LocatorSpec; value: TextValue; output?: string }
  | {
      kind: "expect";
      locator: LocatorSpec;
      not: boolean;
      expectation: Expectation;
      /**
       * Saves what passed as that output. Read only with `toHaveText`, `toContainText`, `toHaveValue` and
       * `toHaveAttribute`, never with `not`: any other shape is `custom`
       */
      output?: string;
    }
  /** Saves an element's text as an output, `outputs.save(name, locator, /pattern/)`: the first group, else the whole match */
  | {
      kind: "saveOutput";
      name: string;
      locator: LocatorSpec;
      pattern?: { source: string; flags: string };
    }
  /** An assertion on the page, `expect(page).toHaveURL(…)` */
  | { kind: "expectPage"; not: boolean; expectation: PageExpectation }
  /** A key pressed while the element has focus, e.g. `Enter` to submit a field. Named as Playwright names keys */
  | { kind: "press"; locator: LocatorSpec; key: string }
  | { kind: "waitForNetworkIdle" }
  /** A fixed pause, in milliseconds */
  | { kind: "waitForTimeout"; ms: number }
  /** Saves the page as evidence under the run's results; never compares */
  | { kind: "screenshot"; name: string; fullPage: boolean }
  /** Sets the files of an `<input type=file>`; no files clears it */
  | { kind: "setInputFiles"; locator: LocatorSpec; files: FileEntry[] }
  /** Drops files on an element, as dragging them from the desktop does */
  | { kind: "dropFiles"; locator: LocatorSpec; files: FileEntry[] }
  /**
   * Stores what it reads from the page in a variable that later steps of the test use,
   * `const name = (await locator.innerText()) ?? "";` or `const name = await page.url();`
   */
  | {
      kind: "store";
      name: string;
      source: StoreSource;
      /** Keeps part of what is read: the first group, else the whole match, else "" (`?.match(/…/)?.[1] ?? ""`) */
      pattern?: Pattern;
    };

/** The restricted set of statements the recorder writes. Anything else in a test is a `custom` step */
export type Step =
  | (KnownStep & {
      /**
       * The browsers the step runs in, written as `if (browserName === "chrome") { … }` around its statement
       * (several: `if (["chrome", "firefox"].includes(browserName)) { … }`). Absent or empty: every browser, the
       * plain statement
       */
      browsers?: SupportedBrowser[];
    })
  /** A statement the codec does not understand, kept verbatim */
  | { kind: "custom"; code: string };

/** A step and where its statement sits in the source */
export interface ParsedStep {
  step: Step;
  /** Offset of the statement's first character (after leading comments) */
  start: number;
  end: number;
  /** Offset where the statement's own lines begin, leading comments included */
  anchor: number;
}

export interface ParsedTest {
  /** describe titles, then the test title */
  titlePath: string[];
  name: string;
  steps: ParsedStep[];
  /** Offset just after the `{` of the test body, and of its closing `}` */
  bodyStart: number;
  bodyEnd: number;
  /** Where the whole test starts: the full start of its statement, so the comments and blank line above are included */
  start: number;
  /** Where the whole test ends: the end of its statement, after the `;` */
  end: number;
  /**
   * False when the test call isn't a statement of its own (a loop or `if` body without braces, an arrow's
   * expression body), so it can't be removed without breaking the file
   */
  removable: boolean;
  /**
   * The fixtures the test's callback destructures, and the offset where another one goes: after the last one
   * (`list`), inside an empty `{}` (`empty`) or inside the empty `()` of a callback without parameters (`none`).
   * Undefined when the parameter can't take one: a plain identifier, or a rest element
   */
  fixtures?: { names: string[]; at: number; shape: "list" | "empty" | "none" };
  /** `skip` or `fixme` (not run), or `only` (focused), as the runner applies it: a modifier on a `describe` counts */
  modifier?: Modifier;
  /** The `{ reason }` written with the `skip` or `fixme` that applies, when it is a string literal */
  reason?: string;
  /** The `inputs` of the test's options object, in source order; undefined without the key */
  inputs?: TestInput[];
  /** The `outputs` of the test's options object; undefined without the key */
  outputs?: string[];
  /** The `annotations` of the test's options object; undefined without the key or with an empty list */
  annotations?: TestAnnotation[];
  /**
   * The `permissions` and `geolocation` of the test's own `use` option; undefined without both. Its other options are
   * not read (they stay as written when it is edited)
   */
  use?: TestUse;
  /** The range of the test's options object (`test(title, { … }, fn)`), when it has one */
  options?: { start: number; end: number };
  /** Offset just after the title argument, where an options object goes */
  titleEnd: number;
}

/** A fixed place, as `use.geolocation` sets it */
export interface TestLocation {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

/** What the codec reads and writes of a test's own `use` option: its browser permissions and its location */
export interface TestUse {
  permissions?: BrowserPermission[];
  geolocation?: TestLocation;
  /** The fixtures the test attaches (`true`) or turns off (`false`) by name: `use.fixtures` */
  fixtures?: Record<string, boolean>;
  /**
   * The option values the test sets for a fixture, by fixture name: `use.orderOptions: { items: 2 }` is
   * `{ order: { items: 2 } }`. Only an object of string, number and boolean literals (and objects of them) is read;
   * another one is passed over
   */
  fixtureOptions?: Record<string, FixtureOptionValues>;
}

/** The values a test sets in a fixture's option fixture (`use.<name>Options`): literals, nested by path */
export interface FixtureOptionValues {
  [key: string]: string | number | boolean | FixtureOptionValues;
}

/** A declared input and the value it gets when nothing supplies one */
export interface TestInput {
  name: string;
  default: string;
}

/** A `test` or `describe` call the codec can't read: its title isn't a plain string, or its function isn't written inline */
export interface UnparsedTest {
  kind: "test" | "describe";
  /** The statement's range, as for `ParsedTest` */
  start: number;
  end: number;
  /** `dynamic-options`: the options object isn't a literal the codec can read (`{ inputs: defaults }`, a variable) */
  reason: "dynamic-title" | "not-inline" | "dynamic-options";
}
