# <ticket number> <short title>

<!--
One page, plain words. Copy this file to docs/intents/<ticket>-<slug>.md (for example 007-login-rate-limit.md).
Name the file in the PR body with a line "Intent: docs/intents/<ticket>-<slug>.md". The intent-check fails a PR whose
intent is missing a section, still empty, or filler (at least 8 words each for Problem and Outcome). Delete these comments.
Small fix (at most 3 files, 50 changed lines) with no intent? Skip the file and write "Intent: trivial <one line why>" in the PR body.
-->

## Problem
<!-- Who hurts, and how, today. Two or three sentences. -->

## Outcome
<!-- What is true when this ships, that is not true now. One or two sentences. -->

## Scope
<!-- Both lines are required. -->
- In: 
- Out: 

## Acceptance checks
<!-- Checks a person or a script can run. One list item each. -->
- 

## Protected areas touched
<!-- Sign-in and access, DB schema, secrets, the pipeline, the reviewer's own prompts (see PROTECTED). Name each, or write "None". -->

## How to verify
<!-- Commands to run or steps to click, with what you should see. -->
