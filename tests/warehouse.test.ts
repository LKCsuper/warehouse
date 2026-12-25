import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearObsSignedUrlCache,
  getObsObjectUrl,
  peekResolvedImageUrl,
  resolveImageUrl,
} from '../src/obs.ts';
import {
  buildExcelHtml,
  createPersistenceQueue,
  createSnapshot,
  getSnapshotTime,
  parseImportedBackup,
  parseSnapshotPayload,
} from '../src/storage.ts';
import type { Material, ObsConfig } from '../src/types.ts';

function makeMaterial(overrides: Partial<Material> = {}): Material {
  return {
    id: 1001,
    name: '贴片电阻',
    model: '0805 10K',
    category: '电阻',
    package: '0805',
    parameters: '10K 1%',
    supplier: '立创商城',
    purchase_price: 0.12,
    purchase_url: 'https://example.com/buy',
    datasheet_url: 'https://example.com/ds.pdf',
    photo_url: '',
    project: '温控板',
    description: '常用分压电阻',
    quantity: 50,
    low_stock_threshold: 10,
    location: '抽屉 A-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

test('parseSnapshotPayload preserves original saved_at so stale OBS backups cannot overwrite newer local data', () => {
  const olderObs = parseSnapshotPayload({
    version: 1,
    saved_at: '2026-02-01T08:00:00.000Z',
    materials: [makeMaterial({ quantity: 5, updated_at: '2026-02-01T07:59:00.000Z' })],
    categories: ['电阻'],
    locations: ['抽屉 A-1'],
    projects: ['温控板'],
    operation_logs: [],
  });
  const newerLocal = parseSnapshotPayload({
    version: 1,
    saved_at: '2026-02-02T08:00:00.000Z',
    materials: [makeMaterial({ quantity: 20, updated_at: '2026-02-02T07:59:00.000Z' })],
    categories: ['电阻'],
    locations: ['抽屉 A-1'],
    projects: ['温控板'],
    operation_logs: [],
  });

  assert.ok(olderObs);
  assert.ok(newerLocal);
  assert.equal(olderObs.saved_at, '2026-02-01T08:00:00.000Z');
  assert.ok(getSnapshotTime(olderObs) < getSnapshotTime(newerLocal));

  // Missing saved_at should fall back to latest material updated_at instead of "now".
  const withoutSavedAt = parseSnapshotPayload({
    materials: [makeMaterial({ updated_at: '2025-05-01T00:00:00.000Z' })],
  });
  assert.ok(withoutSavedAt);
  assert.equal(withoutSavedAt.saved_at, '2025-05-01T00:00:00.000Z');

  // Empty array without dates falls back to epoch.
  const emptyArray = parseSnapshotPayload([]);
  assert.ok(emptyArray);
  assert.equal(emptyArray.saved_at, '1970-01-01T00:00:00.000Z');
});

test('buildExcelHtml escapes </script> and round-trips safely via parseImportedBackup', () => {
  const xssPayload = '</script><script>alert(1)</script> & "quoted"';
  const snapshot = createSnapshot(
    [makeMaterial({ description: xssPayload, parameters: 'V<3.3V & I>1A' })],
    ['电阻'],
    ['抽屉 A-1'],
    [],
    ['温控板'],
    '2026-03-01T12:00:00.000Z',
  );

  const html = buildExcelHtml(snapshot);
  // Embedded JSON script block must not contain a raw closing </script> inside payload.
  const scriptBlock = html.match(/<script id="warehouse-backup" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(scriptBlock);
  assert.equal(scriptBlock[1].includes('</script>'), false);
  assert.equal(scriptBlock[1].includes('\\u003c/script>'), true);

  const imported = parseImportedBackup('backup.xls', html);
  assert.ok(imported);
  assert.equal(imported.saved_at, '2026-03-01T12:00:00.000Z');
  assert.equal(imported.materials[0].description, xssPayload);
  assert.equal(imported.materials[0].parameters, 'V<3.3V & I>1A');
});

test('parseImportedBackup falls back to HTML table parsing when embedded JSON is corrupted', () => {
  const corruptedHtml = `<!DOCTYPE html><html><body>
    <p>导出时间：2026-04-01T09:30:00.000Z</p>
    <table><tbody>
      <tr>
        <td>稳压芯片</td><td>AMS1117-3.3</td><td>芯片</td><td>SOT-223</td><td>3.3V 1A</td>
        <td>立创</td><td>0.45</td><td>https://buy</td><td>https://ds</td><td>obs://b/k.png</td>
        <td>电源板</td><td>12</td><td>5</td><td>盒子 C-1</td><td>a &amp; b &lt; c</td>
        <td>2026-03-01T00:00:00.000Z</td><td>2026-04-01T09:00:00.000Z</td>
      </tr>
    </tbody></table>
    <script id="warehouse-backup" type="application/json">{broken json</script>
  </body></html>`;

  const parsed17 = parseImportedBackup('broken.xls', corruptedHtml);
  assert.ok(parsed17);
  assert.equal(parsed17.saved_at, '2026-04-01T09:30:00.000Z');
  assert.equal(parsed17.materials.length, 1);
  assert.equal(parsed17.materials[0].name, '稳压芯片');
  assert.equal(parsed17.materials[0].quantity, 12);
  assert.equal(parsed17.materials[0].description, 'a & b < c');

  const legacy14Html = `<table><tbody><tr>
    <td>电容</td><td>0603 100nF</td><td>电容</td><td>0603</td><td>100nF</td><td>立创</td>
    <td>https://buy</td><td>https://ds</td><td>88</td><td>20</td><td>抽屉 A-2</td><td>去耦</td>
    <td>2025-01-01T00:00:00.000Z</td><td>2025-01-02T00:00:00.000Z</td>
  </tr></tbody></table>`;
  const parsed14 = parseImportedBackup('legacy.xls', legacy14Html);
  assert.ok(parsed14);
  assert.equal(parsed14.materials[0].quantity, 88);
  assert.equal(parsed14.materials[0].low_stock_threshold, 20);
  assert.equal(parsed14.materials[0].location, '抽屉 A-2');
});

test('createPersistenceQueue serializes writes and coalesces rapid updates to the latest value', async () => {
  const executed: number[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const queue = createPersistenceQueue<number>(async (value) => {
    executed.push(value);
    if (value === 1) await firstGate;
  });

  const p1 = queue.enqueue(1);
  const p2 = queue.enqueue(2);
  const p3 = queue.enqueue(3);
  const p4 = queue.enqueue(4);

  releaseFirst();
  await Promise.all([p1, p2, p3, p4]);

  assert.deepEqual(executed, [1, 4]);
});

test('OBS endpoint validation and signed image URL caching work correctly', async () => {
  const config: ObsConfig = {
    endpoint: 'https://obs.cn-north-4.myhuaweicloud.com',
    bucket: 'my-bucket',
    objectKey: 'warehouse/warehouse-backup.json',
    accessKeyId: 'test-ak',
    secretAccessKey: 'test-sk',
    isConfigured: true,
  };

  assert.throws(
    () => getObsObjectUrl({ ...config, endpoint: 'not a valid url' }),
    /OBS Endpoint 格式无效/,
  );

  clearObsSignedUrlCache();
  const obsPhoto = 'obs://my-bucket/warehouse/images/1001/photo.png';
  assert.equal(peekResolvedImageUrl(obsPhoto, config), null);

  const first = await resolveImageUrl(obsPhoto, config);
  assert.match(first, /^https:\/\/my-bucket\.obs\.cn-north-4\.myhuaweicloud\.com\/warehouse\/images\/1001\/photo\.png\?/);
  assert.equal(peekResolvedImageUrl(obsPhoto, config), first);

  // Subsequent call hits cache and returns the exact same signed URL.
  const second = await resolveImageUrl(obsPhoto, config);
  assert.equal(second, first);

  clearObsSignedUrlCache();
  assert.equal(peekResolvedImageUrl(obsPhoto, config), null);
});
