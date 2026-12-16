**Live demo:** https://tanishaaraju.github.io/candidate-workflow12/
# Task 01 – Design candidate workflow

Recruitment portal (simulated). The inputs are a fictional practice case, not a real client engagement.

## What this delivers

| Requirement | Where |
|---|---|
| Candidate and recruiter states, with transition permissions | `workflow/workflow.json`, diagram and matrix in `index.html` |
| Schema | `schema/application.schema.json` (JSON Schema), `schema/schema.sql` (SQL) |
| Working implementation | `src/workflow.js` (engine with no dependencies) |
| Original-to-output workflow | `input/practice-data.csv` → `src/run.js` → `output/applications-output.csv` |
| Validation evidence (3 or more cases) | `output/validation-results.csv` (the filled-in template) and `output/test-log.txt` |
| Demo | `index.html`: open it in any browser, no server needed |

## Folder layout

```
input/      original files, unchanged (practice-data.csv, data-dictionary.csv, validation-template.csv)
workflow/   workflow.json – states, actors, transitions, rules
schema/     application.schema.json, schema.sql
src/        workflow.js (engine), run.js (input -> output pipeline)
tests/      run-tests.js (12 validation cases)
demo/       template.html + build.js (generates index.html)
output/     applications-output.csv, validation-results.csv, test-log.txt
index.html  interactive demo (generated)
```

## How to reproduce

Requires Node.js 18 or later. There are no packages to install.

```bash
node src/run.js          # writes output/applications-output.csv
node tests/run-tests.js  # writes output/validation-results.csv and output/test-log.txt; exit code 1 if any test fails
node demo/build.js       # regenerates index.html from the files above
```

Then open `index.html` in a browser.

## The workflow

**States** (from the `status` field): `pending` → `open` → `closed`. `closed` is terminal.

| State | Candidate sees | Recruiter sees |
|---|---|---|
| pending | Submitted | New – awaiting review |
| open | In review | In review |
| closed | Closed | Closed |

**Transition permissions**

| Move | Action | Allowed roles |
|---|---|---|
| pending → open | start_review | recruiter |
| pending → closed | reject | recruiter |
| open → closed | close_review | recruiter |
| pending → closed | withdraw | owner, agent |
| open → closed | withdraw | owner |

**Rules**

- R1: the actor must be the role on the record. A recruiter-side actor must equal `reviewer_role`, and a candidate-side actor must equal `role`.
- R2: `closed` is terminal, so there is no reopen.
- R3: a move to the same status is rejected.
- R4: `viewer` and `requester` are read-only.
- R5: a record that fails validation cannot be transitioned.

Every decision returns a reason code: `OK`, `INVALID_RECORD`, `UNKNOWN_ACTOR`, `UNKNOWN_STATE`, `NO_CHANGE`, `TERMINAL_STATE`, `NOT_ASSIGNED`, `ROLE_NOT_PERMITTED` or `NO_SUCH_TRANSITION`. Transitions never change the input record. They return a new one.

## Original to output

`src/run.js` keeps all 5 original columns exactly as supplied and appends these derived columns: `candidate_view`, `recruiter_view`, `candidate_actions`, `reviewer_actions`, `is_valid` and `issues`. No value is trimmed, filled in or replaced.

## Validation summary

12 out of 12 tests pass. T01–T03 match the three cases in the template (normal, missing/empty, constraint violation). T04–T12 add a reopen attempt, an unassigned reviewer, candidate withdraw rules, an invalid enum value, an empty file, a duplicate ID and a full-dataset check. A test is marked PASS only when the observed string equals the expected string. See `output/test-log.txt` for the raw outputs.

## Inputs and assumptions

- **Inputs:** `practice-data.csv` (24 records, 5 fields), `data-dictionary.csv` and `validation-template.csv`, all supplied by the task.
- **Synthetic data:** used only in tests and labelled `SYNTHETIC` in the test log: an empty status (T02), the status `hired` (T09), an empty file (T10) and a duplicate row (T11).
- **`role`** is read as the candidate-side actor: owner is the candidate, agent submits for them, and requester referred them (view only). The dictionary only says "fictional practice value", so these meanings are assumptions.
- **`reviewer_role`** is read as the assigned recruiter-side reviewer: recruiter can progress the application, viewer can only view.
- **An agent cannot withdraw an `open` application.** Once review has started, only the candidate (owner) can withdraw. This is a design decision.
- **`closed`** covers both outcomes (rejected/finished and withdrawn) because the data has only one terminal status.

## Data findings and limitations

- **Dates:** the dictionary says `submitted_date` is an ISO date/time, but all 24 values are placeholders like `Submitted Date 1`. They are kept as-is and flagged `W_DATE_PLACEHOLDER`, which is a warning, not an error. Because of this, date ordering and time-in-state rules can't be implemented with this data.
- **Open without a recruiter:** APPLICATION-0015, -0023 and -0024 are `open` but only a `viewer` is assigned. Nobody can progress them, so they are flagged `W_OPEN_NO_RECRUITER`.
- **No authentication:** the demo picks roles from a menu. Changes in the demo live in memory only and reset on reload.
- **No hiring outcome:** there are no hire/offer states because the supplied status values are only pending, open and closed. Adding them later means adding entries to `workflow.json` and the schema enums.
- **Source of the input files:** they were transcribed from screenshots of the supplied files. Before submitting, replace the three files in `input/` with the original downloads and re-run the three commands above. The results should be identical.

## Working conditions

There are no credentials, API keys or personal data in any file. Everything runs locally.
