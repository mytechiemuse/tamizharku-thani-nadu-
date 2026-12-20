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
3. It takes the newest **14 reels** and compares them with the videos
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

The token is generated for the Instagram account through a Meta
developer app (developers.facebook.com → an app with the
"Instagram API with Instagram Login" product → connect
@tamizharku_thani_naadu → generate a **long-lived token**), and the
result is pasted once into the `IG_TOKEN` secret. Lemuria does this
step himself, with Muse guiding — the token must never be sent in a
chat message or stored anywhere else.

### The token expires — about every 60 days

An Instagram long-lived token lasts about **60 days**. While it is
still valid it can be extended with one call:

```
https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=<current token>
```

A GitHub Action cannot save a refreshed token back into the
repository's Secrets by itself, so this workflow does **not** try to
refresh it automatically.

**So: if the website stops showing new posts, the token has most
likely expired.** The fix is simple — generate a fresh long-lived
token (same steps as the one-time setup) and replace the `IG_TOKEN`
secret value. Ask Muse and it will guide you step by step.

## If something looks wrong

| What you see | What it means | What to do |
| --- | --- | --- |
| Website unchanged for a day or more | Token probably expired, **or** simply no new posts | First check the page's Instagram — if new reels exist but are not on the site, replace `IG_TOKEN` (above) |
| Actions tab shows a red ✗ on "Update site from Instagram" | The update job failed safely — the website was **not** changed and keeps working with the older posts | Open the failed run to see the message; usually it is the expired token |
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
