// Pinned downloads are cached in .tools/downloads (or SCORECRAFT_OMR_CACHE) and checked by SHA-256 on every use.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const cacheDir = fileURLToPath(new URL('../.tools/downloads/', import.meta.url));

export async function sha256File(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/** Copy the pinned file `{ name, url, sha256 }` to `destination`, downloading it once if no cached copy matches. */
export async function fetchPinned(asset, destination) {
  for (const directory of [process.env.SCORECRAFT_OMR_CACHE, cacheDir]) {
    const cached = directory && join(directory, asset.name);
    if (!cached || !(await stat(cached).catch(() => null))?.isFile()) continue;
    // Check the private copy, not a shared path that could change after the check.
    await copyFile(cached, destination);
    if ((await sha256File(destination)) === asset.sha256) return destination;
    console.warn(`Ignoring ${cached}: its SHA-256 does not match the pin`);
  }
  console.log(`Downloading ${asset.url}`);
  const response = await fetch(asset.url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok || !response.body) throw new Error(`Download failed (HTTP ${response.status}): ${asset.url}`);
  await mkdir(cacheDir, { recursive: true });
  const partial = join(cacheDir, `${asset.name}.${process.pid}.part`);
  try {
    await pipeline(response.body, createWriteStream(partial));
    const actual = await sha256File(partial);
    if (actual !== asset.sha256) throw new Error(`SHA-256 mismatch for ${asset.url}: ${actual}`);
    await rename(partial, join(cacheDir, asset.name));
  } finally {
    await rm(partial, { force: true });
  }
  await copyFile(join(cacheDir, asset.name), destination);
  return destination;
}
