# Runbook

What to do when osrs-tracker.net misbehaves in production. Deploying is described in the project skill
(`.claude/skills/osrs-tracker-web/SKILL.md`).

## Roll back

Flux runs whatever `osrs-tracker-web.yaml` on `main` says, and every deploy pins an image digest there in a commit named
`chore(deploy): deploy sha256:… and update sitemaps`. To roll back, revert the bad deploy commit on `main`:

```bash
git fetch origin
git switch --detach origin/main              # in a worktree, `main` is checked out elsewhere
git log --oneline -- osrs-tracker-web.yaml   # find the bad deploy commit
git revert <commit>                          # signed, like every commit; puts the previous digest (and sitemaps) back
git push origin HEAD:main                    # admins bypass the PR rule; or push a branch and open a PR
```

A plain `git push` from a worktree pushes its own branch and rolls nothing back. If the push is rejected because `main`
moved, `git pull --rebase origin main` and push again.

Flux applies it within a minute and reports the `Flux / sync` status on the revert commit
(`gh api repos/osrs-tracker/osrs-tracker-web/commits/<sha>/status`). The revert only changes the manifest and sitemaps,
so neither CI nor the `CD` workflow runs for it and the bad code isn't rebuilt (`CD` would skip a deploy revert anyway).
The bad code is still on `main`, though: the next change that touches the image deploys it again unless that change
fixes or reverts it. A `kubectl apply` or `kubectl set image` by hand is undone by Flux within 10 minutes.

## A `CD` run failed

A failed run alerts the Discord alerts channel. Find the failed step (`gh run view <id> --log-failed`), then:

| Failed step                                                     | What it means                                                                                                                           | Do                                                                                                                                                           |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Docker login, build or push                                     | Docker Hub or a build hiccup; nothing reached `main` or the cluster.                                                                    | Re-run the failed run. CI built the same code, so suspect Docker Hub or the network before the code.                                                         |
| Commit the digest and sitemaps: `Couldn't find the image: line` | The `image: freekmencke/osrs-tracker-web@sha256:…` line in `osrs-tracker-web.yaml` was edited into another shape. Nothing was deployed. | Restore that line's shape on `main`, then re-run.                                                                                                            |
| Commit the digest and sitemaps: rebase conflict                 | Someone changed the `image:` line or a sitemap on `main` meanwhile. Nothing was deployed.                                               | Find what changed the manifest, fix it on `main`, then re-run.                                                                                               |
| Commit the digest and sitemaps: push rejected again             | `main` moved again during the one retry; no conflict. Nothing was deployed.                                                             | Re-run the failed run.                                                                                                                                       |
| Wait for Flux: `failure` or `error`                             | Flux applied the commit, but the new pods weren't healthy within its 5-minute timeout. The old pods keep serving.                       | Read the Discord alert and `kubectl -n osrs-tracker describe deploy osrs-tracker-web`. Roll back (above) unless the fix is quick.                            |
| Wait for Flux: no status after 10 min                           | Flux didn't sync (it polls `main` every minute): the GitRepository can't fetch, or Flux isn't running.                                  | Check the `osrs-tracker-web` GitRepository and Kustomization with the flux MCP. Once it reports success the site is fine; re-run only to get the smoke test. |
| Smoke test the site                                             | The new pods serve, but `/`, its `main-*.js`, `/about/terms` or the 404 page answered wrong.                                            | Roll back first, then look: no `x-cache` means the auto-generator couldn't render `/`; a 404 on the bundle means the image's assets don't match.             |

If Flux says "forbidden", the manifest uses a kind Flux isn't allowed to manage yet: that's fixed in
FreekMencke/fremen-cluster's `cluster/osrs-tracker/flux.yaml`, not here.

## Site down or erroring

- **Every page 5xx, pods restarting:** `kubectl -n osrs-tracker get pods`; `describe pod` shows `OOMKilled` (the 512Mi
  limit) or a failing probe, and the logs show crashes. If it started with a deploy, roll back.
- **429 Too Many Requests:** Traefik's per-client limits in `osrs-tracker-web.yaml` (50 requests/s average, burst 250,
  200 in flight). Expected for an aggressive crawler; if real visitors hit it, raise them there and merge to `main`.
- **Player or item pages 503 while the pods are healthy:** an upstream is down, see "Known upstream failures" below.
- **Link preview images (`/og/…`) 503 with `Retry-After`:** 10 are already in progress on that pod (`MAX_IN_PROGRESS` in
  `routers/og-images.ts`). It passes by itself; the pages aren't affected.
- **A page shows stale data after an API change:** pre-rendered pages are served from the page cache until their next
  refresh (`/` every 5 min, the changelog hourly, How it works, privacy and terms daily). Wait, or have the user run
  `kubectl -n osrs-tracker rollout restart deploy/osrs-tracker-web`; see "Page cache" in the project skill.
- **Certificate errors:** cert-manager renews `osrs-tracker-web-tls` (osrs-tracker.freekmencke.com, from the Ingress)
  and `osrs-tracker-net-tls` (osrs-tracker.net and www, from `osrs-tracker-net-ingress`):
  `kubectl -n osrs-tracker describe certificate <name>`. A pending HTTP-01 challenge usually means the name's DNS no
  longer reaches the cluster. Issuer problems are fixed in FreekMencke/fremen-cluster.

## Look around

The `kubectl` commands are the user's, with the admin kubeconfig (`--kubeconfig ~/.kube/admin.yaml`); the default
`~/.kube/config` holds only the read-only `claude-agent` context. Claude Code sessions read the cluster through the
read-only `kubernetes` and `flux` MCP servers instead (the current pods and their logs; set up on the user's Desktop,
not on `local-server`, whose sessions have only the Grafana connector), and older logs and the metrics through the
claude.ai Grafana Cloud connector: its tools are named by an ID or by the connector
(`mcp__claude_ai_Grafana_Cloud__query_loki_logs`), so find them with a tool search for `loki`. Desktop WSL sessions
often don't get connector tools ([Desktop on WSL](https://code.claude.com/docs/en/desktop-wsl)), and the `claude-agent`
ServiceAccount can't reach Loki through the cluster's API proxy (checked 2026-10-15): when the search finds nothing,
read the pods' logs with the `kubernetes` or `flux` MCP server, which reach back only to each pod's start, and ask the
user for older lines. Use the connector to read only: it can also change dashboards and alert rules, which
FreekMencke/fremen-cluster keeps. Writes such as a rollout restart are for the user to run.

- Pods and events: `kubectl -n osrs-tracker get pods` and `kubectl -n osrs-tracker describe deploy osrs-tracker-web`.
- Logs: `kubectl -n osrs-tracker logs deploy/osrs-tracker-web --since=15m`, or Grafana Cloud (Explore, Loki) for older
  logs, from 2026-10-13 on (how to reach it: FreekMencke/fremen-cluster's README, "Usage"). The server's own lines are
  JSON with a `type`, written by `@osrs-tracker/logger` (`src/server/utils/log.ts` adds `prerender`, `sitemap` and
  `og-image`): `incoming` (requests it answered), `outgoing` (requests a render made), `lifecycle` (startup, shutdown),
  `prerender` (auto page generation), `sitemap` (the item and player sitemaps), `og-image` (the link preview images:
  item, player and players online) and `uncaught` (errors that reached Express' error handler, stack in `error`);
  Angular's own output is plain text. Pick one with `| json | type="…"`, e.g.
  `{namespace="osrs-tracker", app="osrs-tracker-web"} | json | type="uncaught"`.
- Requests: `incoming` lines have `status`, `route` and `cache`; a client that gave up before the response is a `warn`
  with `aborted: true` and no `status` (`… | json | type="incoming" | aborted="true"`). `responseTime` runs until the
  response finished, not until the headers were sent, and `contentLength` is always a string.
- Slow pages: `outgoing` lines have the `url`, `responseTime` and the `page` the render was for; a call cut short
  because the client closed the connection or an OSRS Wiki call cut off by `ssrRequestTimeout` (3 s) is `aborted: true`
  (`… | json | type="outgoing" |~ "\"responseTime\":\"[0-9]{4,}"` for calls of a second or more).
- Metrics: "NodeJS Dashboard" in Grafana Cloud (request rate and status codes, average response time per route label,
  and each pod's memory, event-loop lag, CPU and GC time), exported to FreekMencke/fremen-cluster's
  `cluster/monitoring/grafana-cloud/dashboards/nodejs-dashboard.json`. The series come from
  `@osrs-tracker/express-metrics` (osrs-tracker-packages, shared with the API) on the metrics port (9090, `/metrics`):
  `http_request_duration_seconds` and `up`, plus Node's `nodejs_*` and `process_*`; query them in Grafana Cloud. Alloy
  drops histogram buckets on the way, so there are averages (`_sum` / `_count`) but no percentiles.
- Resources: `kubectl -n osrs-tracker top pods`. The pods request 50m CPU and 128Mi memory, with a 512Mi memory limit
  (no CPU limit). A pod that hits the limit is `OOMKilled` (see `describe pod`).

## Health checks

- Readiness and startup: `GET /healthy` on the app port (8080). A pod failing it is taken out of the service. It answers
  503 until the auto-generated pages are pre-rendered (at most 20 s, `readyTimeout`), so a new pod serves them from the
  page cache from its first request.
- Liveness: `GET /healthy` on the metrics port (9090). Failing it restarts the pod.
- On shutdown, a 5 s `preStop` delay keeps the pod serving until Traefik has dropped it, then the server closes its
  connections (forced after 10 s) and the metrics server closes last. A PodDisruptionBudget keeps at least one of the
  two pods up during node maintenance.

## Recheck the GE tax rules

"Margin after tax" and the profit calculator use the Grand Exchange tax from
`src/app/features/trackers/price-tracker/item-detail/ge-tax.ts`: the rate, the per-item cap and the exempt item ids,
copied by hand from the [Wiki section](https://oldschool.runescape.wiki/w/Grand_Exchange#Convenience_fee_and_item_sink)
(why: "GE tax rules are hard-coded" in `docs/decisions.md`). Nothing else notices when Jagex changes them, so recheck
when a GE or game-integrity update ships, or when the monthly `GE tax check` workflow fails:

```bash
npm run check:ge-tax
```

It compares the rate, the cap and the exempt items (by name, through the Wiki's item mapping) with the Wiki and lists
every difference. Then:

1. Fix `ge-tax.ts`: the constants, and the exempt ids with the item name as a comment. A Wiki name the script can't map
   to an item is usually a page title that differs from the item name; look the id up on the item's Wiki page.
2. Read the Wiki section for changes the script can't see, such as the rounding, and update `geTax` and
   `breakEvenSellPrice` (and `ge-tax.spec.ts`) if they changed.
3. Update the "last checked" date in `ge-tax.ts`, add a `CHANGELOG.md` entry (which changes need one: `CLAUDE.md`), and
   deploy.

If the script itself fails (the Wiki renamed a section or reworded the rate), fix its patterns in
`scripts/ge-tax/check-ge-tax.mjs`.

## Renew security.txt

`public/.well-known/security.txt` (RFC 9116) carries an `Expires` date, and finders may ignore an expired file. The
monthly `security.txt check` workflow fails once it's under 45 days away. Move it about 11 months on (the RFC wants it
under a year ahead), check the contact address still works, add a `CHANGELOG.md` entry and deploy.

## Known upstream failures

The site keeps working when a data source is down. The affected parts show "Couldn't load…" with a Retry button, and
opening a player or item page shows an error page (503).

| Source                                                | What breaks                                                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| osrs-tracker-api (osrs-tracker-api.freekmencke.com)   | Player and item pages (error page), recent lookups, the news, players online (the page and the nav card) |
| Hiscores proxy (runescape-api.freekmencke.com, AWS)   | Current hiscores on player pages, the player cards                                                       |
| OSRS Wiki prices (prices.runescape.wiki, third party) | Item price trends and charts                                                                             |

The API and the hiscores proxy are maintained in osrs-tracker-api and osrs-tracker-aws. Check them there before changing
anything here.

Server-side rendering reaches the API inside the cluster (`API_INTERNAL_URL` in `osrs-tracker-web.yaml`, the API's
Service on port 3000), not through its public URL. If pages fail to render while the public API answers, check that
Service and the variable: `kubectl -n osrs-tracker get svc osrs-tracker-api-service`.
