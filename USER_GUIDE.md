# har-tester user guide

A step-by-step guide for people who use ERPNext and want to test it, with no programming
needed. The example tests the **WO Job Card** flow: *start job → complete → submit*.

Not installed yet? On Windows follow **[WINDOWS.md](WINDOWS.md)**, otherwise
**[README → Setup](README.md#4-setup)**. It takes about 5 minutes.

---

## The idea in one minute

1. **You do the flow once** in Chrome, while Chrome records what happens.
2. **You give the recording to har-tester.**
3. **har-tester does the same flow by itself** in its own browser, on a record you choose, and
   tells you if anything behaves differently from your recording.

You record once and can re-test as often as you like: after every update, every customisation
change, every night.

---

## Part 1: Prepare (once per test)

### 1.1 Pick a safe test record

The test really starts, completes and submits the job card, so you need records you don't mind
using up.

* Use the **staging** site (`https://stage.suttatti.com`), **never production**.
* Find 2–3 **open** WO Job Cards that haven't been started, and note their names, e.g.
  `U5-26-27JOB31002`. You'll use one per test run.

### 1.2 Use a test login

* A staging user with rights to start, complete and submit job cards.
* Without two-factor authentication: the tool types the user and password itself.

---

## Part 2: Record the flow

You'll record two files at the same time. Only the first is required.

| File | What it captures | Needed? |
| --- | --- | --- |
| **HAR** (`.har`) | What the server answered at each step | **Yes** |
| **Recorder** (`.json`) | Your clicks and typing | Optional. Add it to also test the buttons and fields |

### 2.1 Start recording

1. Open Chrome and log in to staging.
2. Open the job card you'll use for recording, e.g. `U5-26-27JOB30848`.
3. Press **F12** to open DevTools.
4. **Network tab:** tick **Preserve log**, then click 🚫 (Clear) to start empty.
5. *(Optional)* **Recorder:** click **⋮ → More tools → Recorder → Create a new recording**,
   name it `WO job card`, and click **Start recording**.

### 2.2 Do the flow normally

1. Click **Start Job**, pick the employees and confirm.
2. Click **Complete Job** and enter the completed qty.
3. Click **Submit**. If you get *"Mention the Actual Workstation before submitting"*, that's
   fine: the test will check this error keeps appearing.
4. Set **Actual Workstation**, **Save** (Ctrl+S), then **Submit** again.
5. Wait until the job card shows **Submitted**.

> Mistakes are recorded too. If you click something wrong, start again from 2.1.

### 2.3 Save the recordings

1. **Recorder:** click **End recording** → **Export** (⬇) → **Export as JSON** → save as
   `wo job card.json`.
2. **Network tab:** right-click any request → **Save all as HAR with content** → save as
   `wo job card.har`.

Put both files in one folder, e.g. `Documents\har-tests\`.

> 🔒 The `.har` file contains your login session. Don't email it or upload it anywhere. If it
> leaks, log out of ERPNext and log in again: that ends the session it contains.

---

## Part 3: Run the test

### 3.1 Start har-tester

**Windows:** open the `har-tester` folder, select **both** files (`.json` and `.har`) in your
`har-tests` folder, and **drag them onto `har-tester.cmd`**. With only the HAR, drag just that.

**Linux / Mac / PowerShell:**
```bash
node bin/har-tester.js "~/har-tests/wo job card.json" "~/har-tests/wo job card.har"
```

### 3.2 Answer the questions

har-tester first lists the steps it found, then asks a few questions. Press **Enter** to keep
the value in `[brackets]`.

| Question | What to answer |
| --- | --- |
| `WO Job Card to use ({{wo_job_card}}) [U5-26-27JOB30848]` | A **fresh, open** job card from Part 1, e.g. `U5-26-27JOB31002`. Don't reuse the recorded one: it's already submitted |
| `completed_qty [10]` | Asked only when you give just the HAR. The quantity to complete: match the job card's quantity, e.g. `16`. With a Recorder file, the quantity you typed while recording is used |
| `Site URL [https://stage.suttatti.com]` | Enter, unless you test another site |
| `Login user` / `Password` | The test login (the password isn't shown as you type) |
| `Run them too? Type 'yes' to allow writes` | `yes` to really start, complete and submit. **Enter** for a safe read-only check that changes nothing |
| `Show the browser while it runs? (y/n)` | `y` to watch it work (recommended the first time) |

### 3.3 Watch it run

A browser opens and does the flow by itself. Each step prints as it finishes:

```
PASS   1. open /app/wo-job-card/U5-26-27JOB31002 (812 ms)
PASS   2. click aria/Start Job (590 ms)
PASS   3. click aria/Complete Job (530 ms)
PASS   4. click aria/Submit (531 ms)
       frappe.desk.form.save.savedocs (Submit) returned HTTP 417 - expected, the HAR recorded the same error
PASS   5. type "Manual/ Misc Equipments" into aria/Actual Workstation (430 ms)
PASS   6. press Control+s (515 ms)
PASS   7. click text/Submit (541 ms)
PASS   8. check 5 recorded server action(s) happened

8 passed, 0 failed, 0 skipped
```

The window stays open at the end. Press any key to close it.

---

## Part 4: Read the report

The report opens in your browser automatically. It's saved in
`har-tests\har-test-results\<date-time>\report.html`.

| You see | Meaning | What to do |
| --- | --- | --- |
| **PASSED**, all steps green | The flow works exactly as recorded | Nothing. Keep the report as evidence if needed |
| A step **FAIL** with `HTTP 200, expected 417` | A validation that should block the action **no longer does** | Real bug: report it to the developer with the report |
| `HTTP 417, expected 200` + an error message | The server now **refuses** something that used to work | Read the message. It's either a real bug or bad test data (e.g. the job card was already started) |
| `element not found` | A button or field moved or was renamed | Check the screenshot. If the screen changed on purpose, record again |
| `did not open within 30s` | The record doesn't exist, or the user can't open it | Check the job card name and the user's permissions |
| `not logged in` | Wrong user or password | Check the login |
| **SKIPPED** steps | Not run: the test stopped at the first failure, or you chose read-only | Fix the failure and re-run |

Click **Response** under a failed step to see the server's exact answer, and **Screenshot** to
see the screen at that moment.

---

## Part 5: Run it again next time

You don't need to record again. Next time:

1. Drag the same files onto `har-tester.cmd`.
2. When it asks **"Use your edited wo job card.scenario.json? (y/n)"**, press **Enter** (yes).
3. Give it a **new** open job card name.

To change what the test does (quantity, employees, workstation, the expected messages), open
`wo job card.scenario.json` (it's next to your recordings) in Notepad or VS Code, edit the
values in quotes, and save. Keep the JSON format: text in `"quotes"`, and no comma after the
last item in a list.

---

## Part 6: Good habits

* ✅ Test on **staging**, never production.
* ✅ Use a **fresh record** for every write run.
* ✅ Do a **read-only** run (press Enter at the "allow writes" question) whenever you just
  want to check pages and lookups.
* ✅ Keep one folder per flow: `job-card\`, `stock-entry\`, `sales-order\`.
* ✅ Re-record when the screen or the process changes on purpose.
* ❌ Don't share `.har` files. Share the **report** or the `.scenario.json` instead.

---

## FAQ

**Does it change data?**
Only if you type `yes` at the "allow writes" question. Then it really saves and submits, the
same as if you clicked the buttons yourself. Otherwise it only opens pages and runs lookups.

**Can I test something other than job cards?**
Yes: any ERPNext screen, including Stock Entry, Sales Order, Purchase Receipt and your custom
doctypes. Record that flow the same way. New documents created during the flow are handled
automatically.

**Why did a step "expected to fail" pass?**
If your recording contained an error (like the Actual Workstation message), the test checks
that the error **still** happens. That's how it catches validations that stop working.

**It worked yesterday and fails today. Is the tool broken?**
Usually it means something changed on the site, which is what the test is for. Check the failed
step's message and screenshot. If the change was intended, record the flow again.

**Can it run without me?**
Yes. On a Linux server it can run every night and save a report. See
[SETUP.md → Linux server](SETUP.md#c-linux-server-headless-scheduled).

**Is my password saved anywhere?**
No. It's typed in each run (or set in an environment variable for scheduled runs). If you logged
in while the Chrome Recorder was running, those login steps, including the password, are
removed from the scenario file automatically.
