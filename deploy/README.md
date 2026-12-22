# 部署说明

## 1. 本地构建

```bash
cd app && npm ci && npm run build
cd server && npm ci && npm run build
```

### 贴纸推理资源（构建前必须先准备）

贴纸墙依赖浏览器本地分割模型，构建前需把 ONNX 运行时与模型放进 `app/public/`，否则页面能打开但贴纸功能不可用：

```bash
cd app
npm run prepare:ort        # 复制 ONNX Runtime 的 wasm/mjs 到 public/ort/
npm run fetch:models       # 从 hf-mirror 下载 slimSAM-77（约 34 MB）到 public/models/
npm run build              # Vite 会把 public/ 整体复制进 dist/
```

两个目录都在 `.gitignore` 中，不会提交；服务器上只需上传构建后的 `app/dist/`（其中已含 `ort/` 与 `models/`）。首次访问时浏览器会下载约 35 MB 资源，建议为 `/ort/` 与 `/models/` 开启 gzip/brotli，并设置较长缓存时间（文件名不含哈希，更新模型后需调整缓存或加版本目录）。

上传 `app/dist/` 到服务器 `/var/www/privateoscar/`，上传后端源码、`package.json`、锁文件、`prisma/` 与编译后的 `dist/` 到 `/opt/privateoscar-api/`。不要上传本地 SQLite 测试库或测试图片。

## 2. 准备数据目录和账号

创建专用系统账号及以下目录，并确保该账号只有必要的读写权限：

```text
/var/lib/privateoscar/db/privateoscar.db
/var/lib/privateoscar/uploads/
```

数据库和图片目录都在 Nginx 静态站点目录之外。临时服务器也必须把这两处定期备份到服务器之外，否则释放服务器会永久丢失社区数据。

## 3. 初始化数据库与后端

在 `/opt/privateoscar-api` 安装依赖，并使用生产环境变量执行迁移；迁移完成后可移除开发依赖：

```bash
npm ci
npx prisma migrate deploy
npm prune --omit=dev
```

参考 `privateoscar-api.service.example` 创建 systemd 服务。示例假定 Node.js 位于 `/usr/bin/node`，部署前应按实际路径调整。服务只监听 `127.0.0.1:3100`，不要向公网开放该端口。

## 4. 配置 Nginx 与 HTTPS

参考 `nginx.conf.example`：静态页面继续由 Nginx 托管，`/api/community/` 转发到后端，原有四条豆瓣代理保持不变。单张 JPEG 限制为 25 MB，Nginx 的 multipart 请求体限制设为 27 MB。转发 `/api/community/` 时请保留 `proxy_set_header X-Forwarded-For`：后端只信任来自 127.0.0.1 的代理头，用真实客户端 IP 做限流，缺少该头会导致所有访客共享同一限流额度。

贴纸墙还需要：

- 更新后需执行 `npx prisma migrate deploy`（本次新增管理员角色、恢复码、站点事件聚合与访客去重表结构）。
- 确认 `.wasm` 返回 `Content-Type: application/wasm`（新版 Nginx 的 mime.types 已包含；旧版需在 `http` 或 `server` 块显式声明 `types { application/wasm wasm; }`）。
- 确认 `/ort/*.mjs` 返回 `Content-Type: application/javascript`（或 `text/javascript`）。旧版 Nginx 的 mime.types 没有 `mjs`，会按 `application/octet-stream` 返回，浏览器动态 import 会报 `Failed to fetch dynamically imported module: https://<域名>/ort/ort-wasm-simd-threaded.asyncify.mjs`，ONNX Runtime 随后报 `no available backend found. ERR: [wasm]`。可在服务器块加 `location ~* \.mjs$ { default_type application/javascript; try_files $uri =404; }`，或在 `/etc/nginx/mime.types` 的 `application/javascript` 行补上 `mjs`，然后 `nginx -t && systemctl reload nginx`。
- 不要为 `/ort/` 或全站开启 `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy`。单线程 WASM 是默认路径，强制隔离头会牵动第三方豆瓣图片的 CORP，且多线程实测不可用。
- 贴纸 PNG 单张上限 8 MB、贴纸画 JPEG 上限 12 MB；如需调整，同步修改 `app/src/shared/sticker.ts` 与 `server/src/stickers.ts` 中的限制。

测试阶段可以使用 IP + HTTP；正式开放注册、上传和点赞前应配置域名与 HTTPS，并保持 `COOKIE_SECURE=true`。

## 5. 更新顺序

1. 备份数据库和上传目录。
2. 构建并上传前端（含 `public/ort/`、`public/models/`）、后端（`cd server && npm ci && npm run build` 产出的 `dist/` 需包含 `admin-cli.js`、`admin.js`、`maintenance.js`）和新的 Prisma migration。
3. 执行 `npx prisma migrate deploy`（升级库会为旧 `SiteEvent` 访客补写 `SiteVisitor`）。
4. 重启 `privateoscar-api`。
5. 首次升级后用命令行给已有账号授予管理员：`npm run admin -- promote <username>`。
6. 检查 `/api/community/health`、海报/贴纸上传、点赞、贴纸库与统计页面。

## 6. 管理后台与数据维护

- 首个管理员用命令行授予：`cd /opt/privateoscar-api && npm run admin -- promote <username>`；其他命令见 `npm run admin -- help`。升级到启用管理员角色的版本后，已有账号默认均为普通用户，需要执行一次 `promote`；本地数据库里的管理员不会随代码上传。`tsx` 已列入生产依赖，执行过 `npm prune --omit=dev` 后命令仍可用。
- 服务启动时与之后每 6 小时自动清理过期会话与按保留策略聚合清理站点事件明细（默认 90 天）；也可管理员账号在「管理」页手动执行，或运行 `npm run admin -- cleanup --days 90`。
- 执行维护或删除用户前先备份数据库与 `uploads/`；清理明细不可恢复。

## 7. 备份

不要直接复制正在写入的 SQLite 主文件。使用 SQLite 的在线备份命令生成一致性快照，再备份快照与整个 `uploads/` 目录。建议每天至少一次，并将副本保存到对象存储或另一台机器。
