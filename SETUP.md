# har-tester: setup guide

Three ways to run it:

* **A. Windows PC**: your own machine, with a visible browser
* **B. Linux desktop / laptop**: same as A, on Ubuntu/Debian/Fedora
* **C. Linux server (headless)**: no screen, scheduled runs (cron) or CI

The tool runs **outside** Frappe. It drives a Chromium browser that talks to your site over
HTTPS, so nothing is installed on the ERP server. The machine only needs to reach the site's
URL (e.g. `https://stage.suttatti.com`).

---

## 0. What you need

| | Minimum |
| --- | --- |
| Node.js | 18 or newer (20 or 22 recommended) |
| Disk | ~500 MB (Chromium download) |
| Network | Access to your Frappe site, plus `registry.npmjs.org` and `cdn.playwright.dev` for the one-time install |
| A test user | A Frappe login on the **staging** site with rights for the flow you recorded |

---

## A. Windows (local)

1. **Install Node.js**: download the LTS installer from https://nodejs.org and run it with the
   defaults. Then open a **new** PowerShell window:
   ```powershell
   node --version
   ```
2. **Get the tool**: either extract `har-tester.zip` (e.g. into `Downloads`):
   ```powershell
   cd $HOME\Downloads
   Expand-Archive .\har-tester.zip -DestinationPath . -Force
   cd .\har-tester
   ```
   or, once the branch is on GitHub, clone the repo and `cd DSR-Reports\tools\har-tester`.
3. **Install** (use `npm.cmd`/`npx.cmd` if PowerShell says "running scripts is disabled"):
   ```powershell
   npm.cmd install
   npx.cmd playwright install chromium
   ```
4. **Check it works**: this runs the self-tests against a built-in fake site, not your server:
   ```powershell
   npm.cmd test
   ```
   You should see `# pass 18` and `# fail 0`.
5. **Use it**: drag your `.har` (and optionally the Recorder `.json`) onto **`har-tester.cmd`**,
   or:
   ```powershell
   node bin\har-tester.js "..\stage.suttatti.com- wo job card.har"
   ```

---

## B. Linux desktop / laptop

1. **Install Node.js 22**:

   Ubuntu / Debian:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   ```
   Fedora / RHEL:
   ```bash
   curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash -
   sudo dnf install -y nodejs
   ```
   Without sudo (any distro), use nvm:
   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
   source ~/.bashrc
   nvm install 22
   ```
   Check:
   ```bash
   node --version
   ```
2. **Get the tool**:
   ```bash
   mkdir -p ~/tools && cd ~/tools
   unzip ~/Downloads/har-tester.zip
   cd har-tester
   ```
   or `git clone` the repo and `cd DSR-Reports/tools/har-tester`.
3. **Install Chromium and the system libraries it needs**:
   ```bash
   npm install
   npx playwright install --with-deps chromium
   ```
   `--with-deps` uses sudo to install libraries (libnss3, libgbm, fonts, ...). If you have no
   sudo, run `npx playwright install chromium` and ask an admin to run
   `sudo npx playwright install-deps chromium` once.
4. **Check it works**:
   ```bash
   npm test
   ```
5. **Use it** (guided mode):
   ```bash
   node bin/har-tester.js ~/Downloads/stage.suttatti.com-wo-job-card.har
   ```
   With a Chrome Recorder export as well:
   ```bash
   node bin/har-tester.js ~/Downloads/recording.json ~/Downloads/flow.har
   ```

---

## C. Linux server (headless, scheduled)

Guided mode asks questions, so for unattended runs use a **saved scenario** and the `run` command.

1. Do steps **B1–B4** on the server (`--with-deps` matters most here: servers lack the
   browser's libraries).
2. **Make the scenario once** on any machine and copy it over (never copy the `.har` around:
   it contains your session token):
   ```bash
   node bin/har-tester.js generate flow.har -o job_card.scenario.json
   scp job_card.scenario.json user@server:~/tools/har-tester/
   ```
3. **Store the login in a private file** on the server:
   ```bash
   cat > ~/.har-tester.env <<'EOF'
   HAR_TESTER_USER=test.user@yourcompany.com
   HAR_TESTER_PASSWORD=change-me
   EOF
   chmod 600 ~/.har-tester.env
   ```
4. **Run it** (headless is the default on a server):
   ```bash
   cd ~/tools/har-tester
   set -a; . ~/.har-tester.env; set +a
   node bin/har-tester.js run job_card.scenario.json --base-url https://stage.suttatti.com --read-only
   ```
   Exit code: `0` all passed, `1` a step failed, `2` setup problem (login, file, options).
5. **Schedule it** (example: every night at 02:17, read-only so no data changes):
   ```bash
   crontab -e
   ```
   ```cron
   17 2 * * * cd $HOME/tools/har-tester && set -a && . $HOME/.har-tester.env && set +a && /usr/bin/node bin/har-tester.js run job_card.scenario.json --base-url https://stage.suttatti.com --read-only --out har-test-results/nightly-$(date +\%F) >> $HOME/har-tester.log 2>&1
   ```
   Use the full path from `which node` (with nvm it is under `~/.nvm/...`).
6. **See the report**: copy it to your PC:
   ```bash
   scp -r user@server:~/tools/har-tester/har-test-results/nightly-2026-11-27 .
   ```
   Then open `report.html`. Don't publish the results folder on a web server: the screenshots
   show ERP data.

### Running write steps on a schedule

Each full run uses up a record (a job card can only be submitted once). For scheduled write
tests, either pass a fresh record each time with `--var wo_job_card=...`, or record a flow that
**creates** its own document first. The tool captures the new name automatically.

### GitHub Actions

`.github/workflows/har-tester.yml` already runs the self-tests. To test the real staging site
in CI, add `HAR_TESTER_USER` / `HAR_TESTER_PASSWORD` as repository secrets and a step like:
```yaml
- run: npx playwright install --with-deps chromium
  working-directory: tools/har-tester
- run: node bin/har-tester.js run job_card.scenario.json --base-url https://stage.suttatti.com --read-only
  working-directory: tools/har-tester
  env:
    HAR_TESTER_USER: ${{ secrets.HAR_TESTER_USER }}
    HAR_TESTER_PASSWORD: ${{ secrets.HAR_TESTER_PASSWORD }}
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: har-test-report
    path: tools/har-tester/har-test-results
```
The runner must be able to reach the staging site (GitHub-hosted runners need it to be public).

---

## Recording files to give the tool

| File | How to make it |
| --- | --- |
| **HAR** (required for API checks) | DevTools → Network → tick *Preserve log* → do the flow → right-click the list → *Save all as HAR with content* |
| **Recorder JSON** (optional, real clicks) | DevTools → ⋮ → More tools → Recorder → *Create a new recording* → do the flow → *Export → JSON* |

Record both at the same time for the best test. Keep `.har` files private (they contain your
session token). The generated `.scenario.json` has no tokens or passwords.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `running scripts is disabled on this system` (Windows) | Use `npm.cmd` / `npx.cmd`, or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Typed `cd ...` and got `SyntaxError` | You are in the Node `>` prompt. Press Ctrl+C twice and use PowerShell / a terminal |
| `playwright is not installed` | Run `npm install` inside the `har-tester` folder |
| `Executable doesn't exist` / browser missing | `npx playwright install chromium` |
| `error while loading shared libraries` (Linux) | `sudo npx playwright install-deps chromium` |
| `not logged in (redirected to /login)` | Wrong user or password, or the user is disabled / needs 2FA. Use a test user without 2FA |
| `form "..." did not open within 30s` | That record doesn't exist on this site, or the user can't read it. Check `--var` |
| `TimestampMismatchError` | Someone edited the record during the run. Rerun |
| A step expects HTTP 417 but got 200 | The validation you recorded no longer fires. This is a real regression |
| `element not found` (Recorder steps) | The screen changed. Re-record, or edit the selector in the `.scenario.json` |
| Self-signed HTTPS on staging | Add `--insecure` |
| Behind a corporate proxy | Set `HTTPS_PROXY=http://proxy:port` before `npm install` / `playwright install` |
| Use an existing Chrome/Chromium | Set `CHROMIUM_PATH=/path/to/chrome` |
| Watch what it does | Add `--headed --slow-mo 500` (needs a screen) |
