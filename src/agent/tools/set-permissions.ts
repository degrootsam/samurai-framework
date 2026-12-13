import { z } from "zod";
import type { Browser } from "../../browser/browser.js";
import {
  BROWSER_PERMISSIONS,
  type BrowserPermission,
} from "../../flows/core/permissions.js";
import type { UseOptions } from "../../types/use.js";
import type { StepRecorder } from "../recording.js";
import type { PermissionsQuestion } from "../types.js";
import { defineTool } from "./context.js";

/** What the tool needs from the run besides the tools' context */
export interface PermissionsRun {
  /** Grants permissions on the live browser */
  browser: Pick<Browser, "grantPermissions">;
  /** The `use` options the run's browser started with */
  use: Pick<UseOptions, "permissions" | "geolocation">;
  /** Shows the person what the agent asks for and whether they allow it */
  approve(question: PermissionsQuestion): Promise<boolean>;
}

/**
 * `setPermissions`: gives the test browser permissions and, if asked, a fixed location, in its own `use` option,
 * after the person said yes. The permissions the run already has stay, so nothing the test relied on goes. The page
 * gets them at once: the permissions for the site it is on and every site it opens next, the location as well.
 */
export function setPermissions(steps: StepRecorder, run: PermissionsRun) {
  return defineTool({
    name: "setPermissions",
    description:
      "Give the test browser permissions (geolocation, notifications, camera, microphone, clipboard-read, clipboard-write) " +
      "and, with geolocation, the fixed location the page gets (always give one: without it the browser has no position). Use it when the page asks for a permission or a location the " +
      "browser does not give it (a prompt, a 'location unavailable' message, a test that behaves differently per " +
      "browser). It is written in the test's own options and applies to the page at once; the permissions it has stay. " +
      "The person is asked first, every time; mention the change in your summary.",
    inputSchema: z.object({
      permissions: z
        .array(z.enum(BROWSER_PERMISSIONS))
        .min(1)
        .describe("The permissions the test needs"),
      location: z
        .object({
          latitude: z.number().min(-90).max(90),
          longitude: z.number().min(-180).max(180),
        })
        .optional()
        .describe("A fixed place the page gets as the browser's location"),
      reason: z
        .string()
        .min(1)
        .max(200)
        .describe("One line for the person: why the test needs this"),
    }),
    async execute({ permissions, location, reason }, context) {
      if (
        permissions.includes("geolocation") &&
        !location &&
        !steps.ownUse.geolocation &&
        !run.use.geolocation
      )
        return {
          ok: false,
          error:
            "setPermissions(): geolocation needs a location: give location, the place the page should get",
        };
      const question: PermissionsQuestion = {
        permissions,
        ...(location && { location }),
        reason,
      };
      if (!(await run.approve(question)))
        return {
          ok: false,
          error:
            "setPermissions(): the person did not allow it; the test is unchanged. Go on without it, and say in your summary what the test needs",
        };
      const own = steps.ownUse;
      const wanted = new Set<BrowserPermission>([
        ...permissions,
        ...(run.use.permissions ?? []),
        ...(own.permissions ?? []),
      ]);
      await run.browser.grantPermissions(permissions);
      if (location) await context.page.context().use({ geolocation: location });
      const change = steps.setOwnUse(
        {
          permissions: BROWSER_PERMISSIONS.filter((name) => wanted.has(name)),
          ...((location ?? own.geolocation) && {
            geolocation: location ?? own.geolocation,
          }),
        },
        reason,
      );
      context.emit({ type: "permissions", change, source: steps.source });
      return {
        ok: true,
        message: `The test now has ${change.after.permissions!.join(", ")}${change.after.geolocation ? ` and the location ${change.after.geolocation.latitude}, ${change.after.geolocation.longitude}` : ""}. The page has them now; reload it if it asked before.`,
      };
    },
  });
}
