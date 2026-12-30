# 001 Sample intent for the checker tests

## Problem
A pull request that changes app code arrives with no stated reason, so a reviewer cannot tell what it is meant to fix or how to check it.

## Outcome
Every pull request names a one-page intent, and the intent check fails when the page is missing or a section is left empty.

## Scope
- In: the intent check and its tests.
- Out: the docs gate, protected paths and any app code.

## Acceptance checks
- A pull request whose body names this file passes the intent check.
- A pull request with no Intent line fails it.

## Protected areas touched
The pipeline (ci/**).

## How to verify
Run `node --test ci/checks/test/*.test.ts` and expect every test to pass.
