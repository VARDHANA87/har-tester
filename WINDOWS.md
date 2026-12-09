# Running har-tester on Windows (no WSL)

har-tester runs **natively on Windows 10/11** in normal PowerShell, using the Windows build of
Node.js and Chromium. WSL, Docker and Linux are not needed.

Tested on GitHub's `windows-latest` machines on every push (see
[Actions](https://github.com/VARDHANA87/har-tester/actions)).

---

## One-time setup

### Step 1: Install Node.js

Download the **LTS** installer from https://nodejs.org and run it with the default options.

Already installed? Check in PowerShell:
```powershell
node --version
```
Any version **18 or newer** is fine.

### Step 2: Open PowerShell

Press **Start**, type **PowerShell** and press **Enter**. The prompt should look like:
```
PS C:\Users\<you>>
```

> If the prompt is just `>`, you're inside Node.js, not PowerShell (typing `cd` there gives
> `SyntaxError`). Press **Ctrl+C twice** and open PowerShell instead.

### Step 3: Download the tool

**With git:**
```powershell
cd $HOME\Downloads
git clone https://github.com/VARDHANA87/har-tester.git
```

**Without git:** open https://github.com/VARDHANA87/har-tester, click **Code → Download ZIP**,
then:
```powershell
cd $HOME\Downloads
Expand-Archive .\har-tester-main.zip -DestinationPath . -Force
Rename-Item .\har-tester-main har-tester
```

### Step 4: Go into the folder

```powershell
cd $HOME\Downloads\har-tester
```

### Step 5: Install the dependencies and the browser

```powershell
npm.cmd install
npx.cmd playwright install chromium
```

Chromium (about 300 MB) is downloaded once to `%LOCALAPPDATA%\ms-playwright\`.

> Use `npm.cmd` / `npx.cmd`. Plain `npm` can fail with *"running scripts is disabled on this
> system"*. To allow plain `npm` instead (no admin needed), run once:
> `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`

### Step 6: Check that it works

```powershell
npm.cmd test
```

This runs the built-in tests against a fake site and doesn't touch your server. It should end
with:
```
# pass 19
# fail 0
```

---

## Each time you test

### Step 7: Record the flow in Chrome

On the **staging** site:

1. **HAR (required):** press **F12** → **Network** → tick **Preserve log** → do the flow →
   right-click the request list → **Save all as HAR with content**.
2. **Recorder (optional, also tests the clicks):** **⋮ → More tools → Recorder** → **Create a
   new recording** → do the same flow → **Export → JSON**.

> 🔒 A `.har` file contains your login session. Don't email or upload it.

### Step 8: Run the test

**Option A: drag and drop.** In File Explorer, drag the `.har` file, or the `.json` and `.har`
together, onto **`har-tester.cmd`** in the `har-tester` folder.

**Option B: PowerShell.** Keep the quotes if the file name has spaces:
```powershell
cd $HOME\Downloads\har-tester
node bin\har-tester.js "..\stage.suttatti.com- wo job card.har"
```
With a Recorder file as well:
```powershell
node bin\har-tester.js "..\wo job card.json" "..\stage.suttatti.com- wo job card.har"
```

### Step 9: Answer the questions

Press **Enter** to keep the value shown in `[brackets]`.

| Question | Answer |
| --- | --- |
| `WO Job Card to use` | An **open, not yet started** job card (not the recorded one, which is already submitted) |
| `completed_qty` | The quantity to complete (only asked when you give just the HAR) |
| `Site URL` | Enter to keep `https://stage.suttatti.com` |
| `Login user` / `Password` | Your staging test login (the password shows as `****`) |
| `Run them too? Type 'yes' to allow writes` | `yes` to really start, complete and submit. **Enter** for a read-only check that changes nothing |
| `Show the browser while it runs? (y/n)` | `y` to watch it work |

### Step 10: Read the report

The report opens in your browser automatically. It's saved under
`har-test-results\<date-time>\report.html`, next to your recording.

* **PASSED**: the flow works exactly as recorded.
* A red **FAIL** step shows the reason, the server's response and a screenshot. For example,
  `HTTP 200, expected 417` means a validation that should block the action no longer does.

To run the same test again, repeat Steps 8–10 with a **new** open job card. When asked
*"Use your edited ….scenario.json?"*, press Enter.

---

## Optional: run every night with Task Scheduler

1. Save your login as user environment variables (Start → *"Edit environment variables for
   your account"* → New):
   * `HAR_TESTER_USER` = your test login
   * `HAR_TESTER_PASSWORD` = its password
2. Create the scenario file once:
   ```powershell
   cd $HOME\Downloads\har-tester
   node bin\har-tester.js generate "..\stage.suttatti.com- wo job card.har" -o job_card.scenario.json
   ```
3. Schedule a read-only run every night at 02:17:
   ```powershell
   schtasks /Create /SC DAILY /ST 02:17 /TN "har-tester nightly" /TR "cmd /c cd /d %USERPROFILE%\Downloads\har-tester && node bin\har-tester.js run job_card.scenario.json --base-url https://stage.suttatti.com --read-only > %USERPROFILE%\har-tester.log 2>&1"
   ```
   Reports go to `har-tester\har-test-results\`, and the log to `%USERPROFILE%\har-tester.log`.
   Remove the task with `schtasks /Delete /TN "har-tester nightly"`.

---

## Windows troubleshooting

| Problem | Fix |
| --- | --- |
| `running scripts is disabled on this system` | Use `npm.cmd` / `npx.cmd` (Step 5) |
| `SyntaxError: Unexpected identifier` after `cd` | You're in the Node `>` prompt. Ctrl+C twice, then use PowerShell |
| `Cannot find path ...\har-tester` | The ZIP isn't extracted, or the folder is named `har-tester-main` (Step 3) |
| `The path ... does not exist` for the `.har` | Wrap the path in quotes, and check the file name with `dir ..\*.har` |
| `file not found: LOGIN.har` | Check the `looked in:` folder in the message. If it says *did you mean LOGIN.har.har?*, Windows hid the extension when the file was renamed: use the name it suggests |
| `playwright is not installed` | Run `npm.cmd install` inside the `har-tester` folder |
| `Executable doesn't exist` | Run `npx.cmd playwright install chromium` |
| Browser download blocked by a company proxy | `$env:HTTPS_PROXY="http://proxy:port"`, then repeat Step 5 |
| `not logged in (redirected to /login)` | Wrong user or password, or the user has two-factor login |
| The drag-and-drop window closes immediately | Run Option B in PowerShell to see the error message |

More help: [USER_GUIDE.md](USER_GUIDE.md) (full walkthrough and reading the report) and
[SETUP.md](SETUP.md) (Linux, servers, CI).
