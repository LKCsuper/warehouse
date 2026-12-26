# 物料仓库管理

个人自用的电子元器件 / 物料库存管理系统。网页版开箱即用，桌面版基于 Tauri；数据默认存在本机浏览器，可选华为云 OBS 做跨设备同步。内置**淘宝 / 拼多多订单导入**、**AI 智能识别与问答**、**分类树**与**大列表分页**。

![物料仓库界面预览](docs/ui-overview.png)

---

## 功能特性

### 库存管理

- 物料的新增、编辑、复制、删除、详情查看
- 快捷 `+1` / `-1`，以及入库、出库、盘点三种调整方式
- 低库存阈值与缺货预警，按「需要关注」「缺货」「无位置」「无图片」「无规格书」「无购买链接」快速筛选
- 卡片视图与表格视图双模式，支持拖拽排序、上下移动

### 分类与位置

- 分类采用「大类 / 子类」两级命名（如 `元件 / 电容`），侧边栏按大类**折叠分组**展示，子类自动去掉大类前缀
- 支持新增、重命名、删除分类与位置，拖拽调整顺序
- **双击子类重命名**；**双击大类标题重命名整个大类**（该大类下所有子类前缀与所属物料会一起更新）
- 位置可自定义，电阻本 / 电容本这类整本物料可直接用「本」作为位置

### 批量导入订单

- 一键导入**淘宝**和**拼多多**导出的订单文件，自动识别来源
- 按关键词规则筛选出电子元器件、模块、机械结构件与工装耗材，**自动排除**退款、取消、关单以及食品 / 服装 / 护肤等非物料
- 同名称 + 同规格自动合并，统计数量、单数与最近购买时间
- 仓库里已存在的型号标记为「已存在」并默认不勾选，避免重复入库
- 导入前可逐项勾选、预览建议分类，导入后自动补入缺失分类

### AI 能力（可选）

接入任意 OpenAI 兼容接口（默认 DeepSeek）：

- **物料识别**：新增 / 编辑物料时一键补全分类、型号、封装、参数、供应商
- **订单批量识别**：订单导入预览页对整批候选器件重新分类
- **库存问答**：右下角聊天框，回答会带上当前仓库实时摘要（总数、缺货数、各分类数量等），可问「0603 电容还有多少」「现在缺哪些料」

### 备份与同步

- 自动保存到浏览器 `localStorage`，刷新不丢
- 一键导出备份（`.xls`，内含可回读的 JSON），支持导入恢复
- 桌面版在应用数据目录生成 `warehouse-backup.json` 与 `warehouse-backup.xls`，可自定义目录
- 可选华为云 OBS 作为云端快照，多设备按 `saved_at` 时间戳自动取新，不会用旧备份覆盖新数据
- 支持把物料图片同步到 OBS，签名 URL 带缓存

### 界面

- 响应式侧边栏、库存概览指标卡、深浅双主题
- 大列表分页：表格每页 120 行、卡片每页 96 张，数千条物料也不卡
- `/` 或 `Ctrl/Cmd + K` 聚焦搜索框，`Esc` 清空并失焦

---

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | React 18 + TypeScript + Vite |
| 桌面 | Tauri 1.6（Rust） |
| 拖拽 | @dnd-kit |
| 表格解析 | SheetJS（xlsx，按需动态加载） |
| 云端 | 华为云 OBS（HMAC-SHA1 签名，快照 + 图片） |
| 存储 | 浏览器 `localStorage` + 本地备份文件 |

---

## 快速开始

### 网页版（推荐先跑这个）

```bash
npm install
npm run dev          # http://127.0.0.1:1420
```

生产构建：

```bash
npm run build        # 输出 dist/
npm run preview
```

### 桌面版

```bash
npm run tauri dev    # 开发调试
npm run tauri build  # 打包发行版
```

> OBS 签名依赖 WebCrypto，需要安全上下文（`localhost` 或 HTTPS）。直接以 `file://` 打开构建产物会缺少签名能力。

---

## 订单导入

支持格式：

| 平台 | 格式 | 说明 |
|---|---|---|
| 淘宝 | `.xlsx` | 需含「商品名称」「型号款式」等列 |
| 拼多多 | `.json` / `.csv` / `.xlsx` | `orders.json` 优先，兼容 csv / xlsx 导出 |

操作路径：顶部工具栏 **导入订单** → 选文件 → 预览勾选 → 导入选中。

规则说明：

- 退款 / 取消 / 关单（状态含「退款」「取消」「关闭」「售后」）直接跳过
- 未命中任何器件关键词的条目视为非物料，不进入候选列表
- 分类按关键词规则初判，可点「✨ AI 识别分类」让大模型重新判定
- 淘宝「型号款式」常含「暂无」「含普票」等噪声，会自动回退到商品名称

---

## AI 配置

入口：左下角云备份卡片 → **AI 设置**（聊天框底部也有「去配置 AI」直达）。

需要填三项：

| 项 | 示例 |
|---|---|
| API Key | `sk-...` |
| 接口地址 | `https://api.deepseek.com`，或任意兼容网关（如自建中转 `http://127.0.0.1:8400/v1`） |
| 模型名 | `deepseek-chat`，或网关上实际提供的模型 ID |

- 点「测试连接」会请求 `{baseUrl}/models` 验证
- 识别能力要求接口支持 `response_format: json_object`，不支持时可能返回非 JSON
- 走自建中转时，**中转必须处于运行状态**，否则会提示接口调用失败

---

## 备份、同步与多设备

### 本地

- 每次改动写入 `localStorage`，同时刷新 `snapshot_saved_at`
- 导出得到 `warehouse-backup-YYYY-MM-DD.xls`（HTML 表格 + 内嵌 JSON），导入时可读回
- 导入前会保留上一份快照，可「恢复上次本机快照」

### 云端（OBS，可选）

配置项：Endpoint、Bucket、JSON 对象路径（默认 `warehouse/warehouse-backup.json`）、Access Key ID / Secret Access Key。

- 桶 CORS 至少允许 `GET`、`PUT`、`HEAD` 与 `Content-Type`
- 启动时比对远端与本地 `saved_at`，**只有远端更新才会覆盖本地**
- 因此换设备 / 换域名后，先确保云端快照是最新的，再打开页面即可自动拉齐

> ⚠️ 云端快照只包含 `materials / categories / locations / projects / operation_logs`，**不包含任何密钥**。

---

## 数据模型

```ts
interface Material {
  id: number;
  name: string;              // 名称
  model: string;             // 型号
  category: string;          // 分类（「大类 / 子类」字符串）
  package: string;           // 封装
  parameters: string;        // 参数
  supplier: string;
  purchase_price: number;
  purchase_url: string;
  datasheet_url: string;
  photo_url: string;         // 支持 obs:// 引用
  project: string;
  description: string;
  quantity: number;
  low_stock_threshold: number;
  location: string;
  created_at: string;
  updated_at: string;
}
```

快照结构：`{ version, saved_at, materials[], categories[], locations[], projects[], operation_logs[] }`。

---

## 目录结构

```
src/
  types.ts               数据结构、存储键、默认值与环境标记
  storage.ts             快照序列化/解析、Excel 导出导入、本地备份、持久化队列
  obs.ts                 OBS 配置、HMAC-SHA1 签名、签名 URL 缓存、快照与图片上传下载
  categoryTree.ts        分类「大类 / 子类」拆分与分组
  orderImport.ts         订单文件解析、器件筛选、退款排除、去重与重复标记
  ai.ts                  OpenAI 兼容调用：单条识别、批量识别、库存问答
  modals.tsx             表单、库存、详情、预览、OBS 配置等弹窗
  OrderImportModal.tsx   订单导入预览与勾选面板
  AiSetupModal.tsx       AI 配置弹窗
  ChatPanel.tsx          右下角 AI 聊天抽屉
  App.tsx                主状态编排、侧边栏、卡片/表格视图、分页与操作日志
  index.css              样式与深浅主题
src-tauri/
  src/main.rs            Tauri 入口与备份读写命令
tests/
  warehouse.test.ts      备份/时间戳/队列/OBS 签名缓存单元测试
```

---

## 安全说明

- **API Key、OBS AK/SK 只存本机 `localStorage`**，不写入快照、不进备份文件、不进 Git
- 密钥类配置不随 OBS 同步，换设备需重新填写
- 建议为 OBS 使用仅限该桶 / 该前缀读写权限的 IAM 子账号
- 导出的 `.xls` 备份包含完整库存数据（名称、价格、供应商、采购链接），分享前请留意

---

## 常见问题

**物料多了会不会卡？**
表格与卡片都已分页（每页 120 / 96），单页 DOM 规模固定，几千条仍然流畅。若要支持上万条，可再引入虚拟滚动。

**换电脑 / 换域名后数据不见了？**
每个域名（含端口）有独立的 `localStorage`。`localhost:1420`、线上域名、桌面版之间互不共享，请用「导出/导入」或 OBS 同步迁移。OBS 按时间戳取新，迁移前请确认云端是最新的一份。

**分类能不能三级？**
目前是「大类 / 子类」两级，用斜杠分隔；侧边栏按大类折叠，下拉框按大类分组。需要更多层级要改数据结构。

**AI 报接口调用失败？**
依次检查：Key 是否有效、接口地址是否可达（自建中转是否已启动）、模型名是否存在于该网关、接口是否支持 `json_object`。

**OBS 报 CORS 错误？**
桶的跨域规则需允许来源域名、方法 `GET/PUT/HEAD`，以及 `Content-Type` 请求头。

---

## 开发

```bash
npm run dev       # 本地开发
npm run build     # 类型检查 + 构建
npm test          # 单元测试（node --test）
```

未附带开源许可证文件，默认保留所有权利。
