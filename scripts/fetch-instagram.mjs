import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TITLE_MAX_LENGTH = 72;
const SUMMARY_MAX_LENGTH = 165;
const REQUEST_TIMEOUT_MS = 15000;
const IMAGE_TIMEOUT_MS = 20000;

function truncateAtWord(text, maxLength) {
  const clean = text.trim();
  if (clean.length <= maxLength) {
    return clean;
  }

  const slice = clean.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff = lastSpace > Math.floor(maxLength * 0.4) ? slice.slice(0, lastSpace) : slice;
  return `${cutoff.replace(/[\s,;:-]+$/, '')}…`;
}

function cleanCaptionLines(caption) {
  if (!caption || typeof caption !== 'string') {
    return [];
  }

  const rawLines = caption
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim());

  // Strip trailing lines made exclusively of hashtags or standalone '#' symbols.
  while (rawLines.length > 0) {
    const last = rawLines[rawLines.length - 1];
    if (last === '' || /^(?:#[^\s#]+|#|\s)+$/.test(last)) {
      rawLines.pop();
    } else {
      break;
    }
  }

  if (rawLines.length === 0) {
    return [];
  }

  // Remove trailing hashtag clusters at the end of the final remaining line.
  const lastIndex = rawLines.length - 1;
  rawLines[lastIndex] = rawLines[lastIndex]
    .replace(/(?:\s+(?:#[^\s#]+|#))+$/g, '')
    .trim();

  return rawLines.filter((line) => line.length > 0);
}

function formatFallbackTitle(timestamp) {
  if (timestamp) {
    const parsed = new Date(timestamp);
    if (!Number.isNaN(parsed.getTime())) {
      const formatted = new Intl.DateTimeFormat('en-IE', {
        month: 'long',
        year: 'numeric',
      }).format(parsed);
      return `Update — ${formatted}`;
    }
  }
  return 'Donnybrook Scouts Update';
}

/**
 * Derive a card title and summary from a raw Instagram caption.
 */
export function parseInstagramCaption(caption = '', timestamp) {
  const lines = cleanCaptionLines(caption);

  if (lines.length === 0) {
    return {
      title: formatFallbackTitle(timestamp),
      summary: '',
    };
  }

  if (lines.length === 1) {
    const single = lines[0];
    if (single.length <= TITLE_MAX_LENGTH) {
      return {
        title: single,
        summary: '',
      };
    }

    const sentenceMatch = single.match(/^(.{12,72}?[.!?])\s+(.+)$/);
    if (sentenceMatch) {
      return {
        title: sentenceMatch[1].trim(),
        summary: truncateAtWord(sentenceMatch[2], SUMMARY_MAX_LENGTH),
      };
    }

    return {
      title: truncateAtWord(single, TITLE_MAX_LENGTH),
      summary: truncateAtWord(single, SUMMARY_MAX_LENGTH),
    };
  }

  const firstLine = lines[0];
  const rest = lines.slice(1).join(' ');

  return {
    title: truncateAtWord(firstLine, TITLE_MAX_LENGTH),
    summary: truncateAtWord(rest, SUMMARY_MAX_LENGTH),
  };
}

function redactSecret(message, secret) {
  if (!secret || typeof message !== 'string') {
    return message;
  }
  return message.split(secret).join('[REDACTED]');
}

async function fetchJson(url, token, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`.trim();
    try {
      const body = await response.json();
      if (body?.error?.message) {
        detail = `${response.status}: ${body.error.message}`;
      }
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(redactSecret(`Meta Graph API request failed (${detail})`, token));
  }

  return response.json();
}

function clampLimit(rawLimit) {
  const parsed = Number.parseInt(String(rawLimit ?? '8'), 10);
  if (Number.isNaN(parsed)) {
    return 8;
  }
  return Math.max(1, Math.min(25, parsed));
}

function inferImageExtension(contentType = '') {
  const normalized = contentType.toLowerCase();
  if (normalized.includes('image/png')) return '.png';
  if (normalized.includes('image/webp')) return '.webp';
  return '.jpg';
}

async function processAndPrepareImage(buffer, contentType, safeId, sharpFn) {
  if (sharpFn) {
    try {
      const { data, info } = await sharpFn(buffer)
        .rotate()
        .resize({
          width: 800,
          height: 800,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });

      return {
        filename: `${safeId}.webp`,
        buffer: data,
        width: info.width || 800,
        height: info.height || 600,
      };
    } catch {
      // Fall back to writing original bytes if sharp cannot decode the input.
    }
  }

  const ext = inferImageExtension(contentType);
  return {
    filename: `${safeId}${ext}`,
    buffer,
    width: 800,
    height: 600,
  };
}

/**
 * Determine whether strict sync failure mode is enabled via CLI flag or env var.
 */
export function isStrictModeEnabled(argv = process.argv.slice(2), env = process.env) {
  if (argv.includes('--strict')) {
    return true;
  }
  return ['1', 'true', 'yes'].includes(String(env.INSTAGRAM_STRICT ?? '').trim().toLowerCase());
}

/**
 * Fetch latest Instagram posts via Meta Graph API, optimize images locally, and write feed JSON.
 */
export async function syncInstagramFeed(options = {}) {
  const token = (options.token ?? process.env.INSTAGRAM_ACCESS_TOKEN ?? '').trim();
  const accountId = (options.accountId ?? process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ?? '').trim();
  const limit = clampLimit(options.limit ?? process.env.INSTAGRAM_POST_LIMIT);
  const apiVersion = (options.apiVersion ?? process.env.INSTAGRAM_GRAPH_VERSION ?? 'v26.0').trim() || 'v26.0';
  const outputJsonPath =
    options.outputJsonPath ?? path.resolve(process.cwd(), 'src/data/instagram-feed.json');
  const imagesDir =
    options.imagesDir ?? path.resolve(process.cwd(), 'public/images/instagram');
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const throwOnError = options.throwOnError ?? false;

  if (!token || !accountId) {
    const missing = [!token && 'INSTAGRAM_ACCESS_TOKEN', !accountId && 'INSTAGRAM_BUSINESS_ACCOUNT_ID']
      .filter(Boolean)
      .join(' and ');
    if (throwOnError) {
      throw new Error(`[instagram] ${missing} not set; aborting strict Instagram sync.`);
    }
    console.log(
      `[instagram] ${missing} not set; skipping fetch (build will use src/data/siteData.json fallback).`
    );
    return { synced: false, reason: 'missing_credentials', count: 0 };
  }

  try {
    const fetchCount = Math.min(25, limit + 4);
    const mediaUrl =
      `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(accountId)}/media` +
      `?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=${fetchCount}`;

    const mediaPayload = await fetchJson(mediaUrl, token, fetchImpl);
    const rawPosts = Array.isArray(mediaPayload?.data) ? mediaPayload.data : [];

    let sharpFn = null;
    try {
      const sharpMod = await import('sharp');
      sharpFn = sharpMod.default;
    } catch {
      sharpFn = null;
    }

    const prepared = [];

    for (const post of rawPosts) {
      if (prepared.length >= limit) {
        break;
      }

      if (!post?.id || !post?.permalink) {
        continue;
      }

      const safeId = String(post.id).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) {
        continue;
      }

      const sourceImageUrl =
        post.media_type === 'VIDEO' ? post.thumbnail_url : post.media_url || post.thumbnail_url;

      if (!sourceImageUrl) {
        continue;
      }

      try {
        const imgResponse = await fetchImpl(sourceImageUrl, {
          signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
        });

        if (!imgResponse.ok) {
          console.warn(
            `[instagram] Skipping post ${safeId}: image download returned HTTP ${imgResponse.status}.`
          );
          continue;
        }

        const arrayBuffer = await imgResponse.arrayBuffer();
        const rawBuffer = Buffer.from(arrayBuffer);
        const contentType = imgResponse.headers.get('content-type') || '';
        const processed = await processAndPrepareImage(rawBuffer, contentType, safeId, sharpFn);
        const { title, summary } = parseInstagramCaption(post.caption || '', post.timestamp);

        prepared.push({
          fileBuffer: processed.buffer,
          filename: processed.filename,
          item: {
            id: safeId,
            title,
            summary,
            link: String(post.permalink),
            image: `/images/instagram/${processed.filename}`,
            width: processed.width,
            height: processed.height,
            timestamp: post.timestamp || undefined,
            mediaType: post.media_type || undefined,
          },
        });
      } catch (imgErr) {
        const message = redactSecret(
          imgErr instanceof Error ? imgErr.message : String(imgErr),
          token
        );
        console.warn(`[instagram] Skipping post ${safeId}: ${message}`);
      }
    }

    if (prepared.length === 0) {
      if (throwOnError) {
        throw new Error('[instagram] No valid Instagram posts returned; aborting strict Instagram sync.');
      }
      console.warn(
        '[instagram] No valid Instagram posts returned; keeping existing/fallback data.'
      );
      return { synced: false, reason: 'no_posts', count: 0 };
    }

    await mkdir(imagesDir, { recursive: true });
    await mkdir(path.dirname(outputJsonPath), { recursive: true });

    const activeFilenames = new Set();
    const items = [];

    for (const entry of prepared) {
      activeFilenames.add(entry.filename);
      await writeFile(path.join(imagesDir, entry.filename), entry.fileBuffer);
      items.push(entry.item);
    }

    // Prune orphaned image files from deleted, archived, or aged-out posts.
    const existingEntries = await readdir(imagesDir, { withFileTypes: true });
    for (const existing of existingEntries) {
      if (existing.isFile() && !activeFilenames.has(existing.name)) {
        await unlink(path.join(imagesDir, existing.name));
      }
    }

    await writeFile(outputJsonPath, `${JSON.stringify(items, null, 2)}\n`, 'utf8');
    console.log(`[instagram] Synced ${items.length} posts to ${outputJsonPath}`);

    return { synced: true, count: items.length, items };
  } catch (err) {
    const safeMessage = redactSecret(err instanceof Error ? err.message : String(err), token);
    if (throwOnError) {
      throw new Error(safeMessage);
    }
    console.warn(`[instagram] Sync failed, keeping fallback data: ${safeMessage}`);
    return { synced: false, reason: 'error', count: 0, error: safeMessage };
  }
}

const isMainModule =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  try {
    await syncInstagramFeed({ throwOnError: isStrictModeEnabled() });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
