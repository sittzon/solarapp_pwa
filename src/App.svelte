<script>
  import { onMount } from 'svelte';
  import Card from './lib/Card.svelte';
  import Chart from './lib/Chart.svelte';
  import './lib/theme.css';

  const API_URL = import.meta.env.VITE_API_URL || "/api/";
  const SMHI_URL = 'https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/16.349/lat/56.678/data.json';

  // `loaded` is only false until the first response, so periodic refreshes
  // update values in place instead of flashing spinners.
  let loaded = $state({ status: false, now: false, summary: false, timeline: false, temp: false });
  let failed = $state({ status: false, now: false, summary: false, timeline: false, temp: false });
  let lastUpdate = $state('');
  let status = $state('');
  let powerNow = $state(0);
  let powerUnit = $state('W');
  let temperature = $state('');
  let today = $state(0);
  let month = $state(0);
  let year = $state(0);
  let total = $state(0);
  let totalUnit = $state('kWh');
  let timelineData = $state({ x: [], y: [] });

  const sourceNames = { status: 'status', now: 'current production', summary: 'summary', timeline: 'timeline', temp: 'temperature' };
  let failedSources = $derived(Object.keys(failed).filter(k => failed[k]).map(k => sourceNames[k]));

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

  const round1 = v => Math.round(v * 10) / 10;

  function applyStatus(json) {
    status = json.Status;
  }

  function applyEnergyNow(json) {
    const power = json.Energy;
    if (power > 1000) {
      powerNow = round1(power / 1000);
      powerUnit = 'kW';
    } else {
      powerNow = power;
      powerUnit = 'W';
    }
  }

  function applyEnergySummary(json) {
    today = round1(json.Today);
    month = round1(json.Month);
    year = round1(json.Year);
    total = round1(json.Total);
    totalUnit = json.Unit;
  }

  function applyTimeline(json) {
    const intervalData = {};
    for (const point of json) {
      const interval = point.TimeStamp.substring(11, 16);
      const value = point.Value * 1000;
      intervalData[interval] ??= { sum: 0, count: 0 };
      intervalData[interval].sum += value;
      intervalData[interval].count += 1;
    }
    const x = [];
    const y = [];
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 5) {
        const interval = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
        x.push(interval);
        const d = intervalData[interval];
        y.push(d && d.count > 0 ? Math.round(d.sum / d.count) : 0);
      }
    }
    timelineData = { x, y };
  }

  function applySmhi(json) {
    const t = json.timeSeries?.[0]?.data?.air_temperature;
    if (typeof t !== 'number') throw new Error('No air_temperature in SMHI response');
    temperature = t;
  }

  async function fetchAllData() {
    await Promise.all([
      load('status', `${API_URL}status`, applyStatus),
      load('now', `${API_URL}now`, applyEnergyNow),
      load('summary', `${API_URL}summary`, applyEnergySummary),
      load('timeline', `${API_URL}timeline`, applyTimeline),
      load('temp', SMHI_URL, applySmhi)
    ]);
    lastUpdate = new Date().toLocaleTimeString();
  }

  function getMaxPower() {
    return Math.max(...timelineData.y, 1);
  }

  onMount(() => {
    fetchAllData();
    const interval = setInterval(fetchAllData, 60000);
    return () => clearInterval(interval);
  });
</script>

<div class="app">

  <div class="grid">
    <Card loading={!loaded.status} title="Status">
      <div class="value" class:green={status === 'Online'} class:red={status === 'Offline'}>{status || 'Unknown'}</div>
    </Card>

    <Card loading={!loaded.now} title="Current Production">
      <div class="value green">{powerNow}
        <span class="unit">{powerUnit}</span>
      </div>
    </Card>

    <Card loading={!loaded.summary} title="Today's Production">
      <div class="value green">{today}
        <span class="unit">{totalUnit}</span>
      </div>
    </Card>

    <Card loading={!loaded.temp} title="Temperature">
      <div class="value blue">{temperature === '' ? '–' : temperature}
        <span class="unit">°C</span>
      </div>
    </Card>

    <Card span={2} loading={!loaded.timeline} title="Production (Last 24 Hours)" subtitle="Peak: {(getMaxPower() / 1000).toFixed(2)} kW">
      <Chart data={timelineData.y} labels={timelineData.x} maxValue={getMaxPower()} />
    </Card>

    <Card loading={!loaded.summary} title="This Month">
      <div class="value green">{month}
        <span class="unit">{totalUnit}</span>
      </div>
    </Card>

    <Card loading={!loaded.summary} title="This Year">
      <div class="value green">{year}
        <span class="unit">{totalUnit}</span>
      </div>
    </Card>

    <Card loading={!loaded.summary} title="Total Lifetime">
      <div class="value green">{(total / 1000).toFixed(2)}
        <span class="unit">MWh</span>
      </div>
    </Card>
  </div>

  <footer>
    {#if lastUpdate}Updated at {lastUpdate}{:else}Loading…{/if}
    {#if failedSources.length}
      <div class="error">Could not fetch {failedSources.join(', ')} – showing last known values</div>
    {/if}
  </footer>
</div>

<style>
  :global(*) {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  }

  :global(body) {
    background: var(--color-bg);
    color: var(--color-text);
    min-height: 100vh;
  }

  .app {
    padding: 20px;
    max-width: 900px;
    margin: 0 auto;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 16px;
  }

  .value {
    font-size: 2rem;
    font-weight: 600;
  }

  .unit
  {
    font-size: 1.5rem;
    font-weight: 100;
    color: var(--color-text-muted);
  }

  .green { color: var(--color-green); }
  .blue { color: var(--color-blue); }
  .red { color: var(--color-red); }

  footer .error {
    margin-top: 6px;
    color: var(--color-red);
  }

  footer {
    margin-top: 30px;
    color: var(--color-text-muted);
    font-size: 0.8rem;
    text-align: center;
  }
</style>