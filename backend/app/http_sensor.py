"""Adapter for the standalone ESP32 HTTP /status firmware (no distances)."""
from __future__ import annotations

import json
from typing import Any
from urllib.request import ProxyHandler, build_opener

HTTP_DEVICE_ID = "esp32-http-01"


def fetch_status(url: str) -> dict[str, Any]:
    # Local device traffic must not be sent through a system HTTP proxy.
    with build_opener(ProxyHandler({})).open(url, timeout=3) as response:
        data = response.read(4097)
    if len(data) > 4096:
        raise ValueError("ESP32 status response exceeds 4096 bytes")
    payload = json.loads(data)
    if not isinstance(payload, dict):
        raise ValueError("ESP32 status must be an object")
    return payload


def status_observations(payload: dict[str, Any], configs: list[dict[str, Any]], observed_at: str) -> list[dict[str, Any]]:
    observations = []
    for index in range(1, 5):
        config = next((row for row in configs if row["bayId"] == f"A{index}"), None)
        if config is None:
            continue
        value = payload.get(f"slot{index}")
        state = {"occupied": "Occupied", "available": "Available", "free": "Available", "empty": "Available"}.get(
            value.strip().lower() if isinstance(value, str) else "", "Uncertain"
        )
        distance = payload.get(f"distance{index}")
        observations.append({
            "facilityId": config["facilityId"], "bayId": config["bayId"],
            "sensorId": config["sensorId"], "deviceId": HTTP_DEVICE_ID,
            "state": state, "observedAt": observed_at,
            "sensorReady": state != "Uncertain",
            "distanceCm": float(distance) if isinstance(distance, (int, float)) else None,
        })
    return observations
