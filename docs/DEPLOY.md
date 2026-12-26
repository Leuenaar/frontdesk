# Deploy on a VPS

This guide runs Frontdesk on one Linux server behind nginx, as a systemd service. Examples use the folder `/opt/frontdesk`, the system user `frontdesk`, port `3002` and the domain `frontdesk.example.com`. Replace `YOUR_SERVER_IP` and the domain with your own.

Do one step, check the result, then go on. Commands run as root on the server unless noted.

## 1. DNS

Create an A record for `frontdesk` pointing to `YOUR_SERVER_IP`, then check it:

```bash
nslookup frontdesk.example.com
```

## 2. Memory

```bash
free -m
```

The search model (e5) uses about 200 to 300 MB per process. Plan for at least 600 MB of free memory.

## 3. Copy the code

From your own computer:

```bash
scp frontdesk.zip root@YOUR_SERVER_IP:/root/
```

## 4. User and folders

```bash
useradd --system --home /opt/frontdesk --shell /usr/sbin/nologin frontdesk
mkdir -p /opt/frontdesk/app/data
unzip -oq /root/frontdesk.zip -d /opt/frontdesk/app
chown -R frontdesk:frontdesk /opt/frontdesk
```

`ls /opt/frontdesk/app` should list `apps packages tenants README.md ...`.

## 5. Install and build

```bash
su -s /bin/bash frontdesk -c "export PATH=/usr/local/bin:\$PATH; cd /opt/frontdesk/app && npm ci && npm run build"
```

The build ends with `dist/widget.js` and no errors.

## 6. Settings

```bash
cp /opt/frontdesk/app/.env.example /opt/frontdesk/.env
chown frontdesk:frontdesk /opt/frontdesk/.env && chmod 600 /opt/frontdesk/.env
```

Edit `/opt/frontdesk/.env` and set at least `TRUST_PROXY=1`, `PUBLIC_URL=https://frontdesk.example.com` and, for AI answers, `ANTHROPIC_API_KEY`. Keep the file out of git and out of chat.

## 7. First run by hand

```bash
su -s /bin/bash frontdesk -c "export PATH=/usr/local/bin:\$PATH; cd /opt/frontdesk/app/apps/server && FRONTDESK_ENV=/opt/frontdesk/.env node --import tsx src/server.ts"
```

The first start downloads the embedding model (about 118 MB). Expect `ready in ... ms on http://127.0.0.1:3002`. Stop it with Ctrl+C.

## 8. systemd service

```bash
cp /opt/frontdesk/app/deploy/frontdesk.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now frontdesk
sleep 20 && curl -s http://127.0.0.1:3002/api/health
```

Expected: `{"ok":true,"mode":"ai","tenants":["aircon","renovation","plumbing"]}` (`"mode":"mock"` without an API key).

## 9. nginx and HTTPS

```bash
cp /opt/frontdesk/app/deploy/nginx-frontdesk.conf /etc/nginx/sites-available/frontdesk
ln -s /etc/nginx/sites-available/frontdesk /etc/nginx/sites-enabled/frontdesk
nginx -t && systemctl reload nginx
certbot --nginx -d frontdesk.example.com
```

## 10. Check in a browser

- `https://frontdesk.example.com` product page with a live demo
- `https://frontdesk.example.com/demo/aircon` demo business site with the widget
- `https://frontdesk.example.com/admin?tenant=aircon` demo dashboard

## Updating

```bash
unzip -oq /root/frontdesk.zip -d /opt/frontdesk/app && chown -R frontdesk:frontdesk /opt/frontdesk
su -s /bin/bash frontdesk -c "export PATH=/usr/local/bin:\$PATH; cd /opt/frontdesk/app && npm ci && npm run build"
systemctl restart frontdesk && sleep 20 && curl -s http://127.0.0.1:3002/api/health
```

## Troubleshooting

- Logs: `journalctl -u frontdesk -n 80 --no-pager`
- A broken business config stops the server at start, and the log names the file and field.
- One message without a browser: `cd /opt/frontdesk/app && FRONTDESK_ENV=/opt/frontdesk/.env npm run ask -- aircon "how much for 3 units general servicing"`
