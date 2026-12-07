# LanCam 信令服务

Windows 通过 `/signal` 建立 WebSocket。手机扫码后从同一个 HTTPS 域名的 `/signal/<房间号>/` 打开相机页。服务通过 Windows 已建立的连接向该房间的 LanCam 读取网页和静态资源，并转发配对消息。相机视频由手机通过局域网 UDP 直接传给 Windows。

## 使用 Docker 部署

GitHub Container Registry 提供 `linux/amd64` 和 `linux/arm64` 的版本镜像。将 `.env.example` 复制为 `.env`。用下面的命令生成 `HOST_KEY`，并把结果填入 `.env`。

```sh
docker run --rm node:22-alpine node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

按版本号拉取并启动镜像。

```sh
docker run -d --name lancam-signal --restart unless-stopped --init --read-only \
  --env-file .env -p 127.0.0.1:9080:8080 ghcr.io/keviince/lancam-signal:v0.1.0
```

### 从源码构建

在 `compose.yaml` 所在目录准备好 `.env`，然后构建并启动服务。

```sh
docker compose up -d --build
```

### 配置 HTTPS 反代

默认将容器端口 `8080` 映射到宿主机的 `127.0.0.1:9080`。在同一台主机的 HTTPS 反代上，把信令域名转发到 `http://127.0.0.1:9080`。让反代同时透传 `/signal` 的 WebSocket 升级和 `/signal/` 下的普通 HTTP 请求，保留原始路径。使用手机和 Windows 都信任的 HTTPS 证书。

例如使用 Caddy，在 Caddyfile 中加入以下站点并把域名换成你的实际域名。

```caddyfile
signal.example.com {
    reverse_proxy 127.0.0.1:9080
}
```

如果反代也在 Docker 中，可以把 `lancam-signal` 加入反代的共享 Docker 网络，上游改用 `http://lancam-signal:8080`。

## 使用 Node.js 部署

安装 Node.js 22 或更新版本。执行 `npm ci --omit=dev`，在进程环境中设置 `HOST_KEY` 和 `PORT=9080`，然后执行 `npm start`。服务默认监听 `127.0.0.1`，可通过 `BIND_HOST` 修改。按上面的要求配置 HTTPS 反代。

## 在 Windows 上配对

打开新版 LanCam 的「HTTPS 配对设置」，填写信令域名的 HTTPS 根地址和相同的 `HOST_KEY`。保存后等二维码出现，用与 Windows 在同一局域网的手机扫码。二维码在本次 Windows 应用运行期间有效，分享时只发给要配对的设备。

升级已有部署时，更新 Windows 应用和信令服务，再从 Windows 获取新的二维码。

在 Windows 上从 `Build.ps1` 所在目录执行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\Build.ps1`，可生成 `dist/LanCam-Signal-Docker.zip`。

## 发布新版本

向仓库推送一个新版本标签会触发 GitHub Actions，构建并向 GitHub Container Registry 推送同名的镜像标签。

```sh
git tag v0.1.1
git push origin v0.1.1
```

如果需要重跑已有标签，可在仓库的 **Actions → Publish Docker image → Run workflow** 中填入版本号。
