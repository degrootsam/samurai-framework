// Compile-time check, run by `tsc --noEmit`: a test's own `use` takes the fixtures it attaches and their options,
// as the recorder writes them.
import { test } from "../runner/registry.js";

test(
  "pays an order",
  { use: { fixtures: { order: true }, orderOptions: { items: 3 } } },
  async ({ page }) => {
    await page.goto("/");
  },
);

test.use({ fixtures: { order: false }, orderOptions: { items: 1 } });
