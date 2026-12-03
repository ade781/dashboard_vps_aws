(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const SVG_W = 540;
  const SVG_H = 200;
  const PAD = { top: 14, right: 10, bottom: 28, left: 72 };
  const PLOT_W = SVG_W - PAD.left - PAD.right;
  const PLOT_H = SVG_H - PAD.top - PAD.bottom;
  const REFRESH_INTERVAL_MS = 15000;

  let currentRange = "24h";
  let currentDataset = null;
  let currentAbortController = null;
  let pollTimer = null;

  const openTables = {
    ram: false,
    cpu: false,
    disk: false,
    network: false
  };

  function formatIdNumber(num, decimals) {
    return Number(num).toFixed(decimals).replace(".", ",");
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
      kpis: kpisMap[rangeKey] || kpisMap["24h"],
      limits: null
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
    const payload = raw && raw.data && typeof raw.data === "object" ? raw.data : raw;
    if (!payload) {
      throw new Error("Invalid metrics payload");
    }

    if (Array.isArray(payload.series)) {
      let rows = payload.series;
      if (rows.length === 0) throw new Error("Empty series");
      if (rows.length === 1) rows = [rows[0], rows[0]];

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
      const uptimeSec = Number(payload.kpis?.uptimeSec ?? 0);
      const days = Math.floor(uptimeSec / 86400);
      const hours = Math.floor((uptimeSec % 86400) / 3600);
      const mins = Math.floor((uptimeSec % 3600) / 60);
      const uptimeStr = days > 0 ? `${days} hr ${hours} jam` : hours > 0 ? `${hours} jam ${mins} mnt` : `${mins} mnt`;
      const ramAvailStr = ramAvailMb >= 1024 ? `${formatIdNumber(ramAvailMb / 1024, 1)} GB` : `${Math.round(ramAvailMb)} MB`;

      const kpis = {
        ramAvail: `${ramAvailStr} bebas`,
        uptime: uptimeStr,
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
      const ramMb = Math.round((limits.ramGb || 1.86) * 1024);
      return {
        ...base,
        maxY: 2048,
        yTicks: [
          { val: 0, label: "0 B" },
          { val: 512, label: "512 MB" },
          { val: 1024, label: "1 GB" },
          { val: 1536, label: "1,5 GB" },
          { val: 2048, label: "2 GB" }
        ],
        limit: { val: ramMb, label: `Batas paket · ${formatIdNumber(limits.ramGb || 1.86, 1)} GB` }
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
      return {
        ...base,
        maxY: 45,
        yTicks: [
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

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [key, val] of Object.entries(attrs)) {
        el.setAttribute(key, String(val));
      }
    }
    return el;
  }

  function buildLinePath(points) {
    return points
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(" ");
  }

  function buildAreaPath(points, baseY) {
    if (!points.length) return "";
    const line = buildLinePath(points);
    const last = points[points.length - 1];
    const first = points[0];
    return `${line} L${last.x.toFixed(2)},${baseY.toFixed(2)} L${first.x.toFixed(2)},${baseY.toFixed(2)} Z`;
  }

  function renderChart(chartKey, dataset) {
    const stage = document.getElementById(`stage-${chartKey}`);
    if (!stage) return;

    const spec = getChartSpec(chartKey, dataset.limits);
    const timePoints = dataset.time.points || [];
    const xTicks = dataset.time.ticks || [];
    const count = timePoints.length;
    const safeMaxY = spec.maxY > 0 ? spec.maxY : 1;

    const clipId = `clip-v1-${chartKey}`;

    const yToPx = (val) =>
      PAD.top + PLOT_H - (Math.min(safeMaxY, Math.max(0, val)) / safeMaxY) * PLOT_H;
    const xToPx = (idx) => {
      if (count <= 1) return PAD.left;
      return PAD.left + (idx / (count - 1)) * PLOT_W;
    };

    const plottedSeries = spec.series.map((s) => {
      const values = dataset[s.key] || [];
      const pts = values.map((v, i) => ({
        x: xToPx(i),
        y: yToPx(Number(v) || 0),
        val: Number(v) || 0
      }));
      return { ...s, pts };
    });

    stage.textContent = "";

    const svg = svgEl("svg", {
      viewBox: `0 0 ${SVG_W} ${SVG_H}`,
      class: "chart-svg",
      role: "img",
      "aria-label": spec.ariaLabel
    });

    const defs = svgEl("defs");
    const clipPath = svgEl("clipPath", { id: clipId });
    clipPath.appendChild(
      svgEl("rect", {
        x: PAD.left,
        y: PAD.top - 2,
        width: PLOT_W,
        height: PLOT_H + 4
      })
    );
    defs.appendChild(clipPath);

    plottedSeries.forEach((s, idx) => {
      if (!s.area) return;
      const grad = svgEl("linearGradient", {
        id: `grad-v1-${chartKey}-${idx}`,
        x1: "0",
        y1: "0",
        x2: "0",
        y2: "1"
      });
      grad.appendChild(
        svgEl("stop", { offset: "0%", "stop-color": s.color, "stop-opacity": "0.26" })
      );
      grad.appendChild(
        svgEl("stop", { offset: "100%", "stop-color": s.color, "stop-opacity": "0.01" })
      );
      defs.appendChild(grad);
    });
    svg.appendChild(defs);

    spec.yTicks.forEach((t) => {
      const y = yToPx(t.val);
      svg.appendChild(
        svgEl("line", {
          x1: PAD.left,
          y1: y,
          x2: SVG_W - PAD.right,
          y2: y,
          class: "chart-grid-line"
        })
      );
      const text = svgEl("text", {
        x: PAD.left - 8,
        y: y + 3.5,
        "text-anchor": "end",
        class: "chart-axis-text"
      });
      text.textContent = t.label;
      svg.appendChild(text);
    });

    if (spec.limit) {
      const limitY = yToPx(spec.limit.val);
      svg.appendChild(
        svgEl("line", {
          x1: PAD.left,
          y1: limitY,
          x2: SVG_W - PAD.right,
          y2: limitY,
          class: "chart-limit-line"
        })
      );
      const limitText = svgEl("text", {
        x: SVG_W - PAD.right - 2,
        y: limitY - 6,
        "text-anchor": "end",
        class: "chart-limit-label"
      });
      limitText.textContent = spec.limit.label;
      svg.appendChild(limitText);
    }

    xTicks.forEach((label, idx) => {
      const x =
        xTicks.length <= 1
          ? PAD.left
          : PAD.left + (idx / (xTicks.length - 1)) * PLOT_W;
      const anchor = idx === 0 ? "start" : idx === xTicks.length - 1 ? "end" : "middle";
      const text = svgEl("text", {
        x,
        y: SVG_H - 6,
        "text-anchor": anchor,
        class: "chart-axis-text"
      });
      text.textContent = label;
      svg.appendChild(text);
    });

    const dataGroup = svgEl("g", { "clip-path": `url(#${clipId})` });
    plottedSeries.forEach((s, idx) => {
      if (s.area && s.pts.length > 0) {
        dataGroup.appendChild(
          svgEl("path", {
            d: buildAreaPath(s.pts, PAD.top + PLOT_H),
            fill: `url(#grad-v1-${chartKey}-${idx})`
          })
        );
      }
      if (s.pts.length > 0) {
        dataGroup.appendChild(
          svgEl("path", {
            d: buildLinePath(s.pts),
            fill: "none",
            stroke: s.color,
            "stroke-width": "1.6",
            "stroke-linejoin": "round",
            "stroke-linecap": "round"
          })
        );
      }
    });
    svg.appendChild(dataGroup);

    const crosshair = svgEl("line", {
      x1: 0,
      y1: PAD.top,
      x2: 0,
      y2: PAD.top + PLOT_H,
      class: "chart-crosshair",
      visibility: "hidden"
    });
    svg.appendChild(crosshair);

    const dots = plottedSeries.map((s) => {
      const circle = svgEl("circle", {
        cx: 0,
        cy: 0,
        r: 3.5,
        fill: s.color,
        stroke: "#12161b",
        "stroke-width": "1.5",
        visibility: "hidden"
      });
      svg.appendChild(circle);
      return circle;
    });

    const hitRect = svgEl("rect", {
      x: PAD.left,
      y: PAD.top,
      width: PLOT_W,
      height: PLOT_H,
      fill: "transparent",
      style: "cursor: crosshair"
    });
    svg.appendChild(hitRect);

    const tooltip = document.createElement("div");
    tooltip.className = "chart-tooltip";
    tooltip.setAttribute("aria-hidden", "true");

    const tooltipTime = document.createElement("div");
    tooltipTime.className = "tooltip-time";
    tooltip.appendChild(tooltipTime);

    const tooltipRows = plottedSeries.map((s) => {
      const row = document.createElement("div");
      row.className = "tooltip-row";

      const dot = document.createElement("span");
      dot.className = "tooltip-dot";
      dot.style.backgroundColor = s.color;

      const label = document.createElement("span");
      row.appendChild(dot);
      row.appendChild(label);
      tooltip.appendChild(row);
      return { label, format: s.format, name: s.name };
    });

    function updateHover(clientX) {
      if (count === 0) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;

      const relX = ((clientX - rect.left) / rect.width) * SVG_W;
      const clamped = Math.max(PAD.left, Math.min(SVG_W - PAD.right, relX));
      const ratio = (clamped - PAD.left) / PLOT_W;
      const idx = count <= 1 ? 0 : Math.round(ratio * (count - 1));
      const px = xToPx(idx);

      crosshair.setAttribute("x1", px);
      crosshair.setAttribute("x2", px);
      crosshair.setAttribute("visibility", "visible");

      tooltipTime.textContent = timePoints[idx] || "";
      plottedSeries.forEach((s, sIdx) => {
        const pt = s.pts[idx];
        const dotEl = dots[sIdx];
        const rowObj = tooltipRows[sIdx];
        if (pt) {
          dotEl.setAttribute("cx", pt.x);
          dotEl.setAttribute("cy", pt.y);
          dotEl.setAttribute("visibility", "visible");
          rowObj.label.textContent = `${rowObj.name}: ${rowObj.format(pt.val)}`;
        } else {
          dotEl.setAttribute("visibility", "hidden");
        }
      });

      tooltip.classList.add("is-visible");
      tooltip.setAttribute("aria-hidden", "false");

      const stageW = stage.clientWidth || rect.width;
      const tipW = tooltip.offsetWidth || 128;
      const pxInStage = (px / SVG_W) * stageW;
      let left = pxInStage + 10;
      if (left + tipW > stageW - 4) {
        left = Math.max(4, pxInStage - tipW - 10);
      }
      tooltip.style.left = `${left}px`;
    }

    function clearHover() {
      crosshair.setAttribute("visibility", "hidden");
      dots.forEach((d) => d.setAttribute("visibility", "hidden"));
      tooltip.classList.remove("is-visible");
      tooltip.setAttribute("aria-hidden", "true");
    }

    hitRect.addEventListener("pointermove", (e) => updateHover(e.clientX));
    hitRect.addEventListener("pointerdown", (e) => updateHover(e.clientX));
    hitRect.addEventListener("pointerleave", clearHover);
    stage.addEventListener("mouseleave", clearHover);

    stage.appendChild(svg);
    stage.appendChild(tooltip);
  }

  function renderTable(chartKey, dataset) {
    const wrap = document.getElementById(`table-wrap-${chartKey}`);
    if (!wrap) return;

    if (!openTables[chartKey]) {
      wrap.hidden = true;
      wrap.textContent = "";
      return;
    }

    wrap.hidden = false;
    wrap.textContent = "";

    const spec = getChartSpec(chartKey, dataset.limits);
    const points = dataset.time.points || [];

    const table = document.createElement("table");
    table.className = "data-table";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const thTime = document.createElement("th");
    thTime.textContent = "Waktu";
    headRow.appendChild(thTime);

    spec.series.forEach((s) => {
      const th = document.createElement("th");
      th.textContent = s.name;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (let i = points.length - 1; i >= 0; i -= 4) {
      const tr = document.createElement("tr");
      const tdTime = document.createElement("td");
      tdTime.textContent = points[i];
      tr.appendChild(tdTime);

      spec.series.forEach((s) => {
        const td = document.createElement("td");
        td.textContent = s.format(dataset[s.key]?.[i] ?? 0);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  function updateStatusPill(isLive) {
    const dot = document.getElementById("status-dot");
    const text = document.getElementById("status-text");
    if (!dot || !text) return;

    dot.classList.toggle("status-dot--live", isLive);
    dot.classList.toggle("status-dot--offline", !isLive);
    text.textContent = isLive ? "Live · SIKAT" : "Offline Demo";
  }

  function renderDashboard(dataset) {
    currentDataset = dataset;

    const kpiRamAvail = document.getElementById("kpi-ram-avail");
    const kpiUptime = document.getElementById("kpi-uptime");
    const kpiDiskAvail = document.getElementById("kpi-disk-avail");
    const kpiNetwork = document.getElementById("kpi-network");
    if (kpiRamAvail) kpiRamAvail.textContent = dataset.kpis.ramAvail;
    if (kpiUptime) kpiUptime.textContent = dataset.kpis.uptime;
    if (kpiDiskAvail) kpiDiskAvail.textContent = dataset.kpis.diskAvail;
    if (kpiNetwork) kpiNetwork.textContent = dataset.kpis.network;

    const metricRam = document.getElementById("metric-ram");
    const metricCpu = document.getElementById("metric-cpu");
    const metricDisk = document.getElementById("metric-disk");
    if (metricRam) metricRam.textContent = dataset.kpis.ramLabel;
    if (metricCpu) metricCpu.textContent = dataset.kpis.cpuLabel;
    if (metricDisk) metricDisk.textContent = dataset.kpis.diskLabel;

    ["ram", "cpu", "disk", "network"].forEach((key) => {
      renderChart(key, dataset);
      renderTable(key, dataset);
    });
  }

  const rangeCache = {};

  async function loadMetrics(rangeKey) {
    if (currentAbortController) {
      currentAbortController.abort();
    }

    if (typeof window !== "undefined" && window.location && window.location.protocol === "file:") {
      renderDashboard(generateOfflineDataset(rangeKey), false);
      return;
    }

    const chartsGrid = document.querySelector(".charts-grid");
    if (rangeCache[rangeKey]) {
      renderDashboard(rangeCache[rangeKey], true);
      if (chartsGrid) chartsGrid.classList.remove("is-loading");
    } else if (chartsGrid) {
      chartsGrid.classList.add("is-loading");
    }

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    currentAbortController = controller;

    try {
      const res = await fetch(`./api/metrics?range=${encodeURIComponent(rangeKey)}`, {
        signal: controller ? controller.signal : undefined,
        headers: { Accept: "application/json" }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const normalized = normalizeMetricsPayload(json, rangeKey);
      rangeCache[rangeKey] = normalized;
      if (rangeKey === currentRange) {
        renderDashboard(normalized, true);
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (!rangeCache[rangeKey]) {
        renderDashboard(generateOfflineDataset(rangeKey), false);
      }
    } finally {
      if (chartsGrid) chartsGrid.classList.remove("is-loading");
    }
  }

  function setRange(nextRange) {
    if (nextRange === currentRange) return;
    currentRange = nextRange;

    const buttons = document.querySelectorAll(".seg-btn[data-range]");
    buttons.forEach((btn) => {
      const active = btn.getAttribute("data-range") === nextRange;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    loadMetrics(nextRange);
  }

  function bindEvents() {
    document.querySelectorAll(".seg-btn[data-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const range = btn.getAttribute("data-range");
        if (range) setRange(range);
      });
    });

    document.querySelectorAll(".data-toggle[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-toggle");
        if (!key || !(key in openTables)) return;

        openTables[key] = !openTables[key];
        const isOpen = openTables[key];
        btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
        const textEl = btn.querySelector(".toggle-text");
        if (textEl) {
          textEl.textContent = isOpen ? "Sembunyikan data" : "Lihat data";
        }
        if (currentDataset) {
          renderTable(key, currentDataset);
        }
      });
    });
  }

  function init() {
    bindEvents();
    renderDashboard(generateOfflineDataset(currentRange), false);
    loadMetrics(currentRange);

    if (typeof window !== "undefined" && window.location && window.location.protocol !== "file:") {
      pollTimer = setInterval(() => {
        loadMetrics(currentRange);
      }, REFRESH_INTERVAL_MS);
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
