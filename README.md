# Local Weather

A lightweight web app showing the weather forecast for your current location:

- **Now** – temperature, feels-like, humidity, wind & gusts, chance of rain/snow, sunshine, sunrise/sunset, UV.
- **Hourly** – next 24 hours (or any selected day): temperature chart, chance of rain and snow,
  wind speed & direction, humidity and minutes of sunshine per hour.
- **14-day outlook** – daily high/low, chance of rain or snow (with amounts), sunshine hours,
  max wind and average humidity. Tap a day to see its hourly forecast.

Location comes from the browser's geolocation; if you deny it, search for a city instead.
All values are metric: °C, km/h, mm of rain and cm of snow. Your last searched city is remembered.

## Run

No build step and no API key. Serve the folder over HTTP (geolocation needs `https` or `localhost`):

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

It also works on any static host (GitHub Pages, Netlify, …).

## Data

- Forecast: [Open-Meteo](https://open-meteo.com/) (free, CC BY 4.0).
- City search: Open-Meteo geocoding API.
- Place name for GPS coordinates: BigDataCloud free client-side reverse geocoding.

Open-Meteo provides one precipitation probability; the app splits it into
**chance of rain** and **chance of snow** using the forecast rain/snowfall amounts,
falling back to the weather code and temperature when no amount is forecast.

## Aviator Chronograph (`watch/`)

`watch/index.html` is a self-contained analogue pilot's chronograph: ice-blue dial, cream subdials,
slide-rule bezel you can drag, and a red seconds hand that sweeps 8 beats per second.
Time is synced from worldtimeapi.org, then timeapi.io, then the web server's `Date` header,
and re-synced every 15 minutes. Open it via the same HTTP server: `http://localhost:8000/watch/`.
