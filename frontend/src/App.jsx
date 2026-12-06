import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MetricChart from "./components/MetricChart.jsx";
import AiCostCard from "./components/AiCostCard.jsx";

const RANGES = [
  { key: "1h", label: "1 jam" },
  { key: "24h", label: "24 jam" },
  { key: "7d", label: "7 hari" },
  { key: "30d", label: "30 hari" }
];

const REFRESH_INTERVAL_MS = 15000;

function formatIdNumber(num, decimals) {
  return Number(num).toFixed(decimals).replace(".", ",");
}

function formatUptime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} hr ${hours} jam`;
  if (hours > 0) return `${hours} jam ${mins} mnt`;
  return `${mins} mnt`;
}

function formatGbFromMb(mb) {
  const num = Number(mb) || 0;
  if (num >= 1024) {
    return `${formatIdNumber(num / 1024, 1)} GB`;
  }
  return `${Math.round(num)} MB`;
}

function createRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildTimeLabels(rangeKey, count) {
  if (rangeKey === "24h") {
    const startMinutes = 22 * 60 + 15;
    const totalMinutes = 23 * 60 + 55;
    const points = [];
    for (let i = 0; i < count; i++) {
      const m = Math.round(startMinutes + (totalMinutes * i) / (count - 1)) % (24 * 60);
      const hh = String(Math.floor(m / 60)).padStart(2, "0");
      const mm = String(m % 60).padStart(2, "0");
      points.push(`${hh}.${mm}`);
    }
    return { points, ticks: ["22.15", "06.15", "14.10", "22.10"] };
  }

  if (rangeKey === "1h") {
    const startMinutes = 21 * 60 + 10;
    const points = [];
    for (let i = 0; i < count; i++) {
      const m = Math.round(startMinutes + (60 * i) / (count - 1)) % (24 * 60);
      const hh = String(Math.floor(m / 60)).padStart(2, "0");
      const mm = String(m % 60).padStart(2, "0");
      points.push(`${hh}.${mm}`);
    }
    return { points, ticks: ["21.10", "21.30", "21.50", "22.10"] };
  }

  if (rangeKey === "7d") {
    const days = ["26 Nov", "27 Nov", "28 Nov", "29 Nov", "30 Nov", "1 Des", "2 Des"];
    const points = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.min(days.length - 1, Math.floor((i / count) * days.length));
      const hour = Math.floor(((i % 6) / 6) * 24);
      points.push(`${days[idx]} ${String(hour).padStart(2, "0")}.00`);
    }
    return { points, ticks: ["26 Nov", "28 Nov", "30 Nov", "2 Des"] };
  }

  const points = [];
  for (let i = 0; i < count; i++) {
    const day = Math.min(30, Math.max(1, Math.round(1 + (29 * i) / (count - 1))));
    points.push(`${day} Nov`);
  }
  return { points, ticks: ["3 Nov", "12 Nov", "21 Nov", "2 Des"] };
}

function generateOfflineDataset(rangeKey) {
  const count = 48;
  const seed = rangeKey === "1h" ? 101 : rangeKey === "24h" ? 204 : rangeKey === "7d" ? 707 : 3030;
  const rng = createRng(seed);
  const time = buildTimeLabels(rangeKey, count);

  const ramBase = rangeKey === "1h" ? 442 : rangeKey === "24h" ? 448 : rangeKey === "7d" ? 462 : 435;
  const ram = [];
  let currentRam = ramBase - 14;
  for (let i = 0; i < count; i++) {
    const drift = (rng() - 0.48) * 18;
    currentRam = Math.max(380, Math.min(620, currentRam + drift));
    if (i === count - 1) currentRam = ramBase;
    ram.push(Math.round(currentRam));
  }

  const cpuCurrent = rangeKey === "1h" ? 0.019 : rangeKey === "24h" ? 0.021 : rangeKey === "7d" ? 0.034 : 0.028;
  const cpu = [];
  for (let i = 0; i < count; i++) {
    let val = 0.014 + rng() * 0.026;
    if (i === 9 || i === 21 || i === 36) {
      val = 0.14 + rng() * 0.24;
    } else if (i === 15 || i === 29) {
      val = 0.07 + rng() * 0.08;
    }
    if (i === count - 1) val = cpuCurrent;
    cpu.push(Number(val.toFixed(3)));
  }

  const diskBase = rangeKey === "1h" ? 6.0 : rangeKey === "24h" ? 6.0 : rangeKey === "7d" ? 5.9 : 5.7;
  const disk = [];
  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1);
    const val = rangeKey === "30d" ? 5.2 + progress * 0.8 : diskBase + (rng() - 0.5) * 0.08;
    disk.push(Number(val.toFixed(2)));
  }

  const netIn = [];
  const netOut = [];
  for (let i = 0; i < count; i++) {
    let inVal = 6 + rng() * 18;
    let outVal = 3 + rng() * 11;
    if (i === 7 || i === 18 || i === 26 || i === 34 || i === 42) {
      inVal = 110 + rng() * 210;
      outVal = 45 + rng() * 115;
    } else if (i % 5 === 0) {
      inVal = 28 + rng() * 52;
      outVal = 14 + rng() * 32;
    }
    netIn.push(Math.round(inVal));
    netOut.push(Math.round(outVal));
  }

  const kpisMap = {
    "1h": { ramAvail: "1,4 GB bebas", uptime: "1 jam 16 mnt", diskAvail: "33 GB bebas", network: "14 MB / 8 MB", ramLabel: "442 MB · 43%", cpuLabel: "0,019 vCPU", diskLabel: "6 GB" },
    "24h": { ramAvail: "1,4 GB bebas", uptime: "1 jam 16 mnt", diskAvail: "33 GB bebas", network: "221 MB / 120 MB", ramLabel: "448 MB · 44%", cpuLabel: "0,021 vCPU", diskLabel: "6 GB" },
    "7d": { ramAvail: "1,4 GB bebas", uptime: "5 hr 14 jam", diskAvail: "33,1 GB bebas", network: "1,4 GB / 780 MB", ramLabel: "462 MB · 45%", cpuLabel: "0,034 vCPU", diskLabel: "5,9 GB" },
    "30d": { ramAvail: "1,4 GB bebas", uptime: "18 hr 6 jam", diskAvail: "33,3 GB bebas", network: "5,8 GB / 3,1 GB", ramLabel: "435 MB · 42%", cpuLabel: "0,028 vCPU", diskLabel: "5,7 GB" }
  };

  return {
    time,
    ram,
    cpu,
    disk,
    netIn,
    netOut,
    kpis: kpisMap[rangeKey] || kpisMap["24h"]
  };
}

function buildTicksFromPoints(points) {
  if (!points || points.length === 0) return [];
  if (points.length <= 4) return points;
  const idxs = [
    0,
    Math.floor((points.length - 1) * 0.33),
    Math.floor((points.length - 1) * 0.66),
    points.length - 1
  ];
  return idxs.map((i) => points[i]);
}

function normalizeMetricsPayload(raw, rangeKey) {
  const payload = raw?.data && typeof raw.data === "object" ? raw.data : raw;
  if (!payload) {
    throw new Error("Invalid metrics payload");
  }

  // Support collector.py format: { series: [{ label, ramMb, cpuVcpu, diskGb, netInKbps, netOutKbps }], kpis, current, limits }
  if (Array.isArray(payload.series)) {
    let rows = payload.series;
    if (rows.length === 0) {
      throw new Error("Empty series");
    }
    if (rows.length === 1) {
      rows = [rows[0], rows[0]];
    }

    const points = rows.map((r) => r.label || "");
    const ticks = buildTicksFromPoints(points);
    const ram = rows.map((r) => Number(r.ramMb ?? 0));
    const cpu = rows.map((r) => Number(r.cpuVcpu ?? 0));
    const disk = rows.map((r) => Number(r.diskGb ?? 0));
    const netIn = rows.map((r) => Number(r.netInKbps ?? 0));
    const netOut = rows.map((r) => Number(r.netOutKbps ?? 0));

    const curRam = payload.current?.ramMb ?? ram[ram.length - 1] ?? 0;
    const ramLimitGb = payload.limits?.ramGb ?? 1.86;
    const curRamPct = payload.current?.ramPct ?? Math.round((curRam / (ramLimitGb * 1024)) * 100);
    const curCpu = payload.current?.cpuVcpu ?? cpu[cpu.length - 1] ?? 0;
    const curDisk = payload.current?.diskGb ?? disk[disk.length - 1] ?? 0;

    const ramAvailMb = payload.kpis?.ramAvailMb ?? Math.max(0, (ramLimitGb * 1024) - curRam);
    const diskAvailGb = payload.kpis?.diskAvailGb ?? Math.max(0, (payload.limits?.diskGb ?? 38) - curDisk);

    const kpis = {
      ramAvail: `${formatGbFromMb(ramAvailMb)} bebas`,
      uptime: formatUptime(payload.kpis?.uptimeSec ?? 0),
      diskAvail: `${formatIdNumber(diskAvailGb, 1).replace(",0", "")} GB bebas`,
      network: `${formatIdNumber(payload.kpis?.netInMb ?? 0, 1).replace(",0", "")} MB / ${formatIdNumber(payload.kpis?.netOutMb ?? 0, 1).replace(",0", "")} MB`,
      ramLabel: `${Math.round(curRam)} MB · ${curRamPct}%`,
      cpuLabel: `${formatIdNumber(curCpu, 3)} vCPU`,
      diskLabel: `${formatIdNumber(curDisk, 1).replace(",0", "")} GB`
    };

    return {
      time: { points, ticks },
      ram,
      cpu,
      disk,
      netIn,
      netOut,
      kpis,
      limits: payload.limits || null
    };
  }

  if (!Array.isArray(payload.ram) || !Array.isArray(payload.cpu)) {
    throw new Error("Invalid metrics payload");
  }

  const count = payload.ram.length;
  const fallbackTime = buildTimeLabels(rangeKey, Math.max(count, 2));
  const points = Array.isArray(payload.time?.points) && payload.time.points.length === count
    ? payload.time.points
    : fallbackTime.points;
  const ticks = Array.isArray(payload.time?.ticks) && payload.time.ticks.length > 0
    ? payload.time.ticks
    : fallbackTime.ticks;

  const lastRam = payload.ram[count - 1] ?? 0;
  const lastCpu = payload.cpu[payload.cpu.length - 1] ?? 0;
  const lastDisk = Array.isArray(payload.disk) ? (payload.disk[payload.disk.length - 1] ?? 0) : 0;

  const kpis = {
    oom: payload.kpis?.oom ?? "0×",
    throttle: payload.kpis?.throttle ?? "±0 menit",
    network: payload.kpis?.network ?? "0 MB / 0 MB",
    ramLabel: payload.kpis?.ramLabel ?? `${Math.round(lastRam)} MB · ${Math.round((lastRam / 1024) * 100)}%`,
    cpuLabel: payload.kpis?.cpuLabel ?? `${formatIdNumber(lastCpu, 3)} vCPU`,
    diskLabel: payload.kpis?.diskLabel ?? `${formatIdNumber(lastDisk, 1).replace(",0", "")} GB`
  };

  return {
    time: { points, ticks },
    ram: payload.ram,
    cpu: payload.cpu,
    disk: Array.isArray(payload.disk) ? payload.disk : new Array(count).fill(0),
    netIn: Array.isArray(payload.netIn) ? payload.netIn : new Array(count).fill(0),
    netOut: Array.isArray(payload.netOut) ? payload.netOut : new Array(count).fill(0),
    kpis,
    limits: null
  };
}

const CHART_SPECS = {
  ram: {
    title: "RAM",
    ariaLabel: "Grafik RAM",
    maxY: 1536,
    yTicks: [
      { val: 0, label: "0 B" },
      { val: 512, label: "512 MB" },
      { val: 1024, label: "1 GB" },
      { val: 1536, label: "1,5 GB" }
    ],
    limit: { val: 1024, label: "Batas paket · 1 GB" },
    caption: "RAM termasuk lapisan pengaman yang mengisolasi aplikasimu. Cache berkas yang bisa dilepas sistem tidak dihitung.",
    series: [
      { key: "ram", name: "RAM", color: "#3b82f6", area: true, format: (v) => `${Math.round(v)} MB` }
    ]
  },
  cpu: {
    title: "CPU",
    ariaLabel: "Grafik CPU",
    maxY: 1.5,
    yTicks: [
      { val: 0, label: "0 vCPU" },
      { val: 0.5, label: "0,5 vCPU" },
      { val: 1.0, label: "1 vCPU" },
      { val: 1.5, label: "1,5 vCPU" }
    ],
    limit: { val: 1.0, label: "Batas paket · 1 vCPU" },
    caption: "Strip tipis di tepi atas grafik menandai saat aplikasimu tertahan batas CPU.",
    series: [
      { key: "cpu", name: "CPU", color: "#3b82f6", area: true, format: (v) => `${formatIdNumber(v, 3)} vCPU` }
    ]
  },
  disk: {
    title: "Disk",
    ariaLabel: "Grafik Disk",
    maxY: 12,
    yTicks: [
      { val: 0, label: "0 B" },
      { val: 4, label: "4 GB" },
      { val: 8, label: "8 GB" },
      { val: 12, label: "12 GB" }
    ],
    limit: { val: 10, label: "Batas paket · 10 GB" },
    caption: null,
    series: [
      { key: "disk", name: "Disk", color: "#3b82f6", area: true, format: (v) => `${formatIdNumber(v, 2)} GB` }
    ]
  },
  network: {
    title: "Jaringan",
    ariaLabel: "Grafik Jaringan",
    maxY: 400,
    yTicks: [
      { val: 0, label: "0 B/dtk" },
      { val: 100, label: "100 KB/dtk" },
      { val: 200, label: "200 KB/dtk" },
      { val: 300, label: "300 KB/dtk" },
      { val: 400, label: "400 KB/dtk" }
    ],
    limit: null,
    caption: null,
    stackedHeader: true,
    series: [
      { key: "netIn", name: "Masuk", color: "#3b82f6", area: false, format: (v) => `${Math.round(v)} KB/dtk` },
      { key: "netOut", name: "Keluar", color: "#f97316", area: false, format: (v) => `${Math.round(v)} KB/dtk` }
    ]
  }
};

function getChartSpec(chartKey, limits) {
  const base = CHART_SPECS[chartKey];
  if (!limits) return base;

  if (chartKey === "ram") {
    const ramGb = limits.ramGb || 1.86;
    const ramMb = Math.round(ramGb * 1024);
    const is4Gb = ramGb > 2.2;
    return {
      ...base,
      maxY: is4Gb ? 4096 : 2048,
      yTicks: is4Gb
        ? [
            { val: 0, label: "0 B" },
            { val: 1024, label: "1 GB" },
            { val: 2048, label: "2 GB" },
            { val: 3072, label: "3 GB" },
            { val: 4096, label: "4 GB" }
          ]
        : [
            { val: 0, label: "0 B" },
            { val: 512, label: "512 MB" },
            { val: 1024, label: "1 GB" },
            { val: 1536, label: "1,5 GB" },
            { val: 2048, label: "2 GB" }
          ],
      limit: { val: ramMb, label: `Batas paket · ${formatIdNumber(ramGb, 1)} GB` }
    };
  }

  if (chartKey === "cpu") {
    const vcpu = limits.cpuVcpu || 2;
    return {
      ...base,
      maxY: 2.5,
      yTicks: [
        { val: 0, label: "0 vCPU" },
        { val: 0.5, label: "0,5 vCPU" },
        { val: 1.0, label: "1 vCPU" },
        { val: 1.5, label: "1,5 vCPU" },
        { val: 2.0, label: "2 vCPU" }
      ],
      limit: { val: vcpu, label: `Batas paket · ${vcpu} vCPU` }
    };
  }

  if (chartKey === "disk") {
    const diskGb = limits.diskGb || 38;
    const isLarge = diskGb > 45;
    return {
      ...base,
      maxY: isLarge ? 90 : 45,
      yTicks: isLarge
        ? [
            { val: 0, label: "0 B" },
            { val: 20, label: "20 GB" },
            { val: 40, label: "40 GB" },
            { val: 60, label: "60 GB" },
            { val: 80, label: "80 GB" }
          ]
        : [
            { val: 0, label: "0 B" },
            { val: 10, label: "10 GB" },
            { val: 20, label: "20 GB" },
            { val: 30, label: "30 GB" },
            { val: 40, label: "40 GB" }
          ],
      limit: { val: diskGb, label: `Batas paket · ${Math.round(diskGb)} GB` }
    };
  }

  return base;
}

function RawDataTable({ chartKey, dataset }) {
  const spec = getChartSpec(chartKey, dataset.limits);
  const points = dataset.time.points || [];
  const indices = useMemo(() => {
    const out = [];
    for (let i = points.length - 1; i >= 0; i -= 4) {
      out.push(i);
    }
    return out;
  }, [points.length]);

  return (
    <div className="data-table-wrap" id={`table-wrap-${chartKey}`}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Waktu</th>
            {spec.series.map((s) => (
              <th key={s.key}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {indices.map((i) => (
            <tr key={i}>
              <td>{points[i]}</td>
              {spec.series.map((s) => (
                <td key={s.key}>{s.format(dataset[s.key]?.[i] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function App() {
  const [range, setRange] = useState("24h");
  const [dataset, setDataset] = useState(() => generateOfflineDataset("24h"));
  const [isLoading, setIsLoading] = useState(false);
  const rangeCacheRef = useRef({});
  const [openTables, setOpenTables] = useState({
    ram: false,
    cpu: false,
    disk: false,
    network: false
  });

  const fetchMetrics = useCallback(async (targetRange, signal, applyToState = true) => {
    try {
      const res = await fetch(`./api/metrics?range=${encodeURIComponent(targetRange)}`, {
        signal,
        headers: { Accept: "application/json" }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      const normalized = normalizeMetricsPayload(json, targetRange);
      rangeCacheRef.current[targetRange] = normalized;
      if (applyToState) {
        setDataset(normalized);
        setIsLoading(false);
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      if (applyToState && !rangeCacheRef.current[targetRange]) {
        setDataset(generateOfflineDataset(targetRange));
      }
      if (applyToState) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const cached = rangeCacheRef.current[range];
    if (cached) {
      setDataset(cached);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    fetchMetrics(range, controller.signal, true);

    // Pre-warm 1h / 24h in background so switching between them is instant
    RANGES.forEach((item) => {
      if (item.key !== range && !rangeCacheRef.current[item.key]) {
        fetchMetrics(item.key, controller.signal, false);
      }
    });

    const timer = setInterval(() => {
      fetchMetrics(range, controller.signal, true);
    }, REFRESH_INTERVAL_MS);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [range, fetchMetrics]);

  function handleRangeChange(nextRange) {
    if (nextRange === range) return;
    if (rangeCacheRef.current[nextRange]) {
      setDataset(rangeCacheRef.current[nextRange]);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    setRange(nextRange);
  }

  function toggleTable(key) {
    setOpenTables((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const metricLabels = {
    ram: dataset.kpis.ramLabel,
    cpu: dataset.kpis.cpuLabel,
    disk: dataset.kpis.diskLabel,
    network: ""
  };

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="segmented-control" role="tablist" aria-label="Rentang waktu metrik">
          {RANGES.map((item) => {
            const active = item.key === range;
            return (
              <button
                key={item.key}
                type="button"
                className={`seg-btn${active ? " is-active" : ""}`}
                role="tab"
                aria-selected={active}
                onClick={() => handleRangeChange(item.key)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="vps-brand">VPS ADE7ASLI</span>
      </header>

      <main className="dashboard-main">
        <section className="kpi-grid" aria-label="Ringkasan Metrik">
          <article className="kpi-card">
            <p className="kpi-label">RAM Tersedia</p>
            <p className="kpi-value">{dataset.kpis.ramAvail}</p>
          </article>
          <article className="kpi-card">
            <p className="kpi-label">Uptime Server</p>
            <p className="kpi-value">{dataset.kpis.uptime}</p>
          </article>
          <article className="kpi-card">
            <p className="kpi-label">Sisa Disk</p>
            <p className="kpi-value">{dataset.kpis.diskAvail}</p>
          </article>
          <article className="kpi-card">
            <p className="kpi-label">Jaringan masuk / keluar</p>
            <p className="kpi-value">{dataset.kpis.network}</p>
          </article>
        </section>

        <section className={`charts-grid${isLoading ? " is-loading" : ""}`} aria-label="Grafik Penggunaan Resource">
          {["ram", "cpu", "disk", "network"].map((chartKey) => {
            const spec = getChartSpec(chartKey, dataset.limits);
            const isOpen = openTables[chartKey];
            const seriesWithData = spec.series.map((s) => ({
              ...s,
              values: dataset[s.key] || []
            }));

            return (
              <article key={chartKey} className="chart-card">
                {spec.stackedHeader ? (
                  <div className="chart-header chart-header--stacked">
                    <div className="chart-header-top">
                      <h2 className="chart-title">{spec.title}</h2>
                      <span className="chart-metric">{metricLabels[chartKey]}</span>
                    </div>
                    <div className="chart-legend" aria-label="Legenda Jaringan">
                      <span className="legend-item">
                        <span className="legend-swatch legend-swatch--in" aria-hidden="true" />
                        <span>Masuk</span>
                      </span>
                      <span className="legend-item">
                        <span className="legend-swatch legend-swatch--out" aria-hidden="true" />
                        <span>Keluar</span>
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="chart-header">
                    <h2 className="chart-title">{spec.title}</h2>
                    <span className="chart-metric">{metricLabels[chartKey]}</span>
                  </div>
                )}

                <MetricChart
                  ariaLabel={spec.ariaLabel}
                  maxY={spec.maxY}
                  yTicks={spec.yTicks}
                  limit={spec.limit}
                  xTicks={dataset.time.ticks}
                  timePoints={dataset.time.points}
                  series={seriesWithData}
                />

                {spec.caption ? <p className="chart-caption">{spec.caption}</p> : null}

                <div className="chart-footer">
                  <button
                    type="button"
                    className="data-toggle"
                    aria-expanded={isOpen}
                    aria-controls={`table-wrap-${chartKey}`}
                    onClick={() => toggleTable(chartKey)}
                  >
                    <span className="toggle-arrow" aria-hidden="true">▶</span>
                    <span className="toggle-text">
                      {isOpen ? "Sembunyikan data" : "Lihat data"}
                    </span>
                  </button>
                  {isOpen ? <RawDataTable chartKey={chartKey} dataset={dataset} /> : null}
                </div>
              </article>
            );
          })}
          <AiCostCard aiUsage={dataset.aiUsage} />
        </section>
      </main>
    </div>
  );
}
