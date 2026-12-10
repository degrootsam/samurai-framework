---
title: "Record a test"
description: "Click through your site and get a test"
---

The recorder opens your site in a browser and writes a test while you use it. You need a project first: see [Install and run a first test](/framework/get-started/install/).

## 1. Start the recording

Set the `baseURL` of your site in `samurai.config.ts`, start your site, then run:

```sh
npx samurai record tests/login.spec.ts --new "signs in"
```

Firefox opens on your site, with a small toolbar at the top right of the page.

## 2. Use your site

Click, type and choose as a visitor would. Each action becomes a step, and the spec file is saved after every one.

A password you type is never written down: the test reads it from a secret instead, and the command ends by naming the secret to set. See [Environments and secrets](/framework/write-tests/environments/).

## 3. Add a check

A test needs something to check. Press **Assert** in the toolbar, click an element and choose what must be true about it. Or hold Alt and click the element.

## 4. Stop and run it

Press **Stop** in the toolbar, then run the test:

```sh
npx samurai run --file tests/login.spec.ts
```

The spec is an ordinary test file. You can edit it, or record more steps into it later.

## Where to go next

- [Recorder](/framework/write-tests/recorder/): every control of the toolbar, files, and what it does not record.
- [Check results](/framework/write-tests/check/): the checks you can write by hand.
