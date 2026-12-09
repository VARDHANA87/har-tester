# har-tester

Automated browser testing for Frappe / ERPNext, built from recordings you make in Chrome.

> 📘 New user? Start with the **[User Guide](USER_GUIDE.md)**: record → run → read the report, step by step.
>
> 🪟 On Windows? Follow **[WINDOWS.md](WINDOWS.md)**: 10 steps, no WSL needed.
>
> Full install guide for Windows, Linux and headless servers: **[SETUP.md](SETUP.md)**

---

## 1. Description

**har-tester** turns a recording of something you did in the ERPNext desk into a repeatable
browser test.

You do a flow once in Chrome, for example *open a WO Job Card → start job → complete →
submit*, and save the browser's recording of it. har-tester then:

1. **reads the recording** and works out the steps, the records involved and what the server
   answered each time
2. **opens a real Chromium browser**, logs in to your site and repeats the same steps, on the
   same record or a different one you choose
3. **checks each step** gives the same result as when you recorded it, including validation
   errors that *should* happen (e.g. "Mention the Actual Workstation before submitting")
4. **writes an HTML report** with pass/fail per step and screenshots

**Why use it**

* Catch regressions after a deploy, app update or customisation change: if a button, a server
  script or a validation stops working, the test fails.
* No test code to write: the recording *is* the test. Anyone who can use the desk can create one.
* Works for any doctype and custom app, not only WO Job Card.

**Two kinds of recording are supported**

| Recording | Made with | Tests |
| --- | --- | --- |
| **HAR** (`.har`) | Chrome DevTools → Network | The server: the same API calls, saves and submits must give the same results |
| **Recorder JSON** (`.json`) | Chrome DevTools → Recorder | The screen: the same clicks and typing must work |
| **Both together** | Record both at once | The clicks are replayed and checked against the server results in the HAR |

---

## 2. Who uses this tool, and for what

### Who it's for

| Who | How they use it |
| --- | --- |
| **Functional consultants / implementers** | Record the business flows they configured (job cards, stock entries, sales orders). Re-run them after every change to prove nothing broke. |
| **QA / testers** | Turn manual test cases into recordings once, then run them in minutes instead of clicking through by hand. Attach the HTML report to the test sign-off. |
| **Developers** | Run the flows after changing a server script, custom app, hook or validation, before merging or deploying. Use it in CI to block a broken release. |
| **Support / ERP admins** | When a user reports "Submit doesn't work", record the steps and replay them on staging to reproduce the issue with screenshots and the exact server error. |
| **Team leads / managers** | Read the report (pass/fail per step with screenshots) without needing access to the code. |

### When to use it

* **After a deploy or update** (`bench update`, a new app version, a migration): run all saved
  flows on staging before releasing to production.
* **After changing customisations**, such as server scripts, client scripts, custom fields,
  workflows or validations.
* **Before go-live**, to prove the key flows (job card start → complete → submit, material
  transfer, invoice) work end to end on the final setup.
* **Every night, automatically**, with a read-only run that checks the main pages and lookups
  still load (see [SETUP.md](SETUP.md), Linux server).
* **To reproduce a bug**: a recording plus the report shows exactly which step fails and why.

### Example use cases

| Flow | What the test proves |
| --- | --- |
| WO Job Card: start → complete → submit | Time logs are created, the material transfer runs, and Submit is blocked without an Actual Workstation (HTTP 417), then succeeds once it's set |
| Stock Entry: new → get items → submit | The document is created, the form button works, and stock is posted |
| Sales Order → Delivery Note → Sales Invoice | Each step creates the next document, and totals and taxes save without errors |
| Custom report pages | The report opens and its API calls return data, without saving anything (`--read-only`) |

### What it is not

* Not a load or performance test: it runs one browser, one user.
* Not a production monitor: it saves and submits real documents, so point it at **staging**
  (or use `--read-only`).
* Not a replacement for unit tests in your app code: it tests the flow as a user experiences it.

> **New to the tool?** Follow the step-by-step **[User Guide](USER_GUIDE.md)**, which walks
> through a complete WO Job Card test from recording to reading the report.

---

## 3. User requirements

### What you need

| Requirement | Details |
| --- | --- |
| **Computer** | Windows 10/11 (runs natively, **no WSL needed**), Linux (Ubuntu 20.04+, Debian 11+, Fedora) or macOS |
| **Node.js** | Version 18 or newer (20 or 22 recommended). Free from https://nodejs.org |
| **Disk space** | About 500 MB (mostly the Chromium browser) |
| **Internet** | For the one-time install (npm and the Chromium download) |
| **Google Chrome** | To make the recordings (DevTools is built in) |
| **Access to the site** | The machine running the tests must be able to open your site's URL |
| **A test login** | A Frappe user on the **staging** site with rights for the flow you test. **Without 2FA** (the tool logs in with user + password) |
| **Test records** | A record that is safe to use up, e.g. an open job card that hasn't been started, because write tests really save and submit |

### What you don't need

* Nothing is installed on the Frappe / ERPNext server. The tool works like a normal user's
  browser.
* No programming. You only edit the scenario file if you want to change values or checks.
* No admin rights on Windows (only to install Node.js, if your PC requires it).

### Good to know before you start

* ⚠️ **Writes are real.** Steps marked `[write]` really save, submit and create documents.
  Always test on **staging**, and use `--read-only` when you only want to check pages load.
* 🔒 **HAR files contain your session token** and business data. Don't email them or commit
  them to git (this repo already ignores `*.har`). The scenario file the tool generates has no
  tokens or passwords.
* A submitted record can't be submitted again, so each full test run needs a fresh record.

---

## 4. Setup

### Windows

> 🪟 Runs natively, **no WSL needed**. Full step-by-step Windows guide, including
> drag-and-drop, Task Scheduler and troubleshooting: **[WINDOWS.md](WINDOWS.md)**

1. Install **Node.js LTS** from https://nodejs.org (default options), then open a **new**
   PowerShell window and check:
   ```powershell
   node --version
   ```
2. Get the tool:
   ```powershell
   git clone https://github.com/VARDHANA87/har-tester.git
   cd har-tester
   ```
   (No git? On GitHub click **Code → Download ZIP**, extract it, and `cd` into the folder.)
3. Install the dependencies and the browser:
   ```powershell
   npm.cmd install
   npx.cmd playwright install chromium
   ```
4. Check it works (runs the built-in tests against a fake site, not your server):
   ```powershell
   npm.cmd test
   ```
   It should end with `# pass 19` and `# fail 0`.

> On Windows, use `npm.cmd` / `npx.cmd`: plain `npm` can be blocked by PowerShell's
> script policy.

### Linux

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
git clone https://github.com/VARDHANA87/har-tester.git
cd har-tester
npm install
npx playwright install --with-deps chromium
npm test
```

On a server without a screen, for scheduled runs, cron or CI, and for other Linux
distributions, see **[SETUP.md](SETUP.md)**.

---

## 5. How to use

### Step 1: Record the flow in Chrome

**HAR (needed):**
1. Open your site in Chrome and press **F12** → **Network** tab → tick **Preserve log**.
2. Do the flow (e.g. open the job card, start, complete, submit).
3. Right-click in the request list → **Save all as HAR with content**.

**Recorder JSON (optional, to also test the clicks):**
1. In DevTools click **⋮ → More tools → Recorder → Create a new recording**.
2. Do the same flow (you can record the HAR at the same time).
3. Stop, then **Export → JSON**.

### Step 2: Run it

**Windows:** drag the `.har` file (or the `.json` and `.har` together) onto **`har-tester.cmd`**.

**Any OS:**
```bash
node bin/har-tester.js "path/to/flow.har"
node bin/har-tester.js "path/to/recording.json" "path/to/flow.har"
```

It lists the steps it found, saves an editable `*.scenario.json` next to your file, and asks:

```
WO Job Card to use ({{wo_job_card}}) [U5-26-27JOB30848]:   <- type a fresh record, or Enter
completed_qty ({{completed_qty}}) [10]:
Site URL [https://stage.suttatti.com]:
Login user:
Password: ********
7 step(s) will really save/submit data on https://stage.suttatti.com.
Run them too? Type 'yes' to allow writes, Enter for read-only [no]:
Show the browser while it runs? (y/n) [y]:
```

### Step 3: Read the report

The report opens automatically (`har-test-results/<date-time>/report.html`):

```
PASS   1. open /app/home (812 ms)
PASS   3. open /app/wo-job-card/U5-26-27JOB30999 (1430 ms)
...
FAIL  12. Submit WO Job Card U5-26-27JOB30999 (95 ms)
       HTTP 200, expected 417
15 passed, 1 failed, 0 skipped
```

Each failed step shows the reason, the server response and a screenshot. In this example the
"Actual Workstation" validation **didn't fire**, which is a real regression.

### Step 4 (optional): Change the test

Open the generated `*.scenario.json` in any editor to change quantities, employees,
workstations, or the expected results, or to delete steps. Run the same file again next time:

```bash
node bin/har-tester.js run job_card.scenario.json --base-url https://stage.suttatti.com --var wo_job_card=U5-26-27JOB31002
```

### Command reference

```bash
node bin/har-tester.js <files>                     # guided mode (asks questions)
node bin/har-tester.js plan <files>                # show the steps, run nothing
node bin/har-tester.js generate <files> -o x.json  # write an editable scenario
node bin/har-tester.js run <files> [options]       # run without questions (CI / cron)
```

For `run`, set the login in `HAR_TESTER_USER` and `HAR_TESTER_PASSWORD`.

| Option | |
| --- | --- |
| `--base-url URL` | Site to test (default: where it was recorded) |
| `--var name=value` | Choose the record / value for a variable, e.g. `--var wo_job_card=...` |
| `--read-only` | Skip saves and write calls; only open pages and run lookups |
| `--steps 1-5,9` | Run only some steps |
| `--continue-on-fail` | Don't stop at the first failure |
| `--strict` | Fail a step on any uncaught JS error in the page |
| `--storage-state FILE` | Reuse a saved Playwright login instead of user/password |
| `--headed`, `--slow-mo MS` | Watch the browser while it runs |
| `--insecure` | Accept self-signed HTTPS certificates |
| `--out DIR` | Report directory |
| `--all` | Keep UI chatter (link searches, list counts) when reading a HAR |

The exit code is `0` when all steps pass, `1` when a step fails, and `2` for a setup problem
(login, file, options), so it can gate CI. Set `CHROMIUM_PATH` to use an existing Chromium.

---

## 6. How it works

### From a HAR

For the WO Job Card recording, it produces:

```
Variable {{wo_job_card}} = U5-26-27JOB30848
  1. open /app/home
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

* **Noise is dropped**: static files, socket.io, link searches, list counts, user settings.
  Repeated identical lookups are collapsed.
* **Pages visited** become `open` steps. The browser waits for the form to load, and JS errors
  and error dialogs go into the report.
* **Record names become variables** (`{{wo_job_card}}`). Values from that record (work order,
  BOM, …) become `{{wo_job_card.work_order}}` and are read from the live record at run time.
  Recorded timestamps become `{{now}}`, and `completed_qty` is a variable you can set.
* **Saves are stored as field changes**, applied to the live record at run time. Replaying the
  recorded document as-is would fail with `TimestampMismatchError`.
* **Expected failures are checked**: a recorded `417 ValidationError` must happen again.

| In the recording | How it is replayed |
| --- | --- |
| Opening lists, forms, workspaces | Opens the same pages and waits for the form |
| Saving / submitting an existing record | Your field changes are applied to the live record |
| **Creating a new document** (New → Save) | Created again; the new name is captured for later steps |
| **Form buttons** (`run_doc_method`), `frappe.client.save/submit/insert` | The document is rebuilt from the live copy first |
| Whitelisted API calls (your app's methods) | Same arguments, record names swapped for variables |
| `/api/resource` calls with JSON bodies | Sent as JSON |
| Validation errors (HTTP 417) | The same error must happen again |

### From a Chrome Recorder export

* Clicks, typing, key combos (e.g. Ctrl+S), scrolling and waits are replayed in the browser.
* Each step's selector alternatives (CSS, ARIA, XPath, text) are tried in order and the first
  visible one is used, so a changed CSS class doesn't break the test if the label still matches.
* **Recorded login steps are dropped** (the tool logs in itself), so a password typed during
  recording never reaches the scenario file.
* With a HAR as well: errors the HAR also had count as expected, and a final step checks that
  every server action in the HAR happened again with the same result.

### Scenario file format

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

{ "type": "ui", "action": "click", "selectors": [["aria/Submit"], ["button.btn-submit"]] }
```

`expect` supports `status`, `exc_type`, `message_contains`, `docstatus` and `match` (a partial
match on the JSON response). In JSON files, text goes in `"double quotes"`, and there's no comma
after the last item.

---

## 7. Troubleshooting

| Problem | Fix |
| --- | --- |
| `running scripts is disabled on this system` | Use `npm.cmd` / `npx.cmd` (Windows) |
| `SyntaxError` after typing `cd ...` | You're in the Node `>` prompt. Press Ctrl+C twice and use PowerShell |
| `not logged in (redirected to /login)` | Wrong user/password, or the user has 2FA |
| `form "..." did not open within 30s` | The record doesn't exist on this site, or the user can't read it |
| `HTTP 200, expected 417` | The validation you recorded no longer fires: a real regression |
| `element not found` (Recorder steps) | The screen changed: re-record, or edit the selector in the scenario |

More fixes (Linux libraries, proxies, self-signed HTTPS): [SETUP.md](SETUP.md#troubleshooting).

---

## 8. Project structure

```
USER_GUIDE.md         step-by-step guide for testers and consultants
WINDOWS.md            step-by-step Windows setup and use (no WSL)
SETUP.md              install guide (Windows, Linux, servers, CI)
bin/har-tester.js     command line (guided mode, plan, generate, run)
har-tester.cmd        Windows drag-and-drop launcher
src/har.js            reads HAR files
src/recorder.js       reads Chrome Recorder exports
src/scenario.js       turns recordings into steps and variables
src/runner.js         drives Chromium and checks each step
src/report.js         HTML / JSON report
test/                 self-tests with a mock Frappe site
```

## Develop

```bash
npm test
```

The tests replay recordings in real Chromium against a mock Frappe site (`test/mock-frappe.js`)
that enforces login, CSRF, the `modified` check and the workstation validation, so no real site
is needed.

## License

MIT
