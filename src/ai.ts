import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL, STORAGE_KEYS } from './types.ts';

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  isConfigured: boolean;
}

export function normalizeAiBaseUrl(value: string) {
  const endpoint = value.trim().replace(/\/+$/, '');
  if (!endpoint) return '';
  return /^https?:\/\//i.test(endpoint) ? endpoint : `https://${endpoint}`;
}

export function getAiConfig(): AiConfig {
  if (typeof localStorage === 'undefined') {
    return { apiKey: '', baseUrl: DEFAULT_AI_BASE_URL, model: DEFAULT_AI_MODEL, isConfigured: false };
  }
  const apiKey = localStorage.getItem(STORAGE_KEYS.aiApiKey)?.trim() || '';
  const baseUrl =
    normalizeAiBaseUrl(localStorage.getItem(STORAGE_KEYS.aiBaseUrl) || '') || DEFAULT_AI_BASE_URL;
  const model = localStorage.getItem(STORAGE_KEYS.aiModel)?.trim() || DEFAULT_AI_MODEL;
  return { apiKey, baseUrl, model, isConfigured: Boolean(apiKey && baseUrl && model) };
}

export function saveAiConfig(config: { apiKey: string; baseUrl: string; model: string }) {
  localStorage.setItem(STORAGE_KEYS.aiApiKey, config.apiKey.trim());
  localStorage.setItem(STORAGE_KEYS.aiBaseUrl, normalizeAiBaseUrl(config.baseUrl));
  localStorage.setItem(STORAGE_KEYS.aiModel, config.model.trim() || DEFAULT_AI_MODEL);
}

export function clearAiConfig() {
  localStorage.removeItem(STORAGE_KEYS.aiApiKey);
  localStorage.removeItem(STORAGE_KEYS.aiBaseUrl);
  localStorage.removeItem(STORAGE_KEYS.aiModel);
}

export interface MaterialClassification {
  name: string;
  model: string;
  category: string;
  package: string;
  parameters: string;
  supplier: string;
}

export async function classifyMaterial(
  input: { name: string; model?: string; spec?: string },
  categories: string[],
): Promise<MaterialClassification> {
  const config = getAiConfig();
  if (!config.isConfigured) {
    throw new Error('请先配置 AI（API Key / 地址 / 模型）。');
  }

  const system = [
    '你是一个电子元器件与硬件物料识别助手。',
    '根据用户给出的商品名称、型号、规格，识别并返回结构化 JSON。',
    '要求：',
    '1. name：规范简洁的元器件名称（型号优先，没有型号则用器件名）。',
    '2. model：型号，没有则返回空字符串。',
    '3. package：封装（如 0603、0805、SOT-23、QFN-32、TO-92 等），未知返回空字符串。',
    '4. parameters：关键参数（阻值/容值/耐压/精度/功率等），未知返回空字符串。',
    '5. supplier：供应商或店铺名，未知返回空字符串。',
    '6. category：必须从下面给出的分类列表中选一个，只能返回列表中的值。',
    `可用分类：${categories.join('、')}`,
    '仅输出 JSON 对象，字段为 name、model、category、package、parameters、supplier，不要输出任何解释文字。',
  ].join('\n');

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(input) },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`AI 接口调用失败（${response.status}）：${text.slice(0, 200)}`);
  }

  const data = await response.json();
  const content: string = data?.choices?.[0]?.message?.content ?? '';
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('AI 返回的不是有效 JSON，请重试。');
  }

  return {
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : input.name,
    model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
    category:
      typeof parsed.category === 'string' && categories.includes(parsed.category) ? parsed.category : '',
    package: typeof parsed.package === 'string' ? parsed.package.trim() : '',
    parameters: typeof parsed.parameters === 'string' ? parsed.parameters.trim() : '',
    supplier: typeof parsed.supplier === 'string' ? parsed.supplier.trim() : '',
  };
}

export async function classifyMaterialsBatch(
  inputs: { name: string; model?: string; spec?: string }[],
  categories: string[],
): Promise<MaterialClassification[]> {
  const config = getAiConfig();
  if (!config.isConfigured) {
    throw new Error('请先配置 AI（API Key / 地址 / 模型）。');
  }

  const system = [
    '你是一个电子元器件与硬件物料识别助手。',
    '用户会给你一组商品（名称/型号/规格），请为每一项识别并返回结构化 JSON。',
    '每个元素字段：',
    'name：规范简洁的元器件名称（型号优先，无型号用器件名）；',
    'model：型号，无则空字符串；',
    'package：封装（如 0603、SOT-23、QFN-32），未知空字符串；',
    'parameters：关键参数（阻值/容值/耐压/精度等），未知空字符串；',
    'supplier：供应商或店铺名，未知空字符串；',
    'category：必须从下面给出的分类列表中选一个。',
    `可用分类：${categories.join('、')}`,
    '仅输出一个 JSON 对象，形如 {"items":[...]}，items 数组顺序必须与输入一致，不要输出任何解释文字。',
  ].join('\n');

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify({ items: inputs }) },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`AI 接口调用失败（${response.status}）：${text.slice(0, 200)}`);
  }

  const data = await response.json();
  const content: string = data?.choices?.[0]?.message?.content ?? '';
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('AI 返回的不是有效 JSON，请重试。');
  }
  const items = Array.isArray(parsed.items) ? (parsed.items as Record<string, unknown>[]) : [];

  return inputs.map((input, index) => {
    const item = items[index] ?? {};
    return {
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : input.name,
      model: typeof item.model === 'string' ? item.model.trim() : '',
      category:
        typeof item.category === 'string' && categories.includes(item.category) ? item.category : '',
      package: typeof item.package === 'string' ? item.package.trim() : '',
      parameters: typeof item.parameters === 'string' ? item.parameters.trim() : '',
      supplier: typeof item.supplier === 'string' ? item.supplier.trim() : '',
    };
  });
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function chatWithAi(messages: ChatMessage[], inventoryContext: string): Promise<string> {
  const config = getAiConfig();
  if (!config.isConfigured) {
    throw new Error('请先配置 AI（API Key / 地址 / 模型）。');
  }

  const system = [
    '你是「物料仓库」的 AI 助手，负责回答用户关于电子元器件库存、BOM 缺料、器件选型的问题。',
    '回答用简体中文，简洁、直接、基于数量。',
    '下面是最新仓库数据摘要，回答涉及库存的问题时以它为准，不要编造没有的数据。',
    '如果用户的问题与仓库无关，可以正常回应。',
    '',
    '仓库数据摘要：',
    inventoryContext,
  ].join('\n');

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.3,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`AI 接口调用失败（${response.status}）：${text.slice(0, 200)}`);
  }

  const data = await response.json();
  return data?.choices?.[0]?.message?.content ?? '（AI 没有返回内容）';
}

export interface AiModelInfo {
  id: string;
  ownedBy: string;
}

/** 拉取 OpenAI 兼容接口的模型列表；可传入未保存的表单值做预检。 */
export async function fetchAvailableModels(override?: {
  apiKey?: string;
  baseUrl?: string;
}): Promise<AiModelInfo[]> {
  const config = getAiConfig();
  const apiKey = (override?.apiKey ?? config.apiKey).trim();
  const baseUrl = normalizeAiBaseUrl(override?.baseUrl ?? config.baseUrl);
  if (!apiKey) throw new Error('请先填写 API Key。');
  if (!baseUrl) throw new Error('请先填写接口地址。');

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
  } catch {
    throw new Error('无法连接接口地址，请检查地址是否正确、服务是否已启动、CORS 是否允许当前页面。');
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`获取模型失败（${response.status}）：${text.slice(0, 160) || response.statusText}`);
  }

  const data = await response.json();
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .map((item: Record<string, unknown>) => ({
      id: typeof item.id === 'string' ? item.id : '',
      ownedBy: typeof item.owned_by === 'string' ? item.owned_by : '',
    }))
    .filter((item: AiModelInfo) => Boolean(item.id))
    .sort((a: AiModelInfo, b: AiModelInfo) => a.id.localeCompare(b.id));
}

export async function testAiConnection(): Promise<string> {
  const models = await fetchAvailableModels();
  if (models.length === 0) {
    return '连接成功，但该接口没有返回任何模型，请手动填写模型名。';
  }
  return `连接成功，可用模型 ${models.length} 个。`;
}