# 噜噜五子棋 · LULU GOMOKU

一个手机端优先的双人实时五子棋 H5。玩家无需注册：创建房间后把链接发给好友，即可在微信或普通浏览器里一起下棋。

噜噜角色源图保存在 client/public/assets/mascot-reference.jpg，去背景后的 3D 透明角色保存在 client/public/assets/lulu-cutout.png。首页、等待页、胜利弹窗和棋盘水印直接展示透明角色，不再带图片白底；棋子仍取角色头部并制作黑白版本。

## 功能

- 创建房间、房间号加入、链接邀请
- 15 × 15 棋盘；黑棋先手；服务端校验回合、坐标、占位、胜负和平局
- Socket.IO 实时同步棋盘与游戏状态
- 快捷表情、悔棋申请与同意/拒绝、结束后再来一局
- 断线状态提示；玩家刷新后使用浏览器保存的身份重新连接
- 不需要账号、数据库、观战或聊天输入框

房间仅存在于服务器内存中。服务器重启会清空房间；离线玩家的座位会保留，以支持刷新重连。每个房间最多两位玩家。

## 环境要求

- Node.js 24+（Netlify Server 当前运行要求；[官方环境要求](https://docs.netlify.com/build/server/configuration/)）
- pnpm 11（项目已声明包管理器版本）

## 本地启动

在项目根目录运行：

~~~sh
pnpm install --ignore-scripts
pnpm dev
~~~

- 前端开发地址： http://localhost:5173
- Socket.IO / Express 服务： http://localhost:3001
- 健康检查： http://localhost:3001/health

开发时 Vite 会把 /socket.io 转发到本机后端。.env.example 可复制为 .env；本地同源开发通常不需要设置 VITE_SERVER_URL。

生产构建与本机启动：

~~~sh
pnpm build
pnpm start
~~~

构建后的 Express 服务同时提供前端静态文件和 Socket.IO 服务，默认监听 3001 端口。通过环境变量 PORT 可更换端口。

## 两名玩家联机测试

1. 启动 pnpm dev，打开 http://localhost:5173。
2. 玩家甲创建房间，点击“复制邀请链接”。
3. 玩家乙用另一个浏览器、无痕窗口或另一台设备打开链接。若在同一台电脑测试，也可以直接输入六位房间号。
4. 两人交替落子，试试快捷表情和悔棋申请；连成五子后，同意再来一局。

运行内置联机与规则自测（先完成一次构建）：

~~~sh
pnpm build
pnpm test:integration
~~~

要从另一台设备访问本地开发版，需让两台设备处在可互访网络中，并在 Vite 配置中允许目标主机或通过临时公网隧道访问。微信内打开使用同一邀请 URL。

## 邀请链接

房间链接形如：

~~~text
https://你的游戏域名/?room=123456
~~~

页面会按链接里的房间号自动加入。也可以在首页手动输入六位房间号。微信内优先点击“复制邀请链接”，再粘贴到好友聊天；支持原生分享菜单的浏览器会显示分享按钮。

## 公网部署

此版本需要长连接 Node.js Web 服务，因为房间和 WebSocket 状态保存在进程内存中。Netlify Server 支持 Node.js 服务和 WebSocket，项目已经加入对应入口及构建设置（`netlify/server/index.ts`、`netlify.toml`）。

### Netlify

将 GitHub 仓库连接到 Netlify 后，Netlify 会按 `netlify.toml` 执行 `pnpm build`，发布 `client/dist`，并启动打包好的 Socket.IO 服务。部署完成后，把 Netlify 提供的 HTTPS 地址发给好友；创建房间后，游戏会生成带房间号的邀请链接。

房间数据保存在单个服务器实例的内存里。实例重启或缩到零后，未结束的房间会清空；重新部署前结束当前对局。

### Render

项目也带有 Render Blueprint（`render.yaml`），可按以下流程创建公网服务：

1. 把整个项目上传到你自己的 GitHub 仓库（不需要上传 `node_modules` 或 `.pnpm-store`）。
2. 在 Render 注册并连接 GitHub，在 Dashboard 选择 **New → Blueprint**，选择该仓库。
3. Render 会读取 `render.yaml`，创建名为 `lulu-gomoku` 的免费 Web Service。部署成功后，在服务页面复制 `onrender.com` 地址，即可分享；每个房间邀请链接会自动使用这个域名。
4. 第一次打开可能需要等待免费服务唤醒；免费服务空闲约 15 分钟后会休眠，首次访问通常需要约一分钟唤醒时间。对局中有 WebSocket 消息时会维持运行。免费方案适合小范围试用，不能保证持续在线。

也可以把服务部署到任意支持常驻 Node.js 和 WebSocket 的主机或容器：

1. 将项目源码部署到服务器，安装 Node.js 和 pnpm。
2. 在项目根目录运行 pnpm install --frozen-lockfile --ignore-scripts、pnpm build。
3. 设置 PORT=3001 并运行 pnpm start。
4. 为服务绑定域名与 HTTPS。若使用 Nginx 等反向代理，需同时转发普通 HTTP 请求和 WebSocket Upgrade 请求。
5. 用 HTTPS 公网地址打开首页，创建房间并把生成的链接发给好友。微信好友点击链接即可加入。

将服务进程设为常驻进程，并在发布新版本或重启服务器前告知玩家：重启会清除当时所有未结束的房间。由于状态在单个 Node 进程的内存里，本版不适用于无状态函数托管或多实例负载均衡。

## 项目结构

~~~text
client/               React、TypeScript、Vite、Tailwind CSS 前端
  public/assets/      提供的角色素材
  src/components/     角色组件
  src/App.tsx         首页、等待页、棋盘与互动流程
  src/styles.css      手机优先视觉与响应式样式
server/               Express、Socket.IO、TypeScript 服务端
  src/game.ts         棋盘、玩家、胜负等状态逻辑
  src/index.ts        Socket.IO 事件及服务端校验
  tests/integration.mjs 两位真实 Socket.IO 客户端的联机与规则检查
shared/protocol.ts    前后端共享的对局类型
~~~
