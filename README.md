# 物料仓库管理

一个用于管理个人物料 / 元器件库存的桌面应用，支持本地缓存、Tauri 本地备份（含自定义目录持久化）和华为云 OBS 对象存储备份。

![物料仓库界面预览（演示数据）](docs/ui-overview.png)

## 功能特性

- 📦 物料管理：添加、编辑、复制、删除、详情查看
- 🔎 关键词搜索：名称、型号、分类、封装、参数、供应商、项目、位置、备注
- 🧭 分类与位置：支持自定义分类、仓位、项目及拖拽排序
- 📊 库存管理：快捷 +1 / -1、入库/出库/盘点弹窗、低库存预警
- 📎 资料链接：支持购买链接、规格书链接、图片上传与预览（`obs://` 签名缓存）
- 🧾 备份导出：自动生成本地 `warehouse-backup.json` 与 `warehouse-backup.xls`，支持导入恢复
- 🌐 OBS 云同步：支持对象存储（OBS）直接上传/下载快照与图片
- 💻 桌面应用：基于 Tauri 的原生桌面体验（内置 Rust 备份命令支持自定义目录跨重启读写）
- 🖥️ 界面体验：响应式侧边栏、库存概览、卡片/表格双视图、备份与同步抽屉、深浅主题，支持 `/` 或 `Ctrl/Cmd + K` 快捷搜索

## 技术栈

- React + TypeScript + Vite
- Tauri 桌面应用
- 华为云 OBS 对象存储（JSON 快照与物料图片）
- @dnd-kit 拖拽排序

## 仓库目录说明

- `src/types.ts`：核心数据结构、常量与环境标记
- `src/storage.ts`：快照序列化、时间戳比较、Excel HTML 导出/导入解析、本地备份读写与串行持久化队列
- `src/obs.ts`：OBS 配置、HMAC-SHA1 签名、签名 URL 缓存、图片/快照上传下载与外部链接打开
- `src/modals.tsx`：物料图片组件与各独立状态弹窗（表单、库存调整、OBS 配置、详情、预览、名称输入）
- `src/App.tsx`：主应用状态编排、统计筛选、侧边栏、卡片/表格视图与操作日志
- `src/index.css`：样式与暗色主题
- `src-tauri/src/main.rs`：Tauri 入口与自定义备份读写命令
- `tests/warehouse.test.ts`：核心备份/时间戳/队列/OBS 签名缓存单元测试

## 运行与开发

### 1. 安装依赖

```bash
npm install
```

### 2. 运行单元测试

```bash
npm test
```

### 3. 本地开发模式

```bash
npm run dev
```

桌面应用模式：

```bash
npm run tauri dev
```

### 4. 构建生产版

```bash
npm run build
```

桌面发行版：

```bash
npm run tauri build
```

## OBS 对象存储备份（可选）

点击侧边栏底部的同步状态卡片或顶栏的同步状态按钮，在“备份与同步”面板中选择“云端设置”后填写：

- OBS Endpoint（如 `obs.cn-north-4.myhuaweicloud.com`）
- OBS Bucket
- JSON 对象路径（默认 `warehouse/warehouse-backup.json`）
- Access Key ID / Secret Access Key

注意：
- 桶 CORS 至少需允许 `GET`、`PUT`、`HEAD` 与 `Content-Type`。
- AK/SK 保存在本机 `localStorage`，**强烈建议使用仅限该桶/该前缀读写权限的 IAM 子账号 AK/SK**。
- WebCrypto 签名需要安全上下文（桌面版、`localhost` 或 `HTTPS`）。

## 本地备份目录

桌面版默认在应用数据目录 `backups/` 下生成 `warehouse-backup.json` 和 `warehouse-backup.xls`，也可通过“修改备份位置”指定任意本地目录（通过 Tauri Rust 命令读写，重启后依然有效）。
