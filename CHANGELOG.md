## 0.25.10 (2026-12-19)

### 🚀 Features

- **framework:** let the cloud pick where samurai cloud run goes

### ❤️ Thank You

- Sam

## 0.25.9 (2026-12-18)

### 🚀 Features

- **framework:** start the webServer when recording

### 🩹 Fixes

- **runner:** navigations to the machine itself are never unverified
- **framework:** a web server doesn't inherit ELECTRON_RUN_AS_NODE

### ❤️ Thank You

- Sam

## 0.25.8 (2026-12-18)

### 🩹 Fixes

- **framework:** leave caches and .gitignored files out of a publish, take long paths

### ❤️ Thank You

- Sam

## 0.25.7 (2026-12-18)

### 🚀 Features

- **runner:** end every process a job started, never reuse a foreign server
- **runner:** send what a hosted limit measured with the finish
- **runner:** tell an app server that failed to start from other refusals
- **framework:** report a run's web servers, route loopback through the browser proxy

### 🩹 Fixes

- **framework:** samurai cloud no longer maps bucket_unreachable
- **framework:** samurai cloud run without --env says to publish when nothing is published

### ❤️ Thank You

- Sam

## 0.25.6 (2026-12-18)

### 🚀 Features

- **framework:** the CLI words of board CiTriggersGaps and snippets that install first
- **framework:** samurai cloud publish and samurai cloud run

### ❤️ Thank You

- Sam

## 0.25.5 (2026-12-16)

### 🚀 Features

- **framework:** the login check question while it finds a locator, and when it can't
- **framework:** pick an auth fixture's login check from the recorder toolbar
- **framework:** a network fixture replays a HAR file

### 🩹 Fixes

- **framework:** the login check's loading and error panels use the question panel's colour
- **framework:** a HAR file's check says let through and nothing to clean up

### ❤️ Thank You

- Sam

## 0.25.4 (2026-12-16)

### 🚀 Features

- **framework:** a fixture check says what each phase did
- **framework:** check a fixture, see what uses it, rename it in specs
- **framework:** steps read fixture outputs
- **framework:** fixture option values nest by path in the codec
- **framework:** restart a recording with other fixtures
- **framework:** the step codec reads and writes a test's fixture options
- **framework:** fixture events name the secret outputs
- **framework:** record with fixtures
- **framework:** a fixture scope reports its fixtures' setups and teardowns as they happen
- **framework:** the step codec reads and writes the fixtures a test attaches

### 🩹 Fixes

- **framework:** a fixture check gives its own setup error without its name
- **framework:** fixtureUses gives test files relative to the test folder
- **framework:** the step codec reads test.describe and serial or parallel blocks

### ❤️ Thank You

- Sam

## 0.25.3 (2026-12-16)

### 🚀 Features

- **framework:** an auth fixture without a login test fails at setup, not the run
- **framework:** the auth kind of fixture files, a logged-in session
- **framework:** context.storageState() saves a context's session
- **framework:** runFlowInProject notStarted keeps tests from starting

### 🩹 Fixes

- **framework:** no import loop between the auth fixture and the registry

### ❤️ Thank You

- Sam

## 0.25.2 (2026-12-16)

### 🚀 Features

- **framework:** opt-in Chrome proxy and top-level navigation check for hosted runners

### ❤️ Thank You

- Sam

## 0.25.1 (2026-12-15)

### 🚀 Features

- **framework:** fixtures made in the app, and project fixtures reach every test
- **framework:** let the agent fix a step that fails while continuing a test

### ❤️ Thank You

- Sam

## 0.25.0 (2026-12-15)

### 🚀 Features

- **framework:** tell an app that a run takes a secret's sites
- **framework:** let the person always allow a secret on a site
- ⚠️ **framework:** type a secret without asking only on its own sites
- **framework:** explainFailure reports input, output and cached tokens

### ⚠️ Breaking Changes

- **framework:** type a secret without asking only on its own sites
  a secret typed on a site other than the environment's
  baseURL now needs ai.secretSites or --secret-site, or the person's yes;
  samurai mcp refuses it.

### ❤️ Thank You

- Sam

## 0.24.7 (2026-12-15)

### 🚀 Features

- **framework:** keep what the failing step found in its DOM snapshot
- **framework:** check whether a model takes pictures with checkVision
- **framework:** let the agent look at pictures with --pictures
- **framework:** export PERSON_INPUT so an app can tell a session takes input
- **framework:** a person drives the agent's headless browser through the stream
- **framework:** report every step of a test and keep a DOM snapshot after each
- **framework:** keep a DOM snapshot of a failed test
- **framework:** reach into iframes with frameLocator, also for the agent
- **framework:** find and act on elements inside web components
- **framework:** let the writing agent ask before it sends a form

### 🩹 Fixes

- **framework:** mask a secret in a DOM snapshot where the HTML escaped it
- **framework:** take a step's DOM snapshot when its use of the page ends
- **framework:** keep the unit tests' fake pages working with the shadow search
- **framework:** let the agent type a password the goal itself gives

### ❤️ Thank You

- Sam

## 0.24.6 (2026-12-14)

### 🚀 Features

- **framework:** the stepBrowsers capability and its guides
- **framework:** the agent writes steps for some browsers
- **framework:** report the steps a test skips in its browser
- **framework:** steps limited to some browsers in the step codec

### 🩹 Fixes

- **framework:** keep store steps out of steps for some browsers

### ❤️ Thank You

- Sam

## 0.24.5 (2026-12-14)

### 🚀 Features

- **framework:** quarantined tests run but do not fail the run
- **framework:** report the values a recording stores
- **framework:** environment variables in a goto URL template
- **framework:** store a value from the recorder toolbar
- **framework:** read and write stored values in steps

### ❤️ Thank You

- Sam

## 0.24.4 (2026-12-13)

### 🚀 Features

- **framework:** the agent may fix and take out checks

### 🩹 Fixes

- **framework:** give geolocation a location
- **framework:** start Chrome's permissions at prompt, as Firefox does

### ❤️ Thank You

- Sam

## 0.24.3 (2026-12-13)

### 🚀 Features

- **framework:** the recorder's toolbar shows the replay, and a failed step can be recorded from
- **framework:** recordSpec can replay a test's steps before recording
- **framework:** let the agent give a test browser permissions
- **framework:** read and write a test's own permissions in the step codec
- **framework:** give a test its own use options
- **framework:** grant browser permissions with use.permissions

### 🩹 Fixes

- **framework:** keep Firefox's permissions in memory only
- **framework:** keep replayBefore private to session-replay

### ❤️ Thank You

- Sam

## 0.24.2 (2026-12-13)

### 🚀 Features

- **framework:** ask the agent to write its closing summary in Markdown
- **framework:** runPlan takes the plan's title
- **framework:** let the agent replace a step of the person's, after asking
- **framework:** ask the person before the agent takes a step of theirs out
- **framework:** let a continuing agent go back and take out steps of the test

### 🩹 Fixes

- **framework:** apply the config's use options when recording
- **framework:** keep the test's line in a failed check's stack
- **framework:** let the agent take a stray step of code out of the test

### ❤️ Thank You

- Sam

## 0.24.1 (2026-12-11)

### 🚀 Features

- **framework:** let the planner and the agent type environment variables
- **framework:** let the agent suggest code for a step of code
- **framework:** run the test's own code before the agent continues it
- **web:** add the method reference to the docs site

### 🩹 Fixes

- **framework:** start chromedriver again when the port it chose is taken

### ❤️ Thank You

- Sam

## 0.24.0 (2026-12-10)

### 🚀 Features

- **framework:** let the agent repair a step of an existing test
- **web:** say more in the docs site's llms.txt
- **web:** send people to the docs site
- **framework:** report the steps that needed a fallback locator
- **framework:** explain why a test failed
- **framework:** say which step the test the agent wrote is at, and ask before running it
- **framework:** run the test the agent wrote and let it repair a failure
- **framework:** give coding agents the evidence of a failed test and a skill
- ⚠️ **framework:** keep the agent's thinking, show page changes and guard secrets

### 🩹 Fixes

- **framework:** count every step of a test that was continued in its middle

### ⚠️ Breaking Changes

- **framework:** keep the agent's thinking, show page changes and guard secrets
  the MCP tool use_secret types only into password, one-time-code
  and card fields and the --secret-field ones; the agent asks the person before it
  types a secret into any other field or on a site allowed during the run.

### ❤️ Thank You

- Sam

## 0.23.1 (2026-12-10)

### 🚀 Features

- **framework:** shorten the samurai commands and ask for what is missing
- **framework:** list the files samurai migrate would change

### 🩹 Fixes

- **framework:** make the quick start work in an empty folder

### ❤️ Thank You

- Sam

## 0.23.0 (2026-12-10)

### 🚀 Features

- ⚠️ **framework:** publish as @revektory/samurai-framework and add samurai migrate

### ⚠️ Breaking Changes

- **framework:** publish as @revektory/samurai-framework and add samurai migrate
  the package is @revektory/samurai-framework. A project that
  imports @itmetsam/samurai-framework runs
  npx -p @revektory/samurai-framework samurai migrate, then installs again.

### ❤️ Thank You

- Sam

## 0.22.19 (2026-12-03)

### 🚀 Features

- **framework:** samurai mcp serves tests and a browser over MCP
- **framework:** an MCP server with the runner tools and the agent's browser tools

### 🩹 Fixes

- **framework:** ask the agent for a finish summary of at most 250 characters
- **framework:** navigate checks a whole URL against the allowed sites when there is no base URL
- **framework:** list_tests and run_tests give spec files as run_tests takes them
- **framework:** list_tests reads the list after what the specs print while loading

### ❤️ Thank You

- Sam

## 0.22.18 (2026-11-25)

### 🩹 Fixes

- **framework:** a model call asks for at most 16,000 output tokens

### ❤️ Thank You

- Sam

## 0.22.17 (2026-11-25)

### 🚀 Features

- **framework:** taking over brings the agent's window to the front
- **framework:** planStep and narration events for the agent

### ❤️ Thank You

- Sam

## 0.22.16 (2026-11-24)

### 🚀 Features

- **framework:** document the agent live view in the wiki
- **framework:** live view of the agent's page (frame, url and acted events)

### ❤️ Thank You

- Sam

## 0.22.15 (2026-11-24)

### 🚀 Features

- **framework:** hand the gateway's refusal code on in the agent result
- **framework:** base URL and extra headers for every AI provider
- **framework:** the planner asks before it sends a form

### ❤️ Thank You

- Sam

## 0.22.14 (2026-11-19)

### 🚀 Features

- **framework:** SAMURAI_CHROME_SANDBOX=1 keeps Chrome's own sandbox on
- **framework:** a secret with no value fails the test with SecretMissingError

### 🩹 Fixes

- **framework:** use typographic apostrophes in user-visible messages

### ❤️ Thank You

- Sam

## 0.22.13 (2026-11-12)

### 🚀 Features

- **framework:** set up the test fixtures before the replay of a continue run

### 🩹 Fixes

- **framework:** undo removes the inputs and outputs only the removed steps declared

### ❤️ Thank You

- Sam

## 0.22.12 (2026-11-11)

### 🚀 Features

- **framework:** add --continue-at to samurai generate
- **framework:** report a failed replay in the agent result

### 🩹 Fixes

- **framework:** let the AI agent write screenshot and wait steps

### ❤️ Thank You

- Sam

## 0.22.11 (2026-11-11)

This was a version bump only for framework to align it with other projects, there were no code changes.

## 0.22.10 (2026-11-10)

### 🚀 Features

- **framework:** cache the agent's system prompt on Anthropic too
- **framework:** make the agents write tersely
- **framework:** cache the agent's prompt on Anthropic and report cached tokens
- **framework:** send only the latest page snapshot to the model
- **framework:** prune stale page snapshots from the agent conversation

### 🩹 Fixes

- **framework:** name the caller's timeout in the fetch timeout message
- **framework:** drop thinking blocks when old page snapshots are pruned

### ❤️ Thank You

- Sam @degrootsam

## 0.22.9 (2026-11-06)

### 🚀 Features

- **framework:** continue an existing test from a step with the agent

### ❤️ Thank You

- Sam

## 0.22.8 (2026-11-06)

### 🚀 Features

- **framework:** list the annotations of each test in listTests

### ❤️ Thank You

- Sam

## 0.22.7 (2026-11-06)

### 🚀 Features

- **framework:** export formatPlan, splitFrontMatter and listPlans for plan files

### ❤️ Thank You

- Sam

## 0.22.6 (2026-11-06)

### 🚀 Features

- **framework:** mark tests made from a plan with a plan annotation
- **framework:** read, write and keep annotations in the step codec
- **framework:** add annotations to the test options
- **framework:** add plansDir and write plans there by default
- **framework:** read plan answers and give them to generate
- **framework:** ignore and keep front matter in plan files

### 🩹 Fixes

- **framework:** let the planner record one step per action done

### ❤️ Thank You

- Sam

## 0.22.5 (2026-11-06)

### 🚀 Features

- **framework:** test the planner end to end and document it
- **framework:** add samurai plan and generate --plan
- **framework:** add the planner's tools, prompt and run kind
- **framework:** add the request guard for the planner
- **framework:** add the plan file writer and parser
- **framework:** add the run-kind seam to the agent

### 🩹 Fixes

- **framework:** run the agent's tool calls in order and add undo

### ❤️ Thank You

- Sam

## 0.22.4 (2026-11-06)

### 🚀 Features

- **framework:** add samurai generate and the model set-up per provider
- **framework:** add the AI agent loop and its session
- **framework:** add the agent's instruction files, system prompt and guide
- **framework:** add the tools of the AI agent
- **framework:** add the page snapshot of the AI agent
- **framework:** add the agent entry with its types, model guard and limits

### ❤️ Thank You

- Sam

## 0.22.3 (2026-11-05)

### 🩹 Fixes

- **framework:** the recorder always opens a window

### ❤️ Thank You

- Sam

## 0.22.2 (2026-11-05)

### 🚀 Features

- **framework:** advertise the typed steps, matchers and locator forms in capabilities
- **framework:** record check, uncheck and selectOption steps
- **framework:** type the plain matchers toBeFocused to toHaveAccessibleDescription
- **framework:** type the check, uncheck, selectOption, hover, dblclick and clear steps
- **framework:** type the locator forms the framework shipped since 0.21

### 🩹 Fixes

- **framework:** assertionMatchers 3 in the capabilities test, textFromMatcher stays private

### ❤️ Thank You

- Sam

## 0.22.1 (2026-11-05)

### 🚀 Features

- **framework:** worker-scoped fixtures and a fixtures list in every test result
- **framework:** attach fixtures and set option fixtures through use, per environment
- **framework:** metadata, option fixtures and a fixture catalog on test.extend

### ❤️ Thank You

- Sam

## 0.22.0 (2026-11-05)

### 🚀 Features

- ⚠️ **framework:** replace emulate with use, one option set for config, tests and the page
- **framework:** add groups[].use, layered between config use and test.use
- **framework:** select several groups, and name the group in results
- **framework:** add --shard to run one slice of the selected tests
- **framework:** run serial blocks in order on one worker, and add fullyParallel
- **framework:** add describe.configure, describe.serial and describe.parallel
- **framework:** run globalSetup and globalTeardown around the web servers
- **framework:** add the webServer config: start, wait for and stop servers
- **framework:** add page.request, context.request, the request fixture and request.newContext
- **framework:** add hover, dblclick, tap, dragTo, dispatchEvent, blur, clear and pressSequentially
- **framework:** add page.keyboard and page.mouse

### 🩹 Fixes

- **framework:** show chromedriver's last output when it exits before it is ready

### ⚠️ Breaking Changes

- **framework:** replace emulate with use, one option set for config, tests and the page
  page.emulate -> page.use, context.emulate -> context.use,
  EmulationError -> UseError, EmulationUnsupportedError -> UseUnsupportedError.
  Option renames: timezoneId -> timezone, emulate's touch (a number) -> hasTouch
  (a boolean, maxTouchPoints 1). The old names are refused with an error that
  names the new one. Invalid values are now TypeError (were RangeError) and
  read use(): what is wrong. browser.newContext() takes the same run-time
  options.

### ❤️ Thank You

- Sam

## 0.21.5 (2026-11-05)

### 🚀 Features

- **framework:** add test.step, test.fail, test.slow and test.setTimeout
- **framework:** add test.extend with runner-level fixtures
- **framework:** apply the use options to the browser, and add the isMobile and hasTouch fixtures
- **framework:** add test.use and checked use options
- **framework:** add testInfo, context and baseURL fixtures, and test.skip with a function
- **framework:** add test.describe and the hook functions as aliases on test
- **framework:** export the evaluate and waitForURL result types

### ❤️ Thank You

- Sam

## 0.21.4 (2026-11-03)

### 🚀 Features

- **framework:** add expect.poll and toPass
- **framework:** add value matchers and asymmetric matchers
- **framework:** add more locator matchers and array text assertions
- **framework:** add page.content, setContent, waitForURL, setViewportSize and viewportSize
- **framework:** add evaluate, evaluateAll and more locator reads

### ❤️ Thank You

- Sam

## 0.21.3 (2026-11-03)

### 🚀 Features

- **framework:** add isDisabled and isHidden
- **framework:** add selectOption
- **framework:** add check, uncheck and setChecked
- **framework:** add toHaveAccessibleName and toHaveAccessibleDescription
- **framework:** add name, state and hidden options to getByRole
- **framework:** add exact and RegExp matching to getByText and getByLabel
- **framework:** page.locator takes the filter options
- **framework:** opt-in strict selectors
- **framework:** locator and() and or()
- **framework:** locator filter and locator(selector, options)
- **framework:** locator nth, first and last
- **framework:** locator() accepts css and Playwright-style xpath strings

### ❤️ Thank You

- Sam

## 0.21.2 (2026-11-03)

### 🩹 Fixes

- **framework:** keep Chrome redirect chains in flight until the next hop shows

### ❤️ Thank You

- Sam @degrootsam

## 0.21.1 (2026-11-02)

### 🩹 Fixes

- **framework:** type maskFormat through winston's Logform re-export
- **framework:** an aborted Chrome launch lets chromedriver quit Chrome before it ends
- **framework:** an aborted launch stops the browser while the first page is set up
- Save as output allows an element that shows a secret, with a warning
- Save as output says when the element shows a secret

### ❤️ Thank You

- Sam @degrootsam
