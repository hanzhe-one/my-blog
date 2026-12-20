/**
 * Generate Open Graph images at build time.
 *
 * The OG routes used to be prerendered API routes (`src/pages/og/*.png.ts`),
 * but they depend on `@resvg/resvg-js`, a native binary that cannot be
 * bundled into a Cloudflare Worker. Cloudflare's adapter forces every
 * server module into a single bundle, so those routes broke the build.
 *
 * This script does the same work the routes did — same images, same URLs —
 * but runs in plain Node/Bun before `astro build`, writing static PNGs into
 * `public/og/`, which Astro then copies into `dist/`. Runs automatically via
 * the `prebuild` script in package.json.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname, relative, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(repoRoot)

// Imported after chdir: src/lib/og.ts reads ./src/assets/avatar.jpg at import time.
const { postOgPng, defaultOgPng } = (await import('../src/lib/og.ts')) as typeof import('../src/lib/og.ts')

const CONTENT_DIR = join(repoRoot, 'src/content/blog')
const OUT_DIR = join(repoRoot, 'public/og')

type PostMeta = {
  id: string
  title: string
  description?: string
  publishDate: string
  tags?: string[]
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (/\.(md|mdx)$/.test(entry.name)) out.push(full)
  }
  return out
}

function readFrontmatter(file: string): Record<string, unknown> {
  const text = readFileSync(file, 'utf-8')
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) return {}
  return (parseYaml(match[1]) as Record<string, unknown>) ?? {}
}

const formatDate = (d: string | Date) =>
  new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })

async function main() {
  mkdirSync(join(OUT_DIR, 'blog'), { recursive: true })

  // Default OG image (homepage / fallback social card).
  const defaultPng = await defaultOgPng({
    name: '小喆',
    tagline: 'AI Agent & Full-Stack Developer'
  })
  writeFileSync(join(OUT_DIR, 'default.png'), new Uint8Array(defaultPng))

  // One OG image per blog post. Mirrors the old src/pages/og/blog/[...id].png.ts:
  // same entry ids (relative path without extension), same fields, same date format.
  const posts: PostMeta[] = []
  for (const file of walk(CONTENT_DIR)) {
    const rel = relative(CONTENT_DIR, file)
    if (/\.en\.(md|mdx)$/.test(rel)) continue
    const fm = readFrontmatter(file)
    if (fm.draft === true) continue
    if (!fm.title || !fm.publishDate) {
      console.warn(`[generate-og] skipping ${rel}: missing title or publishDate`)
      continue
    }
    posts.push({
      id: rel.slice(0, -extname(rel).length),
      title: String(fm.title),
      description: fm.description ? String(fm.description) : undefined,
      publishDate: String(fm.publishDate),
      tags: Array.isArray(fm.tags) ? fm.tags.map(String) : []
    })
  }

  for (const post of posts) {
    const png = await postOgPng({
      title: post.title,
      description: post.description,
      date: formatDate(post.publishDate),
      tags: post.tags
    })
    const outFile = join(OUT_DIR, 'blog', `${post.id}.png`)
    mkdirSync(dirname(outFile), { recursive: true })
    writeFileSync(outFile, new Uint8Array(png))
  }

  console.log(`[generate-og] wrote ${posts.length + 1} images to public/og/`)
}

await main()
