import { callToSource } from "../../steps/emit.js";
import type { LocatorCall, TextMatcher } from "../../steps/model.js";

/** A locator call in short, as the Assert panel shows it: `heading "Sign in"`, `label "Email"`, `li.item` */
export function describeCall(call: LocatorCall): string {
  switch (call.method) {
    case "getByRole":
      return call.name === undefined
        ? call.role
        : `${call.role} ${quoted(call.name)}`;
    case "getByLabel":
      return `label ${quoted(call.text)}`;
    case "getByText":
      return `text ${quoted(call.text)}`;
    case "getByTestId":
      return `test id "${call.testId}"`;
    case "getByCss":
      return call.css;
    case "locator":
      return call.xpath;
    default:
      return callToSource(call);
  }
}

/** A text as the panel shows it: in quotes, a RegExp as written */
const quoted = (text: TextMatcher) =>
  typeof text === "string"
    ? `"${text}"`
    : `/${text.regex.source}/${text.regex.flags}`;
