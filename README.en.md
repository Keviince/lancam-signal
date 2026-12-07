# LanCam Signal

[中文](README.md) · **English** · [Docker images](https://github.com/users/Keviince/packages/container/package/lancam-signal)

Use your phone as a Windows webcam. The signal service gives your phone a link to the camera page and helps it pair with your computer. Your phone captures the video in its browser, and the LanCam Windows app makes it available to meeting and capture software.

```mermaid
flowchart LR
    Phone["Phone browser"] <-->|Page and pairing| Signal["HTTPS signal service"]
    Signal <-->|Page files and pairing| Windows["LanCam on Windows"]
    Phone ==>|Video over the local network| Windows
```

The phone opens the page on the signal server's domain. LanCam on Windows supplies the page files. After pairing, the phone sends video directly to Windows over the local network. With an HTTPS certificate trusted by both devices, there is no LanCam certificate to install on the phone.

## Before you start

- A server or small computer with Docker and Docker Compose. Images are available for Linux on `amd64` and `arm64`.
- An HTTPS hostname that both the phone and PC can reach, such as `signal.example.com`. The steps below use Nginx to forward requests from that hostname to Docker.
- A Windows 11 PC with an up-to-date LanCam app, and a phone or tablet that can reach the PC over the local network.

## Set up and pair

### 1. Generate a pairing key

Run this command in a terminal on your Docker host. It prints a 64-character hexadecimal key.

```sh
docker run --rm node:22-alpine node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Create a plain text file named `.env` in the current directory. Paste the generated key after the equals sign. You will enter the same key in the Windows app later.

```dotenv
HOST_KEY=paste_your_generated_key_here
```

### 2. Start the signal container with Docker Compose

Download [compose.image.yaml](compose.image.yaml) and put it next to `.env`. Open a terminal in that directory and run the following commands. Compose pulls the published image from GitHub and starts it in the background.

```sh
docker compose -f compose.image.yaml up -d
docker compose -f compose.image.yaml ps
```

When the container is `Up`, the service is available at `127.0.0.1:9080` on the Docker host by default. The configuration uses `v0.1.0`. To use another image version, set `LANCAM_SIGNAL_VERSION` in `.env` and run the startup command again. [Browse image versions](https://github.com/users/Keviince/packages/container/package/lancam-signal)

### 3. Configure HTTPS in Nginx

Point your hostname at the Nginx host, obtain a certificate trusted by the phone and Windows, and make TCP port 443 reachable from both devices. Save the example below as `/etc/nginx/conf.d/lancam-signal.conf` if your main configuration includes that directory inside its `http` block. Replace `signal.example.com` and the two certificate paths with your own. [Nginx HTTPS configuration](https://nginx.org/en/docs/http/configuring_https_servers.html)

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

Check and reload the configuration on the Nginx host.

```sh
sudo nginx -t
sudo nginx -s reload
```

This configuration forwards WebSocket connections at `/signal` and page requests under `/signal/` to the same container and preserves the original paths. If Nginx also runs in Docker, attach both containers to a shared Docker network and change the `proxy_pass` address to `http://lancam-signal:8080`. [Nginx WebSocket proxying](https://nginx.org/en/docs/http/websocket.html)

### 4. Pair in the Windows app

1. Open **HTTPS pairing settings** in LanCam. Enter the base address of the signal service, such as `https://signal.example.com`, and the `HOST_KEY` you generated in step 1.
2. Save and connect. When the QR code appears, scan it with a phone on the same local network as the PC.
3. Allow camera access in the browser, pick an available channel, and start sharing. Select the corresponding LanCam virtual camera in your Windows meeting or capture app.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| LanCam keeps trying to connect | Check that the container is running, Windows can reach the HTTPS hostname, the proxy supports WebSocket upgrades at `/signal`, and both sides use the same key. |
| The QR code opens a page that won't load | Keep LanCam running on Windows. Scan a fresh QR code if LanCam was restarted. Check that the proxy forwards the complete path under `/signal/`. |
| The page loads but no video appears in Windows | Check camera permission in the browser and make sure the phone and Windows can reach each other on the local network. Guest Wi-Fi can isolate devices. |

## Other ways to run the service

<details>
<summary>Start the published image with docker run</summary>

Run the following command from the directory containing `.env`, then continue with the HTTPS setup in step 3.

```sh
docker run -d --name lancam-signal --restart unless-stopped --init --read-only --env-file .env -p 127.0.0.1:9080:8080 ghcr.io/keviince/lancam-signal:v0.1.0
```

</details>

<details>
<summary>Build from source with Docker Compose</summary>

Create the `.env` file from step 1 in the directory containing `compose.yaml`, then run the following command.

```sh
docker compose up -d --build
```

Continue with the HTTPS setup in step 3.

</details>

<details>
<summary>Run directly with Node.js</summary>

Install Node.js 22 or later. Run `npm ci --omit=dev` in the project directory. Set the `HOST_KEY` and `PORT=9080` environment variables for the process, then run `npm start`. The service listens on `127.0.0.1` by default. Set `BIND_HOST` to use another address. Continue with the HTTPS setup in step 3.

</details>
