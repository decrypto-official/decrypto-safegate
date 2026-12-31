<!-- The rules are in CONTRIBUTING.md. Title: what changes for someone using Safegate. Branch: YYYYMMDD-topic. -->

## What this changes

<!-- What is different for a user, and why. Two or three sentences. -->

## How it was checked

- [ ] The full check passes: typecheck, validate, disclosure, tests, web build
- [ ] `npm run test:live` passes, or nothing that reads a chain or a price service changed
- [ ] Someone who did not write it checked it: <!-- who, what they tried, what they found -->
- [ ] Claude session: `/code-review` and `/patch-review` were run on the diff
- [ ] No test was deleted, skipped or loosened. Tests that had to change, and why:

## Versions

- [ ] Version bumped, with an entry in `UPDATE.md`
- [ ] Methodology version bumped, if CONTRIBUTING.md §2 asks for it

## Only if it applies

- [ ] **Score or verdict change:** before-and-after numbers from `seed-scores` or `benchmark` are below
- [ ] **New pattern:** CONTRIBUTING.md §5, with a mainnet address where it was seen to fire
- [ ] **Registry entry:** CONTRIBUTING.md §6, with `commercialRelationship` declared or `null`

## Sign-off

- [ ] Every commit is signed off (`git commit -s`), certifying the [DCO](../DCO). A Claude session leaves this unticked.
