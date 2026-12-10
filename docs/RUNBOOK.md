# Runbook: developer.notify.lk on Cloudflare Pages

This file is for the people who run the site. It is not part of the published site: Astro
builds only `src/content/docs/`, and `_config.yml` keeps Jekyll away from `docs/`.

developer.notify.lk moves from GitHub Pages (Jekyll, branch `master`) to Cloudflare Pages
(Astro Starlight, built from this repository). The decisions behind it are in the app's
tracking issue.

The code takes care of itself: every push builds, every PR gets a preview, and
`.github/workflows/daily-rebuild.yml` rebuilds production once a day. The steps below need
someone with access to Cloudflare, the repository settings, or the app's secret store and
deployment repository. Do them **in order**. Each ends with a check: don't start the next
step until it passes.

| Step | What | Needs | Site served by afterwards |
|---|---|---|---|
| [1](#1-create-the-cloudflare-pages-project) | Create the Cloudflare Pages project | Cloudflare, GitHub org owner | GitHub Pages |
| [2](#2-create-the-deploy-hooks-and-store-them) | Create the deploy hooks, store them as secrets | Cloudflare, repo admin, app secret store | GitHub Pages |
| [3](#3-rebuild-after-each-production-deploy-of-the-app) | Rebuild after each production deploy of the app | app deployment repository | GitHub Pages |
| [4](#4-review-the-site-on-pagesdev) | Review the site on `*.pages.dev` | anyone | GitHub Pages |
| [5](#5-start-the-daily-rebuild-on-master) | Start the daily rebuild on `master` | repo write | GitHub Pages |
| [6](#6-switch-over-point-developernotifylk-at-cloudflare-pages) | Switch-over: custom domain on Cloudflare Pages | Cloudflare (Pages and DNS) | **Cloudflare Pages** (GitHub Pages still on, as the rollback) |
| [7](#7-make-master-the-production-branch-and-retire-github-pages) | Merge `starlight` into `master`, retire GitHub Pages and Jekyll | repo admin, Cloudflare, app secret store | Cloudflare Pages |
| [8](#8-app-follow-ups) | App: `API_V2_DOCS_URL`, archive the old PHP v2 client | app config, org owner | Cloudflare Pages |
| [Rollback](#rollback) | Back to GitHub Pages, or to an earlier build | Cloudflare | |

The order keeps the site up throughout: Cloudflare Pages serves developer.notify.lk (step 6)
before GitHub Pages is turned off (step 7.3), and until then going back is one DNS edit.

**Value used below**

```sh
PAGES_HOST=notify-developer-docs.pages.dev   # the project's real *.pages.dev host (step 1)
```

**Never** paste a deploy hook URL into a ticket, chat, commit or terminal command line. Anyone
who has it can start builds. If one leaks, delete the hook in Cloudflare and make a new one
([Daily rebuild operations](#daily-rebuild-operations)).

---

## 1. Create the Cloudflare Pages project

Needs: Cloudflare access to the account that holds the `notify.lk` zone (Pages: edit), and a
`notifylk` GitHub organisation owner to approve the Cloudflare Pages GitHub app.

- [ ] Cloudflare dashboard > **Workers & Pages** > **Create** > **Pages** > **Import an existing Git repository**.
- [ ] Install the **Cloudflare Pages** GitHub app on the `notifylk` organisation with access to **only** `notifylk/documentation`.
- [ ] Project name: `notify-developer-docs`. The site is then at `notify-developer-docs.pages.dev`. If Cloudflare adds a suffix, use the host it shows as `PAGES_HOST`.
- [ ] Production branch: **`starlight`**. `master` still holds the Jekyll site and has no `package.json`; step 7 moves production to `master`.
- [ ] Framework preset: **None**. Build command: **`pnpm build`**. Build output directory: **`dist`**. Root directory: empty.
- [ ] **Settings** > **Build** > **Build system version**: **v3**.
- [ ] **Settings** > **Variables and Secrets**, for both **Production** and **Preview**:
  - `PNPM_VERSION` = `12.23.0`. It must equal `packageManager` in `package.json`. The v3 image does not read that field, and would otherwise install its own default pnpm. Update this variable whenever `packageManager` changes.
  - Node.js: set nothing. The v3 image reads `.nvmrc` (`26.13.1`), so `.nvmrc` stays the only place the version is set. Don't add `NODE_VERSION`: two sources drift apart.
  - `SPEC_URL` (**placeholder**: the change that adds the generated v2 reference names the real variable; use the exact name `astro.config.mjs` reads). Production: `https://api.notify.lk/v2/openapi.json`. Preview: `https://api-staging.notify.lk/v2/openapi.json`. Add it when that change is merged into `starlight`, not before.
- [ ] **Settings** > **Build** > **Branch control**: automatic production deployments on. Preview deployments: **Custom branches**, include `*`, exclude `master` (until step 7 every push to `master` would fail to build).
- [ ] Leave **build comments** on pull requests on. Cloudflare does not build PRs from forks; that is expected for a public repository.

**Verify**

- [ ] **Deployments** shows a successful **Production** deployment of `starlight`. Its build log contains `26.13.1` (Node.js) and `12.23.0` (pnpm).
- [ ] `curl -sS -o /dev/null -w '%{http_code}\n' "https://$PAGES_HOST/"` prints `200`.
- [ ] `curl -sSI "https://$PAGES_HOST/" | grep -i '^x-robots-tag'` prints `x-robots-tag: noindex` (`public/_headers` keeps the `pages.dev` copy out of search).
- [ ] A PR against `starlight` gets a Cloudflare comment with a `https://<hash>.notify-developer-docs.pages.dev` preview and a **Cloudflare Pages** check.

## 2. Create the deploy hooks and store them

A deploy hook is a URL that starts a build of one branch when it receives a `POST`. Make
**two** hooks, one per caller, so either can be revoked on its own and the **Deployments**
list shows which one started a build.

Needs: Cloudflare (Pages: edit), admin on `notifylk/documentation` (secrets), and write access
to the app's production secrets.

- [ ] Pages project > **Settings** > **Build** > **Deploy hooks** > **Add deploy hook**:
  - Name `github-daily-rebuild`, branch to build **`starlight`**.
  - Name `app-production-deploy`, branch to build **`starlight`**.
  - (Step 7.2 replaces both with hooks for `master`.)
- [ ] Store the `github-daily-rebuild` URL as the repository secret `CF_PAGES_DEPLOY_HOOK`:
  ```sh
  gh secret set CF_PAGES_DEPLOY_HOOK -R notifylk/documentation   # paste at the hidden prompt
  ```
- [ ] Store the `app-production-deploy` URL as `CF_PAGES_DEPLOY_HOOK` in the app's **production** secret store. Not in staging: staging must never rebuild the production docs.

**Verify**

- [ ] `gh secret list -R notifylk/documentation` lists `CF_PAGES_DEPLOY_HOOK`, updated today.
- [ ] Each hook starts a build. Run this once per hook and paste the URL at the hidden prompt, so it stays out of your shell history:
  ```sh
  read -rs HOOK && printf 'url = "%s"\n' "$HOOK" | curl --config - -X POST -sS -o /dev/null -w '%{http_code}\n'; unset HOOK
  ```
  It prints `200`, and **Deployments** shows a new Production deployment of `starlight` started by that hook.
- The daily workflow can't run yet: GitHub runs `schedule` and `workflow_dispatch` only from the default branch (`master`). Step 5 starts it.

## 3. Rebuild after each production deploy of the app

The v2 reference is built from the spec the app serves (`https://api.notify.lk/v2/openapi.json`),
so the site must rebuild **after** a production rollout has finished, once the new version
serves traffic. A step in the app's image build doesn't work: it finishes before the rollout.

Needs: write access to the app's private deployment repository.

- [ ] After each production deploy of the app, call the `app-production-deploy` hook, read from the app's secret store. The exact hook job lives in the private deployment repository. It must:
  - run only for production, and only once the rollout is healthy;
  - never print the URL (pass it to curl on stdin with `--config -`, not as an argument);
  - fail with a clear message when the secret is missing, and retry transient errors.
- An extra build is harmless, so it may run after every production sync, config-only ones too. If it fails, only the rebuild is missing, and the daily rebuild catches up.

**Verify**

- [ ] After the next production deploy, the deployment tool shows the hook job as succeeded, and minutes later the Pages **Deployments** list has a Production deployment started by the `app-production-deploy` hook.

## 4. Review the site on `pages.dev`

Review the **Production** deployment at `https://$PAGES_HOST/`, once the generated v2
reference is merged into `starlight` and built.

- [ ] Every sidebar page opens, in light and dark mode. Logo, fonts and colours match www.notify.lk; the header links to www.notify.lk and to the dashboard sign-up work.
- [ ] Search finds `send` and `contacts`.
- [ ] v2: every page shows the **Beta** banner; the reference matches `https://api.notify.lk/v2/openapi.json` (compare a few operations); the webhook page lists `52.58.66.82` and `52.58.5.45`; every operation has a `curl` sample; there is no "try it".
- [ ] `/llms.txt` and `/robots.txt` open; an unknown path shows the 404 page, with status `404`.
- [ ] The [redirect check](#redirect-check) passes with `HOST="$PAGES_HOST"`.
- [ ] Security headers are there, and the CSP contains `sha256-` hashes, not the `'inline-script-hashes'` placeholder:
  ```sh
  curl -sSI "https://$PAGES_HOST/" | grep -iE '^(content-security-policy|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|cross-origin-opener-policy|cache-control):'
  ```
- [ ] The browser console shows no CSP violations on the home page, a v1 page and a v2 reference page.

**Verify**

- [ ] A sign-off comment on the app's tracking issue names the reviewed deployment (commit and URL).

## 5. Start the daily rebuild on `master`

GitHub runs scheduled workflows only from the default branch, `master`. Merge just the
workflow file there now, so the safety net already runs during the soak after the switch-over.
The Jekyll site ignores `.github/`, and Cloudflare doesn't build `master` yet (step 1).

Needs: write access to `notifylk/documentation`. Step 2's `CF_PAGES_DEPLOY_HOOK` secret exists.

- [ ] A PR to `master` from a branch based on `master` that adds **only** `.github/workflows/daily-rebuild.yml`, copied unchanged from `starlight`:
  ```sh
  git fetch origin
  git switch -c daily-rebuild-on-master origin/master
  git checkout origin/starlight -- .github/workflows/daily-rebuild.yml
  git commit -m "ci: rebuild the docs site daily through the Cloudflare Pages deploy hook"
  git push -u origin daily-rebuild-on-master   # then open the PR with base master
  ```
- [ ] Check the PR's diff holds that one file, and merge it. When `starlight` is merged in step 7.1, the file is identical, so there is no conflict.

**Verify**

- [ ] The workflow is active and works (it builds `starlight`, the production branch until step 7):
  ```sh
  gh workflow view daily-rebuild.yml -R notifylk/documentation        # state: active
  gh workflow run daily-rebuild.yml -R notifylk/documentation --ref master
  gh run watch -R notifylk/documentation \
    "$(gh run list -R notifylk/documentation --workflow daily-rebuild.yml --limit 1 --json databaseId -q '.[0].databaseId')"
  ```
  Both jobs succeed, and **Deployments** shows a Production deployment started by `github-daily-rebuild`.

## 6. Switch-over: point developer.notify.lk at Cloudflare Pages

Today `developer` in the `notify.lk` zone is a **DNS only** CNAME to `notifylk.github.io`.
Pages replaces it with a **proxied** CNAME to `$PAGES_HOST`. GitHub Pages stays on until step
7.3, so going back is one DNS edit ([Rollback A](#a-back-to-github-pages-until-step-73)).

Needs: Cloudflare, Pages: edit and DNS: edit on `notify.lk`. Steps 4 and 5 done.

- [ ] A day ahead: DNS > Records > `developer`: write down the record as it is (CNAME `notifylk.github.io`, DNS only, its TTL), then set its TTL to **1 min**, so the switch spreads fast. Wait for the old TTL to run out.
- [ ] Pages project > **Custom domains** > **Set up a custom domain** > `developer.notify.lk` > **Continue**. Cloudflare proposes `CNAME developer → $PAGES_HOST`, proxied. Confirm with **Activate domain**.
  - If it reports that a record for `developer` already exists and doesn't offer to replace it: go to DNS > Records, edit the `developer` CNAME to target `$PAGES_HOST`, proxy status **Proxied**, and save. Do this straight away: the domain is already on the project, so there is no gap.
  - Never point DNS at `pages.dev` **before** adding the domain in Pages: that gives Cloudflare error 522.
- [ ] Wait until **Custom domains** shows the domain as **Active**. The zone's Universal SSL certificate covers `developer.notify.lk`.

**Verify**

- [ ] `dig +short developer.notify.lk` prints Cloudflare addresses (`104.x` / `172.x`), not GitHub's `185.199.108.153`–`185.199.111.153`.
- [ ] `curl -sSI https://developer.notify.lk/ | grep -iE '^(server|content-security-policy):'` prints `server: cloudflare` and a CSP. GitHub Pages answers `server: GitHub.com` with no CSP.
- [ ] The [redirect check](#redirect-check) passes with `HOST=developer.notify.lk`.
- [ ] HTTP goes to HTTPS: `curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' http://developer.notify.lk/v1/` prints `301 https://developer.notify.lk/v1/` (the zone's Always Use HTTPS).
- [ ] HSTS: this repository doesn't set it (`public/_headers`); it belongs to the zone (**SSL/TLS** > **Edge Certificates** > **HTTP Strict Transport Security (HSTS)**). It is **off** there today: www.notify.lk sends no `Strict-Transport-Security` either. Turning it on affects every proxied `notify.lk` host (and every subdomain with `includeSubDomains`), so it is a zone decision, separate from this switch-over. Record it on the tracking issue. If the zone turns it on, both of these print the same header:
  ```sh
  curl -sSI https://developer.notify.lk/ | grep -i '^strict-transport-security:'
  curl -sSI https://www.notify.lk/      | grep -i '^strict-transport-security:'
  ```
- [ ] Leave GitHub Pages on for a soak period (a week is enough), watching for broken links and search console errors.

## 7. Make `master` the production branch and retire GitHub Pages

Needs: admin on `notifylk/documentation`, Cloudflare (Pages: edit), the app's production
secrets. Step 6 has soaked.

### 7.1 Merge `starlight` into `master`

- [ ] Open a PR with base `master` and head `starlight`. Wait for the **Build** check. Merge with **Create a merge commit** (not squash), so the history of both branches stays.
- GitHub Pages rebuilds `master` with Jekyll. That is harmless: it gets no traffic now, and `_config.yml` keeps Jekyll away from the Astro files.

**Verify**: `git ls-tree --name-only origin/master` lists `astro.config.mjs`, `package.json` and `src`.

### 7.2 Move Cloudflare production to `master`, with new hooks

Each deploy hook builds one fixed branch, and the step 2 hooks build `starlight`. Changing the
production branch doesn't start a build by itself, and `master` has no earlier deployment to
retry; the first production build of `master` comes from a new hook below. Until then the
site keeps serving the last `starlight` deployment.

- [ ] Pages project > **Settings** > **Build** > **Branch control**: production branch **`master`**. Preview deployments: **All non-Production branches** (drop the `master` exclusion).
- [ ] Add two hooks with branch **`master`**: `github-daily-rebuild` and `app-production-deploy`.
- [ ] `gh secret set CF_PAGES_DEPLOY_HOOK -R notifylk/documentation` with the new `github-daily-rebuild` URL.
- [ ] The app's production secret store: `CF_PAGES_DEPLOY_HOOK` = the new `app-production-deploy` URL.
- [ ] Delete the two `starlight` hooks.
- [ ] Build `master` now: run the daily workflow by hand (the commands in step 5's check).

**Verify**

- [ ] The workflow run succeeds, and the newest **Production** deployment shows branch `master` at the merge commit, started by `github-daily-rebuild`.
- [ ] The [redirect check](#redirect-check) passes with `HOST=developer.notify.lk`.
- [ ] After the next production deploy of the app, **Deployments** shows a build of `master` started by `app-production-deploy`.

### 7.3 Turn off GitHub Pages

Only after the soak in step 6. From here on, [Rollback A](#a-back-to-github-pages-until-step-73)
no longer works; [Rollback B](#b-back-to-an-earlier-build-any-time) still does.

- [ ] Check that no DNS record still points at GitHub, since a CNAME to `github.io` with no Pages site behind it can be taken over: `dig +short developer.notify.lk CNAME` must not print `notifylk.github.io.`, and the `notify.lk` DNS records list no other `*.github.io` target for this site.
- [ ] Repository **Settings** > **Pages** > **Build and deployment**: branch **None** > **Save**. Or:
  ```sh
  gh api -X DELETE repos/notifylk/documentation/pages
  ```

**Verify**

- [ ] `gh api repos/notifylk/documentation/pages` answers `404`.
- [ ] `curl -sSI https://developer.notify.lk/ | grep -i '^server:'` still prints `server: cloudflare`, and the [redirect check](#redirect-check) still passes.

### 7.4 Delete the Jekyll files

- [ ] A PR to `master` that:
  - deletes `_config.yml`, `CNAME`, `assets/css/style.scss` and `api-endpoints/README.md` (its content now lives in `src/content/docs/v1/api-endpoints.md`);
  - replaces `README.md` (the old Jekyll home page, now `src/content/docs/v1/index.md`) with a short README for this repository: what it is, `pnpm install` / `pnpm dev` / `pnpm build`, and a link to this runbook;
  - removes the Jekyll block from `.gitignore` and the note about Jekyll at the top of this runbook;
  - sets `branches: [master]` in `.github/workflows/build.yml`.
- [ ] Merge it once the **Build** check and the Cloudflare preview pass.

**Verify**

- [ ] `git grep -n -i jekyll origin/master` prints nothing.
- [ ] The production deployment of that merge succeeds, and the [redirect check](#redirect-check) passes.
- [ ] Optional: once no open PR targets `starlight`, delete the `starlight` branch (Cloudflare stops building it).

## 8. App follow-ups

Needs: the app's staging and production configuration, and an owner of the `notifylk` GitHub
organisation.

- [ ] Point `doc_url` in v2 error envelopes at the public docs: set `API_V2_DOCS_URL` to `https://developer.notify.lk/v2/` in the app's **staging** and **production** configuration. Skip this if the app release that makes it the default is deployed, or remove the variable after that release. The app reads the variable at start, so it takes effect with the next deploy.
- [ ] Archive the old 2024 PHP v2 client repository (an abandoned client for an earlier v2 design): its **Settings** > **Danger Zone** > **Archive this repository**.

**Verify**

- [ ] Both print `https://developer.notify.lk/v2/` (a request without a token gets the `401` envelope):
  ```sh
  curl -sS https://api.notify.lk/v2/contacts         | jq -r .error.doc_url
  curl -sS https://api-staging.notify.lk/v2/contacts | jq -r .error.doc_url
  ```
- [ ] `curl -sS -o /dev/null -w '%{http_code}\n' https://developer.notify.lk/v2/` prints `200`: the page opens without logging in.
- [ ] The old PHP v2 client repository shows the **archived** banner.

## Rollback

### A. Back to GitHub Pages (until step 7.3)

For when developer.notify.lk on Cloudflare is broken in a way a redeploy can't fix. Needs
GitHub Pages still on and the Jekyll site still on `master`.

- [ ] DNS > Records > `developer`: CNAME **`notifylk.github.io`**, proxy status **DNS only** (grey cloud), TTL 1 min. Proxied would break GitHub's certificate. While the record was proxied its TTL was Auto (300 s), so resolvers pick up the change within about five minutes.
- [ ] Pages project > **Custom domains**: the domain turns inactive. Remove it with **⋯** > **Remove domain**, so it doesn't sit there half-configured.
- [ ] Repository **Settings** > **Pages**: the custom domain is still `developer.notify.lk` and **Enforce HTTPS** is on. If GitHub dropped the domain, enter it again and wait for its DNS check.

**Verify**

- [ ] `dig +short developer.notify.lk` prints `notifylk.github.io.` and `185.199.108.153`–`185.199.111.153`.
- [ ] `curl -sSI https://developer.notify.lk/ | grep -i '^server:'` prints `server: GitHub.com`, and https://developer.notify.lk/api-endpoints/ opens.
- If HTTPS fails: GitHub's certificate for the domain (valid until 2027-01-23 when this was written) is renewed only while DNS points at GitHub, and a new one can take up to an hour after DNS points back.
- To switch back to Cloudflare later, repeat step 6. Don't flip DNS back and forth for short tests: a custom domain whose DNS points elsewhere turns inactive and needs activating again.

### B. Back to an earlier build (any time)

For a bad build, such as a broken v2 reference after a spec change.

- [ ] Pages project > **Deployments** > the last good **Production** deployment > **⋯** > **Rollback to this deployment**.
- [ ] Fix or revert the cause in git. The next hook or daily build deploys the production branch again, so a rollback in Cloudflare alone lasts at most a day.

**Verify**: the site serves the earlier content, and the [redirect check](#redirect-check) passes.

---

## Redirect check

The old Jekyll site had two pages, `/` and `/api-endpoints/`. `public/_redirects` sends the old
URLs to `/v1/` with `301`s. Set `HOST` (`"$PAGES_HOST"` in step 4, `developer.notify.lk` from
step 6 on) and paste:

```sh
check() {
  got="$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "https://$HOST$1")"
  if [ "$got" = "$2" ]; then echo "ok    $1"; else echo "FAIL  $1  got: $got  want: $2"; fi
}
check /api-endpoints              "301 https://$HOST/v1/api-endpoints/"
check /api-endpoints/             "301 https://$HOST/v1/api-endpoints/"
check /api-endpoints/README       "301 https://$HOST/v1/api-endpoints/"
check /api-endpoints/README.html  "301 https://$HOST/v1/api-endpoints/"
check /api-endpoints/README.md    "301 https://$HOST/v1/api-endpoints/"
check /api-endpoints/index.html   "301 https://$HOST/v1/api-endpoints/"
check /api-endpoints/anything     "301 https://$HOST/v1/api-endpoints/"
check /README                     "301 https://$HOST/v1/"
check /README.html                "301 https://$HOST/v1/"
check /README.md                  "301 https://$HOST/v1/"
check /                           "200 "
check /v1/                        "200 "
check /v1/api-endpoints/          "200 "
check /v2/                        "200 "
```

Every line must print `ok`. Fragments such as `/api-endpoints/#send-sms` are not sent to the
server; they keep working because `/v1/api-endpoints/` has the same headings. If you change
`public/_redirects`, change this list too.

## Daily rebuild operations

`.github/workflows/daily-rebuild.yml` POSTs to the `CF_PAGES_DEPLOY_HOOK` secret at 21:17 UTC
(02:47 in Sri Lanka), and can be started by hand (`workflow_dispatch`). It needs no checkout,
never prints the URL, and fails with a clear error if the secret is missing or isn't a deploy
hook URL.

- **Recent runs:** `gh run list -R notifylk/documentation --workflow daily-rebuild.yml --limit 7`. GitHub emails a failed scheduled run to whoever last changed the workflow's `cron` line.
- **The 60-day disable.** GitHub turns off scheduled workflows in a public repository after 60 days without activity. The workflow's `keepalive` job (`actions: write`, nothing else) re-enables it through the API on every run, which resets that clock. If it is ever off anyway (`gh workflow view daily-rebuild.yml -R notifylk/documentation`), turn it back on with `gh workflow enable daily-rebuild.yml -R notifylk/documentation`. The app's post-deploy hook (step 3) still rebuilds the site meanwhile.
- **Rotate or revoke a hook:** add a new hook (same branch, same name), store it where the old one was (`gh secret set`, or the app's secret store), check it as in step 2, then delete the old hook. If a URL leaked, delete that hook first: the worst anyone can do with it is start builds.
