import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Route } from '@playwright/test';
import { createApp } from '../../server/app';
import { expect, test as base, type Page } from './helpers/test';

const test = base.extend<{ archive: { url: string; targetId: string; untouchedId: string } }>({
  archive: async ({ browserName: _browserName }, use) => {
    // Never send a DELETE to the usual app server, even with SCORECRAFT_URL set.
    const storageRoot = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-archive-refresh-'));
    const targetId = randomUUID();
    const untouchedId = randomUUID();
    try {
      for (const [id, originalName] of [
        [targetId, 'Delete this scan.png'],
        [untouchedId, 'Keep this scan.png'],
      ]) {
        const directory = path.join(storageRoot, '.data/jobs', id);
        await mkdir(directory, { recursive: true });
        await writeFile(
          path.join(directory, 'job.json'),
          JSON.stringify({
            id,
            originalName,
            createdAt: new Date().toISOString(),
            status: 'done',
            result: 'result.musicxml',
          }),
        );
        await writeFile(path.join(directory, 'input.png'), 'synthetic original');
        await writeFile(path.join(directory, 'result.musicxml'), '<score-partwise/>');
      }
      const app = await createApp({ root: process.cwd(), storageRoot });
      const server = app.app.listen(0, '127.0.0.1');
      try {
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Expected a local HTTP server');
        await use({ url: `http://127.0.0.1:${address.port}`, targetId, untouchedId });
      } finally {
        app.close();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      await rm(storageRoot, { recursive: true, force: true });
    }
  },
});

const archiveButton = (page: Page) => page.getByRole('button', { name: 'Scan archive', exact: true });
const refresh = (page: Page) => page.getByRole('button', { name: 'Refresh scan archive', exact: true });

async function openArchive(page: Page, url: string) {
  await page.goto(url);
  await page.getByText('Library settings and import help', { exact: true }).click();
  await archiveButton(page).click();
  await expect(page.getByRole('region', { name: 'Local scan archive' }).getByText('Keep this scan.png')).toBeVisible();
  await expect(refresh(page)).toBeEnabled();
}

async function holdNextList(page: Page, respond: (route: Route) => Promise<() => Promise<void>>) {
  let started!: () => void;
  let release!: () => void;
  const requested = new Promise<void>((resolve) => (started = resolve));
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    '**/api/jobs',
    async (route) => {
      const send = await respond(route);
      started();
      await held;
      await send();
    },
    { times: 1 },
  );
  return {
    requested,
    async deliver() {
      const response = page.waitForResponse('**/api/jobs');
      release();
      await (await response).finished();
      // Let the browser consume the response and paint any state it caused.
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
    },
  };
}

async function showArchiveAgain(page: Page) {
  // Reopening is a normal way to refresh while the standalone refresh button is disabled.
  await archiveButton(page).click();
  await archiveButton(page).click();
}

test('a list captured before deletion cannot bring the deleted scan back', async ({ page, request, archive }) => {
  await openArchive(page, archive.url);
  const target = page.locator(`[data-job-id="${archive.targetId}"]`);
  await expect(target).toBeVisible();
  const old = await holdNextList(page, async (route) => {
    const response = await route.fetch();
    expect(await response.json()).toMatchObject({
      jobs: expect.arrayContaining([expect.objectContaining({ id: archive.targetId })]),
    });
    return () => route.fulfill({ response });
  });
  await refresh(page).click();
  await old.requested;

  await target.getByRole('button', { name: 'Delete scan: Delete this scan.png' }).click();
  const deleted = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' && response.url() === `${archive.url}/api/jobs/${archive.targetId}`,
  );
  await page.getByRole('button', { name: 'Confirm scan deletion' }).click();
  expect((await deleted).status()).toBe(200);
  await expect(target).toHaveCount(0);
  for (const suffix of ['', '/original', '/score']) {
    expect((await request.get(`${archive.url}/api/jobs/${archive.targetId}${suffix}`)).status()).toBe(404);
  }
  const current = await request.get(`${archive.url}/api/jobs`);
  expect((await current.json()).jobs.map((job: { id: string }) => job.id)).toEqual([archive.untouchedId]);

  await old.deliver();
  await expect(refresh(page)).toBeEnabled();
  await expect(target).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Local scan archive' }).getByText('Keep this scan.png')).toBeVisible();
});

test('an outdated failure cannot end a newer refresh or show its error', async ({ page, archive }) => {
  await openArchive(page, archive.url);
  const older = await holdNextList(
    page,
    async (route) => () => route.fulfill({ status: 503, json: { message: 'Outdated failure' } }),
  );
  await refresh(page).click();
  await older.requested;
  const newer = await holdNextList(
    page,
    async (route) => () => route.fulfill({ status: 503, json: { message: 'Current failure' } }),
  );
  await showArchiveAgain(page);
  await newer.requested;

  await older.deliver();
  await expect(refresh(page)).toBeDisabled();
  await expect(page.getByText('Outdated failure')).toHaveCount(0);
  await newer.deliver();
  await expect(refresh(page)).toBeEnabled();
  await expect(page.getByText('Current failure')).toBeVisible();
});

test('an outdated success cannot replace the newer server list or its retention', async ({ page, archive }) => {
  await openArchive(page, archive.url);
  const older = await holdNextList(
    page,
    async (route) => () => route.fulfill({ json: { jobs: [], retentionDays: 99 } }),
  );
  await refresh(page).click();
  await older.requested;
  await showArchiveAgain(page);
  await expect(refresh(page)).toBeEnabled();

  await older.deliver();
  await expect(page.getByRole('region', { name: 'Local scan archive' }).getByText('Keep this scan.png')).toBeVisible();
  await expect(page.getByText('The local server keeps scans for 7 days.', { exact: false })).toBeVisible();
});
