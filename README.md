# Douyin Search Studio

基于抖音官方 [`douyin-open-cli`](https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/douyin-open-cli-installation-guide.md) 驱动的本地高速抖音搜索与页内播放工作台。零第三方重依赖（纯 Node.js 原生 HTTP + 现代原生 ES Modules 前端），开箱即用。

## 界面预览

### 首屏自动加载 & 多维筛选工作台
![Douyin Search Studio 主界面](docs/screenshots/home-search.png)

### 客户端毫秒级赞数精筛（`≥ 1k` 实时过滤）
![按点赞数实时精筛](docs/screenshots/filtered-likes.png)

---

## 核心特性

- **开箱自动加载 & 无限续载**
  - 打开页面即按默认条件自动拉取首屏结果，无需手动触发。
  - 底部集成 `IntersectionObserver` 自动续载下一页（自动维护 `cursor` 与 `search_id` 并去重），支持一键开关自动续载。
- **双层多维内容过滤**
  - **服务端原生筛选**：支持 `综合 / 视频 / 图文 / 用户` 四种搜索模式、热度排序（综合 / 最多点赞 / 最新发布）、发布时间窗口（不限 / 24小时内 / 近7天 / 近半年）、视频时长（1分钟以内 / 1–5分钟 / 5分钟以上）以及每页条数。
  - **客户端零延迟二次精筛**：最低点赞数快捷档位（`全部 / ≥100 / ≥1k / ≥1w / ≥10w` + 自定义数字）、结果内关键词秒筛（匹配标题/作者/话题）、本地二次排序（接口顺序 / 赞数降序 / 发布最新）、仅看本地收藏。
- **页内直接播放 + 剧场模式**
  - 点击卡片封面 ▶ 即可在卡片内原地加载抖音开放平台官方嵌入式播放器直接观看，且采用单活播放器策略自动释放旧 `iframe` 内存。
  - 点击「剧场播放」进入沉浸式分栏视图，支持一键调用 `douyin-open-cli video text` 提取视频高质量文案、点击话题标签二次检索、本地收藏及原页直达。
- **高性能与安全设计**
  - **LRU + TTL 内存缓存** + **并发请求去重（In-Flight Deduplication）**，重复查询毫秒级命中（响应头附带 `X-Cache: HIT|MISS` 与 `X-Response-Time-Ms`）。
  - **安全封面/头像代理（`/api/image`）**：严格白名单校验 `*.douyinpic.com` / `*.byteimg.com` 防止 SSRF，同时彻底解决防盗链与 Referrer 裂图问题。
  - **防命令注入与 XSS**：后端全程使用 `execFile` 参数数组调用 CLI，前端所有文本严格 HTML 转义。
  - **效率工具**：搜索历史持久化、一键导出当前筛选结果为 JSON、快捷键 `/` 聚焦搜索框、`Esc` 关闭剧场模式。

---

## 快速开始

### 前置条件

1. **Node.js `>= 20`**（推荐使用 Node 22+）
2. 已安装并登录 **`douyin-open-cli`**：
   ```sh
   # 安装 douyin-open-cli（macOS / Linux）
   tmp_dir="$(mktemp -d)"
   curl --fail --location --proto '=https' --proto-redir '=https' \
     'https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/install.sh' \
     --output "$tmp_dir/install.sh" && sh "$tmp_dir/install.sh"

   # 扫码授权登录
   douyin-open-cli auth login
   ```

### 启动服务

```sh
git clone https://github.com/yanglichuan/douyin-search-studio.git
cd douyin-search-studio
npm start
```

服务默认监听 `http://127.0.0.1:3900`，在浏览器打开即可使用。

### 环境变量配置（可选）

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `3900` | 本地 HTTP 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址 |
| `DOUYIN_OPEN_CLI_BIN` | `~/.local/bin/douyin-open-cli` | `douyin-open-cli` 可执行文件路径 |
| `CLI_TIMEOUT_MS` | `22000` | 单次 CLI 请求超时（毫秒） |
| `CACHE_MAX_ENTRIES` | `120` | LRU 缓存最大条目数 |
| `CACHE_TTL_MS` | `300000` | 缓存过期时间（毫秒，默认 5 分钟） |

---

## 项目结构

```text
douyin-search-studio/
├── docs/screenshots/         # 实测页面截图
├── src/
│   ├── config.js             # 常量与环境变量配置
│   ├── cache/lruCache.js     # 带 TTL 与统计指标的 LRU 缓存
│   ├── cli/
│   │   ├── douyinRunner.js   # execFile 安全封装与并发去重
│   │   └── normalizer.js     # 参数校验与多模式响应归一化
│   ├── server/
│   │   ├── router.js         # REST API + 安全图片代理 + 静态资源路由
│   │   └── index.js          # 服务入口与优雅退出
│   └── public/
│       ├── index.html        # 页面结构
│       ├── styles.css        # 深色玻璃拟态样式与响应式布局
│       └── app.js            # 自动加载、无限续载、双层精筛、页内与剧场播放
└── tests/                    # Node 原生单元测试（缓存 / 归一化 / 路由 / SSRF 防护）
```

## API 接口说明

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/health` | 健康检查与 LRU 缓存命中率统计 |
| `GET /api/auth/status` | 查询本地 `douyin-open-cli` 授权状态（脱敏返回） |
| `GET /api/search` | 代理搜索（支持 `mode`, `keyword`, `count`, `cursor`, `searchId`, `sortType`, `publishTime`, `duration`） |
| `GET /api/video/text?videoId=...` | 提取指定作品的高质量文本文案 |
| `GET /api/image?url=...` | 仅限抖音官方图床白名单的封面/头像代理 |
| `POST /api/cache/clear` | 清空服务端 LRU 缓存 |

## 运行测试

```sh
npm test
```

## License

MIT
