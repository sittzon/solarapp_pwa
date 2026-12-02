<script>
  import { onMount } from 'svelte';
  import SunChart from './lib/SunChart.svelte';
  import { sunTimes, minutesOfDay } from './lib/sun.js';
  import * as format from './lib/format.js';

  const API_URL = import.meta.env.VITE_API_URL || '/api/';
  const LAT = 56.678;
  const LON = 16.349;
  const SMHI_URL = `https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${LON}/lat/${LAT}/data.json`;

  // `loaded` is only false until the first response, so periodic refreshes
  // update values in place instead of showing placeholders again.
  let loaded = $state({ status: false, now: false, summary: false, timeline: false, temp: false });
  let failed = $state({ status: false, now: false, summary: false, timeline: false, temp: false });
  let now = $state(new Date());
  let lastUpdate = $state(null);
  let status = $state('');
  let watts = $state(0);
  let temperature = $state(null);
  let summary = $state({ today: 0, month: 0, year: 0, total: 0 });
  let points = $state([]);

  const sourceNames = {
    status: 'inverter status',
    now: 'current production',
    summary: 'production totals',
    timeline: "today's production curve",
    temp: 'outdoor temperature'
  };
  let failedSources = $derived(Object.keys(failed).filter(k => failed[k]).map(k => sourceNames[k]));

  let sun = $derived(sunTimes(now, LAT, LON));
  let sunLine = $derived.by(() => {
    if (!sun.sunrise || !sun.sunset) return '';
    const m = minutesOfDay(now);
    const rise = format.clock(minutesOfDay(sun.sunrise));
    const set = format.clock(minutesOfDay(sun.sunset));
    if (m < minutesOfDay(sun.sunrise)) return `Sunrise at ${rise}`;
    if (m < minutesOfDay(sun.sunset)) return `Sunset at ${set}`;
    return `The sun set at ${set}`;
  });

  let powerNow = $derived(format.power(watts));
  let todayEnergy = $derived(format.energy(summary.today));
  let totals = $derived([
    { label: 'This month', ...format.energy(summary.month) },
    { label: 'This year', ...format.energy(summary.year) },
    { label: 'Since install', ...format.energy(summary.total) }
  ]);

  async function load(key, url, apply) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      apply(await res.json());
      failed[key] = false;
    } catch (e) {
      console.error(`${key} error:`, e);
      failed[key] = true;
    } finally {
      loaded[key] = true;
    }
  }

  function applyTimeline(json) {
    const slots = new Map();
    for (const point of json) {
      const min = Number(point.TimeStamp.substring(11, 13)) * 60 + Number(point.TimeStamp.substring(14, 16));
      const slot = slots.get(min) ?? { sum: 0, count: 0 };
      slot.sum += point.Value * 1000;
      slot.count += 1;
      slots.set(min, slot);
    }
    const result = [];
    for (let min = 0; min < 1440; min += 5) {
      const slot = slots.get(min);
      result.push({ min, w: slot ? Math.round(slot.sum / slot.count) : 0 });
    }
    points = result;
  }

  function applySmhi(json) {
    const t = json.timeSeries?.[0]?.data?.air_temperature;
    if (typeof t !== 'number') throw new Error('No air_temperature in SMHI response');
    temperature = t;
  }

  async function fetchAllData() {
    await Promise.all([
      load('status', `${API_URL}status`, json => (status = json.Status)),
      load('now', `${API_URL}now`, json => (watts = json.Energy)),
      load('summary', `${API_URL}summary`, json => {
        summary = { today: json.Today, month: json.Month, year: json.Year, total: json.Total };
      }),
      load('timeline', `${API_URL}timeline`, applyTimeline),
      load('temp', SMHI_URL, applySmhi)
    ]);
    now = new Date();
    lastUpdate = now;
  }

  onMount(() => {
    fetchAllData();
    const interval = setInterval(fetchAllData, 60000);
    return () => clearInterval(interval);
  });
</script>

<main class="app">
  <header class="meta">
    <span class="status" class:online={status === 'Online'} class:offline={status === 'Offline'}>
      <i class="dot" aria-hidden="true"></i>
      {#if !loaded.status}Checking inverter{:else}Inverter {status ? status.toLowerCase() : 'status unknown'}{/if}
    </span>
    {#if temperature !== null}
      <span class="temp">{Math.round(temperature * 10) / 10}° outside</span>
    {/if}
    <span class="updated">
      {#if lastUpdate}Updated {lastUpdate.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })}{/if}
    </span>
  </header>

  <section class="hero" aria-label="Production right now">
    <p class="now" class:pending={!loaded.now}>
      {#if loaded.now}
        {powerNow.value}<span class="unit">{powerNow.unit}</span>
      {:else}
        –
      {/if}
    </p>
    <p class="context">
      {#if loaded.summary}
        <strong>{todayEnergy.value} {todayEnergy.unit}</strong> produced today.
      {/if}
      {sunLine}.
    </p>

    <SunChart {points} {now} {sun} lat={LAT} lon={LON} />
  </section>

  <dl class="totals">
    {#each totals as item}
      <div>
        <dt>{item.label}</dt>
        <dd>
          {#if loaded.summary}{item.value}<span class="unit">{item.unit}</span>{:else}–{/if}
        </dd>
      </div>
    {/each}
  </dl>

  {#if failedSources.length}
    <p class="error" role="status">
      Couldn't fetch {failedSources.join(', ')}. Showing the last values received; trying again every minute.
    </p>
  {/if}
</main>

<style>
  .app {
    max-width: 960px;
    margin: 0 auto;
    padding: max(20px, env(safe-area-inset-top)) clamp(20px, 5vw, 48px) max(32px, env(safe-area-inset-bottom));
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 20px;
    font-size: 0.875rem;
    color: var(--muted);
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--muted);
  }

  .online .dot {
    background: var(--ok);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 25%, transparent);
  }

  .offline .dot {
    background: var(--bad);
  }

  .temp {
    color: var(--sky);
  }

  .updated {
    margin-left: auto;
  }

  .hero {
    margin-top: clamp(28px, 7vw, 64px);
  }

  .now {
    font-size: clamp(5.5rem, 24vw, 10rem);
    font-weight: 700;
    font-variation-settings: 'wdth' 82;
    line-height: 0.82;
    letter-spacing: -0.03em;
    color: var(--sun);
  }

  .now.pending {
    color: var(--horizon);
  }

  .unit {
    margin-left: 0.18em;
    font-size: 0.34em;
    font-weight: 300;
    font-variation-settings: 'wdth' 100;
    letter-spacing: 0;
    color: var(--muted);
  }

  .context {
    margin-top: 18px;
    margin-bottom: clamp(20px, 4vw, 36px);
    max-width: 40ch;
    font-size: clamp(1.05rem, 2.6vw, 1.25rem);
    color: var(--muted);
  }

  .context strong {
    font-weight: 600;
    color: var(--text);
  }

  .totals {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    margin-top: clamp(28px, 5vw, 44px);
    border-top: 1px solid var(--horizon);
  }

  .totals div {
    padding: 16px 12px 0;
    border-left: 1px solid var(--horizon);
  }

  .totals div:first-child {
    padding-left: 0;
    border-left: 0;
  }

  dt {
    font-size: 0.875rem;
    color: var(--muted);
  }

  dd {
    margin-top: 4px;
    font-size: clamp(1.3rem, 5vw, 2.1rem);
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }

  dd .unit {
    margin-left: 0.25em;
    font-size: 0.55em;
    font-weight: 400;
  }

  .error {
    margin-top: 28px;
    padding: 12px 14px;
    border-left: 3px solid var(--bad);
    background: color-mix(in srgb, var(--bad) 10%, transparent);
    font-size: 0.9rem;
    max-width: 60ch;
  }
</style>
