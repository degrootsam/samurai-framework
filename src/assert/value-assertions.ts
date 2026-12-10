import { AssertionError } from "./assertion-error.js";
import { equalsWith, subsetMatches } from "./asymmetric.js";
import { toPass, type RetryOptions } from "./retry-assertions.js";
import { matchesText } from "./text-match.js";
import {
  callAndCatch,
  describeOutcome,
  isCloseTo,
  lengthOf,
  thrownMatches,
  type ThrowExpectation,
} from "./value-matchers.js";

function isNumeric(value: unknown): value is number | bigint {
  return typeof value === "number" || typeof value === "bigint";
}

export class ValueAssertions<T> {
  private readonly actual: T;
  private readonly negated: boolean;

  constructor(actual: T, negated = false) {
    this.actual = actual;
    this.negated = negated;
  }

  /** Inverts the next matcher */
  get not(): ValueAssertions<T> {
    return new ValueAssertions(this.actual, !this.negated);
  }

  private assert(
    pass: boolean,
    matcher: string,
    expected: unknown,
    actual: unknown = this.actual,
  ) {
    if (pass !== this.negated) return;
    throw new AssertionError({
      matcher: this.negated ? `not.${matcher}` : matcher,
      expected,
      actual,
    });
  }

  private compare(
    matcher: string,
    expected: number | bigint,
    check: (actual: number | bigint, expected: number | bigint) => boolean,
  ) {
    const actual = this.actual;
    if (!isNumeric(actual) || !isNumeric(expected)) {
      throw new TypeError(
        `${matcher} expects numbers, received ${typeof actual} and ${typeof expected}`,
      );
    }
    this.assert(check(actual, expected), matcher, expected);
  }

  /**
   * Strict identity (`Object.is`)
   * @param expected The value
   */
  toBe(expected: unknown) {
    this.assert(Object.is(this.actual, expected), "toBe", expected);
  }

  /**
   * Deep structural equality, strict: a property that is `undefined` differs from a missing one (Jest's `toEqual`
   * ignores it). `expected` may hold asymmetric matchers (`expect.any(Number)`, ...)
   * @param expected The value
   */
  toEqual(expected: unknown) {
    this.assert(equalsWith(this.actual, expected), "toEqual", expected);
  }

  /**
   * The object has the properties of `expected` (nested objects likewise; arrays need the same length); `expected` may hold asymmetric matchers
   * @param expected The properties it has to have
   */
  toMatchObject(expected: object) {
    const actual = this.actual;
    if (typeof actual !== "object" || actual === null) {
      throw new TypeError(
        `toMatchObject expects an object, received ${actual === null ? "null" : typeof actual}`,
      );
    }
    if (typeof expected !== "object" || expected === null) {
      throw new TypeError(
        `toMatchObject expects an object to match, received ${typeof expected}`,
      );
    }
    this.assert(subsetMatches(actual, expected), "toMatchObject", expected);
  }

  /**
   * The array has an item that `toEqual` `item`
   * @param item What has to be in it
   */
  toContainEqual(item: unknown) {
    const actual = this.actual;
    if (!Array.isArray(actual)) {
      throw new TypeError(
        `toContainEqual expects an array, received ${typeof actual}`,
      );
    }
    this.assert(
      actual.some((entry) => equalsWith(entry, item)),
      "toContainEqual",
      item,
    );
  }

  /** Expects `null` */
  toBeNull() {
    this.assert(this.actual === null, "toBeNull", null);
  }

  /** Expects `undefined` */
  toBeUndefined() {
    this.assert(this.actual === undefined, "toBeUndefined", undefined);
  }

  /** Anything but `undefined` (`null` is defined) */
  toBeDefined() {
    this.assert(this.actual !== undefined, "toBeDefined", "defined");
  }

  /**
   * A string, array or array-like with this `length`
   * @param expected The length
   */
  toHaveLength(expected: number) {
    const length = lengthOf(this.actual);
    if (length === undefined) {
      throw new TypeError(
        `toHaveLength expects a value with a length, received ${this.actual === null ? "null" : typeof this.actual}`,
      );
    }
    this.assert(length === expected, "toHaveLength", expected, length);
  }

  /**
   * The number is within half a unit of the `digits`-th decimal (default 2) of `expected`
   * @param expected The number
   * @param digits How many decimals have to agree
   */
  toBeCloseTo(expected: number, digits = 2) {
    const actual = this.actual;
    if (typeof actual !== "number" || typeof expected !== "number") {
      throw new TypeError(
        `toBeCloseTo expects numbers, received ${typeof actual} and ${typeof expected}`,
      );
    }
    this.assert(isCloseTo(actual, expected, digits), "toBeCloseTo", expected);
  }

  /**
   * Expects an instance of the class
   * @param expected The class
   */
  toBeInstanceOf(expected: abstract new (...args: any[]) => unknown) {
    if (typeof expected !== "function") {
      throw new TypeError(
        `toBeInstanceOf expects a class, received ${typeof expected}`,
      );
    }
    this.assert(this.actual instanceof expected, "toBeInstanceOf", expected);
  }

  /**
   * The function throws, optionally an error whose message contains a string or matches a RegExp, that is an
   * instance of a class, or whose message equals an error's. Synchronous functions only
   * @param expected What the error has to be like: a part of its message, a pattern or its class
   */
  toThrow(expected?: ThrowExpectation) {
    const fn = this.actual;
    if (typeof fn !== "function") {
      throw new TypeError(`toThrow expects a function, received ${typeof fn}`);
    }
    const outcome = callAndCatch(fn as () => unknown);
    this.assert(
      thrownMatches(outcome, expected),
      "toThrow",
      expected ?? "an error",
      describeOutcome(outcome),
    );
  }

  /** Expects a value that counts as true: anything but `false`, `0`, `""`, `null`, `undefined` and `NaN` */
  toBeTruthy() {
    this.assert(Boolean(this.actual), "toBeTruthy", "truthy");
  }

  /** Expects a value that counts as false: `false`, `0`, `""`, `null`, `undefined` or `NaN` */
  toBeFalsy() {
    this.assert(!this.actual, "toBeFalsy", "falsy");
  }

  /**
   * Array includes `item`, or string contains substring `item`
   * @param item What has to be in it
   */
  toContain(item: unknown) {
    const actual = this.actual;
    if (typeof actual === "string") {
      if (typeof item !== "string") {
        throw new TypeError(
          `toContain on a string expects a string, received ${typeof item}`,
        );
      }
      this.assert(actual.includes(item), "toContain", item);
      return;
    }
    if (Array.isArray(actual)) {
      this.assert(actual.includes(item), "toContain", item);
      return;
    }
    throw new TypeError(
      `toContain expects an array or string, received ${typeof actual}`,
    );
  }

  /**
   * String contains `pattern` (string) or matches it (RegExp)
   * @param pattern The text or pattern
   */
  toMatch(pattern: string | RegExp) {
    const actual = this.actual;
    if (typeof actual !== "string") {
      throw new TypeError(
        `toMatch expects a string, received ${typeof actual}`,
      );
    }
    this.assert(matchesText(actual, pattern, "contains"), "toMatch", pattern);
  }

  /**
   * Expects a number greater than this one
   * @param expected The number to compare with
   */
  toBeGreaterThan(expected: number | bigint) {
    this.compare("toBeGreaterThan", expected, (a, b) => a > b);
  }

  /**
   * Expects a number greater than or equal to this one
   * @param expected The number to compare with
   */
  toBeGreaterThanOrEqual(expected: number | bigint) {
    this.compare("toBeGreaterThanOrEqual", expected, (a, b) => a >= b);
  }

  /**
   * Expects a number less than this one
   * @param expected The number to compare with
   */
  toBeLessThan(expected: number | bigint) {
    this.compare("toBeLessThan", expected, (a, b) => a < b);
  }

  /**
   * Expects a number less than or equal to this one
   * @param expected The number to compare with
   */
  toBeLessThanOrEqual(expected: number | bigint) {
    this.compare("toBeLessThanOrEqual", expected, (a, b) => a <= b);
  }

  /**
   * Runs the function (sync or async) until it stops throwing, then resolves; with `.not`, until it throws.
   * The default timeout is 0: one try. A failure rethrows the last error
   */
  toPass(options?: RetryOptions): Promise<void> {
    const block = this.actual;
    if (typeof block !== "function") {
      throw new TypeError(
        `toPass expects a function, received ${typeof block}`,
      );
    }
    return toPass(block as () => unknown, options, this.negated);
  }
}
