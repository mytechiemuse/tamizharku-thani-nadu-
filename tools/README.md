# How this website updates itself

This repository contains the **Tamizharku Thani Naadu** website
(`index.html`, published with GitHub Pages) plus a small robot that keeps
the video list fresh **automatically** — no person and no Muse session
needs to be online for it to work.

## In simple words

1. Every **3 hours**, GitHub itself starts a small job
   (`.github/workflows/update-site.yml`).
2. The job runs `tools/update-site.mjs`, which asks **Instagram**:
   "What are the newest posts of @tamizharku_thani_naadu?"
3. It takes the newest **18 reels** and compares them with the videos
   already on the website.
4. **If nothing changed**, the job ends quietly.
5. **If there are new posts**, it rebuilds only the video list inside
   `index.html` (newest post first, with its picture, title and date),
   saves the file, and commits it back to this repository.
6. GitHub Pages sees the new commit and **republishes the website
   automatically**. The whole thing takes a few minutes.

Everything else on the page — the design, the Tamil text, the profile
picture, the leaders banner, the Facebook link and the Privacy Policy —
is never touched by the robot.

Posts that are already on the page keep the view/like numbers the page
already shows. A brand-new post gets its title (first line of the
Instagram caption), its date, and its real like count from Instagram.
(Instagram's basic API does not give reel *view* counts, so a brand-new
post's view count stays blank until the page data is next refreshed by
Muse.)

## The one secret: IG_TOKEN

Instagram will only answer the robot's question if it shows a key,
called an **access token**. That key:

- lives **only** in this repository's **Secrets**
  (Settings → Secrets and variables → Actions → `IG_TOKEN`),
- is **never** written in any file, never printed in logs, and is not
  visible to visitors of the website or the repository,
- belongs to the Instagram account @tamizharku_thani_naadu itself.

### How the token is created (one-time setup, guided by Muse)

The token is a **system-user access token** generated through a Meta
developer app: developers.facebook.com → the "Tamizharku Thani Naadu"
app → Instagram product → **"API setup with Unified login"** page →
connect @tamizharku_thani_naadu → **Generate token**. The result is
pasted once into the `IG_TOKEN` secret. Lemuria does this step
himself, with Muse guiding — the token must never be sent in a chat
message or stored anywhere else.

Because it is a system-user token, the robot talks to Instagram
through the **Facebook Graph API host**
(`graph.facebook.com/v21.0/<instagram-user-id>/media`), not
`graph.instagram.com` — that host only accepts Instagram-login
tokens and rejects this token with "Cannot parse access token".

### The token never expires

A system-user token is created with **"Token will never expire"**,
so there is no 60-day refresh cycle and nothing to renew.

**If the update runs ever start failing with OAuth errors** (for
example because the token was revoked, or the app/account setup
changed), the fix is simple — generate a fresh token on the same
"API setup with Unified login" page (same steps as the one-time
setup) and replace the `IG_TOKEN` secret value. Ask Muse and it
will guide you step by step.

## If something looks wrong

| What you see | What it means | What to do |
| --- | --- | --- |
| Website unchanged for a day or more | Most likely simply no new posts — the token does not expire | First check the page's Instagram — if new reels exist but are not on the site, open the latest failed run (next row) |
| Actions tab shows a red ✗ on "Update site from Instagram" | The update job failed safely — the website was **not** changed and keeps working with the older posts | Open the failed run to see the message; if it is an OAuth error, generate a fresh token and replace `IG_TOKEN` (above) |
| A new post has no view count | Normal — Instagram's basic API does not provide reel view counts | Nothing; the like count and everything else is correct |
| A new post's picture is missing | The thumbnail download failed that one time | Nothing urgent; the next new post rebuild usually fixes the layout, and the card still links to Instagram |

You can also run the job by hand at any time: **Actions tab →
"Update site from Instagram" → Run workflow.**

## For maintainers (offline dry test)

The script can be tested without a token by feeding it a saved Graph
API response:

```bash
IG_API_RESPONSE_FILE=sample-response.json node tools/update-site.mjs
```

With `INDEX_HTML_PATH=/path/to/copy-of-index.html` it can be pointed
at a scratch copy so the real page is never touched during tests.
On any error the script exits non-zero and leaves `index.html`
exactly as it was.
