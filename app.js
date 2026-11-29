/* Local Weather – hourly, daily and 14-day forecast using the free Open-Meteo API. */
(() => {
  'use strict';

  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
  const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
  const REVERSE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
  const OUTLOOK_DAYS = 14;

  const HOURLY = [
    'temperature_2m', 'apparent_temperature', 'relative_humidity_2m',
    'precipitation_probability', 'precipitation', 'rain', 'showers', 'snowfall',
    'weather_code', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
    'sunshine_duration', 'is_day',
  ];
  const DAILY = [
    'weather_code', 'temperature_2m_max', 'temperature_2m_min',
    'apparent_temperature_max', 'apparent_temperature_min',
    'sunrise', 'sunset', 'daylight_duration', 'sunshine_duration', 'uv_index_max',
    'precipitation_sum', 'rain_sum', 'showers_sum', 'snowfall_sum',
    'precipitation_probability_max',
    'wind_speed_10m_max', 'wind_gusts_10m_max', 'wind_direction_10m_dominant',
  ];
  const CURRENT = [
    'temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'is_day',
    'weather_code', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'precipitation',
  ];

  // WMO weather interpretation codes → [description, day icon, night icon]
  const WMO = {
    0: ['Clear sky', '☀️', '🌙'],
    1: ['Mainly clear', '🌤️', '🌙'],
    2: ['Partly cloudy', '⛅', '☁️'],
    3: ['Overcast', '☁️', '☁️'],
    45: ['Fog', '🌫️', '🌫️'],
    48: ['Rime fog', '🌫️', '🌫️'],
    51: ['Light drizzle', '🌦️', '🌧️'],
    53: ['Drizzle', '🌦️', '🌧️'],
    55: ['Dense drizzle', '🌧️', '🌧️'],
    56: ['Freezing drizzle', '🌧️', '🌧️'],
    57: ['Freezing drizzle', '🌧️', '🌧️'],
    61: ['Light rain', '🌦️', '🌧️'],
    63: ['Rain', '🌧️', '🌧️'],
    65: ['Heavy rain', '🌧️', '🌧️'],
    66: ['Freezing rain', '🌧️', '🌧️'],
    67: ['Heavy freezing rain', '🌧️', '🌧️'],
    71: ['Light snow', '🌨️', '🌨️'],
    73: ['Snow', '🌨️', '🌨️'],
    75: ['Heavy snow', '❄️', '❄️'],
    77: ['Snow grains', '🌨️', '🌨️'],
    80: ['Light showers', '🌦️', '🌧️'],
    81: ['Showers', '🌧️', '🌧️'],
    82: ['Violent showers', '⛈️', '⛈️'],
    85: ['Snow showers', '🌨️', '🌨️'],
    86: ['Heavy snow showers', '❄️', '❄️'],
    95: ['Thunderstorm', '⛈️', '⛈️'],
    96: ['Thunderstorm with hail', '⛈️', '⛈️'],
    99: ['Thunderstorm with hail', '⛈️', '⛈️'],
  };
  const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);

  const $ = (id) => document.getElementById(id);
  const els = {
    placeName: $('place-name'), placeMeta: $('place-meta'), status: $('status'), content: $('content'),
    btnLocate: $('btn-locate'), btnUnits: $('btn-units'), btnRefresh: $('btn-refresh'),
    form: $('search-form'), input: $('search-input'), results: $('search-results'),
    nowIcon: $('now-icon'), nowTemp: $('now-temp'), nowDesc: $('now-desc'), nowFeels: $('now-feels'), nowStats: $('now-stats'),
    hourlySub: $('hourly-sub'), dayStats: $('day-stats'), chart: $('hourly-chart'), hourlyList: $('hourly-list'),
    dailyList: $('daily-list'),
  };

  // ---------- storage (best effort) ----------
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('wx:' + k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('wx:' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  };

  const state = {
    imperial: store.get('imperial') ?? /^en-(US|LR|MM)$/i.test(navigator.language || ''),
    location: null, // { lat, lon, name, detail }
    data: null,     // processed forecast
    selectedDay: 0,
  };

  // ---------- units ----------
  const temp = (c) => (c == null ? '–' : Math.round(state.imperial ? c * 9 / 5 + 32 : c) + '°');
  const speed = (kmh) => (kmh == null ? '–' : state.imperial ? Math.round(kmh * 0.621371) + ' mph' : Math.round(kmh) + ' km/h');
  const precip = (mm) => {
    if (!mm) return '0 ' + (state.imperial ? 'in' : 'mm');
    return state.imperial ? (mm / 25.4).toFixed(2) + ' in' : (mm < 10 ? mm.toFixed(1) : Math.round(mm)) + ' mm';
  };
  const snowAmt = (cm) => {
    if (!cm) return '0 ' + (state.imperial ? 'in' : 'cm');
    return state.imperial ? (cm / 2.54).toFixed(1) + ' in' : cm.toFixed(1) + ' cm';
  };
  const hours = (sec) => (sec == null ? '–' : (sec / 3600).toFixed(sec >= 36000 ? 0 : 1) + ' h');
  const pct = (p) => (p == null ? '–' : Math.round(p) + '%');
  const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg % 360) / 45)) % 8];
  // Arrow points where the wind blows TO (meteorological direction is where it comes FROM).
  const windArrow = (deg) => (deg == null ? '' :
    `<span class="arrow" style="transform:rotate(${(deg + 180) % 360}deg)" aria-hidden="true">↑</span>`);

  const wmo = (code, isDay = true) => {
    const w = WMO[code] || ['Unknown', '❔', '❔'];
    return { desc: w[0], icon: isDay ? w[1] : w[2] };
  };

  // ---------- time helpers (API returns local wall-clock times thanks to timezone=auto) ----------
  const parseLocal = (s) => { // "2026-11-29T14:00" → Date in UTC representing that wall-clock time
    const [d, t = '00:00'] = s.split('T');
    const [y, m, day] = d.split('-').map(Number);
    const [hh, mm] = t.split(':').map(Number);
    return new Date(Date.UTC(y, m - 1, day, hh, mm));
  };
  const fmtTime = (s) => {
    const d = parseLocal(s);
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  };
  const fmtHour = (s) => parseLocal(s).toLocaleTimeString(undefined, { hour: 'numeric', timeZone: 'UTC' });
  const fmtDay = (s, i) => {
    const d = parseLocal(s);
    if (i === 0) return 'Today';
    if (i === 1) return 'Tomorrow';
    return d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });
  };
  const fmtDate = (s) => parseLocal(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const fmtLongDate = (s) => parseLocal(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  // Current wall-clock time at the forecast location, as "YYYY-MM-DDTHH:MM".
  const localNowIso = (utcOffsetSec) => new Date(Date.now() + utcOffsetSec * 1000).toISOString().slice(0, 16);

  // ---------- rain vs. snow split ----------
  // Open-Meteo gives a single precipitation probability. We split it into rain and snow
  // using the forecast amounts (snowfall cm → water mm at ~0.7 cm per mm), falling back
  // to the weather code and temperature when no amount is forecast.
  function snowShare(rainMm, snowCm, tempC, code) {
    const snowWater = (snowCm || 0) / 0.7;
    const total = (rainMm || 0) + snowWater;
    if (total > 0.01) return snowWater / total;
    if (SNOW_CODES.has(code)) return 1;
    if (tempC == null) return 0;
    if (tempC <= 0) return 1;
    if (tempC >= 2.5) return 0;
    return (2.5 - tempC) / 2.5;
  }
  function splitChance(prob, rainMm, snowCm, tempC, code) {
    const p = prob ?? 0;
    const s = snowShare(rainMm, snowCm, tempC, code);
    return { rain: Math.round(p * (1 - s)), snow: Math.round(p * s) };
  }

  // ---------- data ----------
  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) {
      let reason = res.statusText;
      try { reason = (await res.json()).reason || reason; } catch { /* ignore */ }
      throw new Error(`Request failed (${res.status}): ${reason}`);
    }
    return res.json();
  }

  async function loadForecast(lat, lon) {
    const params = new URLSearchParams({
      latitude: lat.toFixed(4), longitude: lon.toFixed(4),
      hourly: HOURLY.join(','), daily: DAILY.join(','), current: CURRENT.join(','),
      timezone: 'auto', forecast_days: '16',
    });
    const raw = await fetchJson(`${FORECAST_URL}?${params}`);
    return processForecast(raw);
  }

  function processForecast(raw) {
    const h = raw.hourly, d = raw.daily;
    const hourly = h.time.map((time, i) => {
      const rain = (h.rain?.[i] || 0) + (h.showers?.[i] || 0);
      const chance = splitChance(h.precipitation_probability?.[i], rain, h.snowfall?.[i], h.temperature_2m[i], h.weather_code[i]);
      return {
        time,
        date: time.slice(0, 10),
        temp: h.temperature_2m[i],
        feels: h.apparent_temperature?.[i],
        humidity: h.relative_humidity_2m?.[i],
        prob: h.precipitation_probability?.[i],
        rain, snow: h.snowfall?.[i] || 0,
        rainChance: chance.rain, snowChance: chance.snow,
        code: h.weather_code[i],
        wind: h.wind_speed_10m?.[i], windDir: h.wind_direction_10m?.[i], gust: h.wind_gusts_10m?.[i],
        sunshine: h.sunshine_duration?.[i] ?? 0,
        isDay: h.is_day?.[i] !== 0,
      };
    });

    const daily = d.time.map((date, i) => {
      const hrs = hourly.filter((x) => x.date === date);
      const hum = hrs.map((x) => x.humidity).filter((v) => v != null);
      const rain = (d.rain_sum?.[i] || 0) + (d.showers_sum?.[i] || 0);
      const snow = d.snowfall_sum?.[i] || 0;
      const tMean = (d.temperature_2m_max[i] + d.temperature_2m_min[i]) / 2;
      // Daily chance = max hourly chance of each type (more informative than a fixed split).
      let rainChance = Math.max(0, ...hrs.map((x) => x.rainChance));
      let snowChance = Math.max(0, ...hrs.map((x) => x.snowChance));
      if (!hrs.length || hrs.every((x) => x.prob == null)) {
        const c = splitChance(d.precipitation_probability_max?.[i], rain, snow, tMean, d.weather_code[i]);
        rainChance = c.rain; snowChance = c.snow;
      }
      return {
        date,
        code: d.weather_code[i],
        max: d.temperature_2m_max[i], min: d.temperature_2m_min[i],
        feelsMax: d.apparent_temperature_max?.[i], feelsMin: d.apparent_temperature_min?.[i],
        sunrise: d.sunrise?.[i], sunset: d.sunset?.[i],
        daylight: d.daylight_duration?.[i], sunshine: d.sunshine_duration?.[i],
        uv: d.uv_index_max?.[i],
        precipSum: d.precipitation_sum?.[i] || 0, rain, snow,
        prob: d.precipitation_probability_max?.[i],
        rainChance, snowChance,
        wind: d.wind_speed_10m_max?.[i], gust: d.wind_gusts_10m_max?.[i], windDir: d.wind_direction_10m_dominant?.[i],
        humidity: hum.length ? hum.reduce((a, b) => a + b, 0) / hum.length : null,
        humMin: hum.length ? Math.min(...hum) : null, humMax: hum.length ? Math.max(...hum) : null,
      };
    }).slice(0, OUTLOOK_DAYS);

    return {
      current: raw.current,
      hourly, daily,
      utcOffset: raw.utc_offset_seconds || 0,
      timezone: raw.timezone,
      fetchedAt: Date.now(),
    };
  }

  async function reverseGeocode(lat, lon) {
    try {
      const params = new URLSearchParams({ latitude: lat, longitude: lon, localityLanguage: (navigator.language || 'en').split('-')[0] });
      const r = await fetchJson(`${REVERSE_URL}?${params}`);
      const name = r.city || r.locality || r.principalSubdivision;
      if (!name) return null;
      return { name, detail: [r.principalSubdivision !== name ? r.principalSubdivision : null, r.countryName].filter(Boolean).join(', ') };
    } catch {
      return null;
    }
  }

  // ---------- rendering ----------
  const stat = (label, value) => `<div class="stat"><div class="label">${label}</div><div class="value">${value}</div></div>`;
  const chanceHtml = (rain, snow) => {
    const parts = [];
    if (snow >= 5 || (snow > 0 && snow >= rain)) parts.push(`<span class="snow" title="Chance of snow">❄ ${snow}%</span>`);
    if (rain >= 5 || parts.length === 0) parts.push(`<span class="rain" title="Chance of rain">💧 ${rain}%</span>`);
    return parts.join(' ');
  };

  function render() {
    const data = state.data;
    if (!data) return;
    els.btnUnits.textContent = state.imperial ? '°F' : '°C';
    els.content.hidden = false;
    renderPlace();
    renderCurrent();
    renderSelectedDay();
    renderDaily();
  }

  function renderPlace() {
    const { location, data } = state;
    els.placeName.textContent = location.name || `${location.lat.toFixed(2)}, ${location.lon.toFixed(2)}`;
    const updated = new Date(data.fetchedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    els.placeMeta.textContent = [location.detail, `Updated ${updated}`].filter(Boolean).join(' · ');
    document.title = `${temp(data.current?.temperature_2m)} ${location.name || 'Local Weather'}`;
  }

  function renderCurrent() {
    const { data } = state;
    const c = data.current || {};
    const today = data.daily[0];
    const nowIso = localNowIso(data.utcOffset);
    const nowHour = data.hourly.find((x) => x.time.slice(0, 13) === nowIso.slice(0, 13)) || data.hourly[0];
    const w = wmo(c.weather_code ?? nowHour.code, (c.is_day ?? 1) === 1);

    els.nowIcon.textContent = w.icon;
    els.nowTemp.textContent = temp(c.temperature_2m ?? nowHour.temp);
    els.nowDesc.textContent = w.desc;
    els.nowFeels.textContent = `Feels like ${temp(c.apparent_temperature ?? nowHour.feels)} · High ${temp(today.max)} · Low ${temp(today.min)}`;

    els.nowStats.innerHTML = [
      stat('Humidity', pct(c.relative_humidity_2m ?? nowHour.humidity)),
      stat('Wind', `${windArrow(c.wind_direction_10m)} ${speed(c.wind_speed_10m)} ${c.wind_direction_10m != null ? compass(c.wind_direction_10m) : ''}`),
      stat('Gusts', speed(c.wind_gusts_10m ?? nowHour.gust)),
      stat('Rain chance (this hour)', pct(nowHour.rainChance)),
      stat('Snow chance (this hour)', pct(nowHour.snowChance)),
      stat('Sunshine today', `${hours(today.sunshine)} <small class="muted">of ${hours(today.daylight)}</small>`),
      stat('Sunrise / Sunset', `${fmtTime(today.sunrise)} / ${fmtTime(today.sunset)}`),
      stat('UV index (max)', today.uv != null ? today.uv.toFixed(0) : '–'),
    ].join('');
  }

  function hoursForSelection() {
    const { data, selectedDay } = state;
    if (selectedDay === 0) {
      // Today: show the next 24 hours from now.
      const nowKey = localNowIso(data.utcOffset).slice(0, 13);
      let start = data.hourly.findIndex((x) => x.time.slice(0, 13) === nowKey);
      if (start < 0) start = 0;
      return data.hourly.slice(start, start + 24);
    }
    const date = data.daily[selectedDay].date;
    return data.hourly.filter((x) => x.date === date);
  }

  function renderSelectedDay() {
    const { data, selectedDay } = state;
    const day = data.daily[selectedDay];
    const hrs = hoursForSelection();
    els.hourlySub.textContent = selectedDay === 0 ? 'Next 24 hours' : fmtLongDate(day.date);

    els.dayStats.innerHTML = [
      stat(selectedDay === 0 ? 'Today' : fmtDay(day.date, selectedDay), `${wmo(day.code).icon} ${wmo(day.code).desc}`),
      stat('High / Low', `${temp(day.max)} / ${temp(day.min)}`),
      stat('Chance of rain', `${pct(day.rainChance)}${day.rain ? ` <small class="muted">${precip(day.rain)}</small>` : ''}`),
      stat('Chance of snow', `${pct(day.snowChance)}${day.snow ? ` <small class="muted">${snowAmt(day.snow)}</small>` : ''}`),
      stat('Sunshine', hours(day.sunshine)),
      stat('Wind (max)', `${windArrow(day.windDir)} ${speed(day.wind)} <small class="muted">gusts ${speed(day.gust)}</small>`),
      stat('Humidity', day.humidity != null ? `${pct(day.humidity)} <small class="muted">${pct(day.humMin)}–${pct(day.humMax)}</small>` : '–'),
      stat('Sunrise / Sunset', `${fmtTime(day.sunrise)} / ${fmtTime(day.sunset)}`),
    ].join('');

    const nowKey = localNowIso(data.utcOffset).slice(0, 13);
    els.hourlyList.innerHTML = hrs.map((x) => {
      const w = wmo(x.code, x.isDay);
      const isNow = x.time.slice(0, 13) === nowKey;
      const sunMin = Math.round((x.sunshine || 0) / 60);
      return `<div class="hour${isNow ? ' is-now' : ''}" title="${w.desc}">
        <div class="t">${isNow ? 'Now' : fmtHour(x.time)}</div>
        <div class="ic" aria-label="${w.desc}">${w.icon}</div>
        <div class="tmp">${temp(x.temp)}</div>
        <div class="row rain" title="Chance of rain">💧 ${x.rainChance}%</div>
        <div class="row snow" title="Chance of snow">❄ ${x.snowChance}%</div>
        <div class="row" title="Wind ${x.windDir != null ? compass(x.windDir) : ''}">${windArrow(x.windDir)} ${speed(x.wind)}</div>
        <div class="row muted" title="Relative humidity">💦 ${pct(x.humidity)}</div>
        <div class="row sun" title="Sunshine this hour">☀ ${sunMin} min</div>
      </div>`;
    }).join('');
    els.hourlyList.scrollLeft = 0;

    drawChart(hrs, nowKey);
  }

  function drawChart(hrs, nowKey) {
    const svg = els.chart;
    const W = Math.max(560, svg.clientWidth || 800), H = 170;
    const pad = { l: 8, r: 8, t: 22, b: 22 };
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!hrs.length) { svg.innerHTML = ''; return; }

    const n = hrs.length;
    const step = (W - pad.l - pad.r) / n;
    const xc = (i) => pad.l + step * (i + 0.5);
    const conv = (c) => (state.imperial ? c * 9 / 5 + 32 : c);
    const temps = hrs.map((x) => conv(x.temp));
    let lo = Math.min(...temps), hi = Math.max(...temps);
    if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
    const plotTop = pad.t, plotBot = H - pad.b;
    // Temperature uses the upper ~65% of the plot; bars use the full height from the bottom.
    const yT = (t) => plotTop + (1 - (t - lo) / (hi - lo)) * (plotBot - plotTop) * 0.62;
    const yP = (p) => plotBot - (p / 100) * (plotBot - plotTop) * 0.55;

    const parts = [];
    parts.push(`<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${plotBot}" y2="${plotBot}"/>`);

    // Precipitation bars (rain stacked under snow)
    const bw = Math.max(2, step * 0.6);
    hrs.forEach((x, i) => {
      const xr = xc(i) - bw / 2;
      if (x.rainChance > 0) parts.push(`<rect class="bar-rain" x="${xr}" width="${bw}" y="${yP(x.rainChance)}" height="${plotBot - yP(x.rainChance)}" rx="2"><title>${fmtHour(x.time)}: ${x.rainChance}% rain</title></rect>`);
      if (x.snowChance > 0) {
        const base = yP(x.rainChance);
        const top = yP(x.rainChance + x.snowChance);
        parts.push(`<rect class="bar-snow" x="${xr}" width="${bw}" y="${top}" height="${base - top}" rx="2"><title>${fmtHour(x.time)}: ${x.snowChance}% snow</title></rect>`);
      }
      // Sunshine dot along the bottom
      if (x.sunshine > 0) parts.push(`<circle cx="${xc(i)}" cy="${plotBot + 5}" r="${1 + 2.5 * Math.min(1, x.sunshine / 3600)}" fill="var(--sun)"><title>${Math.round(x.sunshine / 60)} min sunshine</title></circle>`);
    });

    // Temperature line + area
    const pts = temps.map((t, i) => `${xc(i).toFixed(1)},${yT(t).toFixed(1)}`);
    parts.push(`<polygon class="temp-area" points="${xc(0)},${plotBot} ${pts.join(' ')} ${xc(n - 1)},${plotBot}"/>`);
    parts.push(`<polyline class="temp-line" points="${pts.join(' ')}"/>`);

    // Labels: temperature every 3 hours, hour ticks every 3 hours
    const every = n > 16 ? 3 : 2;
    hrs.forEach((x, i) => {
      if (i % every !== 0) return;
      parts.push(`<text class="temp-label" x="${xc(i)}" y="${yT(temps[i]) - 7}" text-anchor="middle">${Math.round(temps[i])}°</text>`);
      parts.push(`<text x="${xc(i)}" y="${H - 2}" text-anchor="middle">${x.time.slice(0, 13) === nowKey ? 'Now' : fmtHour(x.time)}</text>`);
    });

    svg.innerHTML = parts.join('');
  }

  function renderDaily() {
    const { data } = state;
    const days = data.daily;
    const lo = Math.min(...days.map((d) => d.min));
    const hi = Math.max(...days.map((d) => d.max));
    const span = Math.max(1, hi - lo);

    els.dailyList.innerHTML = days.map((d, i) => {
      const w = wmo(d.code);
      const left = ((d.min - lo) / span) * 100;
      const width = Math.max(3, ((d.max - d.min) / span) * 100);
      return `<li class="day" role="option" tabindex="0" data-index="${i}" aria-selected="${i === state.selectedDay}"
          aria-label="${fmtDay(d.date, i)} ${fmtDate(d.date)}: ${w.desc}, high ${temp(d.max)}, low ${temp(d.min)}">
        <div class="name">${fmtDay(d.date, i)}<small>${fmtDate(d.date)}</small></div>
        <div class="ic" title="${w.desc}">${w.icon}</div>
        <div class="meta">
          <span>${chanceHtml(d.rainChance, d.snowChance)}</span>
          <span class="sun" title="Sunshine">☀ ${hours(d.sunshine)}</span>
          <span title="Max wind ${d.windDir != null ? compass(d.windDir) : ''}">${windArrow(d.windDir)} ${speed(d.wind)}</span>
          <span class="muted" title="Average humidity">💦 ${pct(d.humidity)}</span>
        </div>
        <div class="range">
          <span class="lo">${temp(d.min)}</span>
          <span class="track"><span class="fill" style="left:${left}%;width:${width}%"></span></span>
          <span class="hi">${temp(d.max)}</span>
        </div>
      </li>`;
    }).join('');
  }

  // ---------- status ----------
  function setStatus(msg, isError = false) {
    els.status.textContent = msg || '';
    els.status.classList.toggle('error', !!isError);
  }

  // ---------- flows ----------
  let loadSeq = 0;
  async function showLocation(loc) {
    const seq = ++loadSeq;
    state.location = loc;
    state.selectedDay = 0;
    setStatus('Loading forecast…');
    els.btnRefresh.disabled = true;
    try {
      const data = await loadForecast(loc.lat, loc.lon);
      if (seq !== loadSeq) return; // a newer location was requested meanwhile
      state.data = data;
      store.set('location', loc);
      setStatus('');
      render();
    } catch (err) {
      if (seq !== loadSeq) return;
      setStatus(`Could not load the forecast. ${err.message}`, true);
    } finally {
      els.btnRefresh.disabled = false;
    }
  }

  function locate() {
    if (!('geolocation' in navigator)) {
      setStatus('Location is not available in this browser. Search for a city above.', true);
      return;
    }
    setStatus('Finding your location…');
    els.btnLocate.disabled = true;
    navigator.geolocation.getCurrentPosition(async (pos) => {
      els.btnLocate.disabled = false;
      const lat = pos.coords.latitude, lon = pos.coords.longitude;
      const loc = { lat, lon, name: 'My location', detail: '', gps: true };
      const forecast = showLocation(loc);
      const place = await reverseGeocode(lat, lon);
      if (place && state.location === loc) {
        loc.name = place.name; loc.detail = place.detail;
        store.set('location', loc);
        await forecast;
        if (state.data) renderPlace();
      }
    }, (err) => {
      els.btnLocate.disabled = false;
      const msg = err.code === err.PERMISSION_DENIED
        ? 'Location access was denied. Allow it in your browser, or search for a city above.'
        : 'Could not determine your location. Search for a city above.';
      setStatus(msg, true);
      if (!state.data) els.placeName.textContent = 'Choose a location';
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 });
  }

  // City search (Open-Meteo geocoding)
  let searchTimer = 0, searchSeq = 0, searchHits = [], activeHit = -1;
  async function search(q) {
    const seq = ++searchSeq;
    if (q.trim().length < 2) { hideResults(); return; }
    try {
      const params = new URLSearchParams({ name: q.trim(), count: '6', language: (navigator.language || 'en').split('-')[0], format: 'json' });
      const r = await fetchJson(`${GEOCODE_URL}?${params}`);
      if (seq !== searchSeq) return;
      searchHits = r.results || [];
      activeHit = -1;
      if (!searchHits.length) {
        els.results.innerHTML = '<li aria-disabled="true" class="muted">No places found</li>';
      } else {
        els.results.innerHTML = searchHits.map((p, i) =>
          `<li role="option" data-i="${i}">${escapeHtml(p.name)} <span class="muted">${escapeHtml([p.admin1, p.country].filter(Boolean).join(', '))}</span></li>`).join('');
      }
      els.results.hidden = false;
    } catch (err) {
      if (seq === searchSeq) setStatus(`Search failed. ${err.message}`, true);
    }
  }
  function hideResults() { els.results.hidden = true; els.results.innerHTML = ''; searchHits = []; activeHit = -1; }
  function pickHit(i) {
    const p = searchHits[i];
    if (!p) return;
    hideResults();
    els.input.value = '';
    els.input.blur();
    showLocation({ lat: p.latitude, lon: p.longitude, name: p.name, detail: [p.admin1, p.country].filter(Boolean).join(', ') });
  }
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function selectDay(i) {
    if (!state.data || i === state.selectedDay) return;
    state.selectedDay = i;
    els.dailyList.querySelectorAll('.day').forEach((li) => li.setAttribute('aria-selected', String(Number(li.dataset.index) === i)));
    renderSelectedDay();
    document.getElementById('hourly-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- events ----------
  els.btnLocate.addEventListener('click', locate);
  els.btnRefresh.addEventListener('click', () => state.location && showLocation(state.location));
  els.btnUnits.addEventListener('click', () => {
    state.imperial = !state.imperial;
    store.set('imperial', state.imperial);
    render();
  });
  els.input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => search(els.input.value), 250);
  });
  els.input.addEventListener('keydown', (e) => {
    if (els.results.hidden || !searchHits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      activeHit = (activeHit + (e.key === 'ArrowDown' ? 1 : -1) + searchHits.length) % searchHits.length;
      els.results.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === activeHit)));
    } else if (e.key === 'Escape') {
      hideResults();
    }
  });
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (searchHits.length) pickHit(activeHit >= 0 ? activeHit : 0);
    else search(els.input.value);
  });
  els.results.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) pickHit(Number(li.dataset.i));
  });
  document.addEventListener('click', (e) => { if (!els.form.contains(e.target)) hideResults(); });
  els.dailyList.addEventListener('click', (e) => {
    const li = e.target.closest('.day');
    if (li) selectDay(Number(li.dataset.index));
  });
  els.dailyList.addEventListener('keydown', (e) => {
    const li = e.target.closest('.day');
    if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectDay(Number(li.dataset.index)); }
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => state.data && drawChart(hoursForSelection(), localNowIso(state.data.utcOffset).slice(0, 13)), 150);
  });
  // Refresh when the tab comes back after a while.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.data && Date.now() - state.data.fetchedAt > 30 * 60 * 1000) {
      showLocation(state.location);
    }
  });

  // ---------- start ----------
  els.btnUnits.textContent = state.imperial ? '°F' : '°C';
  const saved = store.get('location');
  if (saved && !saved.gps) {
    // A city the user picked: show it right away; the 📍 button switches back to GPS.
    showLocation(saved);
  } else {
    if (saved) showLocation(saved); // last GPS fix while we get a fresh one
    locate();
  }
})();
