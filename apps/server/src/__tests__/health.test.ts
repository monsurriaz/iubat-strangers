import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('createApp /health and single-service hosting', () => {
  it('returns 200 OK when database is up', async () => {
    const cfg = loadConfig({ WEB_DIST_DIR: '/nonexistent-dist-path' });
    const app = createApp({ config: cfg, checkDb: async () => true });

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('up');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(typeof res.body.timestamp).toBe('string');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toBeDefined();
  });

  it('returns 503 when database is down', async () => {
    const cfg = loadConfig({ WEB_DIST_DIR: '/nonexistent-dist-path' });
    const app = createApp({ config: cfg, checkDb: async () => false });

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('error');
    expect(res.body.db).toBe('down');
  });

  it('serves built web app and SPA fallback from the same Express process', async () => {
    const webDist = fs.mkdtempSync(path.join(os.tmpdir(), 'iubat-web-dist-'));
    tempDirs.push(webDist);
    fs.writeFileSync(path.join(webDist, 'index.html'), '<html><body>IUBAT SPA</body></html>');

    const cfg = loadConfig({ WEB_DIST_DIR: webDist });
    const app = createApp({ config: cfg, checkDb: async () => true });

    const homeRes = await request(app).get('/');
    expect(homeRes.status).toBe(200);
    expect(homeRes.text).toContain('IUBAT SPA');

    const spaRouteRes = await request(app).get('/updates');
    expect(spaRouteRes.status).toBe(200);
    expect(spaRouteRes.text).toContain('IUBAT SPA');

    const adminPageRes = await request(app).get('/admin');
    expect(adminPageRes.status).toBe(200);
    expect(adminPageRes.text).toContain('IUBAT SPA');

    const feedbackPageRes = await request(app).get('/feedback');
    expect(feedbackPageRes.status).toBe(200);
    expect(feedbackPageRes.text).toContain('IUBAT SPA');

    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');
  });
});
