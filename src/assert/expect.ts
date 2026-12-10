import Page from "../browser/page.js";
import Locator from "../locator/locator.js";
import {
  any,
  anything,
  arrayContaining,
  objectContaining,
  stringContaining,
  stringMatching,
} from "./asymmetric.js";
import {
  poll,
  type PollAssertions,
  type PollOptions,
} from "./retry-assertions.js";
import { LocatorAssertions } from "./locator-assertions.js";
import { PageAssertions } from "./page-assertions.js";
import { ValueAssertions } from "./value-assertions.js";

export { takePendingAssertions } from "./pending-assertions.js";

/** `expect`: the assertions for a locator, a page or a plain value, plus the asymmetric matchers */
export interface Expect {
  /** Auto-retrying assertions on a page element */
  (locator: Locator): LocatorAssertions;
  /** Auto-retrying assertions on the page URL and title */
  (page: Page): PageAssertions;
  /** Synchronous assertions on a plain value */
  <T>(value: T): ValueAssertions<T>;
  /**
   * The value matchers, retried until they pass: `await expect.poll(() => getStatus()).toBe("done")`
   * @param fn Gives the value to check
   */
  poll<T>(
    fn: () => T | Promise<T>,
    options?: PollOptions,
  ): PollAssertions<Awaited<T>>;
  /**
   * Matches any value of the type, inside `toEqual` and `toMatchObject`
   * @param type A class, such as `Number` or `Date`
   */
  any: typeof any;
  /** Matches any value but `null` and `undefined`, inside `toEqual` and `toMatchObject` */
  anything: typeof anything;
  /**
   * Matches a text that contains this one, inside `toEqual` and `toMatchObject`
   * @param part The text
   */
  stringContaining: typeof stringContaining;
  /**
   * Matches a text that fits the pattern, inside `toEqual` and `toMatchObject`
   * @param pattern The pattern
   */
  stringMatching: typeof stringMatching;
  /**
   * Matches a list that has all of these items, inside `toEqual` and `toMatchObject`
   * @param items The items
   */
  arrayContaining: typeof arrayContaining;
  /**
   * Matches an object that has these properties, inside `toEqual` and `toMatchObject`
   * @param shape The properties
   */
  objectContaining: typeof objectContaining;
}

function expectValue(value: unknown) {
  if (value instanceof Locator) return new LocatorAssertions(value);
  if (value instanceof Page) return new PageAssertions(value);
  return new ValueAssertions(value);
}

export const expect: Expect = Object.assign(expectValue as Expect, {
  poll,
  any,
  anything,
  stringContaining,
  stringMatching,
  arrayContaining,
  objectContaining,
});
