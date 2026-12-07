# LanCam 信令服务

**中文** · [English](README.en.md) · [Docker 镜像](https://github.com/users/Keviince/packages/container/package/lancam-signal)

用手机当 Windows 摄像头时，这个服务给手机提供扫码入口，并帮手机和电脑配对。手机在浏览器里打开相机，Windows 上的 LanCam 把画面提供给会议或采集软件。

```mermaid
flowchart LR
    Phone["手机浏览器"] <-->|网页与配对| Signal["HTTPS 信令服务"]
    Signal <-->|网页文件与配对| Windows["Windows 上的 LanCam"]
    Phone ==>|局域网视频| Windows
```

手机从信令域名打开网页，网页文件由 Windows 上的 LanCam 提供。配对完成后，手机把视频直接传给同一局域网内的 Windows。使用手机和 Windows 都信任的 HTTPS 域名时，手机无需安装 LanCam 的本地证书。

## 开始之前

- 一台装有 Docker 和 Docker Compose 的服务器或小主机。镜像支持 Linux 的 `amd64` 和 `arm64`。
- 一个手机和电脑都能打开的 HTTPS 域名，例如 `signal.example.com`。下文用 Nginx 把这个域名的请求转发给 Docker。
- 一台已安装新版 LanCam 的 Windows 11 电脑，以及一部能和电脑在局域网内互通的手机或平板。

## 部署并扫码

### 1. 生成配对密钥

在 Docker 主机上的终端执行下面的命令。它会输出一串 64 位十六进制字符。

```sh
docker run --rm node:22-alpine node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

在当前目录创建纯文本文件 `.env`，把生成的内容填在等号后面。这串密钥稍后还要填入 Windows 上的 LanCam。

```dotenv
HOST_KEY=在这里粘贴刚生成的密钥
```

### 2. 用 Docker Compose 启动信令容器

下载 [compose.image.yaml](compose.image.yaml)，放在 `.env` 同一个目录里。打开终端进入该目录，运行下面的命令。Compose 会从 GitHub 下载镜像并在后台启动。

```sh
docker compose -f compose.image.yaml up -d
docker compose -f compose.image.yaml ps
```

看到容器状态为 `Up` 后，默认可从 Docker 主机的 `127.0.0.1:9080` 访问服务。配置默认使用 `v0.1.0`，要使用其他镜像版本，可在 `.env` 中设置 `LANCAM_SIGNAL_VERSION` 后再次运行启动命令。 [查看镜像版本](https://github.com/users/Keviince/packages/container/package/lancam-signal)

### 3. 用 Nginx 接入 HTTPS 域名

将域名解析到 Nginx 主机，准备好手机和 Windows 都信任的证书，并让两端能访问该主机的 TCP 443 端口。把下面的示例保存为 `/etc/nginx/conf.d/lancam-signal.conf`，前提是主配置在 `http` 块内加载了这个目录。将 `signal.example.com` 和两个证书文件路径改成你的实际值。 [Nginx HTTPS 配置](https://nginx.org/en/docs/http/configuring_https_servers.html)

```nginx
map $http_upgrade $lancam_connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 443 ssl;
    server_name signal.example.com;

    ssl_certificate     /etc/letsencrypt/live/signal.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/signal.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:9080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $lancam_connection_upgrade;
        proxy_read_timeout 120s;
    }
}
```

在 Nginx 主机上检查并重新加载配置。

```sh
sudo nginx -t
sudo nginx -s reload
```

这个配置将 `/signal` 的 WebSocket 和 `/signal/` 下的网页请求转发给同一个容器，并保留原始路径。如果 Nginx 也在 Docker 里，让两个容器加入同一个 Docker 网络，再把 `proxy_pass` 的地址改成 `http://lancam-signal:8080`。 [Nginx WebSocket 转发](https://nginx.org/en/docs/http/websocket.html)

### 4. 在 Windows 上配对

1. 打开 LanCam 的 **HTTPS 配对设置**，填写信令域名的根地址，例如 `https://signal.example.com`，以及第 1 步生成的 `HOST_KEY`。
2. 点 **保存并连接**。出现二维码后，用和电脑在同一局域网的手机扫码。
3. 在网页上允许相机访问，选择空闲通道并开始共享。在 Windows 的会议或采集软件里选择对应的 LanCam 虚拟摄像头。

## 常见问题

| 遇到的问题 | 可以先检查 |
| --- | --- |
| Windows 一直显示正在连接 | 确认容器在运行、Windows 能访问 HTTPS 域名、反代支持 `/signal` 的 WebSocket 升级，并检查两边填的密钥是否一致。 |
| 手机扫码后打不开网页 | 确认 Windows 上的 LanCam 仍在运行。重启过 LanCam 时，请扫新二维码。也检查反代是否转发了 `/signal/` 后面的完整路径。 |
| 网页打开了，但 Windows 没有画面 | 检查浏览器的相机权限，并确认手机和 Windows 可以在局域网内互相访问。访客 Wi-Fi 可能会隔离设备。 |

## 其他运行方式

<details>
<summary>用 docker run 启动已发布镜像</summary>

在 `.env` 所在目录运行下面的命令，然后从第 3 步配置 HTTPS。

```sh
docker run -d --name lancam-signal --restart unless-stopped --init --read-only --env-file .env -p 127.0.0.1:9080:8080 ghcr.io/keviince/lancam-signal:v0.1.0
```

</details>

<details>
<summary>用 Docker Compose 从源码构建</summary>

在 `compose.yaml` 所在目录按第 1 步准备好 `.env`，然后运行下面的命令。

```sh
docker compose up -d --build
```

接下来从第 3 步配置 HTTPS。

</details>

<details>
<summary>直接用 Node.js 运行</summary>

安装 Node.js 22 或更新版本。在项目目录执行 `npm ci --omit=dev`。为进程设置 `HOST_KEY` 和 `PORT=9080` 后，执行 `npm start`。服务默认监听 `127.0.0.1`，可用 `BIND_HOST` 修改。接下来从第 3 步配置 HTTPS。

</details>
