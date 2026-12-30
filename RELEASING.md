# Releasing graph-bench to npm

graph-bench ships as six npm packages (plan graph-bench-npm-package, D2, D6):

- `graph-bench`, the command `gbench`: a Node launcher that runs this machine's binary;
- `@graph-bench/win32-x64`, `@graph-bench/darwin-x64`, `@graph-bench/darwin-arm64`, `@graph-bench/linux-x64`, `@graph-bench/linux-arm64`: one binary each, `graph-bench`'s optional dependencies.

The version has one source, the root `package.json`'s `version` (D8). `bun run pack:npm` builds the six tarballs into `dist/npm/*.tgz` (`graph-bench-<version>.tgz`, `graph-bench-<os>-<cpu>-<version>.tgz`); `bun run prove:npm` installs them into a scratch folder and runs `gbench` there, on the machine it runs on.

The workflow `.github/workflows/release.yml` does the same on a `v*` tag: `pack` (fails unless the tag is `v` + the root version), `prove` on Windows and both Linux, `prove-mac` on both Macs, then `publish`, through npm trusted publishing (GitHub's OIDC, no npm token anywhere). Run by hand (`workflow_dispatch`), it packs and proves only.

A publish cannot be taken back: npm lets a version be unpublished only within 72 hours, and never reused after. The bundled code becomes readable by anyone.

`bun run pack:npm` also writes `dist/npm/SHA256SUMS`, the SHA-256 of each platform binary; the workflow's `release-notes` job, after `publish`, puts them in the GitHub release's notes (creating the release for the tag when there is none). The `graph-bench` package carries the capture hooks as readable copies of the sources the binary embeds (`capture/`), asserted equal by `release/npm/hook-copies.test.ts`.

## Before the first publish (once)

Trusted publishing is set on a package that exists, so the first version is published by hand.

1. On npmjs.com, create the free organization `graph-bench` (it owns the `@graph-bench/*` scope).
2. Sign in from a shell, with two-factor authentication on the account:

   ```sh
   npm login
   ```

3. Build and prove the tarballs from the commit to release (root `version` already set):

   ```sh
   bun install --frozen-lockfile
   bun run pack:npm
   bun run prove:npm
   ```

4. Publish, the five per-OS packages first, so `graph-bench` never points at a missing package:

   ```sh
   npm publish dist/npm/graph-bench-win32-x64-<version>.tgz --access public
   npm publish dist/npm/graph-bench-darwin-x64-<version>.tgz --access public
   npm publish dist/npm/graph-bench-darwin-arm64-<version>.tgz --access public
   npm publish dist/npm/graph-bench-linux-x64-<version>.tgz --access public
   npm publish dist/npm/graph-bench-linux-arm64-<version>.tgz --access public
   npm publish dist/npm/graph-bench-<version>.tgz --access public
   ```

   Then tag that commit `v<version>` and push the tag, so the history says what was published (with `NPM_PUBLISH` not yet `on`, the workflow packs and proves, and publishes nothing).

5. On npmjs.com, for **each of the six packages**, Settings → Trusted publisher → GitHub Actions:
   - organization or user `Ovich`, repository `graph-bench`;
   - workflow filename `release.yml`;
   - environment `npm`.

6. On GitHub, in the repository's settings:
   - Environments → new environment `npm`, required reviewer: yourself;
   - Secrets and variables → Actions → Variables → new repository variable `NPM_PUBLISH` = `on`.

**The two gates.** A pushed `v*` tag publishes only while the `NPM_PUBLISH` variable is `on`, and only once you approve it in the `npm` environment. npm attaches provenance to what is published, as the repository is public. To pause publishing, set `NPM_PUBLISH` to anything but `on`.

## A release

1. In a pull request, bump the root `package.json`'s `version` (e.g. `0.1.0` → `0.1.1`); merge it.
2. On the commit to tag, the packages proven before GitHub does it (on Windows with Docker, two of the five):

   ```sh
   bun run pack:npm
   bun run prove:npm            # this machine's package
   bun run prove:npm --docker   # linux-x64
   ```

   Only GitHub proves `linux-arm64`, `darwin-x64` and `darwin-arm64`.

3. Tag the merge commit and push the tag:

   ```sh
   git switch main && git pull
   git tag v<x.y.z>
   git push origin v<x.y.z>
   ```

4. The `release` workflow runs: `pack`, `prove` ×3 and `prove-mac` ×2, then `publish` once `prove` is green, if `NPM_PUBLISH` is `on`. `publish` waits in the `npm` environment for your approval (Actions → the run → Review deployments). The tarballs stay on the run as the `npm-tarballs` artifact.

A tag that is not `v` + the root version fails `pack`; a `prove` failed, cancelled or never started on Windows or either Linux publishes nothing.

**A Mac holds no release.** GitHub may have no Mac to give for days, so `publish` waits for neither `prove-mac`: a Mac package may go out unproven. Its job says how it went, and a red or cancelled one marks the run so though the release is out: read which job it was before anything else. Say in the changelog when a Mac package went out unproven.

## The skill

The skill that drives the bench lives in its own repository, `Ovich/graph-bench-skills` (a Claude Code plugin marketplace: plugin `graph-bench`, skill `graph-bench`). It pins the bench exactly: `npx -y graph-bench@<version>`, in three files of `plugins/graph-bench/skills/graph-bench/`: `SKILL.md`, `references/judging.md` and `references/rehearsal.md`, whose line is handed to an agent that never reads `SKILL.md`.

- **After a bench release**: in one pull request of the skills repository, set the pin in both files to the new version (`git grep graph-bench@` finds them all) and `plugins/graph-bench/.claude-plugin/plugin.json`'s `version` to the same number.
- **A skill-only change**: bump `plugin.json`'s `version` alone (the next patch); the pin stays. The two versions are kept loosely: equal when both release, the pin is what pairs them.
- **Every change users should get bumps `plugin.json`'s `version`**: Claude Code keeps an installed plugin at its version, so commits pushed without a new one never reach anyone.

## A publish failing half-way

`publish` sends the per-OS packages one by one, then `graph-bench`. If it stops part-way, some packages of the version are on npm and some are not. Re-running the job fails on the first one already published (npm refuses a version already published), so finish by hand:

1. Download the run's `npm-tarballs` artifact into `dist/npm/` (or `bun run pack:npm` on the tagged commit).
2. See which are published: `npm view @graph-bench/<os>-<cpu>@<version> version` and `npm view graph-bench@<version> version` (a 404 means not yet).
3. `npm login`, then `npm publish <tarball> --access public` for each missing one, per-OS first, `graph-bench`'s last.

A version published by mistake can be removed with `npm unpublish <package>@<version>` within 72 hours only, every package of the version alike; its number can never be published again: bump to the next version instead.
