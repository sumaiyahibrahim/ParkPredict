from __future__ import annotations

import asyncio
import base64
import hmac
import json
import os
import logging
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from dotenv import load_dotenv

from .calibration_store import CalibrationStore
from .connection_manager import ConnectionManager
from .occupancy_store import OccupancyStore
from .sensor_data_handler import parse_device_message
from .http_sensor import HTTP_DEVICE_ID, fetch_status, status_observations
from .platform_store import PlatformStore, ReservationConflict

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

@asynccontextmanager
async def lifespan(app: FastAPI):
    sensor_task = asyncio.create_task(poll_http_sensor()) if http_status_url else None
    expiry_task = asyncio.create_task(process_platform_expiries())
    try:
        yield
    finally:
        if sensor_task:
            sensor_task.cancel()
            with suppress(asyncio.CancelledError):
                await sensor_task
        expiry_task.cancel()
        with suppress(asyncio.CancelledError):
            await expiry_task


app = FastAPI(title="ParkPredict Ultrasonic IoT Gateway", version="1.0.0", lifespan=lifespan)
origins = [item.strip() for item in os.getenv("IOT_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174").split(",") if item.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])
manager = ConnectionManager()
occupancy = OccupancyStore()
calibrations = CalibrationStore()
device_tokens: dict[str, str] = {}
try:
    configured = json.loads(os.getenv("IOT_DEVICE_TOKENS", "{}"))
    if isinstance(configured, dict):
        device_tokens = {str(key): str(value) for key, value in configured.items() if value}
except json.JSONDecodeError as exc:
    raise RuntimeError("IOT_DEVICE_TOKENS must be a JSON object") from exc

stale_after = max(5, min(120, int(os.getenv("IOT_STALE_AFTER_SECONDS", "12"))))
max_message_bytes = max(512, min(16_384, int(os.getenv("IOT_MAX_MESSAGE_BYTES", "2048"))))
device_last_seen: dict[str, str] = {}
device_metadata: dict[str, dict[str, str]] = {}
facility_devices: dict[str, set[str]] = {}
admin_username = os.getenv("PARKING_ADMIN_USERNAME", "")
admin_password = os.getenv("PARKING_ADMIN_PASSWORD", "")
admin_signing_key = os.getenv("PARKING_ADMIN_SIGNING_KEY", "")
http_status_url = os.getenv("IOT_HTTP_STATUS_URL", "").strip()
http_facility_id = os.getenv("IOT_HTTP_FACILITY_ID", "demo:smvmch")
http_sensor_online = False
http_sensor_error: str | None = None
platform_store = PlatformStore(
    Path(os.getenv("PARKING_DATABASE_PATH", Path(__file__).resolve().parents[1] / "data" / "parkpredict.db"))
)


async def process_platform_expiries() -> None:
    while True:
        try:
            await asyncio.to_thread(platform_store.expire_no_shows, 15)
        except Exception:
            logging.getLogger(__name__).exception("Scheduled reservation expiry failed")
        await asyncio.sleep(5)


async def poll_http_sensor() -> None:
    global http_sensor_online, http_sensor_error
    while True:
        try:
            payload = await asyncio.to_thread(fetch_status, http_status_url)
            rows = status_observations(payload, calibrations.rows(http_facility_id), utc_now().isoformat())
            if not rows or not any(f"slot{i}" in payload for i in range(1,5)):
                raise ValueError("Expected ESP32 slot1..slot4 and a configured facility")
            http_sensor_online = True
            http_sensor_error = None
            device_last_seen[HTTP_DEVICE_ID] = utc_now().isoformat()
            for row in rows:
                previous = occupancy.get(row["facilityId"], row["bayId"])
                # An authenticated streaming sensor takes precedence over HTTP.
                if previous and await manager.is_device_connected(previous["deviceId"]):
                    continue
                occupancy.update(row)
                await asyncio.to_thread(platform_store.record_sensor_observation, row)
                await manager.broadcast({"type": "bay_update", "bay": await public_bay(row)})
        except Exception as exc:
            was_online = http_sensor_online
            http_sensor_online = False
            if http_sensor_error is None:
                logging.getLogger(__name__).warning("ESP32 HTTP status unavailable: %s", exc)
            http_sensor_error = str(exc)
            if was_online:
                await publish_device_status(HTTP_DEVICE_ID, False)
        await asyncio.sleep(2)


class AdminLogin(BaseModel):
    username: str
    password: str


class CalibrationUpdate(BaseModel):
    facilityId: str
    bayId: str
    sensorId: str
    emptyBaselineCm: float
    occupiedThresholdCm: float
    clearThresholdCm: float
    minimumValidCm: float
    maximumValidCm: float


class PlatformSync(BaseModel):
    accounts: list[dict[str, Any]] = Field(default_factory=list)
    vehicles: list[dict[str, Any]] = Field(default_factory=list)
    bookings: list[dict[str, Any]] = Field(default_factory=list)
    sessions: list[dict[str, Any]] = Field(default_factory=list)
    incidents: list[dict[str, Any]] = Field(default_factory=list)
    notifications: list[dict[str, Any]] = Field(default_factory=list)
    auditEvents: list[dict[str, Any]] = Field(default_factory=list)


class ReservationCreate(BaseModel):
    accountId: str
    booking: dict[str, Any]


class ReservationUpdate(BaseModel):
    accountId: str
    booking: dict[str, Any]


class FacilityStatusUpdate(BaseModel):
    operatingStatus: str


class IncidentStatusUpdate(BaseModel):
    status: str
    resolutionNotes: str | None = None


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def _issue_admin_token(username: str) -> str:
    expires = int(utc_now().timestamp()) + 8 * 60 * 60
    payload = _b64url(json.dumps({"sub": username, "role": "parking-admin", "exp": expires}, separators=(",", ":")).encode())
    signature = _b64url(hmac.digest(admin_signing_key.encode(), payload.encode(), "sha256"))
    return f"{payload}.{signature}"


def _is_admin_token(token: str) -> bool:
    if not admin_signing_key:
        return False
    try:
        payload, signature = token.split(".", 1)
        expected = _b64url(hmac.digest(admin_signing_key.encode(), payload.encode(), "sha256"))
        if not hmac.compare_digest(signature, expected):
            return False
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return isinstance(claims, dict) and claims.get("role") == "parking-admin" and claims.get("sub") == admin_username and int(claims.get("exp", 0)) > int(utc_now().timestamp())
    except (ValueError, TypeError, json.JSONDecodeError):
        return False


def _require_admin(authorization: str | None) -> None:
    token = authorization.removeprefix("Bearer ") if authorization else ""
    if not _is_admin_token(token):
        raise HTTPException(status_code=401, detail="Technician session expired or invalid.")


def _validate_calibration(row: dict[str, Any]) -> dict[str, Any]:
    facility_id = str(row.get("facilityId", "")).strip()[:80]
    bay_id = str(row.get("bayId", "")).strip()[:40]
    sensor_id = str(row.get("sensorId", "")).strip()[:80]
    if not facility_id or not bay_id or not sensor_id:
        raise HTTPException(status_code=422, detail="Facility, bay and sensor IDs are required.")
    values = {key: float(row[key]) for key in ("emptyBaselineCm", "occupiedThresholdCm", "clearThresholdCm", "minimumValidCm", "maximumValidCm")}
    if not 0 < values["minimumValidCm"] < values["occupiedThresholdCm"] < values["clearThresholdCm"] < values["emptyBaselineCm"] <= values["maximumValidCm"] <= 500:
        raise HTTPException(status_code=422, detail="Calibration must follow minimum < occupied < clear < empty baseline <= maximum.")
    return {"facilityId": facility_id, "bayId": bay_id, "sensorId": sensor_id, **values}


def device_config_payload(facility_id: str | None = None) -> dict[str, Any]:
    keys = (
        "facilityId",
        "bayId",
        "sensorId",
        "minimumValidCm",
        "maximumValidCm",
        "occupiedThresholdCm",
        "clearThresholdCm",
    )
    return {
        "type": "sensor_config",
        "bays": [{key: row[key] for key in keys} for row in calibrations.rows(facility_id)],
    }


@app.post("/api/admin/login")
async def admin_login(credentials: AdminLogin) -> dict[str, Any]:
    if not (admin_username and admin_password and admin_signing_key):
        raise HTTPException(status_code=503, detail="Technician sign-in is not configured on the gateway.")
    if not (hmac.compare_digest(credentials.username.encode(), admin_username.encode()) and hmac.compare_digest(credentials.password.encode(), admin_password.encode())):
        raise HTTPException(status_code=401, detail="Technician username or password is incorrect.")
    return {"access_token": _issue_admin_token(admin_username), "token_type": "bearer", "expires_in": 8 * 60 * 60}


@app.get("/api/admin/verify")
async def verify_admin(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    _require_admin(authorization)
    return {"ok": True, "role": "parking-admin"}


@app.get("/api/platform/time")
async def platform_time() -> dict[str, Any]:
    now = utc_now()
    return {"serverTime": now.isoformat(), "epochMs": round(now.timestamp() * 1000)}


@app.get("/api/platform/state/{account_id}")
async def platform_state(account_id: str) -> dict[str, Any]:
    if not account_id.strip():
        raise HTTPException(status_code=422, detail="Account ID is required.")
    return await asyncio.to_thread(platform_store.snapshot, account_id)


@app.post("/api/platform/state/{account_id}")
async def sync_platform_state(account_id: str, payload: PlatformSync) -> dict[str, Any]:
    if not account_id.strip():
        raise HTTPException(status_code=422, detail="Account ID is required.")
    return await asyncio.to_thread(platform_store.sync, account_id, payload.model_dump())


@app.delete("/api/platform/state/{account_id}", status_code=204)
async def delete_platform_account(account_id: str) -> None:
    if not account_id.strip():
        raise HTTPException(status_code=422, detail="Account ID is required.")
    await asyncio.to_thread(platform_store.delete_account, account_id)


@app.post("/api/platform/reservations", status_code=201)
async def create_platform_reservation(payload: ReservationCreate) -> dict[str, Any]:
    try:
        booking = await asyncio.to_thread(
            platform_store.create_reservation, payload.accountId, payload.booking
        )
        return {"booking": booking, "serverTime": utc_now().isoformat(), "shared": True}
    except ReservationConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.put("/api/platform/reservations/{booking_id}")
async def update_platform_reservation(
    booking_id: str, payload: ReservationUpdate
) -> dict[str, Any]:
    if str(payload.booking.get("id")) != booking_id:
        raise HTTPException(status_code=422, detail="Route and booking identifiers must match.")
    try:
        booking = await asyncio.to_thread(
            platform_store.update_reservation, payload.accountId, payload.booking
        )
        return {"booking": booking, "serverTime": utc_now().isoformat(), "shared": True}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ReservationConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/admin/platform-state")
async def admin_platform_state(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_admin(authorization)
    return await asyncio.to_thread(platform_store.snapshot, None)


@app.get("/api/admin/sensor-health")
async def admin_sensor_health(
    facilityId: str | None = None,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_admin(authorization)
    return {"health": await asyncio.to_thread(platform_store.sensor_health, facilityId)}


@app.put("/api/admin/incidents/{incident_id}")
async def update_admin_incident(
    incident_id: str,
    payload: IncidentStatusUpdate,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_admin(authorization)
    try:
        incident = await asyncio.to_thread(
            platform_store.update_incident,
            incident_id,
            payload.status,
            admin_username or "Parking administrator",
            payload.resolutionNotes,
        )
        await asyncio.to_thread(
            platform_store.sync,
            "__admin__",
            {
                "auditEvents": [
                    {
                        "id": f"INCIDENT-{incident_id}-{int(utc_now().timestamp())}",
                        "eventType": (
                            "Incident resolved"
                            if payload.status == "resolved"
                            else "Incident acknowledged"
                        ),
                        "actorType": "Administrator",
                        "actorName": admin_username or "Parking administrator",
                        "reference": incident.get("reference"),
                        "facility": incident.get("facilityName") or incident.get("facilityId"),
                        "bay": incident.get("bayId"),
                        "status": "Success",
                        "occurredAt": utc_now().isoformat(),
                        "details": (
                            f"Incident {incident_id} was {payload.status}."
                            + (
                                f" Resolution: {payload.resolutionNotes}"
                                if payload.resolutionNotes
                                else ""
                            )
                        ),
                    }
                ]
            },
        )
        return {"incident": incident}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/admin/facilities")
async def admin_facilities(
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_admin(authorization)
    return {"facilities": await asyncio.to_thread(platform_store.facilities)}


@app.put("/api/admin/facilities/{facility_id}/status")
async def update_admin_facility_status(
    facility_id: str,
    payload: FacilityStatusUpdate,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_admin(authorization)
    try:
        facility = await asyncio.to_thread(
            platform_store.update_facility_status, facility_id, payload.operatingStatus
        )
        await asyncio.to_thread(
            platform_store.sync,
            "__admin__",
            {
                "auditEvents": [
                    {
                        "id": f"FACILITY-{facility_id}-{int(utc_now().timestamp())}",
                        "eventType": "Facility operating status changed",
                        "actorType": "Administrator",
                        "actorName": admin_username or "Parking administrator",
                        "facility": facility_id,
                        "status": "Attention" if payload.operatingStatus == "temporarily-closed" else "Success",
                        "occurredAt": utc_now().isoformat(),
                        "details": f"Facility status changed to {payload.operatingStatus}.",
                    }
                ]
            },
        )
        return {"facility": facility}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/admin/calibration")
async def get_calibration(facilityId: str | None = None, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    _require_admin(authorization)
    return {"calibrations": calibrations.rows(facilityId)}


@app.put("/api/admin/calibration/{facility_id}/{bay_id}")
async def save_calibration(facility_id: str, bay_id: str, payload: CalibrationUpdate, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    _require_admin(authorization)
    row = payload.model_dump()
    if row["facilityId"] != facility_id or row["bayId"] != bay_id:
        raise HTTPException(status_code=422, detail="Route and payload bay identifiers must match.")
    stored = calibrations.update(_validate_calibration(row))
    changed_at = utc_now().isoformat()
    await asyncio.to_thread(
        platform_store.sync,
        "__admin__",
        {
            "auditEvents": [
                {
                    "id": f"CAL-{facility_id}-{bay_id}-{int(utc_now().timestamp())}",
                    "eventType": "Sensor calibration changed",
                    "actorType": "Administrator",
                    "actorName": admin_username or "Parking administrator",
                    "facility": facility_id,
                    "bay": bay_id,
                    "status": "Info",
                    "occurredAt": changed_at,
                    "details": f"Thresholds saved: occupied={stored['occupiedThresholdCm']} cm, clear={stored['clearThresholdCm']} cm, empty={stored['emptyBaselineCm']} cm.",
                }
            ]
        },
    )
    await manager.broadcast_devices(device_config_payload(facility_id))
    return {"calibration": stored}


@app.post("/api/admin/calibration/{facility_id}/{bay_id}/capture-empty")
async def capture_empty(facility_id: str, bay_id: str, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    _require_admin(authorization)
    reading = occupancy.get(facility_id, bay_id)
    current = calibrations.get(facility_id, bay_id)
    if not current:
        raise HTTPException(status_code=404, detail="Bay calibration was not found.")
    if not reading or not occupancy.is_fresh(reading, stale_after) or not reading.get("sensorReady") or reading.get("distanceCm") is None:
        raise HTTPException(status_code=409, detail="A fresh valid sensor reading is required while the bay is empty.")
    baseline = round(float(reading["distanceCm"]), 2)
    row = dict(current)
    row.update({
        "emptyBaselineCm": baseline,
        "occupiedThresholdCm": round(max(float(row["minimumValidCm"]) + 0.5, baseline * 0.64), 2),
        "clearThresholdCm": round(max(float(row["minimumValidCm"]) + 1.0, baseline * 0.78), 2),
        "maximumValidCm": round(max(float(row["maximumValidCm"]), baseline + 8), 2),
    })
    stored = calibrations.update(_validate_calibration(row))
    changed_at = utc_now().isoformat()
    await asyncio.to_thread(
        platform_store.sync,
        "__admin__",
        {
            "auditEvents": [
                {
                    "id": f"EMPTY-{facility_id}-{bay_id}-{int(utc_now().timestamp())}",
                    "eventType": "Empty baseline captured",
                    "actorType": "Administrator",
                    "actorName": admin_username or "Parking administrator",
                    "facility": facility_id,
                    "bay": bay_id,
                    "status": "Info",
                    "occurredAt": changed_at,
                    "details": f"Fresh empty distance {baseline} cm was captured and thresholds recalculated.",
                }
            ]
        },
    )
    await manager.broadcast_devices(device_config_payload(facility_id))
    return {"calibration": stored}


async def public_bay(reading: dict[str, Any]) -> dict[str, Any]:
    connected = http_sensor_online if reading["deviceId"] == HTTP_DEVICE_ID else await manager.is_device_connected(reading["deviceId"])
    state = reading["state"] if occupancy.is_fresh(reading, stale_after) and connected else "Stale"
    return {key: reading.get(key) for key in ("facilityId", "deviceId", "sensorId", "bayId", "state", "observedAt", "sensorReady", "distanceCm")} | {"state": state, "deviceOnline": connected}


async def snapshot(facility_id: str | None = None) -> list[dict[str, Any]]:
    results = [await public_bay(row) for row in occupancy.rows(facility_id)]
    return sorted(results, key=lambda item: (item["facilityId"], item["bayId"]))


async def publish_device_status(device_id: str, connected: bool) -> None:
    await manager.broadcast({"type": "device_status", "deviceId": device_id, "connected": connected, "observedAt": utc_now().isoformat()})
    for reading in occupancy.rows():
        if reading["deviceId"] == device_id:
            await manager.broadcast({"type": "bay_update", "bay": await public_bay(reading)})


@app.get("/api/iot/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True, "service": "ParkPredict Ultrasonic IoT Gateway",
        "deviceAuthConfigured": bool(device_tokens), "connectedDevices": sorted(set(manager.devices) | ({HTTP_DEVICE_ID} if http_sensor_online else set())),
        "httpSensor": {"enabled": bool(http_status_url), "online": http_sensor_online, "error": http_sensor_error,
                       "supportsDistances": bool(http_status_url), "supportsBookingLeds": False},
        "deviceLastSeen": device_last_seen,
        "deviceMetadata": device_metadata,
        "configuredBays": calibrations.rows(), "bayCount": len(calibrations.rows()),
    }


@app.get("/api/iot/bays")
async def get_bays(facilityId: str | None = None) -> dict[str, Any]:
    return {"type": "snapshot", "bays": await snapshot(facilityId)}


async def handle_device_message(device_id: str, message: object) -> dict[str, Any] | None:
    if not isinstance(message, dict):
        return {"type": "error", "message": "Message must be a JSON object."}
    if len(json.dumps(message, separators=(",", ":")).encode()) > max_message_bytes:
        return {"type": "error", "message": "Message exceeds the configured size limit."}
    if message.get("type") == "heartbeat":
        facilities = message.get("facilityIds", [])
        if not isinstance(facilities, list):
            return {"type": "error", "message": "facilityIds must be a list."}
        now = utc_now().isoformat()
        device_last_seen[device_id] = now
        device_metadata[device_id] = {
            "firmwareVersion": str(message.get("firmwareVersion") or "Not reported")[:80],
            "gatewayIp": str(message.get("gatewayIp") or "Not reported")[:80],
        }
        for facility in facilities[:10]:
            facility_devices.setdefault(str(facility)[:80], set()).add(device_id)
        await manager.broadcast({"type": "device_status", "deviceId": device_id, "connected": True, "observedAt": now})
        return {"type": "heartbeat_ack", "observedAt": now}
    facility_id = str(message.get("facilityId", ""))[:80]
    bay_id = str(message.get("bayId", ""))[:40]
    config = calibrations.get(facility_id, bay_id)
    previous = occupancy.get(facility_id, bay_id)
    reading, response = parse_device_message(device_id, message, config, previous.get("state") if previous else None)
    if reading is None:
        return response
    occupancy.update(reading)
    await asyncio.to_thread(platform_store.record_sensor_observation, reading)
    facility_devices.setdefault(facility_id, set()).add(device_id)
    device_last_seen[device_id] = utc_now().isoformat()
    await manager.broadcast({"type": "bay_update", "bay": await public_bay(reading)})
    return response


@app.websocket("/ws/device")
async def device_socket(socket: WebSocket) -> None:
    await socket.accept()
    device_id: str | None = None
    try:
        auth = await asyncio.wait_for(socket.receive_json(), timeout=8)
        if not isinstance(auth, dict) or auth.get("type") != "authenticate":
            await socket.close(code=4401, reason="Authentication required")
            return
        candidate = str(auth.get("deviceId", ""))[:80]
        token = str(auth.get("token", ""))
        expected = device_tokens.get(candidate)
        if not expected or not hmac.compare_digest(expected.encode(), token.encode()):
            await socket.close(code=4403, reason="Invalid device credentials")
            return
        device_id = candidate
        previous = await manager.add_device(device_id, socket)
        if previous:
            try:
                await previous.close(code=4001, reason="Device reconnected")
            except Exception:
                pass
        await socket.send_json({"type": "auth_ok", "deviceId": device_id})
        await socket.send_json(device_config_payload())
        await publish_device_status(device_id, True)
        while True:
            try:
                message = await asyncio.wait_for(socket.receive_json(), timeout=35)
            except asyncio.TimeoutError:
                await socket.close(code=4000, reason="Heartbeat timeout")
                break
            response = await handle_device_message(device_id, message)
            if response:
                await socket.send_json(response)
    except WebSocketDisconnect:
        pass
    except Exception:
        try:
            await socket.close(code=1011, reason="Sensor gateway error")
        except Exception:
            pass
    finally:
        if device_id and await manager.remove_device(device_id, socket):
            await publish_device_status(device_id, False)


@app.websocket("/ws/live")
async def browser_socket(socket: WebSocket) -> None:
    await manager.add_browser(socket)
    try:
        await socket.send_json({"type": "snapshot", "bays": await snapshot()})
        while True:
            await socket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        await manager.remove_browser(socket)


# Register static assets last so API and WebSocket routes always take priority.
web_dist = Path(__file__).resolve().parents[2] / "dist"
if os.getenv("PARKPREDICT_SERVE_UI") == "1":
    app.mount("/", StaticFiles(directory=web_dist, html=True), name="frontend")
