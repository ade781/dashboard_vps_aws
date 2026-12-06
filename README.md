# Dashboard VPS AWS — SIKAT (`i-01ba2499eef3c8534`)

Dashboard monitoring metrik VPS real-time (React + Vite) dengan backend collector Python 3.12 + SQLite di belakang Nginx Reverse Proxy.

## Struktur Folder
```text
dashboard_vps_aws/
├── frontend/                 # Aplikasi React + Vite
│   ├── src/                  # Komponen & logic dashboard
│   ├── dist/                 # Hasil build statis untuk di-upload ke VPS
│   ├── package.json
│   └── vite.config.js        # base: "/vps-monitor/"
├── backend/                  # Backend & konfigurasi server VPS
│   ├── collector.py          # Collector Linux + SQLite API (127.0.0.1:4001)
│   └── nginx/
│       ├── multi-apps.conf   # Server block utama port 80
│       └── vps-monitor.conf  # Snippet routing /vps-monitor/
└── README.md
```

## Cara Build & Update Frontend ke VPS
1. Build di lokal:
   ```powershell
   npm run build --prefix "dashboard_vps_aws\frontend"
   ```
2. Upload folder `dist/` untuk VPS:
   ```powershell
   & "C:\Program Files\PuTTY\pscp.exe" -batch -r -i ".\ade781 (1).ppk" "dashboard_vps_aws\frontend\dist\*" ubuntu@32.237.79.191:/var/www/vps-monitor/
   ```

## Standar Menambah Proyek Baru di VPS
* **Frontend / Statis:** `/var/www/<nama-projek>/`
* **Backend / Container:** `/opt/apps/<nama-projek>/` (pakai port internal berurutan: `4002`, `4003`, dst.)
* **Routing Nginx:** Buat snippet baru di `/etc/nginx/snippets/apps/<nama-projek>.conf`, lalu jalankan:
  ```bash
  sudo nginx -t && sudo systemctl reload nginx
  ```
* **Pasang HTTPS (saat sudah punya domain):**
  ```bash
  sudo certbot --nginx -d domainanda.com
  ```
