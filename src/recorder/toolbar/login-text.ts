/**
 * The words of Pick login check (the hint bar while recording an auth fixture's login test, and its question), as
 * the design has them. A pair is the text before and after a name the toolbar fills in.
 */
export const LOGIN_TEXT = {
  recording: [
    "Recording the login for ",
    ". Log in, then pick what shows you’re logged in.",
  ],
  pick: "Pick login check",
  picking: "Click the element that shows you’re logged in.",
  cancels: "Esc cancels.",
  question: ["Use ", " as the login check?"],
  explain:
    "The fixture counts as logged in while it is visible. It is also added to the test as a check.",
  use: "Use as login check",
  another: "Pick another",
  /** Around the label, which shows with " visible" after it */
  picked: ["Login check: ", ". Save the recording to use it."],
  visible: " visible",
  change: "Change",
} as const;
