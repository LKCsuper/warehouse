import {
  DEFAULT_OBS_OBJECT_KEY,
  IS_TAURI,
  LEGACY_STORAGE_KEYS,
  OBS_IMAGE_FOLDER,
  OBS_IMAGE_URL_PREFIX,
  STORAGE_KEYS,
} from './types.ts';
import type { AppSnapshot, ObsConfig } from './types.ts';
import { parseSnapshotPayload } from './storage.ts';

const SIGNED_URL_CACHE_BUFFER_MS = 5 * 60 * 1000;
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

export function clearObsSignedUrlCache() {
  signedUrlCache.clear();
}

export function normalizeObsEndpoint(value: string) {
  const endpoint = value.trim().replace(/\/+$/, '');
  if (!endpoint) return '';
  return /^https?:\/\//i.test(endpoint) ? endpoint : `https://${endpoint}`;
}

export function getObsConfig(): ObsConfig {
  if (typeof localStorage === 'undefined') {
    return {
      endpoint: '',
      bucket: '',
      objectKey: DEFAULT_OBS_OBJECT_KEY,
      accessKeyId: '',
      secretAccessKey: '',
      isConfigured: false,
    };
  }

  const endpoint = normalizeObsEndpoint(localStorage.getItem(STORAGE_KEYS.obsEndpoint) || '');
  const bucket = localStorage.getItem(STORAGE_KEYS.obsBucket)?.trim() || '';
  const objectKey = localStorage.getItem(STORAGE_KEYS.obsObjectKey)?.trim() || DEFAULT_OBS_OBJECT_KEY;
  const accessKeyId = localStorage.getItem(STORAGE_KEYS.obsAccessKeyId)?.trim() || '';
  const secretAccessKey = localStorage.getItem(STORAGE_KEYS.obsSecretAccessKey)?.trim() || '';

  return {
    endpoint,
    bucket,
    objectKey,
    accessKeyId,
    secretAccessKey,
    isConfigured: Boolean(endpoint && bucket && objectKey && accessKeyId && secretAccessKey),
  };
}

export function saveObsConfig(config: Omit<ObsConfig, 'isConfigured'>) {
  localStorage.setItem(STORAGE_KEYS.obsEndpoint, normalizeObsEndpoint(config.endpoint));
  localStorage.setItem(STORAGE_KEYS.obsBucket, config.bucket.trim());
  localStorage.setItem(STORAGE_KEYS.obsObjectKey, config.objectKey.trim() || DEFAULT_OBS_OBJECT_KEY);
  localStorage.setItem(STORAGE_KEYS.obsAccessKeyId, config.accessKeyId.trim());
  localStorage.setItem(STORAGE_KEYS.obsSecretAccessKey, config.secretAccessKey.trim());
  LEGACY_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
  clearObsSignedUrlCache();
}

export function clearObsConfig() {
  localStorage.removeItem(STORAGE_KEYS.obsEndpoint);
  localStorage.removeItem(STORAGE_KEYS.obsBucket);
  localStorage.removeItem(STORAGE_KEYS.obsObjectKey);
  localStorage.removeItem(STORAGE_KEYS.obsAccessKeyId);
  localStorage.removeItem(STORAGE_KEYS.obsSecretAccessKey);
  LEGACY_STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
  clearObsSignedUrlCache();
}

function encodeObsObjectKey(objectKey: string) {
  return objectKey
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

async function hmacSha1Base64(secret: string, value: string) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('当前环境不支持 WebCrypto 签名，请使用桌面版、localhost 或 HTTPS 访问。');
  }

  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  const bytes = new Uint8Array(signature);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

export function getObsObjectUrl(config: ObsConfig, objectKey = config.objectKey) {
  let endpoint: URL;
  try {
    endpoint = new URL(config.endpoint);
  } catch {
    throw new Error('OBS Endpoint 格式无效，请检查地址。');
  }

  const bucketHostPrefix = `${config.bucket}.`;
  const host = endpoint.hostname.startsWith(bucketHostPrefix)
    ? endpoint.host
    : `${config.bucket}.${endpoint.host}`;

  return `${endpoint.protocol}//${host}/${encodeObsObjectKey(objectKey)}`;
}

export async function getSignedObsObjectUrl(
  config: ObsConfig,
  method: 'GET' | 'PUT',
  expiresInSeconds = 300,
  contentType = '',
  objectKey = config.objectKey,
) {
  const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const canonicalResource = `/${config.bucket}/${objectKey}`;
  const stringToSign = [method, '', contentType, expires.toString(), canonicalResource].join('\n');
  const signature = await hmacSha1Base64(config.secretAccessKey, stringToSign);
  const url = new URL(getObsObjectUrl(config, objectKey));
  url.searchParams.set('AccessKeyId', config.accessKeyId);
  url.searchParams.set('Expires', expires.toString());
  url.searchParams.set('Signature', signature);
  return url.toString();
}

export function getObsErrorMessage(error: unknown) {
  if (error instanceof TypeError && error.message === 'Failed to fetch') {
    return 'OBS 连接失败：浏览器请求被拦截。请检查桶 CORS 是否允许当前网页域名、GET、PUT 和 Content-Type。';
  }

  return error instanceof Error ? `OBS 连接失败：${error.message}` : 'OBS 连接失败，请检查配置和桶 CORS。';
}

export async function uploadSnapshotToObs(snapshot: AppSnapshot) {
  const config = getObsConfig();
  if (!config.isConfigured) return false;

  const body = JSON.stringify(snapshot, null, 2);
  const contentType = 'application/json';
  const response = await fetch(await getSignedObsObjectUrl(config, 'PUT', 300, contentType), {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body,
  });

  if (!response.ok) {
    throw new Error(`OBS 上传失败：${response.status} ${response.statusText}`);
  }

  return true;
}

export async function downloadSnapshotFromObs() {
  const config = getObsConfig();
  if (!config.isConfigured) return null;

  const response = await fetch(await getSignedObsObjectUrl(config, 'GET'), { method: 'GET' });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`OBS 下载失败：${response.status} ${response.statusText}`);
  }

  return parseSnapshotPayload(await response.json());
}

function getImageExtension(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension && /^[a-z0-9]+$/.test(extension)) return extension;

  const mimeExtension = file.type.split('/')[1]?.toLowerCase();
  return mimeExtension || 'jpg';
}

function getImageExtensionFromContentType(contentType: string) {
  if (contentType.includes('png')) return 'png';
  if (contentType.includes('webp')) return 'webp';
  if (contentType.includes('gif')) return 'gif';
  return 'jpg';
}

export async function uploadMaterialImageToObs(file: File, materialId: number) {
  const config = getObsConfig();
  if (!config.isConfigured) {
    throw new Error('请先配置 OBS 云端备份，再上传器件图片。');
  }

  const objectKey = `${OBS_IMAGE_FOLDER}/${materialId}/${Date.now()}.${getImageExtension(file)}`;
  const contentType = file.type || 'application/octet-stream';
  const response = await fetch(await getSignedObsObjectUrl(config, 'PUT', 300, contentType, objectKey), {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  });

  if (!response.ok) {
    throw new Error(`OBS 图片上传失败：${response.status} ${response.statusText}`);
  }

  return `${OBS_IMAGE_URL_PREFIX}${config.bucket}/${objectKey}`;
}

export function isObsUrl(url: string, config = getObsConfig()) {
  if (!config.isConfigured || !url) return false;
  if (url.startsWith(`${OBS_IMAGE_URL_PREFIX}${config.bucket}/`)) return true;

  try {
    const parsed = new URL(url);
    return parsed.hostname === `${config.bucket}.${new URL(config.endpoint).hostname}`;
  } catch {
    return false;
  }
}

export function getObsObjectKeyFromUrl(url: string, config = getObsConfig()) {
  if (!config.isConfigured || !url) return null;

  const obsPrefix = `${OBS_IMAGE_URL_PREFIX}${config.bucket}/`;
  if (url.startsWith(obsPrefix)) {
    return url.slice(obsPrefix.length);
  }

  try {
    const parsed = new URL(url);
    if (parsed.hostname === `${config.bucket}.${new URL(config.endpoint).hostname}`) {
      return decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    }
  } catch {
    return null;
  }

  return null;
}

export function peekResolvedImageUrl(photoUrl: string, config = getObsConfig()): string | null {
  if (!photoUrl) return '';
  if (photoUrl.startsWith('blob:') || photoUrl.startsWith('data:')) return photoUrl;

  const objectKey = getObsObjectKeyFromUrl(photoUrl, config);
  if (!objectKey) {
    return photoUrl.startsWith(OBS_IMAGE_URL_PREFIX) ? null : photoUrl;
  }

  const cacheKey = `${config.endpoint}|${config.bucket}|${objectKey}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt - SIGNED_URL_CACHE_BUFFER_MS > Date.now()) {
    return cached.url;
  }

  return null;
}

export async function resolveImageUrl(photoUrl: string, config = getObsConfig()): Promise<string> {
  const cached = peekResolvedImageUrl(photoUrl, config);
  if (cached !== null) return cached;

  const objectKey = getObsObjectKeyFromUrl(photoUrl, config);
  if (!objectKey) return '';

  const expiresInSeconds = 3600;
  const signedUrl = await getSignedObsObjectUrl(config, 'GET', expiresInSeconds, '', objectKey);
  const cacheKey = `${config.endpoint}|${config.bucket}|${objectKey}`;
  signedUrlCache.set(cacheKey, { url: signedUrl, expiresAt: Date.now() + expiresInSeconds * 1000 });
  return signedUrl;
}

async function copyImageUrlToObs(photoUrl: string, materialId: number) {
  if (!photoUrl || isObsUrl(photoUrl) || photoUrl.startsWith('blob:')) return photoUrl;

  const response = await fetch(photoUrl);
  if (!response.ok) {
    throw new Error(`图片下载失败：${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || 'image/jpeg';
  const blob = await response.blob();
  const extension = getImageExtensionFromContentType(contentType);
  const file = new File([blob], `${materialId}.${extension}`, { type: contentType });
  return uploadMaterialImageToObs(file, materialId);
}

export async function copySnapshotImagesToObs(snapshot: AppSnapshot) {
  if (!getObsConfig().isConfigured) return snapshot;

  let copiedCount = 0;
  const materialsWithObsImages = await Promise.all(
    snapshot.materials.map(async (material) => {
      if (!material.photo_url || isObsUrl(material.photo_url)) return material;

      try {
        const photoUrl = await copyImageUrlToObs(material.photo_url, material.id);
        if (photoUrl !== material.photo_url) copiedCount += 1;
        return { ...material, photo_url: photoUrl };
      } catch (error) {
        console.warn(`复制图片到 OBS 失败：${material.name}`, error);
        return material;
      }
    }),
  );

  return copiedCount > 0 ? { ...snapshot, materials: materialsWithObsImages, saved_at: new Date().toISOString() } : snapshot;
}

export async function openExternalUrl(rawUrl: string) {
  if (!rawUrl) return;

  let href: string;
  if (rawUrl.startsWith(OBS_IMAGE_URL_PREFIX) || getObsObjectKeyFromUrl(rawUrl)) {
    const resolved = await resolveImageUrl(rawUrl);
    if (!resolved) {
      alert('无法解析 OBS 图片地址，请检查 OBS 配置。');
      return;
    }
    href = resolved;
  } else {
    href = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  }

  if (IS_TAURI) {
    try {
      const { open } = await import('@tauri-apps/api/shell');
      await open(href);
      return;
    } catch {
      // Fallback to window.open if shell plugin is unavailable.
    }
  }

  window.open(href, '_blank', 'noopener,noreferrer');
}
