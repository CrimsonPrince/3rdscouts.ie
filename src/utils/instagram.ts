import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import siteData from '../data/siteData.json';

export interface NewsItem {
  id?: string;
  title: string;
  tag?: string;
  summary: string;
  link: string;
  image: string;
  width?: number;
  height?: number;
  timestamp?: string;
  mediaType?: string;
}

function isValidNewsItem(value: unknown): value is NewsItem {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.title !== 'string' ||
    !candidate.title.trim() ||
    typeof candidate.link !== 'string' ||
    !candidate.link.trim() ||
    typeof candidate.image !== 'string' ||
    !candidate.image.trim()
  ) {
    return false;
  }

  if (candidate.image.startsWith('/images/instagram/')) {
    const diskPath = path.resolve(
      process.cwd(),
      'public',
      candidate.image.replace(/^\/+/, '')
    );
    if (!existsSync(diskPath)) {
      return false;
    }
  }

  return true;
}

/**
 * Return build-time synced Instagram posts when available, falling back to siteData.news.
 */
export function getNewsItems(): NewsItem[] {
  const feedPath = path.resolve(process.cwd(), 'src/data/instagram-feed.json');

  if (existsSync(feedPath)) {
    try {
      const raw = readFileSync(feedPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);

      if (Array.isArray(parsed)) {
        const validItems = parsed.filter(isValidNewsItem).map((item) => ({
          ...item,
          tag: typeof item.tag === 'string' && item.tag.trim() ? item.tag : '',
          summary: typeof item.summary === 'string' ? item.summary : '',
        }));

        if (validItems.length > 0) {
          return validItems;
        }
      }
    } catch {
      // Fall back to static news entries if the generated feed file cannot be parsed.
    }
  }

  return siteData.news as NewsItem[];
}
