---
id: S-114
title: "Deploy apps/web to Cloudflare Pages from GitHub Actions"
milestone: S2
type: infra
owner: agent
review: human
status: review
priority: high
depends_on: [S-110]
estimate: 1
outputs:
  - .github/workflows/deploy-web.yml
---

## Context

The owner chose (2026-12-12) to have the site deployed from this repository by a workflow instead of
Cloudflare's Git integration, so build and deploy settings live in code. Hosting moves from GitHub Pages
(S-009) to Cloudflare Pages. The owner creates the Cloudflare API token and stores it as a GitHub secret;
agents never see it.

## Tasks

1. `.github/workflows/deploy-web.yml`: on push to `main` or `t/**` (web, packages, contract or lockfile
   changes), `npm ci`, build `@sdsim/web`, create the Pages project `sdlab` once (production branch `main`),
   `wrangler pages deploy apps/web/dist` with the branch name, so `main` is production and other branches
   are previews.
2. Without the secrets the job builds and skips the deploy with a notice.
3. Owner: secrets `CLOUDFLARE_API_TOKEN` (Account > Cloudflare Pages > Edit) and `CLOUDFLARE_ACCOUNT_ID`.

## Done criteria

- [x] The owner has added both secrets
- [x] A run on the S-110 branch publishes a preview URL
- [ ] A push to `main` publishes the production site
- [ ] `python scripts/validate.py` passes

## Notes

- wrangler is pinned to 4.173.1 (latest on npm on 2026-12-12); flags checked against its `--help`.
- `review: human`: it deploys a public site, so the owner reviews and merges it.
- Committed on the S-110 branch so its preview can be built before the merge.
- 2026-12-12: first deploy by workflow_dispatch created the Pages project `sdlab`; Cloudflare gave it the
  subdomain `sdlab-esh.pages.dev` (`sdlab.pages.dev` was taken). Branch preview alias:
  `t-s-110-unit-0-web-app.sdlab-esh.pages.dev`. The agent's network cannot open pages.dev, so the page was
  not opened from here.
