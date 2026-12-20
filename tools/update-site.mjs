#!/usr/bin/env node
/**
 * update-site.mjs — Tamizharku Thani Naadu website auto-updater.
 *
 * What it does:
 *   1. Asks the Instagram Graph API for the latest posts of @tamizharku_thani_naadu.
 *   2. Keeps the latest 14 reels.
 *   3. If (and only if) that set of posts has changed compared with what
 *      index.html already shows, it rebuilds the two data blocks inside
 *      index.html — `var THUMBS={...}` (thumbnail pictures) and
 *      `var VIDEOS = [...]` (titles, dates, views, likes) — in exactly the
 *      same format the page uses today, and writes the file.
 *   4. Everything else in index.html (design, Tamil UI, profile picture,
 *      leaders banner, Facebook link, Privacy Policy) is left byte-for-byte
 *      untouched.
 *
 * Safety:
 *   - On ANY error (no token, API failure, unparsable page, zero reels
 *     returned) it prints a clear message and exits non-zero WITHOUT
 *     modifying index.html.
 *   - Posts that are already on the page keep their existing title, date,
 *     view count and like count (those numbers were curated onto the page;
 *     Instagram's basic media API does not provide reel view counts).
 *   - Brand-new posts get: title = first line of the Instagram caption,
 *     date = post date (Asia/Dubai) written in Tamil, likes = the real
 *     like_count from the API when available, views = blank.
 *   - Thumbnails of posts already on the page are reused as-is (no
 *     re-download). A new post's thumbnail is downloaded and inlined as a
 *     base64 data URI, exactly like the current page; if the download
 *     fails, the remote thumbnail URL is stored instead (the page's <img>
 *     hides itself if that link ever dies).
 *
 * Environment:
 *   IG_TOKEN               Never-expiring system-user access token for the
 *                          Instagram account (required in GitHub Actions,
 *                          passed from the repo secret). See tools/README.md.
 *   IG_API_RESPONSE_FILE   Offline test mode: read a saved Graph API JSON
 *                          response from this file instead of calling the
 *                          API (no token needed). Used for dry tests.
 *   INDEX_HTML_PATH        Override the index.html location (tests only).
 *                          Default: ../index.html relative to this script.
 *
 * No external dependencies — Node 18+ built-in fetch only.
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_PATH = process.env.INDEX_HTML_PATH || path.join(REPO_ROOT, 'index.html');
const MAX_POSTS = 14;
// @tamizharku_thani_naadu's Instagram user id. The IG_TOKEN is a
// never-expiring system-user token (Meta app → "API setup with Unified
// login"), and system-user tokens only work on the Facebook Graph API
// host — graph.instagram.com cannot parse them.
const IG_USER_ID = '17841463586550831';
const API_BASE = 'https://graph.facebook.com/v21.0/' + IG_USER_ID + '/media';
const API_FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
const TAMIL_MONTHS = [
  'ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்',
  'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்',
];

function fail(message) {
  console.error('ERROR: ' + message);
  console.error('index.html was NOT modified.');
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function shortcodeFromPermalink(permalink) {
  try {
    const parts = new URL(permalink).pathname.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : null;
  } catch {
    return null;
  }
}

function formatTamilDate(isoTimestamp) {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai', day: 'numeric', month: 'numeric', year: 'numeric',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  const day = parseInt(get('day'), 10);
  const month = TAMIL_MONTHS[parseInt(get('month'), 10) - 1];
  return day + ' ' + month + ' ' + get('year');
}

function formatCount(n) {
  return Number(n).toLocaleString('en-US');
}

function titleFromCaption(caption) {
  if (!caption) return 'புதிய காணொளி';
  const firstLine = caption.split('\n').map((s) => s.trim()).find((s) => s.length > 0) || '';
  const cleaned = firstLine.replace(/#\S+/g, '').replace(/\s+/g, ' ').trim();
  const title = cleaned || 'புதிய காணொளி';
  return title.length > 90 ? title.slice(0, 90).trim() + '…' : title;
}

async function downloadAsDataUri(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const type = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('empty response');
  return 'data:' + type + ';base64,' + buf.toString('base64');
}

/* ------------------------------------------------------------------ */
/* Instagram API                                                       */
/* ------------------------------------------------------------------ */

async function fetchMediaFromApi(token) {
  let lastError = 'unknown error';
  // Try with like_count first (gives real ♥ counts); if the token/app does
  // not allow that field, retry with the basic field set.
  for (const fields of [API_FIELDS + ',like_count', API_FIELDS]) {
    const url = API_BASE + '?fields=' + fields + '&limit=25&access_token=' + encodeURIComponent(token);
    try {
      const res = await fetch(url);
      const json = await res.json().catch(() => null);
      if (res.ok && json && Array.isArray(json.data)) return json.data;
      lastError = json && json.error && json.error.message ? json.error.message : 'HTTP ' + res.status;
    } catch (e) {
      lastError = e.message;
    }
  }
  fail('Instagram API call failed (' + lastError + '). The access token may have expired — see tools/README.md.');
}

async function loadMedia() {
  if (process.env.IG_API_RESPONSE_FILE) {
    let parsed;
    try {
      parsed = JSON.parse(await readFile(process.env.IG_API_RESPONSE_FILE, 'utf8'));
    } catch (e) {
      fail('Could not read IG_API_RESPONSE_FILE: ' + e.message);
    }
    const data = Array.isArray(parsed) ? parsed : parsed.data;
    if (!Array.isArray(data)) fail('The saved API response has no "data" array.');
    return data;
  }
  const token = process.env.IG_TOKEN;
  if (!token) {
    fail('IG_TOKEN is not set. Add the Instagram access token as a repository secret named IG_TOKEN (Settings → Secrets and variables → Actions). See tools/README.md.');
  }
  return fetchMediaFromApi(token);
}

/* ------------------------------------------------------------------ */
/* Reading / writing the two data blocks inside index.html             */
/* ------------------------------------------------------------------ */

function extractThumbs(html) {
  const marker = 'var THUMBS=';
  const start = html.indexOf(marker);
  if (start < 0) fail('Could not find "var THUMBS=" in index.html — the page structure has changed.');
  const jsonStart = start + marker.length;
  const end = html.indexOf('};', jsonStart); // base64 data URIs never contain '}'
  if (end < 0) fail('Could not find the end of the THUMBS block in index.html.');
  let thumbs;
  try {
    thumbs = JSON.parse(html.slice(jsonStart, end + 1));
  } catch (e) {
    fail('Could not parse the THUMBS block in index.html: ' + e.message);
  }
  return { thumbs, start, end: end + 2 }; // end index just past the ';'
}

function extractVideos(html) {
  const marker = 'var VIDEOS = [';
  const start = html.indexOf(marker);
  if (start < 0) fail('Could not find "var VIDEOS = [" in index.html — the page structure has changed.');
  const endMarker = '\n  ];';
  const end = html.indexOf(endMarker, start);
  if (end < 0) fail('Could not find the end of the VIDEOS block in index.html.');
  const blockText = html.slice(start, end + endMarker.length);
  let videos;
  try {
    // The block is a plain data literal written by this project; evaluate it
    // as data only (it contains no expressions, only strings/numbers).
    videos = new Function(blockText.replace(/^var VIDEOS =/, 'return'))();
  } catch (e) {
    fail('Could not parse the current VIDEOS list in index.html: ' + e.message);
  }
  if (!Array.isArray(videos)) fail('The current VIDEOS block is not a list.');
  return { videos, start, end: end + endMarker.length };
}

function serializeThumbs(thumbs) {
  // Matches the page's current format exactly: var THUMBS={"id": "data:...", ...};
  return 'var THUMBS=' + JSON.stringify(thumbs) + ';';
}

function serializeVideos(videos) {
  // Matches the page's current format exactly:
  //   var VIDEOS = [
  //       { id:"...", title:"...", date:"...", views:"...", likes:"...", latest:true },
  //       ...
  //     ];
  const lines = videos.map((v, i) => {
    let s = '    { id:' + JSON.stringify(v.id)
      + ', title:' + JSON.stringify(v.title)
      + ', date:' + JSON.stringify(v.date)
      + ', views:' + JSON.stringify(v.views)
      + ', likes:' + JSON.stringify(v.likes)
      + (i === 0 ? ', latest:true' : '')
      + ' }';
    return s + (i < videos.length - 1 ? ',' : '');
  });
  return 'var VIDEOS = [\n' + lines.join('\n') + '\n  ];';
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  const media = await loadMedia();

  // Keep reels only (the page links every card to instagram.com/reel/<id>/),
  // newest first, up to MAX_POSTS.
  const posts = [];
  for (const item of media) {
    if (!item || !item.permalink) continue;
    const code = shortcodeFromPermalink(item.permalink);
    if (!code) continue;
    const isReel = item.permalink.includes('/reel/') || item.media_type === 'VIDEO';
    if (!isReel) continue;
    posts.push({
      code,
      caption: item.caption || '',
      timestamp: item.timestamp || '',
      thumbnailUrl: item.thumbnail_url || item.media_url || '',
      likeCount: typeof item.like_count === 'number' ? item.like_count : null,
    });
    if (posts.length >= MAX_POSTS) break;
  }
  if (posts.length === 0) {
    fail('Instagram returned no reels. Refusing to empty the website — page left untouched.');
  }

  let html;
  try {
    html = await readFile(INDEX_PATH, 'utf8');
  } catch (e) {
    fail('Could not read ' + INDEX_PATH + ': ' + e.message);
  }

  const thumbsInfo = extractThumbs(html);
  const videosInfo = extractVideos(html);
  const currentById = new Map(videosInfo.videos.map((v) => [v.id, v]));

  const newIds = posts.map((p) => p.code);
  const currentIds = videosInfo.videos.map((v) => v.id);
  if (JSON.stringify(newIds) === JSON.stringify(currentIds)) {
    console.log('No change: the website already shows the latest ' + currentIds.length + ' posts.');
    return;
  }

  // Build the new video list + thumbnail map.
  const videos = [];
  const thumbs = {};
  for (const p of posts) {
    const existing = currentById.get(p.code);
    if (existing) {
      videos.push({
        id: p.code,
        title: existing.title,
        date: existing.date,
        views: existing.views,
        likes: existing.likes,
      });
    } else {
      videos.push({
        id: p.code,
        title: titleFromCaption(p.caption),
        date: p.timestamp ? formatTamilDate(p.timestamp) : '',
        views: '', // Instagram's basic media API does not provide reel view counts.
        likes: p.likeCount !== null ? formatCount(p.likeCount) : '',
      });
    }

    if (thumbsInfo.thumbs[p.code]) {
      thumbs[p.code] = thumbsInfo.thumbs[p.code]; // reuse the inlined picture
    } else if (p.thumbnailUrl) {
      try {
        thumbs[p.code] = await downloadAsDataUri(p.thumbnailUrl);
      } catch (e) {
        console.warn('Warning: thumbnail download failed for ' + p.code + ' (' + e.message + '). Linking the remote thumbnail instead.');
        thumbs[p.code] = p.thumbnailUrl;
      }
    } else {
      thumbs[p.code] = '';
    }
  }

  // Splice the new blocks in. VIDEOS sits after THUMBS in the file, so
  // replace VIDEOS first — the THUMBS span stays valid.
  let out = html.slice(0, videosInfo.start) + serializeVideos(videos) + html.slice(videosInfo.end);
  out = out.slice(0, thumbsInfo.start) + serializeThumbs(thumbs) + out.slice(thumbsInfo.end);

  await writeFile(INDEX_PATH, out, 'utf8');

  const added = newIds.filter((id) => !currentIds.includes(id));
  const removed = currentIds.filter((id) => !newIds.includes(id));
  console.log('index.html updated: ' + videos.length + ' posts now shown.');
  if (added.length) console.log('  New posts added: ' + added.join(', '));
  if (removed.length) console.log('  Old posts rotated out: ' + removed.join(', '));
}

main().catch((e) => fail('Unexpected error: ' + (e && e.message ? e.message : e)));
