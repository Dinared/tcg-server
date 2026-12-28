---
name: pull-requests
description: Rules for opening a pull request in this repository - checks that must pass first, follow-up issues for problems noticed on the way, and links to the issues it fixes. Use whenever you open a pull request, prepare one, or update the description of one.
---

# Pull requests

## 1. All checks pass before it is opened

Run every check on the exact commit you will push, after the last merge or rebase:

```sh
npm run check    # types
npm test         # tests
npm run build    # the client builds
```

If `package.json` or `.github/workflows` has other checks by now, run those too.

If one fails, fix it before you open the pull request, also when the failure was there before your change. Do not open it as a draft instead, and do not skip, delete or weaken a test to get past it. A test that fails only sometimes has failed: find out why. If you cannot fix it, do not open the pull request; tell the user what fails, with the output.

## 2. Problems noticed on the way become issues

A problem you noticed but did not fix, because it is outside this change, gets a follow-up issue. This includes problems reported by agents that worked for you.

1. Look for an existing one, also among the closed: `gh issue list --state all --search "<words>"`. If it is there, use that one.
2. Otherwise create it with `gh issue create`, with a label from `gh label list`, such as `bug` or `enhancement`. Write what happens, what should happen, and where to look. Say what you tested and what you only read in the code. Leave out names of players and other private details.
3. Mention it in the body of the pull request, under "Follow-up issues".

Do this before you open the pull request, so that its body has the numbers. Do not use a closing word for these issues.

## 3. Issues it fixes are linked

- Write `Fixes #12` in the body for each issue that the pull request fully fixes. GitHub then links it and closes it on merge.
- Repeat the word for each one: `Fixes #12, fixes #13`. In `Fixes #12, #13` only the first is linked.
- Closing words work only in a pull request into the default branch, and not inside code formatting.
- If it fixes only a part, or somebody still has to confirm it, write `Part of #12` or `Refs #12` and say what is left. These do not close the issue.

After opening it, check that the links are the ones you meant:

```sh
gh pr view --json closingIssuesReferences --jq '.closingIssuesReferences[].number'
```

## Body

```markdown
What changes for players, and why.

Fixes #12
Fixes #13
Refs #6: still to be tried in Chrome

## Tested
What was run and tried, and what was not.

## Follow-up issues
- #30: what it is about
```

Leave out the parts that are empty.
