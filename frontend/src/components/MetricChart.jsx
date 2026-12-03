import React, { useId, useRef, useState } from "react";

const SVG_W = 540;
const SVG_H = 200;
const PAD = { top: 14, right: 10, bottom: 28, left: 72 };
const PLOT_W = SVG_W - PAD.left - PAD.right;
const PLOT_H = SVG_H - PAD.top - PAD.bottom;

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

export default function MetricChart({
  ariaLabel,
  maxY,
  yTicks,
  limit,
  xTicks,
  timePoints,
  series
}) {
  const rawId = useId();
  const uid = rawId.replace(/:/g, "");
  const clipId = `clip-${uid}`;

  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const tooltipRef = useRef(null);

  const [hoverIdx, setHoverIdx] = useState(null);
  const [tipLeft, setTipLeft] = useState(0);

  const count = timePoints?.length || 0;
  const safeMaxY = maxY > 0 ? maxY : 1;

  const yToPx = (val) => PAD.top + PLOT_H - (Math.min(safeMaxY, Math.max(0, val)) / safeMaxY) * PLOT_H;
  const xToPx = (idx) => {
    if (count <= 1) return PAD.left;
    return PAD.left + (idx / (count - 1)) * PLOT_W;
  };

  const plottedSeries = series.map((s) => {
    const values = s.values || [];
    const pts = values.map((v, i) => ({
      x: xToPx(i),
      y: yToPx(Number(v) || 0),
      val: Number(v) || 0
    }));
    return { ...s, pts };
  });

  function updateHover(clientX) {
    if (!svgRef.current || !stageRef.current || count === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width) return;

    const relX = ((clientX - rect.left) / rect.width) * SVG_W;
    const clamped = Math.max(PAD.left, Math.min(SVG_W - PAD.right, relX));
    const ratio = (clamped - PAD.left) / PLOT_W;
    const idx = count <= 1 ? 0 : Math.round(ratio * (count - 1));
    const px = xToPx(idx);

    const stageW = stageRef.current.clientWidth || rect.width;
    const tipW = tooltipRef.current?.offsetWidth || 128;
    const pxInStage = (px / SVG_W) * stageW;
    let left = pxInStage + 10;
    if (left + tipW > stageW - 4) {
      left = Math.max(4, pxInStage - tipW - 10);
    }

    setHoverIdx(idx);
    setTipLeft(left);
  }

  function clearHover() {
    setHoverIdx(null);
  }

  const activeX = hoverIdx !== null ? xToPx(hoverIdx) : 0;

  return (
    <div
      className="chart-stage"
      ref={stageRef}
      onMouseLeave={clearHover}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        className="chart-svg"
        role="img"
        aria-label={ariaLabel}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={PAD.left} y={PAD.top - 2} width={PLOT_W} height={PLOT_H + 4} />
          </clipPath>
          {plottedSeries.map((s, idx) =>
            s.area ? (
              <linearGradient
                key={`grad-${idx}`}
                id={`grad-${uid}-${idx}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={s.color} stopOpacity="0.26" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
              </linearGradient>
            ) : null
          )}
        </defs>

        {yTicks.map((t) => {
          const y = yToPx(t.val);
          return (
            <g key={t.label}>
              <line
                x1={PAD.left}
                y1={y}
                x2={SVG_W - PAD.right}
                y2={y}
                className="chart-grid-line"
              />
              <text
                x={PAD.left - 8}
                y={y + 3.5}
                textAnchor="end"
                className="chart-axis-text"
              >
                {t.label}
              </text>
            </g>
          );
        })}

        {limit ? (
          <g>
            <line
              x1={PAD.left}
              y1={yToPx(limit.val)}
              x2={SVG_W - PAD.right}
              y2={yToPx(limit.val)}
              className="chart-limit-line"
            />
            <text
              x={SVG_W - PAD.right - 2}
              y={yToPx(limit.val) - 6}
              textAnchor="end"
              className="chart-limit-label"
            >
              {limit.label}
            </text>
          </g>
        ) : null}

        {(xTicks || []).map((label, idx) => {
          const x =
            xTicks.length <= 1
              ? PAD.left
              : PAD.left + (idx / (xTicks.length - 1)) * PLOT_W;
          const anchor =
            idx === 0 ? "start" : idx === xTicks.length - 1 ? "end" : "middle";
          return (
            <text
              key={`${label}-${idx}`}
              x={x}
              y={SVG_H - 6}
              textAnchor={anchor}
              className="chart-axis-text"
            >
              {label}
            </text>
          );
        })}

        <g clipPath={`url(#${clipId})`}>
          {plottedSeries.map((s, idx) => (
            <g key={s.name}>
              {s.area && s.pts.length > 0 ? (
                <path
                  d={buildAreaPath(s.pts, PAD.top + PLOT_H)}
                  fill={`url(#grad-${uid}-${idx})`}
                />
              ) : null}
              {s.pts.length > 0 ? (
                <path
                  d={buildLinePath(s.pts)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null}
            </g>
          ))}
        </g>

        {hoverIdx !== null ? (
          <line
            x1={activeX}
            y1={PAD.top}
            x2={activeX}
            y2={PAD.top + PLOT_H}
            className="chart-crosshair"
          />
        ) : null}

        {hoverIdx !== null
          ? plottedSeries.map((s) => {
              const pt = s.pts[hoverIdx];
              if (!pt) return null;
              return (
                <circle
                  key={`dot-${s.name}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={3.5}
                  fill={s.color}
                  stroke="#12161b"
                  strokeWidth="1.5"
                />
              );
            })
          : null}

        <rect
          x={PAD.left}
          y={PAD.top}
          width={PLOT_W}
          height={PLOT_H}
          fill="transparent"
          style={{ cursor: "crosshair" }}
          onPointerMove={(e) => updateHover(e.clientX)}
          onPointerDown={(e) => updateHover(e.clientX)}
          onPointerLeave={clearHover}
        />
      </svg>

      <div
        ref={tooltipRef}
        className={`chart-tooltip${hoverIdx !== null ? " is-visible" : ""}`}
        style={{ left: `${tipLeft}px` }}
        aria-hidden={hoverIdx === null}
      >
        {hoverIdx !== null ? (
          <>
            <div className="tooltip-time">{timePoints[hoverIdx]}</div>
            {plottedSeries.map((s) => {
              const pt = s.pts[hoverIdx];
              if (!pt) return null;
              return (
                <div key={s.name} className="tooltip-row">
                  <span
                    className="tooltip-dot"
                    style={{ backgroundColor: s.color }}
                  />
                  <span>
                    {s.name}: {s.format(pt.val)}
                  </span>
                </div>
              );
            })}
          </>
        ) : null}
      </div>
    </div>
  );
}
