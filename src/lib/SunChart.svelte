<script>
  import { sunAltitude, minutesOfDay } from './sun.js';
  import { power, clock } from './format.js';

  /**
   * points: [{ min, w }] in 5-minute slots for today (min = minutes after midnight)
   * now: Date, sun: { sunrise, sunset }, lat/lon for the sun path
   */
  let { points = [], now, sun, lat, lon } = $props();

  let width = $state(600);
  let height = $derived(width < 520 ? 200 : 240);
  const TOP = 48;
  const BOTTOM_GAP = 26;
  let base = $derived(height - BOTTOM_GAP);

  let nowMin = $derived(minutesOfDay(now));
  let produced = $derived(points.filter(p => p.w > 0));

  // Time window: from just before sunrise (or first production) to just after sunset, whole hours.
  let domain = $derived.by(() => {
    if (!sun.sunrise || !sun.sunset) return [0, 1440];
    const rise = minutesOfDay(sun.sunrise);
    const set = minutesOfDay(sun.sunset);
    const first = produced.length ? produced[0].min : rise;
    const last = produced.length ? produced[produced.length - 1].min : set;
    return [
      Math.max(0, Math.floor((Math.min(rise, first) - 30) / 60) * 60),
      Math.min(1440, Math.ceil((Math.max(set, last) + 30) / 60) * 60)
    ];
  });

  const x = m => ((m - domain[0]) / (domain[1] - domain[0])) * width;

  let peak = $derived(produced.reduce((best, p) => (p.w > (best?.w ?? 0) ? p : best), null));

  // Round the power axis up to a tidy value with 2–4 gridlines.
  let axis = $derived.by(() => {
    const max = Math.max(peak?.w ?? 0, 1);
    const raw = max / 3;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw);
    const top = Math.ceil((max * 1.08) / step) * step;
    const ticks = [];
    for (let v = step; v <= top + 1e-9; v += step) ticks.push(v);
    return { top, ticks };
  });

  const y = w => base - (w / axis.top) * (base - TOP);

  // Draw up to the last reported production; the newest slots are zero until the logger reports them.
  let visible = $derived.by(() => {
    const end = produced.length ? produced[produced.length - 1].min : nowMin;
    return points.filter(p => p.min >= domain[0] && p.min <= Math.min(domain[1], end));
  });

  let areaPath = $derived.by(() => {
    if (visible.length < 2) return '';
    const line = visible.map(p => `${x(p.min).toFixed(1)},${y(p.w).toFixed(1)}`).join(' L');
    return `M${x(visible[0].min).toFixed(1)},${base} L${line} L${x(visible[visible.length - 1].min).toFixed(1)},${base} Z`;
  });
  let linePath = $derived(
    visible.length < 2 ? '' : 'M' + visible.map(p => `${x(p.min).toFixed(1)},${y(p.w).toFixed(1)}`).join(' L')
  );

  // The sun's real altitude across the day, scaled so its highest point reaches the top of the plot.
  let sunPath = $derived.by(() => {
    const day = new Date(now);
    const samples = [];
    for (let m = domain[0]; m <= domain[1]; m += 5) {
      day.setHours(0, m, 0, 0);
      samples.push({ m, alt: sunAltitude(day, lat, lon) });
    }
    const highest = samples.reduce((a, b) => (b.alt > a.alt ? b : a));
    const maxAlt = Math.max(highest.alt, 1);
    const sy = alt => base - (alt / maxAlt) * (base - TOP + 18);
    const d = samples
      .filter(s => s.alt > 0)
      .map((s, i) => `${i ? 'L' : 'M'}${x(s.m).toFixed(1)},${sy(s.alt).toFixed(1)}`)
      .join(' ');
    const altNow = sunAltitude(now, lat, lon);
    const dot = altNow > 0 && nowMin >= domain[0] && nowMin <= domain[1] ? { cx: x(nowMin), cy: sy(altNow) } : null;
    const apex = highest.alt > 0
      ? { cx: x(highest.m), cy: sy(highest.alt), label: `Highest sun ${Math.round(highest.alt)}°, ${clock(highest.m)}` }
      : null;
    return { d, dot, apex };
  });

  let hourTicks = $derived.by(() => {
    const span = (domain[1] - domain[0]) / 60;
    const every = [1, 2, 3, 4].find(n => span / n <= width / 56) ?? 6;
    const ticks = [];
    for (let m = domain[0]; m <= domain[1]; m += 60) if ((m / 60) % every === 0) ticks.push(m);
    return ticks;
  });

  let hover = $state(null);

  function onMove(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const m = domain[0] + ((event.clientX - rect.left) / rect.width) * (domain[1] - domain[0]);
    const slot = Math.min(Math.round(m / 5) * 5, Math.floor(nowMin / 5) * 5);
    hover = visible.find(p => p.min === slot) ?? null;
  }

  function labelAnchor(px) {
    if (px < 40) return 'start';
    if (px > width - 40) return 'end';
    return 'middle';
  }

  let summary = $derived(
    peak ? `Production today, highest ${power(peak.w).value} ${power(peak.w).unit} at ${clock(peak.min)}` : 'No production yet today'
  );
</script>

<figure class="chart" bind:clientWidth={width}>
  <svg
    {width}
    {height}
    viewBox="0 0 {width} {height}"
    role="img"
    aria-label={summary}
    onpointermove={onMove}
    onpointerleave={() => (hover = null)}
  >
    <defs>
      <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="var(--sun)" stop-opacity="0.5" />
        <stop offset="1" stop-color="var(--sun)" stop-opacity="0.04" />
      </linearGradient>
      <clipPath id="area-clip">
        <path d={areaPath} />
      </clipPath>
    </defs>

    {#if sunPath.d}
      <path class="sun-path" d={sunPath.d} />
      {#if sunPath.apex && !hover}
        <text class="apex" x={sunPath.apex.cx} y={sunPath.apex.cy - 10} text-anchor={labelAnchor(sunPath.apex.cx)}>
          {sunPath.apex.label}
        </text>
      {/if}
    {/if}

    <!-- Power gridlines only run through the production area, so they don't read as a scale for the sun path. -->
    {#each axis.ticks as t}
      <line class="tick-mark" x1="0" x2="6" y1={y(t)} y2={y(t)} />
      <text class="tick" x="10" y={y(t) + 4}>{power(t).value} {power(t).unit}</text>
    {/each}

    {#if areaPath}
      <g class="production">
        <path d={areaPath} fill="url(#fill)" />
        <g clip-path="url(#area-clip)">
          {#each axis.ticks as t}
            <line class="grid" x1="0" x2={width} y1={y(t)} y2={y(t)} />
          {/each}
        </g>
        <path class="line" d={linePath} />
      </g>
    {/if}

    <line class="horizon" x1="0" x2={width} y1={base} y2={base} />

    {#if sunPath.dot}
      <circle class="sun-glow" cx={sunPath.dot.cx} cy={sunPath.dot.cy} r="13" />
      <circle class="sun" cx={sunPath.dot.cx} cy={sunPath.dot.cy} r="6" />
    {/if}

    {#each hourTicks as m}
      <text class="hour" x={x(m)} y={height - 6} text-anchor={labelAnchor(x(m))}>{clock(m)}</text>
    {/each}

    {#if hover}
      <line class="cursor" x1={x(hover.min)} x2={x(hover.min)} y1={TOP - 6} y2={base} />
      <circle class="point" cx={x(hover.min)} cy={y(hover.w)} r="4" />
      <text class="readout" x={x(hover.min)} y="14" text-anchor={labelAnchor(x(hover.min))}>
        <tspan class="readout-time">{clock(hover.min)}</tspan>
        <tspan dx="6">{power(hover.w).value} {power(hover.w).unit}</tspan>
      </text>
    {:else if peak}
      <circle class="point" cx={x(peak.min)} cy={y(peak.w)} r="3.5" />
      <text class="readout" x={x(peak.min)} y={Math.max(14, y(peak.w) - 12)} text-anchor={labelAnchor(x(peak.min))}>
        {power(peak.w).value} {power(peak.w).unit}
      </text>
    {/if}
  </svg>
</figure>

<style>
  .chart {
    width: 100%;
  }

  svg {
    display: block;
    overflow: visible;
    touch-action: pan-y;
    user-select: none;
  }

  .grid {
    stroke: var(--night);
    stroke-opacity: 0.45;
    stroke-width: 1;
  }

  .tick-mark {
    stroke: var(--muted);
    stroke-opacity: 0.6;
  }

  .apex {
    fill: var(--sun-soft);
    fill-opacity: 0.75;
    font-size: 11px;
  }

  .horizon {
    stroke: var(--muted);
    stroke-opacity: 0.6;
    stroke-width: 1;
  }

  .tick,
  .hour {
    fill: var(--muted);
    font-size: 11px;
  }

  .sun-path {
    fill: none;
    stroke: var(--sun-soft);
    stroke-opacity: 0.45;
    stroke-width: 1.5;
    stroke-dasharray: 1 5;
    stroke-linecap: round;
  }

  .line {
    fill: none;
    stroke: var(--sun);
    stroke-width: 2;
    stroke-linejoin: round;
  }

  .production {
    transform-box: fill-box;
    transform-origin: bottom;
    animation: rise 900ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }

  @keyframes rise {
    from { transform: scaleY(0); }
  }

  .sun {
    fill: var(--sun);
  }

  .sun-glow {
    fill: var(--sun);
    opacity: 0.18;
  }

  .cursor {
    stroke: var(--text);
    stroke-opacity: 0.35;
  }

  .point {
    fill: var(--night);
    stroke: var(--sun);
    stroke-width: 2;
  }

  .readout {
    fill: var(--text);
    font-size: 13px;
    font-weight: 600;
  }

  .readout-time {
    fill: var(--muted);
    font-weight: 400;
  }

  @media (prefers-reduced-motion: reduce) {
    .production {
      animation: none;
    }
  }
</style>
