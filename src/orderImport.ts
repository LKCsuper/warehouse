import type * as XLSX from 'xlsx';

export type OrderSource = 'taobao' | 'pinduoduo';

export interface ParsedOrderRow {
  source: OrderSource;
  orderSn: string;
  orderDate: string;
  status: string;
  shop: string;
  name: string;
  model: string;
  spec: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  url: string;
}

export interface OrderImportCandidate {
  key: string;
  name: string;
  model: string;
  spec: string;
  package: string;
  parameters: string;
  supplier: string;
  category: string;
  kind: 'component' | 'tool' | 'mechanical';
  quantity: number;
  orderCount: number;
  totalAmount: number;
  unitPrice: number;
  latestDate: string;
  latestStatus: string;
  shops: string[];
  urls: string[];
  orderSns: string[];
  matchStatus: 'new' | 'exists';
}

interface CategoryRule {
  category: string;
  kind: OrderImportCandidate['kind'];
  keywords: string[];
}

const RULES: CategoryRule[] = [
  { category: '元件 / 电容', kind: 'component', keywords: ['电容', '瓷片', '电解电容', '钽电容', '电容本'] },
  { category: '元件 / 电阻', kind: 'component', keywords: ['电阻', '电阻本', '电阻器', '电位器', '排阻'] },
  { category: '元件 / 电感', kind: 'component', keywords: ['电感', '磁珠', '一体成型', '扼流圈', '色环电感'] },
  { category: '元件 / TVS与静电保护', kind: 'component', keywords: ['tvs', 'esd', '静电保护', '压敏电阻'] },
  { category: '元件 / 二极管', kind: 'component', keywords: ['二极管', '稳压管', '整流', '肖特基', '快恢复'] },
  { category: '元件 / 三极管', kind: 'component', keywords: ['三极管', 'mos管', 'mosfet', '场效应管', 'igbt', '场管'] },
  { category: '元件 / LED', kind: 'component', keywords: ['led', '发光二极管', '灯珠'] },
  { category: '元件 / 晶振与谐振器', kind: 'component', keywords: ['晶振', '晶体', '谐振器', '振荡器', '无源晶振', '有源晶振'] },
  { category: '元件 / 保险丝', kind: 'component', keywords: ['保险丝', '熔断', '自恢复保险'] },
  { category: '元件 / 射频天线', kind: 'component', keywords: ['天线'] },
  { category: '芯片 / 微控制器', kind: 'component', keywords: ['stm32f', 'gd32', '单片机', '微控制器', 'mcu芯片', '主控芯片'] },
  { category: '芯片 / 通信与接口', kind: 'component', keywords: ['ch340', 'pl2303', 'cp2102', 'ft232', 'max3232', 'max485', 'rs232芯片', 'usb转ttl芯片'] },
  { category: '芯片 / 存储器', kind: 'component', keywords: ['存储芯片', 'flash芯片', 'eeprom', 'w25q', '内存颗粒'] },
  { category: '芯片 / 电源管理', kind: 'component', keywords: ['ldo', '稳压芯片', '电源芯片', '降压芯片', '升压芯片', 'tps', 'mp23'] },
  { category: '模块 / 开发板', kind: 'component', keywords: ['开发板', '最小系统', '核心板', '学习板', '实验板', '转接板', '下载器', '仿真器', 'st-link', 'jlink', '烧录', '烧写', '下载线', '串口模块', '小板', '转ttl', '转232', '转485', '转换器', '刷机线', '调试器'] },
  { category: '模块 / 无线通信', kind: 'component', keywords: ['nrf24', 'lora', '蓝牙模块', 'wifi模块', 'zigbee', 'esp8266', 'esp32', 'esp-01', '无线模块', '无线收发'] },
  { category: '模块 / 卫星定位', kind: 'component', keywords: ['gps', '北斗', 'gnss', '定位模块', '导航模块'] },
  { category: '模块 / 传感器', kind: 'component', keywords: ['传感器', 'bmp', 'mpu-6050', 'mpu6050', '陀螺仪', '加速度', '气压', '温湿度', 'aht20', 'sht', 'mlx', '光敏', '霍尔'] },
  { category: '模块 / 显示与蜂鸣器', kind: 'component', keywords: ['tft', 'oled', 'lcd', '显示屏', '彩屏', '蜂鸣器', '蜂蜜器', '数码管'] },
  { category: '模块 / 存储卡与读写板', kind: 'component', keywords: ['sd卡', 'tf卡', '内存卡', '存储卡', '读卡', '读写模块', '卡套'] },
  { category: '模块 / 电源与降压板', kind: 'component', keywords: ['降压模块', '升压模块', 'dc-dc', 'dcdc', 'dc-dc模块', '电源模块', 'buck', 'boost', '稳压模块', '充电模块'] },
  { category: '动力 / 电机与舵机', kind: 'component', keywords: ['电机', '马达', '无刷', '有刷', '步进', '舵机', '微型电机'] },
  { category: '动力 / 电调与驱动板', kind: 'component', keywords: ['电调', '驱动板', '驱动模块', 'foc', 'esc无刷'] },
  { category: '动力 / 编码器与磁铁', kind: 'component', keywords: ['编码器', '磁编码', '径向磁铁', '磁环'] },
  { category: '机械 / 轴承', kind: 'mechanical', keywords: ['轴承', '滚珠'] },
  { category: '机械 / 同步带与滚针', kind: 'mechanical', keywords: ['同步带', '皮带', '滚针', '同步轮'] },
  { category: '机械 / 结构件与夹具', kind: 'mechanical', keywords: ['螺丝', '螺母', '铜柱', '角码', '垫片', '支架', '结构件', '连接件', '减震柱', '铝柱', '隔离柱', '机箱'] },
  { category: '连接 / USB接口', kind: 'component', keywords: ['usb座', 'usb接口', 'micro usb', 'type-c', 'typec', 'usb头'] },
  { category: '连接 / 排针与插座', kind: 'component', keywords: ['排针', '排母', '排线', '杜邦线', '跳线', '面包线', '排座', '接插件排'] },
  { category: '连接 / 接线端子', kind: 'component', keywords: ['端子', '连接器', '插头', '插座', '线束', '测试线', '鳄鱼夹', 'xt60', 'xt30', 'xh2.54', 'ph2.0', 'gh1.25', 'dc5.5', 'dc5521', 'dc5525', '接线', '对接线', '公母头'] },
  { category: '连接 / 按键与开关', kind: 'component', keywords: ['按键', '轻触开关', '按钮', '拨动开关', '船型开关', '微动开关', '按键开关'] },
  { category: '工装 / 焊接与装配工具', kind: 'tool', keywords: ['烙铁', '焊台', '热风枪', '镊子', '植锡', '返修', '预热台', '拆焊', '螺丝刀', '扳手', '套筒', '批头', '电钻', '内六角', '剥线钳', '压线钳', '元件盒', '零件盒', '物料盒', '收纳盒', '焊台夹具', '放大镜', '工作台'] },
  { category: '工装 / 焊接与维护耗材', kind: 'tool', keywords: ['焊锡', '助焊', '洗板水', '吸锡', '锡浆', '锡膏', '焊接练习', '焊接实训', '胶带', '绝缘胶', '热缩管', '扎带', '螺丝胶', '密封胶', '导热硅脂', '清洗海绵', '酒精瓶', '防静电', '铜丝', '铜线', '焊锡丝', '松香'] },
  { category: '工装 / 测量与检查', kind: 'tool', keywords: ['万用表', '示波器', '游标卡尺', '卡尺', '电笔', '直尺', '测温', '显微镜', '测速', '测距仪', '逻辑分析仪'] },
  { category: '工装 / 3D打印机', kind: 'tool', keywords: ['3d打印机', '3d打印件'] },
  { category: '工装 / 打印耗材', kind: 'tool', keywords: ['pla耗材', 'abs耗材', '树脂耗材', '打印耗材', '3d打印耗材'] },
];

/** 命中任一规则则归类；未命中返回 null（视为非物料）。 */
export function classifyOrderItem(text: string): { category: string; kind: OrderImportCandidate['kind'] } | null {
  const hay = text.toLowerCase();
  for (const rule of RULES) {
    if (rule.keywords.some((keyword) => hay.includes(keyword))) {
      return { category: rule.category, kind: rule.kind };
    }
  }
  return null;
}

/** 退款/取消/关闭等状态应排除。 */
export function isExcludedStatus(status: string): boolean {
  const s = (status || '').trim();
  if (!s) return false;
  return /退款|取消|关闭|售后/.test(s);
}

const INVALID_MODELS = new Set(['暂无', '无', '默认', '其他', 'other', 'none', 'null', '未知']);

/** 从“型号/款式”里取有效型号；无效占位或营销文本则回退到商品名称。 */
function normalizeModel(model: string, fallbackName: string): { name: string; model: string } {
  const raw = (model || '').trim();
  const firstSegment = (raw.split(/[；;]/)[0] || '').trim();
  const valid =
    firstSegment &&
    !INVALID_MODELS.has(firstSegment.toLowerCase()) &&
    !/含普票|开票|发票|清单/.test(firstSegment);
  if (valid) {
    return { name: firstSegment, model: firstSegment };
  }
  return { name: fallbackName.trim(), model: '' };
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/[¥￥,\s]/g, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseDate(value: unknown): string {
  const s = String(value ?? '').trim();
  return s.slice(0, 10);
}

function parsePddJson(text: string): { source: OrderSource; rows: ParsedOrderRow[] } {
  const data = JSON.parse(text);
  const orders = Array.isArray(data) ? data : data.orders ?? [];
  const rows: ParsedOrderRow[] = [];
  for (const order of orders) {
    const goods = Array.isArray(order.goods) && order.goods.length > 0 ? order.goods : [order];
    for (const item of goods) {
      const name = String(item.name ?? order.name ?? '');
      const spec = String(item.spec ?? order.spec ?? '');
      if (!name) continue;
      rows.push({
        source: 'pinduoduo',
        orderSn: String(order.order_sn ?? order.orderSn ?? ''),
        orderDate: parseDate(order.order_date ?? order.orderDate ?? order.order_time ?? ''),
        status: String(order.status ?? order.order_status ?? ''),
        shop: String(order.shop_name ?? order.shop ?? ''),
        name,
        model: '',
        spec,
        quantity: toNumber(item.quantity ?? order.quantity),
        unitPrice: toNumber(item.unit_price ?? order.unit_price),
        amount: toNumber(order.order_amount ?? order.amount),
        url: String(item.goods_url ?? order.order_url ?? order.goodsUrl ?? ''),
      });
    }
  }
  return { source: 'pinduoduo', rows };
}

interface SheetRecord {
  [key: string]: unknown;
}

function pick(source: SheetRecord, keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value).trim();
    }
  }
  return '';
}

function parseSheet(records: SheetRecord[]): { source: OrderSource; rows: ParsedOrderRow[] } {
  const first = records[0] ?? {};
  const hasModelStyle = Object.keys(first).some((key) => key.includes('型号款式'));
  const hasSpec = Object.keys(first).some((key) => key.includes('规格'));
  const isTaobao = hasModelStyle;
  const isPdd = !isTaobao && hasSpec;

  const rows: ParsedOrderRow[] = [];
  for (const record of records) {
    if (isTaobao) {
      const name = pick(record, ['商品名称', '名称']);
      if (!name) continue;
      rows.push({
        source: 'taobao',
        orderSn: pick(record, ['订单号']),
        orderDate: parseDate(pick(record, ['订单提交时间', '下单时间', '下单日期'])),
        status: pick(record, ['订单状态', '状态']),
        shop: pick(record, ['店铺名称', '店铺', '店铺名']),
        name,
        model: pick(record, ['型号款式', '型号']),
        spec: pick(record, ['型号款式', '规格']),
        quantity: toNumber(pick(record, ['商品数量', '数量'])),
        unitPrice: toNumber(pick(record, ['商品金额', '单价'])),
        amount: toNumber(pick(record, ['实付金额', '订单金额', '实付'])),
        url: pick(record, ['商品链接', '链接']),
      });
    } else if (isPdd) {
      const name = pick(record, ['商品名称', '名称']);
      if (!name) continue;
      rows.push({
        source: 'pinduoduo',
        orderSn: pick(record, ['订单号']),
        orderDate: parseDate(pick(record, ['下单日期', '下单时间', '订单时间'])),
        status: pick(record, ['订单状态', '状态']),
        shop: pick(record, ['店铺', '店铺名称']),
        name,
        model: pick(record, ['型号']),
        spec: pick(record, ['规格']),
        quantity: toNumber(pick(record, ['数量', '商品数量'])),
        unitPrice: toNumber(pick(record, ['单价(元)', '单价'])),
        amount: toNumber(pick(record, ['订单金额(元)', '订单金额', '实付金额'])),
        url: pick(record, ['商品链接', '链接']),
      });
    }
  }
  return { source: isTaobao ? 'taobao' : 'pinduoduo', rows };
}

export async function parseOrderFile(file: File): Promise<{ source: OrderSource; rows: ParsedOrderRow[] }> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) {
    return parsePddJson(await file.text());
  }

  const isCsv = name.endsWith('.csv');
  const data = isCsv ? await file.text() : await file.arrayBuffer();
  const XLSXModule = await import('xlsx');
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSXModule.read(data, { type: isCsv ? 'string' : 'array' });
  } catch {
    throw new Error('无法解析订单文件，请确认是淘宝/拼多多导出的 xlsx、csv 或 json。');
  }
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('订单文件为空。');
  const records = XLSXModule.utils.sheet_to_json<SheetRecord>(sheet, { defval: '' });
  return parseSheet(records);
}

/** 把已解析的订单行筛选、排除退款/取消、去重，并标注与仓库的重复情况。 */
export function buildOrderCandidates(
  rows: ParsedOrderRow[],
  existingKeys: Set<string>,
): OrderImportCandidate[] {
  const map = new Map<string, OrderImportCandidate>();

  for (const row of rows) {
    if (!row.name) continue;
    if (isExcludedStatus(row.status)) continue;

    const classification = classifyOrderItem(`${row.name} ${row.spec} ${row.model}`);
    if (!classification) continue;

    const key = `${row.name}|${row.spec}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity += row.quantity;
      existing.orderCount += 1;
      existing.totalAmount += row.amount;
      if (row.orderDate > existing.latestDate) {
        existing.latestDate = row.orderDate;
        existing.latestStatus = row.status;
        existing.unitPrice = row.unitPrice;
      }
      if (row.shop && !existing.shops.includes(row.shop)) existing.shops.push(row.shop);
      if (row.url && !existing.urls.includes(row.url)) existing.urls.push(row.url);
      if (row.orderSn && !existing.orderSns.includes(row.orderSn)) existing.orderSns.push(row.orderSn);
      continue;
    }

    const { name: candidateName, model: candidateModel } = normalizeModel(row.model, row.name);
    const exists =
      existingKeys.has(candidateName) || (candidateModel ? existingKeys.has(candidateModel) : false);
    map.set(key, {
      key,
      name: candidateName,
      model: candidateModel,
      spec: row.spec,
      package: '',
      parameters: row.spec,
      supplier: row.shop || '',
      category: classification.category,
      kind: classification.kind,
      quantity: row.quantity,
      orderCount: 1,
      totalAmount: row.amount,
      unitPrice: row.unitPrice,
      latestDate: row.orderDate,
      latestStatus: row.status,
      shops: row.shop ? [row.shop] : [],
      urls: row.url ? [row.url] : [],
      orderSns: row.orderSn ? [row.orderSn] : [],
      matchStatus: exists ? 'exists' : 'new',
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.kind !== b.kind) {
      const order: Record<OrderImportCandidate['kind'], number> = { component: 0, mechanical: 1, tool: 2 };
      return order[a.kind] - order[b.kind];
    }
    return b.quantity - a.quantity;
  });
}