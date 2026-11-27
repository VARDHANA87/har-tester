# har-tester

Turn a browser **HAR recording** of a Frappe / ERPNext desk session into a **replayable browser
test**. Record a flow once in Chrome DevTools, and `har-tester` will open the same pages in
Chromium (via Playwright), repeat the same API calls and saves through the logged-in session,
check that each one returns what it returned when you recorded it, and write an HTML report with
screenshots.

## What it does with a HAR

Given a recording such as *"open WO Job Card → start job → complete → submit (fails: no
workstation) → set workstation → submit"*, it produces these steps:

```
Variable {{wo_job_card}} = U5-26-27JOB30848
  1. open /app/home
  2. open /app/wo-job-card
  3. open /app/wo-job-card/{{wo_job_card}}
  4. POST ...wo_job_card.doc_events.utility_functions.get_all_bom_details -> expect {"status":200}
  7. POST ...wo_job_card.api.utils.create_material_transfer_if_required [write] -> expect {"status":200}
  8. POST ...wo_job_card.wo_job_card.make_time_log [write] -> expect {"status":200}
 12. Submit WO Job Card {{wo_job_card}} [write] -> expect {"status":417,"exc_type":"ValidationError",
       "message_contains":"Mention the Actual Workstation before submitting Job Card {{wo_job_card}}"}
 13. Save WO Job Card {{wo_job_card}} [write] -> expect {"status":200,"docstatus":0}
       changes: {"set":{"custom_actual_workstation_":"Manual/ Misc Equipments"},"tables":{}}
 15. Submit WO Job Card {{wo_job_card}} [write] -> expect {"status":200,"docstatus":1}
```

* **Noise is dropped**: static assets, socket.io, link searches, list counts, user settings.
  Repeated identical lookups are collapsed. `--all` keeps everything.
* **Pages visited** (from `route_history` and form loads) become `open` steps. The browser
  navigates there and waits for the form to load. Uncaught JS errors and error dialogs are
  recorded in the report.
* **Document names become variables** (`{{wo_job_card}}`), so the same test can run on a
  different record. Values taken from that document (work order, BOM, …) become
  `{{wo_job_card.work_order}}` and are read from the live document at run time. Timestamps
  from the recording become `{{now}}`.
* **Inputs you change per run become variables too.** `completed_qty` is lifted into `vars`
  with the recorded value as its default, so `--var completed_qty=12` changes it. A field that
  is only a placeholder keeps the variable's type, so numbers are sent as numbers.
* **Saves are stored as field changes**, not whole documents. At run time the live document is
  loaded, the changes are applied and it is saved or submitted. Replaying the recorded document
  as-is would fail with `TimestampMismatchError`.
* **Expected failures are tests too**: a recorded `417 ValidationError` is asserted, so if a
  validation stops firing, the run fails.

> Full install guide for Windows, Linux and headless servers: [SETUP.md](SETUP.md)

## Quick start: just give it a HAR

**Windows:** drag the `.har` file onto **`har-tester.cmd`**. On first use it installs what it
needs, then asks a few questions.

**Any OS:**
```bash
node bin/har-tester.js "path/to/recording.har"
```

The tool:
1. reads the HAR and saves a clean, editable `recording.scenario.json` next to it (no cookies,
   tokens or headers), and lists the steps it found
2. asks for the record to use for each variable (default: the recorded one), the site URL, login
   and password (hidden)
3. runs read-only unless you type `yes` to allow saves/submits
4. opens the HTML report

On the next run with the same HAR it offers to reuse your edited scenario file.

### Chrome Recorder: replay the real clicks

A HAR replays the *API calls* your clicks made. To test the *UI itself* (buttons, fields,
dialogs), also record the flow with Chrome's Recorder:

1. DevTools → ⋮ → **More tools → Recorder** → **Create a new recording**.
2. Do the flow in the desk, then stop and choose **Export → JSON**.
3. Ideally keep DevTools' **Network** tab recording at the same time and save the HAR too.

Then drag **both files** onto `har-tester.cmd` (or `node bin/har-tester.js recording.json flow.har`):

| You give it | What it does |
| --- | --- |
| `recording.json` | Opens the pages, clicks and types exactly as recorded. A step fails if the site returns an API error. |
| `recording.json` + `flow.har` | Same clicks, checked against the HAR: errors the HAR also had (e.g. the "Actual Workstation" 417) count as expected, and a final step checks that every server action from the HAR happened again with the same result. A validation that stops firing fails the test. |

* Recorded **login steps are dropped** (the tool logs in itself), so a password typed during
  recording never ends up in the scenario file.
* Each step's selector alternatives (CSS, ARIA, XPath, text) are tried in order and the first
  visible match is used, so a changed CSS class doesn't break the test if the label still matches.
* Document names in the recording become variables just like with a HAR (`{{wo_job_card}}`).

### What recordings work

Any Frappe / ERPNext desk flow, not just WO Job Card:

| In the recording | How it is replayed |
| --- | --- |
| Opening lists, forms, workspaces | Opens the same pages and waits for the form to load |
| Saving / submitting an existing document | Your field changes are applied to the live document |
| **Creating a new document** (New → Save) | Created again; the name the server gives it is captured and later steps use it |
| **Form buttons** (`run_doc_method`), `frappe.client.save/submit/insert` | The posted document is rebuilt from the live copy, so no "document has been modified" errors |
| Whitelisted API calls (your app's methods) | Sent with the same arguments, names swapped for variables |
| `/api/resource` calls with JSON bodies | Sent as JSON |
| Validation errors (HTTP 417) | Checked: the same error must happen again |

## Install

```bash
git clone https://github.com/VARDHANA87/har-tester.git
cd har-tester
npm install
npx playwright install chromium
```

## Record a HAR

1. Open Chrome DevTools → **Network**, tick **Preserve log**, filter **Fetch/XHR** (optional).
2. Perform the flow in the desk.
3. Right-click the request list → **Save all as HAR with content**.

> HAR files contain your session's CSRF token, emails and business data. Keep them out of git
> (`*.har` is git-ignored) and don't share them.

## Use

```bash
# 1. See what will be replayed
node bin/har-tester.js plan stage.suttatti.com_wo_job_card.har

# 2. Optional: write an editable scenario (rename variables, tweak expectations, delete steps)
node bin/har-tester.js generate stage.suttatti.com_wo_job_card.har -o job_card.scenario.json

# 3. Run it against a record that hasn't been submitted yet
export HAR_TESTER_USER=tester@example.com
export HAR_TESTER_PASSWORD='...'
node bin/har-tester.js run job_card.scenario.json \
  --base-url https://stage.suttatti.com \
  --var wo_job_card=U5-26-27JOB30999
```

Output:

```
PASS   1. open /app/home (812 ms)
PASS   3. open /app/wo-job-card/U5-26-27JOB30999 (1430 ms)
...
FAIL  12. Submit WO Job Card U5-26-27JOB30999 (95 ms)
       HTTP 200, expected 417
15 passed, 1 failed, 0 skipped
Report: har-test-results/2026-11-26T15-02-11-000Z/report.html
```

Exit code is `0` when everything passes, `1` when any step fails, and `2` on a usage or setup
error, so it can gate CI.

### Options

| Option | |
| --- | --- |
| `--base-url URL` | Site to test (default: where the HAR was recorded) |
| `--var name=value` | Override a variable, e.g. which record to run on |
| `--read-only` | Skip saves and write calls; only open pages and run lookups |
| `--steps 1-5,9` | Run only some steps |
| `--continue-on-fail` | Don't stop at the first failure |
| `--strict` | Fail a step on any uncaught JS error in the page |
| `--storage-state FILE` | Reuse a saved Playwright login instead of user/password |
| `--headed`, `--slow-mo MS` | Watch the browser while it runs |
| `--insecure` | Accept self-signed HTTPS certificates |
| `--out DIR` | Report directory |

Set `CHROMIUM_PATH` to use an existing Chromium binary.

### Scenario file

`generate` writes plain JSON. Step types:

```jsonc
{ "type": "goto", "path": "/app/wo-job-card/{{wo_job_card}}",
  "form": { "doctype": "WO Job Card", "name": "{{wo_job_card}}" } }

{ "type": "call", "http": "POST", "path": "/api/method/my_app.api.do_thing",
  "params": { "args": { "job_card_id": "{{wo_job_card}}" } },
  "write": true,                                  // optional: override read/write detection
  "expect": { "status": 200, "match": { "message": { "ok": 1 } } } }

{ "type": "save", "doctype": "WO Job Card", "name": "{{wo_job_card}}", "action": "Submit",
  "set": { "custom_actual_workstation_": "CPR" },
  "tables": { "time_logs": [ { "op": "update", "idx": 1, "set": { "completed_qty": 10 } } ] },
  "expect": { "status": 200, "docstatus": 1 } }
```

`expect` supports `status`, `exc_type`, `message_contains`, `docstatus` and `match` (a partial
deep match on the JSON response).

## ⚠️ Writes are real

Steps marked `[write]` change data on the target site: they start and complete job cards, create
stock entries and submit documents. Run against a **staging** site, on a record that is safe to
consume, or use `--read-only`.

## Develop

```bash
npm test
```

The tests replay a synthetic HAR in real Chromium against a small mock Frappe server
(`test/mock-frappe.js`). The mock enforces the session cookie, CSRF token, `modified` check and
the workstation validation, so the tests need no real site.
