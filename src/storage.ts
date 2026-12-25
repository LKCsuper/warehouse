import {
  BACKUP_FOLDER,
  BACKUP_JSON_FILE,
  BACKUP_XLS_FILE,
  DEFAULT_CATEGORIES,
  DEFAULT_LOCATIONS,
  DEFAULT_PROJECTS,
  IS_TAURI,
  MAX_OPERATION_LOGS,
  STORAGE_KEYS,
} from './types.ts';
import type { AppSnapshot, Material, OperationLog } from './types.ts';

let lastGeneratedId = 0;

export function nextUniqueId() {
  lastGeneratedId = Math.max(Date.now(), lastGeneratedId + 1);
  return lastGeneratedId;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  let timeoutId: ReturnType<typeof globalThis.setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = globalThis.setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => {
    globalThis.clearTimeout(timeoutId);
  });
}

export function loadStoredList(key: string, defaults: string[]) {
  const saved = localStorage.getItem(key);
  if (!saved) return defaults;

  try {
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : defaults;
  } catch {
    return defaults;
  }
}

function isValidOperationLog(item: unknown): item is OperationLog {
  return (
    typeof item === 'object' &&
    item !== null &&
    typeof (item as OperationLog).id === 'number' &&
    typeof (item as OperationLog).material_id === 'number' &&
    typeof (item as OperationLog).material_name === 'string' &&
    typeof (item as OperationLog).action === 'string' &&
    typeof (item as OperationLog).detail === 'string' &&
    typeof (item as OperationLog).created_at === 'string'
  );
}

export function loadStoredOperationLogs() {
  if (typeof localStorage === 'undefined') return [];
  const saved = localStorage.getItem(STORAGE_KEYS.operationLogs);
  if (!saved) return [];

  try {
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter(isValidOperationLog).slice(0, MAX_OPERATION_LOGS) : [];
  } catch {
    return [];
  }
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function normalizeMaterial(value: Partial<Material>, index = 0): Material {
  const now = new Date().toISOString();

  return {
    id: typeof value.id === 'number' && Number.isFinite(value.id) ? value.id : nextUniqueId() + index,
    name: typeof value.name === 'string' ? value.name.trim() : '',
    model: typeof value.model === 'string' ? value.model : '',
    category: typeof value.category === 'string' && value.category.trim() ? value.category : '其他',
    package: typeof value.package === 'string' ? value.package : '',
    parameters: typeof value.parameters === 'string' ? value.parameters : '',
    supplier: typeof value.supplier === 'string' ? value.supplier : '',
    purchase_price:
      typeof value.purchase_price === 'number'
        ? Math.max(0, value.purchase_price)
        : Math.max(0, Number.parseFloat(String(value.purchase_price ?? 0)) || 0),
    purchase_url: typeof value.purchase_url === 'string' ? value.purchase_url : '',
    datasheet_url: typeof value.datasheet_url === 'string' ? value.datasheet_url : '',
    photo_url: typeof value.photo_url === 'string' ? value.photo_url : '',
    project: typeof value.project === 'string' ? value.project : '',
    description: typeof value.description === 'string' ? value.description : '',
    quantity:
      typeof value.quantity === 'number'
        ? Math.max(0, value.quantity)
        : Math.max(0, Number.parseInt(String(value.quantity ?? 0), 10) || 0),
    low_stock_threshold:
      typeof value.low_stock_threshold === 'number'
        ? Math.max(0, value.low_stock_threshold)
        : Math.max(0, Number.parseInt(String(value.low_stock_threshold ?? 0), 10) || 0),
    location: typeof value.location === 'string' ? value.location : '',
    created_at: typeof value.created_at === 'string' ? value.created_at : now,
    updated_at: typeof value.updated_at === 'string' ? value.updated_at : now,
  };
}

export function createSnapshot(
  materials: Material[],
  categories: string[],
  locations: string[],
  operationLogs = loadStoredOperationLogs(),
  projects = typeof localStorage !== 'undefined'
    ? loadStoredList(STORAGE_KEYS.projects, DEFAULT_PROJECTS)
    : DEFAULT_PROJECTS,
  savedAt?: string,
): AppSnapshot {
  const normalizedMaterials = materials.map((item, index) => normalizeMaterial(item, index));
  const materialProjects = normalizedMaterials.map((item) => item.project).filter(Boolean);

  return {
    version: 1,
    saved_at: savedAt && isValidDateString(savedAt) ? savedAt : new Date().toISOString(),
    materials: normalizedMaterials,
    categories,
    locations,
    projects: Array.from(new Set([...projects, ...materialProjects])),
    operation_logs: operationLogs.slice(0, MAX_OPERATION_LOGS),
  };
}

export function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(new Date(value).getTime());
}

export function withSnapshotSavedAt(snapshot: AppSnapshot, savedAt: unknown): AppSnapshot {
  return isValidDateString(savedAt) ? { ...snapshot, saved_at: savedAt } : snapshot;
}

export function getLatestMaterialTime(materials: Material[]) {
  return materials.reduce((latest, item) => {
    const updatedAtTime = new Date(item.updated_at).getTime();
    return Number.isNaN(updatedAtTime) ? latest : Math.max(latest, updatedAtTime);
  }, 0);
}

export function getFallbackSavedAt(materials: Material[]) {
  const latestMaterialTime = getLatestMaterialTime(materials);
  return latestMaterialTime > 0 ? new Date(latestMaterialTime).toISOString() : new Date(0).toISOString();
}

export function getSnapshotTime(snapshot: AppSnapshot) {
  const savedAtTime = new Date(snapshot.saved_at).getTime();
  if (!Number.isNaN(savedAtTime)) return savedAtTime;

  return getLatestMaterialTime(snapshot.materials);
}

export function reorderItems<T>(items: T[], fromIndex: number, toIndex: number) {
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex || fromIndex >= items.length || toIndex >= items.length) {
    return items;
  }

  const nextItems = [...items];
  const [moved] = nextItems.splice(fromIndex, 1);
  nextItems.splice(toIndex, 0, moved);
  return nextItems;
}

function haveSameMaterials(a: Material[], b: Material[]) {
  if (a.length !== b.length) return false;

  const bById = new Map(b.map((item) => [item.id, item]));
  return a.every((item) => {
    const other = bById.get(item.id);
    return Boolean(other) && JSON.stringify(item) === JSON.stringify(other);
  });
}

export function saveSnapshotToLocalStorage(snapshot: AppSnapshot) {
  localStorage.setItem(STORAGE_KEYS.materials, JSON.stringify(snapshot.materials));
  localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(snapshot.categories));
  localStorage.setItem(STORAGE_KEYS.locations, JSON.stringify(snapshot.locations));
  localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify(snapshot.projects));
  localStorage.setItem(STORAGE_KEYS.operationLogs, JSON.stringify(snapshot.operation_logs));
  localStorage.setItem(STORAGE_KEYS.snapshotSavedAt, snapshot.saved_at);
}

export function savePreviousSnapshotIfNeeded(nextSnapshot: AppSnapshot) {
  const previousSnapshot = readSnapshotFromLocalStorage();
  const materialsChanged = !haveSameMaterials(previousSnapshot.materials, nextSnapshot.materials);
  const categoriesChanged = JSON.stringify(previousSnapshot.categories) !== JSON.stringify(nextSnapshot.categories);
  const locationsChanged = JSON.stringify(previousSnapshot.locations) !== JSON.stringify(nextSnapshot.locations);
  const projectsChanged = JSON.stringify(previousSnapshot.projects) !== JSON.stringify(nextSnapshot.projects);

  if (
    previousSnapshot.materials.length > 0 &&
    (materialsChanged || categoriesChanged || locationsChanged || projectsChanged)
  ) {
    localStorage.setItem(STORAGE_KEYS.previousSnapshot, JSON.stringify(previousSnapshot));
  }
}

export function readSnapshotFromLocalStorage(): AppSnapshot {
  const rawMaterials = localStorage.getItem(STORAGE_KEYS.materials);
  let materials: Material[] = [];

  if (rawMaterials) {
    try {
      const parsed = JSON.parse(rawMaterials);
      if (Array.isArray(parsed)) {
        materials = parsed.map((item, index) => normalizeMaterial(item as Partial<Material>, index));
      }
    } catch {
      materials = [];
    }
  }

  const savedAt = localStorage.getItem(STORAGE_KEYS.snapshotSavedAt);
  const resolvedSavedAt = isValidDateString(savedAt) ? savedAt : getFallbackSavedAt(materials);

  return createSnapshot(
    materials,
    loadStoredList(STORAGE_KEYS.categories, DEFAULT_CATEGORIES),
    loadStoredList(STORAGE_KEYS.locations, DEFAULT_LOCATIONS),
    loadStoredOperationLogs(),
    loadStoredList(STORAGE_KEYS.projects, DEFAULT_PROJECTS),
    resolvedSavedAt,
  );
}

export function readPreviousSnapshotFromLocalStorage() {
  const saved = localStorage.getItem(STORAGE_KEYS.previousSnapshot);
  if (!saved) return null;

  try {
    return parseSnapshotPayload(JSON.parse(saved));
  } catch {
    return null;
  }
}

export function buildExcelHtml(snapshot: AppSnapshot) {
  const rows = snapshot.materials
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.name)}</td>
          <td>${escapeHtml(item.model)}</td>
          <td>${escapeHtml(item.category)}</td>
          <td>${escapeHtml(item.package)}</td>
          <td>${escapeHtml(item.parameters)}</td>
          <td>${escapeHtml(item.supplier)}</td>
          <td>${item.purchase_price}</td>
          <td>${escapeHtml(item.purchase_url)}</td>
          <td>${escapeHtml(item.datasheet_url)}</td>
          <td>${escapeHtml(item.photo_url)}</td>
          <td>${escapeHtml(item.project)}</td>
          <td>${item.quantity}</td>
          <td>${item.low_stock_threshold}</td>
          <td>${escapeHtml(item.location)}</td>
          <td>${escapeHtml(item.description)}</td>
          <td>${escapeHtml(item.created_at)}</td>
          <td>${escapeHtml(item.updated_at)}</td>
        </tr>`,
    )
    .join('');

  // Escape "<" so embedded "</script>" or HTML tags inside material fields cannot break the script block or inject HTML.
  const safeJson = JSON.stringify(snapshot).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Type" content="application/vnd.ms-excel; charset=UTF-8" />
  <title>物料仓库备份</title>
  <style>
    body { font-family: "Microsoft YaHei", Arial, sans-serif; padding: 20px; }
    h1, p { margin: 0 0 12px; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #e2e8f0; }
  </style>
</head>
<body>
  <h1>物料仓库备份</h1>
  <p>导出时间：${escapeHtml(snapshot.saved_at)}</p>
  <table>
    <thead>
      <tr>
        <th>名称</th>
        <th>型号</th>
        <th>分类</th>
        <th>封装</th>
        <th>参数</th>
        <th>供应商</th>
        <th>购买价格</th>
        <th>购买链接</th>
        <th>规格书</th>
        <th>图片</th>
        <th>项目</th>
        <th>数量</th>
        <th>预警值</th>
        <th>位置</th>
        <th>备注</th>
        <th>创建时间</th>
        <th>更新时间</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <script id="warehouse-backup" type="application/json">${safeJson}</script>
</body>
</html>`;
}

export function parseSnapshotPayload(payload: unknown): AppSnapshot | null {
  if (Array.isArray(payload)) {
    const materials = payload.map((item, index) => normalizeMaterial(item as Partial<Material>, index));
    return createSnapshot(
      materials,
      DEFAULT_CATEGORIES,
      DEFAULT_LOCATIONS,
      loadStoredOperationLogs(),
      DEFAULT_PROJECTS,
      getFallbackSavedAt(materials),
    );
  }

  if (!payload || typeof payload !== 'object') return null;

  const record = payload as Partial<AppSnapshot>;
  if (!Array.isArray(record.materials)) return null;

  const normalizedMaterials = record.materials.map((item, index) => normalizeMaterial(item, index));

  const categories =
    Array.isArray(record.categories) && record.categories.length > 0
      ? record.categories.filter((item): item is string => typeof item === 'string')
      : Array.from(new Set(normalizedMaterials.map((item) => item.category || '').filter(Boolean)));

  const locations =
    Array.isArray(record.locations) && record.locations.length > 0
      ? record.locations.filter((item): item is string => typeof item === 'string')
      : Array.from(new Set(normalizedMaterials.map((item) => item.location || '').filter(Boolean)));

  const projects =
    Array.isArray(record.projects) && record.projects.length > 0
      ? record.projects.filter((item): item is string => typeof item === 'string')
      : Array.from(new Set(normalizedMaterials.map((item) => item.project || '').filter(Boolean)));

  // Preserve remote saved_at; fall back to latest material timestamp or epoch so stale backups cannot overwrite newer local data.
  const resolvedSavedAt = isValidDateString(record.saved_at)
    ? record.saved_at
    : getFallbackSavedAt(normalizedMaterials);

  return createSnapshot(
    normalizedMaterials,
    categories.length > 0 ? categories : DEFAULT_CATEGORIES,
    locations.length > 0 ? locations : DEFAULT_LOCATIONS,
    Array.isArray(record.operation_logs)
      ? record.operation_logs.filter(isValidOperationLog)
      : loadStoredOperationLogs(),
    projects,
    resolvedSavedAt,
  );
}

function extractTableRows(text: string): string[][] {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    return Array.from(doc.querySelectorAll('tbody tr')).map((row) =>
      Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() ?? ''),
    );
  }

  const tbodyMatch = text.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
  if (!tbodyMatch) return [];

  const rows: string[][] = [];
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(tbodyMatch[1])) !== null) {
    const cells: string[] = [];
    const cellRegex = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      cells.push(unescapeHtml(cellMatch[1].replace(/<[^>]+>/g, '')).trim());
    }
    rows.push(cells);
  }
  return rows;
}

function extractExportedSavedAt(text: string): string | undefined {
  const match = text.match(/导出时间[：:]\s*([^<\r\n]+)/);
  if (!match) return undefined;
  const raw = unescapeHtml(match[1]).trim();
  return isValidDateString(raw) ? raw : undefined;
}

export function parseHtmlTableBackup(text: string): AppSnapshot | null {
  const embeddedMatch = text.match(/<script\b[^>]*\bid=["']warehouse-backup["'][^>]*>([\s\S]*?)<\/script>/i);
  if (embeddedMatch?.[1]) {
    try {
      const parsed = parseSnapshotPayload(JSON.parse(embeddedMatch[1]));
      if (parsed) return parsed;
    } catch {
      // Fall through to HTML table parsing when embedded JSON is corrupted.
    }
  }

  const rows = extractTableRows(text);
  if (rows.length === 0) return null;

  const fallbackTime = new Date(0).toISOString();
  const materials = rows
    .map((cells, index) => {
      if (!cells[0]) return null;

      return normalizeMaterial(
        {
          id: nextUniqueId() + index,
          name: cells[0],
          model: cells[1] || '',
          category: cells[2] || '其他',
          package: cells[3] || '',
          parameters: cells[4] || '',
          supplier: cells[5] || '',
          purchase_price: Number.parseFloat(cells.length >= 17 ? cells[6] || '0' : '0') || 0,
          purchase_url: cells[cells.length >= 17 ? 7 : 6] || '',
          datasheet_url: cells[cells.length >= 17 ? 8 : 7] || '',
          photo_url: cells.length >= 17 ? cells[9] || '' : cells.length >= 15 ? cells[8] || '' : '',
          project: cells.length >= 17 ? cells[10] || '' : cells.length >= 16 ? cells[9] || '' : '',
          quantity:
            Number.parseInt(cells[cells.length >= 17 ? 11 : cells.length >= 16 ? 10 : cells.length >= 15 ? 9 : 8] || '0', 10) ||
            0,
          low_stock_threshold:
            Number.parseInt(cells[cells.length >= 17 ? 12 : cells.length >= 16 ? 11 : cells.length >= 15 ? 10 : 9] || '0', 10) ||
            0,
          location: cells[cells.length >= 17 ? 13 : cells.length >= 16 ? 12 : cells.length >= 15 ? 11 : 10] || '',
          description: cells[cells.length >= 17 ? 14 : cells.length >= 16 ? 13 : cells.length >= 15 ? 12 : 11] || '',
          created_at:
            cells[cells.length >= 17 ? 15 : cells.length >= 16 ? 14 : cells.length >= 15 ? 13 : 12] || fallbackTime,
          updated_at:
            cells[cells.length >= 17 ? 16 : cells.length >= 16 ? 15 : cells.length >= 15 ? 14 : 13] || fallbackTime,
        },
        index,
      );
    })
    .filter((item): item is Material => Boolean(item));

  if (materials.length === 0) return null;

  const savedAt = extractExportedSavedAt(text) ?? getFallbackSavedAt(materials);
  const categories = Array.from(new Set(materials.map((item) => item.category).filter(Boolean)));
  const locations = Array.from(new Set(materials.map((item) => item.location).filter(Boolean)));

  return createSnapshot(
    materials,
    categories.length > 0 ? categories : DEFAULT_CATEGORIES,
    locations.length > 0 ? locations : DEFAULT_LOCATIONS,
    loadStoredOperationLogs(),
    Array.from(new Set(materials.map((item) => item.project).filter(Boolean))),
    savedAt,
  );
}

export function parseImportedBackup(fileName: string, text: string) {
  if (fileName.toLowerCase().endsWith('.json')) {
    return parseSnapshotPayload(JSON.parse(text));
  }

  return parseHtmlTableBackup(text);
}

export function downloadFile(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function formatPrice(value: number) {
  return value > 0 ? `¥${value.toFixed(2)}` : '-';
}

export function isLowStock(item: Material) {
  return item.quantity > 0 && item.quantity <= item.low_stock_threshold;
}

export function createOperationLog(material: Material, action: string, detail: string): OperationLog {
  return {
    id: nextUniqueId(),
    material_id: material.id,
    material_name: material.name || '未命名物料',
    action,
    detail,
    created_at: new Date().toISOString(),
  };
}

export async function getBackupPaths() {
  const { appDataDir, join } = await import('@tauri-apps/api/path');
  const customFolder = localStorage.getItem(STORAGE_KEYS.backupDir)?.trim();
  const folder = customFolder || (await join(await appDataDir(), BACKUP_FOLDER));

  return {
    folder,
    jsonPath: await join(folder, BACKUP_JSON_FILE),
    xlsPath: await join(folder, BACKUP_XLS_FILE),
  };
}

export async function writeLocalBackup(snapshot: AppSnapshot): Promise<string | null> {
  if (!IS_TAURI) return null;

  const paths = await getBackupPaths();
  const json = JSON.stringify(snapshot, null, 2);
  const xls = buildExcelHtml(snapshot);

  try {
    const { invoke } = await import('@tauri-apps/api/tauri');
    return await invoke<string>('write_backup', { folder: paths.folder, json, xls });
  } catch {
    // Fallback for dev sessions where the Rust binary has not yet been rebuilt.
    const { createDir, writeTextFile } = await import('@tauri-apps/api/fs');
    await createDir(paths.folder, { recursive: true });
    await writeTextFile(paths.jsonPath, json);
    await writeTextFile(paths.xlsPath, xls);
    return paths.xlsPath;
  }
}

export async function restoreLocalBackupIfNeeded(): Promise<{ snapshot: AppSnapshot; xlsPath: string } | null> {
  const hasLocalMaterials = Boolean(localStorage.getItem(STORAGE_KEYS.materials));
  if (hasLocalMaterials || !IS_TAURI) return null;

  try {
    const paths = await getBackupPaths();
    let text: string;
    try {
      const { invoke } = await import('@tauri-apps/api/tauri');
      text = await invoke<string>('read_backup', { folder: paths.folder });
    } catch {
      const { readTextFile } = await import('@tauri-apps/api/fs');
      text = await readTextFile(paths.jsonPath);
    }

    const snapshot = parseSnapshotPayload(JSON.parse(text));
    if (!snapshot) return null;

    saveSnapshotToLocalStorage(snapshot);
    return { snapshot, xlsPath: paths.xlsPath };
  } catch {
    return null;
  }
}

export function createPersistenceQueue<T>(worker: (job: T) => Promise<void>) {
  let pending: T | null = null;
  let hasPending = false;
  let running = false;

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (hasPending) {
        const nextJob = pending as T;
        pending = null;
        hasPending = false;
        await worker(nextJob);
      }
    } finally {
      running = false;
    }
  }

  return {
    enqueue(job: T) {
      pending = job;
      hasPending = true;
      return drain();
    },
  };
}
