---
name: commits
description: Rules for commits in this repository - conventional commit messages, and big changes split into one commit per topic. Use whenever you commit, write or reword a commit message, or clean up a branch before a pull request.
---

# Commits

## Messages are conventional commits

```
<type>(<scope>): <what changes>

<why, in plain words, when the title does not say it>

<footers>
```

- **Type:** `feat` something new for players, `fix` a bug, `docs`, `test`, `refactor` same behaviour, `perf`, `style` formatting only, `build` packages and vite, `ci`, `chore` the rest, `revert`.
- **Scope:** optional, the part it is about: `client`, `server`, `shared`, `tools`, `magic`, `pokemon`, or something narrower such as `voice`. Leave it out when the change goes across parts.
- **Title:** imperative and lower case, no full stop, at most 72 characters in all: `fix(client): line up dropped cards with the rows`.
- **Breaking change**, such as an option, a setting or a saved format that stops working: `!` before the colon, and a footer `BREAKING CHANGE: what to do now`.
- **Footers** come last: `Refs #14`, then the attribution lines the session asks for. Words that close an issue go in the pull request, not here.

Older commits do not follow this. Do not rewrite what is already on `main`.

## One topic for each commit

Look at everything first, with `git status` and `git diff`, and group it by topic. A topic is one reason to change: one bug, one feature, one clean-up. It is not one file or one folder.

- A change, its tests and its part of the README go together.
- Separate fixes, refactors, formatting and package updates get commits of their own. A refactor that a fix needs comes before it.
- If the title needs an "and", it is probably two commits.
- Do not split so far that a commit does not work: types and tests should pass at each one.

Stage by name, `git add <files>`, never `git add -A`: a worktree can hold links and test files. When one file has several topics, stage only the hunks of one. `git add -p` needs a terminal, so save the diff, cut it down to those hunks and use `git apply --cached <patch>`. Check with `git diff --cached` before each commit.
