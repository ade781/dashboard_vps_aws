#!/usr/bin/env python3
"""Lightweight Linux telemetry collector and HTTP API for VPS Monitor."""

import datetime
import json
import os
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

DB_PATH = os.environ.get("VPS_MONITOR_DB", "/opt/apps/vps-monitor/metrics.db")
HOST = os.environ.get("VPS_MONITOR_HOST", "127.0.0.1")
PORT = int(os.environ.get("VPS_MONITOR_PORT", "4001"))
SAMPLE_INTERVAL_SEC = int(os.environ.get("VPS_MONITOR_INTERVAL", "15"))
RETENTION_SEC = 30 * 24 * 3600

_lock = threading.Lock()


def init_db() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS samples (
            ts INTEGER PRIMARY KEY,
            ram_used_mb REAL NOT NULL,
            ram_total_mb REAL NOT NULL,
            cpu_vcpu REAL NOT NULL,
            cpu_total_vcpu INTEGER NOT NULL,
            cpu_steal_sec REAL NOT NULL,
            disk_used_gb REAL NOT NULL,
            disk_total_gb REAL NOT NULL,
            net_rx_bytes INTEGER NOT NULL,
            net_tx_bytes INTEGER NOT NULL,
            net_in_kbps REAL NOT NULL,
            net_out_kbps REAL NOT NULL,
            oom_kills INTEGER NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def read_meminfo() -> tuple[float, float, float, float, float]:
    info = {}
    with open("/proc/meminfo", "r", encoding="utf-8") as f:
        for line in f:
            parts = line.split(":")
            if len(parts) == 2:
                val = parts[1].strip().split()[0]
                info[parts[0]] = int(val)
    total_kb = info.get("MemTotal", 0)
    avail_kb = info.get("MemAvailable", info.get("MemFree", 0))
    used_mb = max(0.0, (total_kb - avail_kb) / 1024.0)
    avail_mb = max(0.0, avail_kb / 1024.0)
    total_mb = max(1.0, total_kb / 1024.0)
    swap_total_mb = max(0.0, info.get("SwapTotal", 0) / 1024.0)
    swap_free_mb = max(0.0, info.get("SwapFree", 0) / 1024.0)
    swap_used_mb = max(0.0, swap_total_mb - swap_free_mb)
    return (
        round(used_mb, 2),
        round(total_mb, 2),
        round(avail_mb, 2),
        round(swap_used_mb, 2),
        round(swap_total_mb, 2),
    )


def read_uptime_sec() -> int:
    try:
        with open("/proc/uptime", "r", encoding="utf-8") as f:
            return int(float(f.read().split()[0]))
    except OSError:
        return 0


def read_processes_count() -> int:
    try:
        return sum(1 for name in os.listdir("/proc") if name.isdigit())
    except OSError:
        return 0


def read_cpu_raw() -> tuple[int, int, int]:
    with open("/proc/stat", "r", encoding="utf-8") as f:
        line = f.readline()
    parts = [int(x) for x in line.split()[1:]]
    user, nice, system, idle, iowait, irq, softirq, steal = (parts + [0] * 8)[:8]
    idle_all = idle + iowait
    total = user + nice + system + idle + iowait + irq + softirq + steal
    busy = total - idle_all
    return busy, total, steal


def read_net_raw() -> tuple[int, int]:
    rx_total = 0
    tx_total = 0
    with open("/proc/net/dev", "r", encoding="utf-8") as f:
        lines = f.readlines()[2:]
    for line in lines:
        if ":" not in line:
            continue
        iface, data = line.split(":", 1)
        iface = iface.strip()
        if iface == "lo":
            continue
        cols = data.split()
        if len(cols) >= 9:
            rx_total += int(cols[0])
            tx_total += int(cols[8])
    return rx_total, tx_total


def read_disk_root() -> tuple[float, float]:
    st = os.statvfs("/")
    total_bytes = st.f_blocks * st.f_frsize
    avail_bytes = st.f_bavail * st.f_frsize
    used_bytes = max(0, total_bytes - avail_bytes)
    return round(used_bytes / (1024 ** 3), 2), round(total_bytes / (1024 ** 3), 2)


def read_oom_kills() -> int:
    try:
        with open("/proc/vmstat", "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("oom_kill "):
                    return int(line.split()[1])
    except OSError:
        pass
    return 0


def collector_loop(conn: sqlite3.Connection) -> None:
    cpu_count = os.cpu_count() or 2
    prev_busy, prev_total, prev_steal = read_cpu_raw()
    prev_rx, prev_tx = read_net_raw()
    prev_ts = time.time()

    # Short initial warm-up so first sample has valid deltas
    time.sleep(1.0)

    while True:
        try:
            now_ts = time.time()
            dt = max(1.0, now_ts - prev_ts)

            busy, total, steal = read_cpu_raw()
            d_total = max(1, total - prev_total)
            d_busy = max(0, busy - prev_busy)
            d_steal = max(0, steal - prev_steal)
            vcpu_used = round((d_busy / d_total) * cpu_count, 4)
            steal_sec = round(d_steal / 100.0, 3)

            rx, tx = read_net_raw()
            d_rx = max(0, rx - prev_rx)
            d_tx = max(0, tx - prev_tx)
            in_kbps = round((d_rx / 1024.0) / dt, 2)
            out_kbps = round((d_tx / 1024.0) / dt, 2)

            ram_used_mb, ram_total_mb, _, _, _ = read_meminfo()
            disk_used_gb, disk_total_gb = read_disk_root()
            oom_kills = read_oom_kills()

            ts_int = int(now_ts)
            with _lock:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO samples (
                        ts, ram_used_mb, ram_total_mb, cpu_vcpu, cpu_total_vcpu,
                        cpu_steal_sec, disk_used_gb, disk_total_gb,
                        net_rx_bytes, net_tx_bytes, net_in_kbps, net_out_kbps, oom_kills
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ts_int, ram_used_mb, ram_total_mb, vcpu_used, cpu_count,
                        steal_sec, disk_used_gb, disk_total_gb,
                        rx, tx, in_kbps, out_kbps, oom_kills,
                    ),
                )
                conn.execute("DELETE FROM samples WHERE ts < ?", (ts_int - RETENTION_SEC,))
                conn.commit()

            prev_busy, prev_total, prev_steal = busy, total, steal
            prev_rx, prev_tx = rx, tx
            prev_ts = now_ts
        except Exception as exc:
            print(f"[collector] error: {exc}", flush=True)

        time.sleep(SAMPLE_INTERVAL_SEC)


def format_ts(ts: int, rng: str) -> str:
    # Format in WIB (UTC+7) so it matches user's local clock nicely
    wib = datetime.timezone(datetime.timedelta(hours=7))
    dt = datetime.datetime.fromtimestamp(ts, tz=wib)
    if rng in ("1h", "24h"):
        return dt.strftime("%H.%M")
    return dt.strftime("%d/%m %H.%M")


def downsample(rows: list[tuple], max_points: int = 120) -> list[tuple]:
    n = len(rows)
    if n <= max_points:
        return rows
    buckets: list[tuple] = []
    bucket_size = n / max_points
    for i in range(max_points):
        start = int(i * bucket_size)
        end = int((i + 1) * bucket_size) if i < max_points - 1 else n
        chunk = rows[start:max(start + 1, end)]
        # Pick timestamp from the row with the highest CPU/network activity in this bucket
        peak_row = max(chunk, key=lambda r: (r[3], r[10] + r[11], r[1]))
        # Preserve the maximum of each metric across the bucket so short spikes are never lost
        merged = list(peak_row)
        merged[1] = max(r[1] for r in chunk)   # ram_used_mb
        merged[3] = max(r[3] for r in chunk)   # cpu_vcpu
        merged[6] = max(r[6] for r in chunk)   # disk_used_gb
        merged[10] = max(r[10] for r in chunk) # net_in_kbps
        merged[11] = max(r[11] for r in chunk) # net_out_kbps
        buckets.append(tuple(merged))
    return buckets


AI_USAGE_LOG = os.environ.get("AI_USAGE_LOG", "/opt/apps/stpulse/data/ai-usage.jsonl")
MODEL_RATES_PER_M = {
    "moonshotai.kimi-k2.5": (0.62, 3.09),
    "qwen.qwen3-235b-a22b-2507": (0.58, 2.30),
    "mistral.mistral-large-3-675b-instruct": (0.50, 1.50),
}


def read_ai_usage(since_ts: int) -> dict:
    total_in = 0
    total_out = 0
    total_req = 0
    total_cost = 0.0
    by_model: dict[str, dict] = {}

    if os.path.exists(AI_USAGE_LOG):
        try:
            with open(AI_USAGE_LOG, "r", encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        item = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    ts = int(item.get("ts") or 0)
                    if ts < since_ts:
                        continue
                    model = str(item.get("model") or "unknown")
                    in_tok = max(0, int(item.get("inputTokens") or 0))
                    out_tok = max(0, int(item.get("outputTokens") or 0))
                    in_rate, out_rate = MODEL_RATES_PER_M.get(model, (0.62, 3.09))
                    cost = (in_tok / 1_000_000.0) * in_rate + (out_tok / 1_000_000.0) * out_rate

                    total_in += in_tok
                    total_out += out_tok
                    total_req += 1
                    total_cost += cost

                    bucket = by_model.setdefault(
                        model,
                        {"model": model, "inputTokens": 0, "outputTokens": 0, "requests": 0, "costUsd": 0.0},
                    )
                    bucket["inputTokens"] += in_tok
                    bucket["outputTokens"] += out_tok
                    bucket["requests"] += 1
                    bucket["costUsd"] = round(bucket["costUsd"] + cost, 6)
        except OSError:
            pass

    return {
        "source": "vps-stpulse",
        "totalInputTokens": total_in,
        "totalOutputTokens": total_out,
        "totalRequests": total_req,
        "totalCostUsd": round(total_cost, 6),
        "byModel": sorted(by_model.values(), key=lambda x: x["costUsd"], reverse=True),
    }


def query_metrics(conn: sqlite3.Connection, rng: str) -> dict:
    range_map = {
        "1h": 3600,
        "24h": 24 * 3600,
        "7d": 7 * 24 * 3600,
        "30d": 30 * 24 * 3600,
    }
    if rng not in range_map:
        rng = "24h"
    now_int = int(time.time())
    since = now_int - range_map[rng]

    with _lock:
        rows = conn.execute(
            """
            SELECT ts, ram_used_mb, ram_total_mb, cpu_vcpu, cpu_total_vcpu,
                   cpu_steal_sec, disk_used_gb, disk_total_gb,
                   net_rx_bytes, net_tx_bytes, net_in_kbps, net_out_kbps, oom_kills
            FROM samples
            WHERE ts >= ?
            ORDER BY ts ASC
            """,
            (since,),
        ).fetchall()

    if not rows:
        return {"range": rng, "empty": True, "series": []}

    first, latest = rows[0], rows[-1]
    oom_delta = max(0, latest[12] - first[12])
    steal_min = round(sum(r[5] for r in rows) / 60.0, 1)
    rx_mb = round(max(0, latest[8] - first[8]) / (1024 * 1024), 1)
    tx_mb = round(max(0, latest[9] - first[9]) / (1024 * 1024), 1)

    sampled = downsample(rows, 120)
    series = [
        {
            "ts": r[0],
            "label": format_ts(r[0], rng),
            "ramMb": round(r[1], 1),
            "cpuVcpu": round(r[3], 3),
            "diskGb": round(r[6], 2),
            "netInKbps": round(r[10], 2),
            "netOutKbps": round(r[11], 2),
        }
        for r in sampled
    ]

    ram_total_gb = round(latest[2] / 1024.0, 2)
    ram_pct = round((latest[1] / latest[2]) * 100.0) if latest[2] > 0 else 0
    _, _, ram_avail_mb, swap_used_mb, swap_total_mb = read_meminfo()
    disk_used_live_gb, disk_total_live_gb = read_disk_root()
    disk_avail_gb = round(max(0.0, disk_total_live_gb - disk_used_live_gb), 1)
    uptime_sec = read_uptime_sec()
    load_avg_1m = round(os.getloadavg()[0], 2)
    processes_count = read_processes_count()

    return {
        "range": rng,
        "empty": False,
        "host": os.environ.get("VPS_HOST_LABEL", "SIKAT (i-01ba2499eef3c8534)"),
        "kpis": {
            "oomKills": oom_delta,
            "cpuThrottleMin": steal_min,
            "netInMb": rx_mb,
            "netOutMb": tx_mb,
            "uptimeSec": uptime_sec,
            "loadAvg1m": load_avg_1m,
            "swapUsedMb": round(swap_used_mb),
            "swapTotalMb": round(swap_total_mb),
            "ramAvailMb": round(ram_avail_mb),
            "diskAvailGb": disk_avail_gb,
            "processesCount": processes_count,
        },
        "current": {
            "ramMb": round(latest[1]),
            "ramPct": ram_pct,
            "cpuVcpu": round(latest[3], 3),
            "diskGb": round(latest[6], 1),
        },
        "limits": {
            "ramGb": ram_total_gb,
            "cpuVcpu": latest[4],
            "diskGb": round(latest[7], 0),
        },
        "aiUsage": read_ai_usage(since),
        "series": series,
    }


def make_handler(conn: sqlite3.Connection):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def _send_json(self, status: int, payload: dict) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path in ("/api/health", "/health"):
                self._send_json(200, {"status": "ok"})
                return
            if parsed.path in ("/api/metrics", "/metrics"):
                qs = parse_qs(parsed.query)
                rng = qs.get("range", ["24h"])[0]
                self._send_json(200, query_metrics(conn, rng))
                return
            self._send_json(404, {"error": "Not found"})

    return Handler


def main() -> None:
    conn = init_db()
    t = threading.Thread(target=collector_loop, args=(conn,), daemon=True)
    t.start()
    server = ThreadingHTTPServer((HOST, PORT), make_handler(conn))
    print(f"[vps-monitor] listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
