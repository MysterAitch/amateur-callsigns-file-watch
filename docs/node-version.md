# The Node version: one file, and what may be relied on

`.nvmrc`, at the root of the repository on `main`, is the only statement of which
Node version CI and the fetch host run. This note is the contract with whatever
installs Node on the host, which reads the file and shares no code with it.

## The file

- **Format.** One release as `x.y.z` and one newline, and nothing else: `26.13.1`
  followed by a single LF. No leading `v`, no prerelease or build suffix, no leading
  zeros, no number over four digits, no carriage return, and no spaces. As a pattern over
  the whole file:
  `^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\n$`. A reader may allow the
  newline to be missing. It should refuse anything else (a carriage return, a leading
  `v`, or a second line among them), and change nothing. `.gitattributes` keeps the
  committed file to LF.
- **Which copy.** The one on `main`. A branch may propose a version that is never
  merged.

## What can be relied on

- **The major changes only by hand**, together with the package repository the host
  uses (`node_26.x`). The automation never changes it.
- **The automation only moves it forwards.** A person may move it back.
- **When the automation proposed it**, the version was in NodeSource's `nodistro`
  index as an amd64 `nodejs` package, and on nodejs.org with a Linux x64 build.
- **CI runs on that version**, through `node-version-file`, and a pull request needs its
  checks to merge. An administrator can bypass that, and the runs are there to see. On
  a pull request the automation opened, those checks run only once a person approves
  them (the README, *Node and npm versions*).
- **Merging installs no Node**, and a checkout never installs Node. The scheduled run
  installs merged packages itself (the README, *Install packages*), and only while the
  Node running is the one in this file.

## What cannot

- **That NodeSource still has it.** It listed 21 releases of 26.x, 26.0.0 to 26.13.1,
  on 2026-11-29, and no promise to keep older ones was found. If the version is missing, an
  install should fail and leave the host as it was. The daily check notices too: it
  proposes a newer release at once, or fails where there is none.
- **The package revision.** The file holds Node's version, so a package is
  `nodejs=26.13.1-*`. The revision after the hyphen was `1nodesource1` for all 21.
- **That the host is told.** Once Node is held at a version, the host's own package
  updates no longer mention it. The daily check is the only notice of a newer release,
  and the scheduled run's own notifications are the only notice that a merged one is not
  installed: one at LOW, and one at DEFAULT while merged packages wait for it.

## The load check

Run from the checkout, as the service user, with the Node that is about to be used and
no tick running:

```bash
node -e "import('./src/scheduled-run.ts').then(() => console.log('loaded'))"
```

It loads every module and package the timer's command loads (that command,
`src/scheduled-tick.ts`, adds only modules that import nothing but Node's own), and does
nothing with them:
it contacts nobody, starts no process, and creates or changes no file, ignored files
included. Everything loaded if, and only if, it exits 0 and prints the one line `loaded`.
Both are needed: a module that cannot load gives a non-zero exit, but Node exits 0 when a
module waits for ever as it loads. It does not prove that a fetch works, and it says nothing about
whether this Node is the pinned one: `node --version` does that.

`src/scheduled-run.tick.test.ts` runs it exactly as written here. The scheduled run runs
it too, after installing packages and before keeping them, from `LOAD_CHECK` in
`src/shared/package-install.ts`, which a test holds to this text.

## What fails if this stops being true

- `src/shared/node-pin.test.ts`: the file's format, byte for byte.
- `src/ci/node-version-agreement.test.ts`: everything else in the repository that names
  a Node version.
- `src/ci/node-pin-update.test.ts` and `src/ci/node-pin-workflow-behaviour.test.ts`: what
  the automation may propose, and how.
