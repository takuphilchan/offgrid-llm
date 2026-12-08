import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserWorkspace} from '../browser-workspace.mjs';

const source = process.env.OFFGRID_TEST_FORECAST_SOURCE_URL;
const dataOrigin = 'https://api.open-meteo.com';

test('read the requested afternoon from the public forecast chart and its displayed data link', {
  skip: !source && 'set OFFGRID_TEST_FORECAST_SOURCE_URL to a current public forecast receipt',
  timeout: 90000,
}, async t => {
  const chart = new URL(source);
  assert.equal(chart.origin, 'https://open-meteo.com');
  assert.equal(chart.pathname, '/en/docs');
  assert.equal(chart.hash, '#api_response');
  assert.equal(chart.searchParams.get('time_mode'), 'time_interval');
  const date = chart.searchParams.get('start_date');
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(chart.searchParams.get('end_date'), date);
  const started = performance.now();
  const workspace = await BrowserWorkspace.open(source, {
    additionalOrigins: [dataOrigin], headless: true,
    networkMode: process.env.OFFGRID_TEST_FORECAST_NETWORK_MODE || 'direct',
  });
  t.after(() => workspace.close());
  const elapsed = () => Math.round(performance.now() - started);
  const openMs = elapsed();

  // The site hydrates its chart and link after navigation. Retry reads only.
  let control, observation;
  for (let i = 0; i < 10 && !control; i++) {
    try {
      observation = await workspace.execute('browser_search', {role:'link', name:'', text:'Open in new tab'});
      for (;;) {
        control = observation.elements.find(el => {
          if (!el.href) return false;
          const dest = new URL(el.href);
          return dest.origin === dataOrigin && dest.pathname === '/v1/forecast' &&
            ['latitude','longitude','hourly','timezone','start_date','end_date'].every(key =>
              dest.searchParams.get(key) === chart.searchParams.get(key));
        });
        if (control || !observation.controls_limited || !observation.next_cursor) break;
        observation = await workspace.execute('browser_inspect', {observation_id:observation.observation_id, cursor:observation.next_cursor});
      }
    } catch (error) {
      if (error.code !== 'computer_browser_observation_failed' || error.message !== 'observation_changed') throw error;
    }
    if (!control) await delay(400);
  }
  assert.ok(control, 'did not observe the date-scoped forecast data link');
  const click = await workspace.execute('browser_click', {observation_id:observation.observation_id, element:control.id});
  assert.equal(click.dispatched, true);
  let dataTab;
  for (let i = 0; i < 40 && !dataTab; i++) {
    const list = await workspace.execute('browser_tabs', {});
    dataTab = list.tabs.find(tab => tab.available && tab.url === control.href);
    if (!dataTab) await delay(250);
  }
  assert.ok(dataTab, 'forecast link did not open the observed data URL');
  await workspace.execute('browser_tab_select', {tab_id:dataTab.tab_id});
  const page = await workspace.execute('browser_observe', {});
  assert.equal(page.url, control.href);
  assert.equal(page.text_limited, false);
  const payload = JSON.parse(page.text.slice(page.text.indexOf('{'), page.text.lastIndexOf('}') + 1));
  const {time, precipitation_probability: probability, rain} = payload.hourly;
  assert.ok(time.every(hour => typeof hour === 'string' && hour.startsWith(date + 'T')), 'data tab returned a different date');
  assert.equal(probability.length, time.length);
  assert.equal(rain.length, time.length);
  assert.ok(Number.isInteger(payload.utc_offset_seconds));
  const localClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: chart.searchParams.get('timezone'), dateStyle:'short', timeStyle:'short', hourCycle:'h23',
  });
  assert.equal(payload.hourly_units.precipitation_probability, '%');
  assert.equal(payload.hourly_units.rain, 'mm');
  const afternoon = time.flatMap((hour, i) => {
    if (Number(hour.slice(11,13)) < 12 || Number(hour.slice(11,13)) >= 18) return [];
    const instant = Date.parse(hour + 'Z') - payload.utc_offset_seconds * 1000;
    const parts = Object.fromEntries(localClock.formatToParts(instant).map(({type,value}) => [type,value]));
    assert.equal(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`, hour, 'clock must agree with the requested location');
    assert.ok(Number.isFinite(probability[i]) && probability[i] >= 0 && probability[i] <= 100);
    assert.ok(Number.isFinite(rain[i]) && rain[i] >= 0);
    return [{hour, probability:probability[i], rain_mm:rain[i]}];
  });
  assert.equal(new Set(afternoon.map(row => row.hour)).size, 6);
  const peak = afternoon.reduce((a,b) => a.probability >= b.probability ? a : b);
  const proof = await workspace.execute('browser_verify', {text:peak.hour});
  assert.equal(proof.verified, true);
  assert.equal(proof.document_id, page.document_id);
  t.diagnostic(JSON.stringify({date, timezone:chart.searchParams.get('timezone'), peak, open_ms:openMs, verified_ms:elapsed()}));
});
