# ParkPredict

A four-bay parking prototype for Puducherry. React displays the map, reservations, vehicles, check-in and technician views. FastAPI stores operational data in SQLite and forwards ESP32 readings to the browser over WebSocket. Map listings outside the configured facility do not have live availability.

## Run on Windows

Install Node.js 22.16+ and Python 3.11+ with pip. Run START-DEMO.cmd. The first run needs internet access to install dependencies. Open http://127.0.0.1:8000 when the server is ready. Keep that window open and use Ctrl+C to stop it.

Use the device-only driver profile for local testing. External map tiles, place search and optional Supabase authentication need network access. To enable technician login set PARKING_ADMIN_USERNAME, PARKING_ADMIN_PASSWORD and PARKING_ADMIN_SIGNING_KEY in backend/.env. Use a separate random signing key. Restart after changes.

## Connect the ESP32 over Wi-Fi

1. In firmware/parkpredict_ultrasonic copy secrets.example.h to secrets.h and fill in the Wi-Fi values. Use the Arduino ESP32 core to upload parkpredict_ultrasonic.ino to your existing four-sensor board. The sketch uses trigger pins 13, 14, 16, 17 and echo pins 34, 35, 32, 33. Use appropriate 3.3 V level shifting for 5 V echo outputs.
2. Connect the computer to the same trusted network. Read the IP address in Serial Monitor at 115200 baud. USB power alone does not carry occupancy data.
3. Verify http://DEVICE-IP/status in a browser. It should return slot1 through slot4 with available, occupied or unknown values. The updated firmware includes distance1 through distance4 in centimetres for valid echoes. The threshold is 15 cm. Older slot-only devices also work.
4. Copy backend/.env.example to backend/.env if missing. Set IOT_HTTP_STATUS_URL=http://DEVICE-IP/status using the actual address. Leave IOT_HTTP_FACILITY_ID=demo:smvmch for SMVMCH Hospital Parking. Match VITE_IOT_FACILITY_ID if changing it.
5. Restart START-DEMO.cmd. Open SMVMCH Hospital Parking and select Live. Check http://127.0.0.1:8000/api/iot/health and /api/iot/bays. The gateway polls every two seconds plus request time and retries automatically. Update the URL if DHCP changes the IP.

Offline mode uses example data. Live mode excludes missing, stale and uncertain readings for immediate booking choices. A future reservation does not guarantee future physical vacancy. Forecasts are estimates. The HTTP sketch uses a fixed threshold independent of the alternate streaming calibration settings.

## Development

- npm ci
- npm test
- npm run build
- python -m pip install -r backend/requirements.txt
- python -m unittest backend.test_platform_store backend.test_http_sensor

For live development run python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 and npm run dev in separate terminals. The dev server proxies /api and /ws/live.

## Deployment boundaries

GitHub Pages hosts only the static client. Without an external gateway the published site uses reference mode. Keep the prototype gateway local. Its driver endpoints trust client-provided account identifiers and the ESP32 endpoint is unauthenticated. Before any public deployment add server-side account authentication and ownership checks, secure device transport and enforce access controls. Never put secrets in VITE_ variables.

Do not commit local .env files, secrets.h, sensor data or databases.
