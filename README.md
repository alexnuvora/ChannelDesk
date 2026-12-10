# ChannelDesk 

Next.js, Supabase and MCP social publishing app. YouTube and TikTok use a shared Planner queue. Media storage, optional draft review, YouTube comments and YouTube Analytics are implemented. Other social adapters and several platform screens remain foundations rather than complete integrations.

## Development

Use Node 22 or newer. Run `npm ci`, copy `.env.example` to `.env.local`, and configure the ChannelDesk Supabase project. Run `npm run dev`.

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Tests use isolated PostgreSQL databases and do not contact social accounts.

## ChatGPT

MCP endpoint: `https://channel-desk-61xl.vercel.app/mcp`. Sign in and approve scopes. Use `list_workspaces`, `list_social_accounts` and `list_media` to choose the destination and asset. Publishing needs an owner/admin/editor role and publishing scope. Dashboard and MCP schedules share the same queue.

## Deployment

Every branch push runs GitHub CI; pull requests from forks run the same checks in the destination repository. Same-repository PR events skip the duplicate build. CI rejects high and critical dependency vulnerabilities. The release workflow repeats all checks on the exact approved main commit. Automatic Vercel Git deployments are disabled by `vercel.json`; release only reviewed commits on main. Existing live deployment and OAuth URLs remain unchanged.

Before enabling the release workflow, verify the exact `channel-desk-61xl` project ID and ownership in Vercel, and configure the GitHub environment `channeldesk-production` with main-only deployment restrictions, required reviewers where available, `CHANNELDESK_VERCEL_PROJECT_ID` variable and `CHANNELDESK_VERCEL_TOKEN` secret. Set environment variable `CHANNELDESK_RELEASE_APPROVAL_ENABLED=true` only after verifying the environment has required reviewers, prevents self-review, restricts deployments to main, and the production project ID and credentials are correct. An unset flag blocks the optional manual Vercel release workflow. Supabase migrations use the existing repository secret and successful main-merge CI instead. The flag is an activation interlock, not a substitute for environment protection. Do not use another project's token or ID. Vercel runtime configuration remains on its existing project. No Vercel deployment runs on a push.

To release:
1. Confirm all CI checks on the reviewed main SHA. Manually dispatch **Stage approved ChannelDesk release** from main with the exact SHA. It repeats validation, builds on GitHub, and uploads a production build without assigning the live domain. Vercel's deployment quota still applies.
2. **Supabase Migrations** automatically runs after successful push CI for a merged ChannelDesk PR on current main. It checks the exact commit and merged PR, uses the existing `SUPABASE_ACCESS_TOKEN`, targets only `zmwfyrqbgtvtuajbjnzm`, previews pending migrations, then applies and verifies them. Review backward compatibility with the live version before merging; a merge can apply previously pending migrations as well as new ones. Direct pushes and failed/stale CI do not qualify. Manual dispatch is dry-run only. Edge Functions are not automatically deployed; review and deploy them separately when needed. Verify the staged Vercel build using authorized access and do not promote if migrations fail.
3. In Vercel, explicitly promote the verified staged production deployment to the existing canonical project. Verify login, MCP discovery and existing publishing functionality. Roll back the app deployment if needed; do not automatically reverse database migrations.
4. If CLI credentials are not configured, an authorized maintainer may stage the exact reviewed main commit from the Vercel dashboard instead. Do not run both routes for one release.

Do not remove the secondary Vercel project until its domains, OAuth callbacks, scheduler use, recent traffic, integrations and deployment history are checked. Disable its Git integration only after confirming that it is redundant; never delete a live project merely because names are similar. The repository configuration suppresses Git auto-deployments for both projects when they consume the updated configuration.

The GitHub `ChannelDesk Scheduler` workflow checks the queue every five minutes using a short-lived authentication ticket. Migration completion no longer triggers an extra scheduler invocation; the existing five-minute schedule and manual dry-run option remain. GitHub timing is approximate; stale or uncertain deliveries require review, with no blind re-uploads. No extra static scheduler secret is required. Enable main branch protection and require reviewed PRs in GitHub settings; workflow checks are not a substitute for repository write-access controls.

See [the current audit](docs/AUDIT-2026-10-06.md) for repaired defects, verification and remaining feature boundaries. Keep `TOKEN_ENCRYPTION_KEY` stable unless encrypted credentials are migrated deliberately.

## eBay feeds and social image posts

Open `/feeds` to create workspace-owned feeds from eBay seller/shop URLs or individual listing links. Each feed exposes RSS 2.0 with escaped descriptions, Media RSS images, stable item GUIDs and original listing links. Tokenized RSS URLs can be rotated or deleted. Public RSS reads refresh no more than hourly, while signed-in editors can refresh once a minute. A failed refresh returns 503 rather than presenting stale availability as current. Seller feeds contain the newest 25 matching listings; an explicit list accepts 25 URLs. Sold/ended or description/image-less items are omitted.

Configure **EBAY_CLIENT_ID** and **EBAY_CLIENT_SECRET** as server-only production environment variables for an eBay application with Browse API access. Customers supply their listing/seller details in the form; they do not enter developer credentials. Shop URLs resolve the seller from the public shop profile when possible; the form also accepts the exact seller username. Import uses the eBay Browse API, not generated descriptions.

**Create post** copies the listing image into private workspace media storage and prepares a reusable draft. Select Facebook, Instagram and/or Pinterest in the composer, choose a Pinterest board, edit the caption, then publish or schedule. Pinterest uses image Pins, a title, up to 800 description characters, and an optional destination link. Instagram uses the same durable Planner worker as the other networks; media URLs are signed at delivery time. The UI requires explicit publication confirmation; creating a feed does not authorize automatic posting.

Pinterest OAuth requires server-only **PINTEREST_APP_ID**, **PINTEREST_APP_SECRET**, and the registered callback `https://channel-desk-61xl.vercel.app/api/oauth/pinterest/callback` (or PINTEREST_REDIRECT_URI). Users connect their own account under Connected accounts. The existing five-minute GitHub scheduler processes due posts. Claims are exclusive, request IDs are stable, and interrupted/uncertain deliveries are marked needs_review instead of being re-uploaded automatically.

Validation: `npm run typecheck`, `npm test`, `npm run lint`, `npm run build`. Database tests exercise feed tenant boundaries, restricted writes, Instagram/Pinterest media validation and immediate-post idempotency. Provider credentials and a selected live destination are required for actual eBay/Pinterest end-to-end verification.


## Assisted Facebook group sharing

Open **Facebook groups** in the workspace navigation (`/groups`). The dashboard lists up to 200 recent published records and includes only Facebook targets with a confirmed provider post ID. Open your Facebook groups list and save the direct group URLs you are eligible to post in. Record each group's rules and explicitly approve relevant promotional sharing. Select an existing Page post and individual eligible groups to prepare a queue, with duplicate checks for the same canonical post and group URL.

For each queue item, review the group rules, open the original Page post, use Facebook's native Share → Share to a group control, and select the exact destination if available. Record whether you submitted for moderation, confirmed publication, or skipped. These are manual records, not provider-verified outcomes. If the native share option is unavailable or the group disallows promotion, skip it. The dashboard does not access Facebook sessions, scrape memberships, bypass restrictions, or publish to groups.

This first version is browser-local, keyed by signed-in user and workspace. Clearing browser storage removes saved groups and history. It is not synchronised across devices, and duplicate checks do not cover aliases for a group or sharing outside ChannelDesk. Existing automatic Page publishing remains unchanged; reload this page to see newly confirmed Page posts.
