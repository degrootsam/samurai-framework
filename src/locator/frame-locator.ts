import type { FilterOptions } from "./filter-step.js";
import type Locator from "./locator.js";
import type { FrameContext } from "./locator.js";
import type { RoleOptions } from "./role-locator.js";
import {
  attributeSelector,
  cssSelector,
  labelSelector,
  roleSelector,
  testIdSelector,
  textSelector,
  type ExactOption,
  type Selector,
  type TextOptions,
} from "./selector.js";

/** Builds a locator of the page that searches inside a frame, as the page builds its own */
export type FrameLocatorFactory = (
  selector: string | readonly Selector[],
  frame: FrameContext,
) => Locator;

/**
 * The document inside an iframe: its `getBy*` and `locator` search there, also when the iframe shows another site
 * (an embedded payment form). Made with `page.frameLocator(selector)` or `locator.contentFrame()`. The iframe is found
 * again on every search, so a frame that loads late or reloads is waited for like any element.
 * @example
 *  await page.frameLocator("#payment").getByLabel("Card number").fill("4242 4242 4242 4242");
 */
export class FrameLocator {
  private readonly frame: FrameContext;

  /** `iframe` is the locator of the iframe element (its first match is used); `make` builds a locator inside it */
  constructor(
    private readonly iframe: Locator,
    private readonly make: FrameLocatorFactory,
  ) {
    this.frame = {
      current: () => iframe.frameContext(),
      get selector() {
        return iframe.selector;
      },
    };
  }

  /** The iframe element itself */
  public owner(): Locator {
    return this.iframe;
  }

  /** Elements matching a CSS selector or an XPath inside the frame; `options` filter them as `filter()` does */
  public locator(selector: string, options?: FilterOptions<Locator>): Locator {
    const found = this.make(selector, this.frame);
    return options === undefined ? found : found.filter(options);
  }

  /** As `page.getByCss`, inside the frame */
  public getByCss(css: string): Locator {
    return this.make([cssSelector(css)], this.frame);
  }

  /** As `page.getByRole`, inside the frame */
  public getByRole(role: string, options?: RoleOptions): Locator {
    return this.make([roleSelector(role, options)], this.frame);
  }

  /** As `page.getByText`, inside the frame */
  public getByText(text: string | RegExp, options?: TextOptions): Locator {
    return this.make([textSelector(text, options)], this.frame);
  }

  /** As `page.getByLabel`, inside the frame */
  public getByLabel(text: string | RegExp, options?: TextOptions): Locator {
    return this.make([labelSelector(text, options)], this.frame);
  }

  /** As `page.getByPlaceholder`, inside the frame */
  public getByPlaceholder(
    text: string | RegExp,
    options?: ExactOption,
  ): Locator {
    return this.make(
      [attributeSelector("placeholder", text, options)],
      this.frame,
    );
  }

  /** As `page.getByAltText`, inside the frame */
  public getByAltText(text: string | RegExp, options?: ExactOption): Locator {
    return this.make([attributeSelector("alt", text, options)], this.frame);
  }

  /** As `page.getByTitle`, inside the frame */
  public getByTitle(text: string | RegExp, options?: ExactOption): Locator {
    return this.make([attributeSelector("title", text, options)], this.frame);
  }

  /** As `page.getByTestId`, inside the frame */
  public getByTestId(testId: string): Locator {
    return this.make([testIdSelector(testId)], this.frame);
  }

  /** An iframe inside this frame */
  public frameLocator(selector: string): FrameLocator {
    return new FrameLocator(this.locator(selector), this.make);
  }
}
