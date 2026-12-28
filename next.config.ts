import { execFileSync } from 'node:child_process';
import type { NextConfig } from 'next';

const APP_MAJOR_VERSION = '1';

function runGit(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10000,
    }).trim();
  } catch {
    return null;
  }
}

async function resolveBuildMetadata(): Promise<{
  major: string;
  buildNumber: string;
  buildYear: string;
  commitSha: string;
  version: string;
}> {
  // Opsi A: Tahun build/rilis dalam zona waktu Indonesia (WIB / Asia/Jakarta)
  const buildYear = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
  }).format(new Date());

  const fullSha = process.env.VERCEL_GIT_COMMIT_SHA || runGit(['rev-parse', 'HEAD']) || '';
  const commitSha = fullSha ? fullSha.slice(0, 7) : 'local';

  let buildNumber: string | null = null;

  // Pastikan bukan shallow clone (Vercel default --depth=10) sebelum menghitung jumlah commit
  let isShallow = runGit(['rev-parse', '--is-shallow-repository']) === 'true';
  if (isShallow) {
    runGit(['fetch', '--unshallow', '--quiet']);
    isShallow = runGit(['rev-parse', '--is-shallow-repository']) === 'true';
  }

  if (!isShallow) {
    const count = runGit(['rev-list', '--count', 'HEAD']);
    if (count && /^\d+$/.test(count) && Number.parseInt(count, 10) > 0) {
      buildNumber = count;
    }
  }

  // Fallback andal bila Vercel build container tetap shallow: hitung total commit dari GitHub Link header
  if (!buildNumber) {
    const owner = process.env.VERCEL_GIT_REPO_OWNER;
    const slug = process.env.VERCEL_GIT_REPO_SLUG;
    if (owner && slug && fullSha) {
      try {
        const res = await fetch(
          `https://api.github.com/repos/${owner}/${slug}/commits?sha=${encodeURIComponent(fullSha)}&per_page=1`,
          {
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': 'arisan-paket-erp-next-build',
            },
            signal: AbortSignal.timeout(5000),
          }
        );
        const linkHeader = res.headers.get('link') ?? '';
        const lastMatch = linkHeader.match(/[?&]page=(\d+)>;\s*rel="last"/);
        if (lastMatch?.[1]) {
          buildNumber = lastMatch[1];
        } else if (res.ok) {
          const items = (await res.json()) as unknown[];
          if (Array.isArray(items) && items.length > 0) {
            buildNumber = String(items.length);
          }
        }
      } catch {
        // Abaikan bila offline; lanjut fallback lokal
      }
    }
  }

  if (!buildNumber) {
    const fallbackCount = runGit(['rev-list', '--count', 'HEAD']);
    buildNumber = fallbackCount && /^\d+$/.test(fallbackCount) ? fallbackCount : '1';
  }

  return {
    major: APP_MAJOR_VERSION,
    buildNumber,
    buildYear,
    commitSha,
    version: `v${APP_MAJOR_VERSION}.${buildNumber}.${buildYear}`,
  };
}

export default async function createNextConfig(): Promise<NextConfig> {
  const buildMeta = await resolveBuildMetadata();

  return {
    reactStrictMode: true,
    poweredByHeader: false,
    env: {
      NEXT_PUBLIC_APP_MAJOR: buildMeta.major,
      NEXT_PUBLIC_APP_BUILD_NUMBER: buildMeta.buildNumber,
      NEXT_PUBLIC_APP_BUILD_YEAR: buildMeta.buildYear,
      NEXT_PUBLIC_APP_COMMIT_SHA: buildMeta.commitSha,
      NEXT_PUBLIC_APP_VERSION: buildMeta.version,
    },
    images: {
      unoptimized: true,
    },
    async headers() {
      return [
        {
          source: '/sw.js',
          headers: [
            { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
            { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          ],
        },
        {
          source: '/manifest.webmanifest',
          headers: [
            { key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' },
          ],
        },
      ];
    },
  };
}
