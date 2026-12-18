from __future__ import annotations

import json
import re
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any


ENTITY_TABLES = {
    "accounts": "driver_accounts",
    "vehicles": "vehicles",
    "bookings": "reservations",
    "sessions": "parking_sessions",
    "incidents": "incidents",
    "notifications": "notifications",
    "auditEvents": "audit_events",
}

CURRENT_FACILITY_IDS = {"demo:white-town", "demo:smvmch"}
STANDARD_REGISTRATION = re.compile(r"^[A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{1,4}$")
BH_REGISTRATION = re.compile(r"^\d{2}\s?BH\s?\d{4}\s?[A-Z]{1,2}$")


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_now() -> str:
    return utc_now().isoformat()


class ReservationConflict(Exception):
    pass


class PlatformStore:
    """Persistent, single-gateway store for the ParkPredict prototype.

    SQLite makes classroom devices share one authoritative state through the gateway.
    A hosted deployment can keep the API contract while replacing this store with a
    managed database and real identity/tenant enforcement.
    """

    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA foreign_keys=ON")
        return connection

    @contextmanager
    def _connection(self):
        connection = self._connect()
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def _initialize(self) -> None:
        with self._connection() as connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS facilities (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    address TEXT NOT NULL,
                    operating_status TEXT NOT NULL DEFAULT 'open',
                    total_bays INTEGER NOT NULL DEFAULT 4,
                    operating_hours TEXT NOT NULL DEFAULT 'Not configured',
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS bays (
                    id TEXT NOT NULL,
                    facility_id TEXT NOT NULL,
                    accessible INTEGER NOT NULL DEFAULT 0,
                    vehicle_restrictions TEXT NOT NULL DEFAULT 'Car',
                    PRIMARY KEY (facility_id, id)
                );
                CREATE TABLE IF NOT EXISTS driver_accounts (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS vehicles (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS reservations (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT NOT NULL,
                    bay_id TEXT NOT NULL,
                    vehicle TEXT NOT NULL,
                    scheduled_start TEXT NOT NULL,
                    scheduled_end TEXT NOT NULL,
                    status TEXT NOT NULL,
                    arrival_status TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS reservations_bay_window
                    ON reservations(facility_id, bay_id, scheduled_start, scheduled_end, status);
                CREATE INDEX IF NOT EXISTS reservations_vehicle_window
                    ON reservations(vehicle, scheduled_start, scheduled_end, status);
                CREATE TABLE IF NOT EXISTS parking_sessions (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS incidents (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS notifications (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS audit_events (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    facility_id TEXT,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sensor_observations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    facility_id TEXT NOT NULL,
                    bay_id TEXT NOT NULL,
                    device_id TEXT NOT NULL,
                    observed_at TEXT NOT NULL,
                    state TEXT NOT NULL,
                    cause TEXT NOT NULL,
                    distance_cm REAL,
                    sensor_ready INTEGER NOT NULL,
                    payload TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS sensor_observation_lookup
                    ON sensor_observations(facility_id, bay_id, observed_at DESC);
                CREATE TABLE IF NOT EXISTS reservation_occupancy_watch (
                    reservation_id TEXT PRIMARY KEY,
                    first_occupied_at TEXT NOT NULL,
                    last_occupied_at TEXT NOT NULL
                );
                """
            )
            now = iso_now()
            facilities = (
                (
                    "demo:white-town",
                    "SMVEC College Parking",
                    "Mariamman Koil Street, Madhagadipet, Puducherry",
                ),
                (
                    "demo:smvmch",
                    "SMVMCH Hospital Parking",
                    "Kalvi Vallal N. Kesavan Salai, Kalitheerthalkuppam, Puducherry",
                ),
            )
            for facility_id, name, address in facilities:
                connection.execute(
                    """INSERT OR IGNORE INTO facilities
                    (id, name, address, operating_status, total_bays, operating_hours, updated_at)
                    VALUES (?, ?, ?, 'open', 4, 'Not configured', ?)""",
                    (facility_id, name, address, now),
                )
                for number in range(1, 5):
                    connection.execute(
                        "INSERT OR IGNORE INTO bays (id, facility_id) VALUES (?, ?)",
                        (f"A{number}", facility_id),
                    )

    @staticmethod
    def _json(value: dict[str, Any]) -> str:
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False)

    @staticmethod
    def _valid_vehicle(value: Any) -> bool:
        registration = str(value or "").upper().split("·")[-1].strip()
        registration = re.sub(r"\s+", " ", registration)
        return bool(STANDARD_REGISTRATION.fullmatch(registration) or BH_REGISTRATION.fullmatch(registration))

    @classmethod
    def _valid_reservation(cls, item: dict[str, Any]) -> bool:
        facility_id = str(item.get("lotId") or item.get("facilityId") or "")
        return facility_id in CURRENT_FACILITY_IDS and cls._valid_vehicle(item.get("vehicle"))

    @classmethod
    def _valid_session(cls, item: dict[str, Any]) -> bool:
        return str(item.get("facility") or "") in {
            "SMVEC College Parking",
            "SMVMCH Hospital Parking",
        } and cls._valid_vehicle(item.get("vehicle"))

    @staticmethod
    def _rows(connection: sqlite3.Connection, table: str, account_id: str | None) -> list[dict[str, Any]]:
        if account_id is None:
            rows = connection.execute(f"SELECT payload FROM {table} ORDER BY updated_at DESC").fetchall()
        else:
            rows = connection.execute(
                f"SELECT payload FROM {table} WHERE account_id = ? ORDER BY updated_at DESC",
                (account_id,),
            ).fetchall()
        return [json.loads(row["payload"]) for row in rows]

    def _upsert_generic(
        self,
        connection: sqlite3.Connection,
        table: str,
        account_id: str,
        item: dict[str, Any],
    ) -> None:
        item_id = str(item.get("id") or account_id)[:160]
        facility_id = str(item.get("lotId") or item.get("facilityId") or item.get("facility") or "")[:160]
        connection.execute(
            f"""INSERT INTO {table} (id, account_id, facility_id, payload, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                account_id=excluded.account_id,
                facility_id=excluded.facility_id,
                payload=excluded.payload,
                updated_at=excluded.updated_at""",
            (item_id, account_id, facility_id, self._json(item), iso_now()),
        )

    def _upsert_reservation(
        self,
        connection: sqlite3.Connection,
        account_id: str,
        item: dict[str, Any],
    ) -> None:
        item_id = str(item.get("id") or item.get("reference") or "")[:160]
        facility_id = str(item.get("lotId") or item.get("facilityId") or "")[:160]
        bay_id = str(item.get("bay") or item.get("bayId") or "").removeprefix("Bay ")[:40]
        existing = connection.execute(
            "SELECT status, arrival_status, payload FROM reservations WHERE id = ?", (item_id,)
        ).fetchone()
        incoming_status = str(item.get("status") or "upcoming")
        incoming_arrival = str(item.get("arrivalStatus") or "pending")
        if existing and existing["status"] != "upcoming" and incoming_status == "upcoming":
            return
        if existing and existing["arrival_status"] == "completed" and incoming_arrival != "completed":
            return
        if existing:
            stored = json.loads(existing["payload"])
            if (
                stored.get("operationalStatus") == "conflict"
                and incoming_status == "upcoming"
                and incoming_arrival == "pending"
                and item.get("operationalStatus") != "conflict"
            ):
                item = {
                    **item,
                    "operationalStatus": "conflict",
                    "conflictAt": stored.get("conflictAt"),
                    "incidentId": stored.get("incidentId"),
                    "notificationMessage": stored.get("notificationMessage"),
                }
        connection.execute(
            """INSERT INTO reservations
            (id, account_id, facility_id, bay_id, vehicle, scheduled_start, scheduled_end,
             status, arrival_status, payload, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                account_id=excluded.account_id,
                facility_id=excluded.facility_id,
                bay_id=excluded.bay_id,
                vehicle=excluded.vehicle,
                scheduled_start=excluded.scheduled_start,
                scheduled_end=excluded.scheduled_end,
                status=excluded.status,
                arrival_status=excluded.arrival_status,
                payload=excluded.payload,
                updated_at=excluded.updated_at""",
            (
                item_id,
                account_id,
                facility_id,
                bay_id,
                str(item.get("vehicle") or "")[:100],
                str(item.get("scheduledStart") or ""),
                str(item.get("scheduledEnd") or ""),
                incoming_status,
                incoming_arrival,
                self._json(item),
                iso_now(),
            ),
        )

    def sync(self, account_id: str, bundle: dict[str, Any]) -> dict[str, Any]:
        safe_account_id = account_id[:160]
        with self._lock, self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            for key, table in ENTITY_TABLES.items():
                values = bundle.get(key, [])
                if not isinstance(values, list):
                    continue
                if key == "vehicles" and key in bundle:
                    connection.execute(
                        "DELETE FROM vehicles WHERE account_id = ?", (safe_account_id,)
                    )
                for item in values[:2000]:
                    if not isinstance(item, dict):
                        continue
                    if table == "reservations":
                        if not self._valid_reservation(item):
                            continue
                        self._upsert_reservation(connection, safe_account_id, item)
                    elif table == "parking_sessions":
                        if not self._valid_session(item):
                            continue
                        self._upsert_generic(connection, table, safe_account_id, item)
                    else:
                        self._upsert_generic(connection, table, safe_account_id, item)
            connection.commit()
            return self.snapshot(safe_account_id, connection)

    def snapshot(
        self,
        account_id: str | None,
        connection: sqlite3.Connection | None = None,
    ) -> dict[str, Any]:
        owns_connection = connection is None
        connection = connection or self._connect()
        try:
            result = {
                key: self._rows(connection, table, account_id)
                for key, table in ENTITY_TABLES.items()
            }
            result["facilities"] = [dict(row) for row in connection.execute("SELECT * FROM facilities ORDER BY name")]
            result["bays"] = [dict(row) for row in connection.execute("SELECT * FROM bays ORDER BY facility_id, id")]
            result["serverTime"] = iso_now()
            return result
        finally:
            if owns_connection:
                connection.close()

    def create_reservation(self, account_id: str, booking: dict[str, Any]) -> dict[str, Any]:
        facility_id = str(booking.get("lotId") or "")[:160]
        bay_id = str(booking.get("bay") or "").removeprefix("Bay ")[:40]
        start = str(booking.get("scheduledStart") or "")
        end = str(booking.get("scheduledEnd") or "")
        vehicle = str(booking.get("vehicle") or "")[:100]
        if not all((account_id, facility_id, bay_id, start, end, vehicle)):
            raise ValueError("Account, facility, bay, vehicle and reservation window are required.")
        if not self._valid_reservation(booking):
            raise ValueError("A current ParkPredict facility and valid Indian vehicle registration are required.")
        turnover = timedelta(minutes=5)
        start_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
        overlap_start = (start_dt - turnover).isoformat()
        overlap_end = (end_dt + turnover).isoformat()
        with self._lock, self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            facility = connection.execute(
                "SELECT operating_status FROM facilities WHERE id = ?", (facility_id,)
            ).fetchone()
            if facility and facility["operating_status"] != "open":
                connection.rollback()
                raise ReservationConflict("This facility is temporarily closed for reservations.")
            bay_conflict = connection.execute(
                """SELECT id FROM reservations
                WHERE facility_id = ? AND bay_id = ? AND status = 'upcoming'
                  AND scheduled_start < ? AND scheduled_end > ? LIMIT 1""",
                (facility_id, bay_id, overlap_end, overlap_start),
            ).fetchone()
            if bay_conflict:
                connection.rollback()
                raise ReservationConflict("That bay was just reserved on another device.")
            vehicle_conflict = connection.execute(
                """SELECT id FROM reservations
                WHERE vehicle = ? AND status = 'upcoming' AND arrival_status = 'checked-in'
                LIMIT 1""",
                (vehicle,),
            ).fetchone()
            if vehicle_conflict:
                connection.rollback()
                raise ReservationConflict("This vehicle already has an active parking session.")
            self._upsert_reservation(connection, account_id[:160], booking)
            connection.commit()
        return booking

    def update_reservation(self, account_id: str, booking: dict[str, Any]) -> dict[str, Any]:
        if not self._valid_reservation(booking):
            raise ValueError("A current ParkPredict facility and valid Indian vehicle registration are required.")
        with self._lock, self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            owner = connection.execute(
                "SELECT account_id FROM reservations WHERE id = ?", (str(booking.get("id")),)
            ).fetchone()
            if owner and owner["account_id"] != account_id:
                connection.rollback()
                raise PermissionError("Reservation belongs to another account.")
            booking_id = str(booking.get("id") or "")
            facility_id = str(booking.get("lotId") or "")
            bay_id = str(booking.get("bay") or "").removeprefix("Bay ")
            start = datetime.fromisoformat(str(booking.get("scheduledStart")).replace("Z", "+00:00"))
            end = datetime.fromisoformat(str(booking.get("scheduledEnd")).replace("Z", "+00:00"))
            turnover = timedelta(minutes=5)
            facility = connection.execute(
                "SELECT operating_status FROM facilities WHERE id = ?", (facility_id,)
            ).fetchone()
            if facility and facility["operating_status"] != "open":
                connection.rollback()
                raise ReservationConflict("This facility is temporarily closed for reservations.")
            conflict = connection.execute(
                """SELECT id FROM reservations
                WHERE id != ? AND facility_id = ? AND bay_id = ? AND status = 'upcoming'
                  AND scheduled_start < ? AND scheduled_end > ? LIMIT 1""",
                (
                    booking_id,
                    facility_id,
                    bay_id,
                    (end + turnover).isoformat(),
                    (start - turnover).isoformat(),
                ),
            ).fetchone()
            if conflict:
                connection.rollback()
                raise ReservationConflict("That bay was just reserved on another device.")
            self._upsert_reservation(connection, account_id[:160], booking)
            connection.commit()
        return booking

    def expire_no_shows(self, grace_minutes: int = 15) -> list[dict[str, Any]]:
        cutoff = (utc_now() - timedelta(minutes=grace_minutes)).isoformat()
        expired: list[dict[str, Any]] = []
        with self._lock, self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            rows = connection.execute(
                """SELECT * FROM reservations
                WHERE status = 'upcoming' AND arrival_status = 'pending' AND scheduled_start < ?""",
                (cutoff,),
            ).fetchall()
            for row in rows:
                booking = json.loads(row["payload"])
                closed_at = iso_now()
                booking.update(
                    {
                        "status": "no-show",
                        "operationalStatus": "no-show",
                        "noShowAt": closed_at,
                        "incidentId": None,
                        "notificationMessage": None,
                        "conflictAt": None,
                    }
                )
                self._upsert_reservation(connection, row["account_id"], booking)
                connection.execute(
                    "DELETE FROM reservation_occupancy_watch WHERE reservation_id = ?",
                    (row["id"],),
                )
                notification = {
                    "id": f"NO-SHOW-{booking.get('id')}",
                    "title": "Reservation automatically cancelled",
                    "message": f"Reservation {booking.get('reference')} was closed as a no-show by server time.",
                    "tone": "warning",
                    "createdAt": closed_at,
                    "read": False,
                    "target": "bookings",
                }
                self._upsert_generic(connection, "notifications", row["account_id"], notification)
                expired.append(booking)
            connection.commit()
        return expired

    def record_sensor_observation(self, observation: dict[str, Any]) -> None:
        state = str(observation.get("state") or "Uncertain")
        ready = bool(observation.get("sensorReady"))
        distance = observation.get("distanceCm")
        cause = "healthy"
        if not ready and distance is None:
            cause = "invalid-echo"
        elif state == "Uncertain":
            cause = "out-of-range"
        elif state == "Stale":
            cause = "stale"
        with self._lock, self._connection() as connection:
            connection.execute(
                """INSERT INTO sensor_observations
                (facility_id, bay_id, device_id, observed_at, state, cause, distance_cm,
                 sensor_ready, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    str(observation.get("facilityId") or ""),
                    str(observation.get("bayId") or ""),
                    str(observation.get("deviceId") or ""),
                    str(observation.get("observedAt") or iso_now()),
                    state,
                    cause,
                    distance,
                    1 if ready else 0,
                    self._json(observation),
                ),
            )
            connection.execute(
                """DELETE FROM sensor_observations WHERE id NOT IN
                (SELECT id FROM sensor_observations ORDER BY id DESC LIMIT 50000)"""
            )
            self._process_reserved_bay_conflicts(connection, observation)

    def _process_reserved_bay_conflicts(
        self,
        connection: sqlite3.Connection,
        observation: dict[str, Any],
        confirmation_seconds: int = 30,
    ) -> None:
        """Promote persistent occupancy in a reserved bay to a shared incident.

        The first occupied observation starts the watch. A later occupied reading at
        least 30 seconds later confirms the conflict. Clearing the bay removes the
        watch, so a brief person or object passing the sensor is not escalated.
        """

        facility_id = str(observation.get("facilityId") or "")
        bay_id = str(observation.get("bayId") or "")
        state = str(observation.get("state") or "Uncertain").lower()
        observed_at = datetime.fromisoformat(
            str(observation.get("observedAt") or iso_now()).replace("Z", "+00:00")
        )
        reservation = connection.execute(
            """SELECT * FROM reservations
            WHERE facility_id = ? AND bay_id = ? AND status = 'upcoming'
              AND arrival_status = 'pending'
              AND scheduled_start <= ? AND scheduled_end > ?
            ORDER BY scheduled_start LIMIT 1""",
            (
                facility_id,
                bay_id,
                (observed_at + timedelta(minutes=15)).isoformat(),
                observed_at.isoformat(),
            ),
        ).fetchone()
        if reservation is None:
            return

        if state != "occupied":
            connection.execute(
                "DELETE FROM reservation_occupancy_watch WHERE reservation_id = ?",
                (reservation["id"],),
            )
            return

        watch = connection.execute(
            "SELECT * FROM reservation_occupancy_watch WHERE reservation_id = ?",
            (reservation["id"],),
        ).fetchone()
        if watch is None:
            connection.execute(
                """INSERT INTO reservation_occupancy_watch
                (reservation_id, first_occupied_at, last_occupied_at) VALUES (?, ?, ?)""",
                (reservation["id"], observed_at.isoformat(), observed_at.isoformat()),
            )
            return

        first_seen = datetime.fromisoformat(str(watch["first_occupied_at"]).replace("Z", "+00:00"))
        connection.execute(
            "UPDATE reservation_occupancy_watch SET last_occupied_at = ? WHERE reservation_id = ?",
            (observed_at.isoformat(), reservation["id"]),
        )
        if (observed_at - first_seen).total_seconds() < confirmation_seconds:
            return

        booking = json.loads(reservation["payload"])
        if booking.get("operationalStatus") == "conflict":
            return
        detected_at = observed_at.isoformat()
        incident_id = f"CONFLICT-{reservation['id']}"
        booking.update(
            {
                "operationalStatus": "conflict",
                "conflictAt": detected_at,
                "incidentId": incident_id,
                "notificationMessage": (
                    f"Bay {bay_id} remained occupied for 30 seconds without arrival PIN verification."
                ),
            }
        )
        self._upsert_reservation(connection, reservation["account_id"], booking)
        incident = {
            "id": incident_id,
            "bookingId": reservation["id"],
            "facilityId": facility_id,
            "facilityName": booking.get("facilityName") or facility_id,
            "facility": booking.get("facility") or booking.get("facilityName") or facility_id,
            "bayId": bay_id,
            "vehicle": booking.get("vehicle"),
            "reference": booking.get("reference"),
            "reason": "reserved-bay-occupied-before-check-in",
            "status": "open",
            "detectedAt": detected_at,
            "operatorNotified": True,
            "bookingHolderNotified": True,
            "originalDuration": booking.get("duration", 0),
            "originalPrice": booking.get("total", 0),
            "message": f"Unverified occupancy detected in reserved bay {bay_id}.",
        }
        self._upsert_generic(connection, "incidents", reservation["account_id"], incident)
        notification = {
            "id": f"NOTIFY-{incident_id}",
            "title": "Reserved-bay conflict detected",
            "message": (
                f"Bay {bay_id} is occupied and the booking PIN was not confirmed within 30 seconds."
            ),
            "tone": "error",
            "createdAt": detected_at,
            "read": False,
            "target": "bookings",
        }
        self._upsert_generic(connection, "notifications", reservation["account_id"], notification)

    def sensor_health(self, facility_id: str | None = None) -> list[dict[str, Any]]:
        query = """
            SELECT facility_id, bay_id, device_id, MAX(observed_at) AS last_reading,
                   COUNT(*) AS reading_count,
                   SUM(CASE WHEN cause != 'healthy' THEN 1 ELSE 0 END) AS failure_count
            FROM sensor_observations
        """
        parameters: tuple[Any, ...] = ()
        if facility_id:
            query += " WHERE facility_id = ?"
            parameters = (facility_id,)
        query += " GROUP BY facility_id, bay_id, device_id ORDER BY facility_id, bay_id"
        with self._connection() as connection:
            return [dict(row) for row in connection.execute(query, parameters)]

    def facilities(self) -> list[dict[str, Any]]:
        with self._connection() as connection:
            return [dict(row) for row in connection.execute("SELECT * FROM facilities ORDER BY name")]

    def update_incident(
        self,
        incident_id: str,
        status: str,
        administrator: str,
        resolution_notes: str | None = None,
    ) -> dict[str, Any]:
        if status not in {"acknowledged", "resolved"}:
            raise ValueError("Incident status must be acknowledged or resolved.")
        if status == "resolved" and not (resolution_notes or "").strip():
            raise ValueError("Resolution notes are required before resolving an incident.")
        with self._lock, self._connection() as connection:
            row = connection.execute(
                "SELECT account_id, payload FROM incidents WHERE id = ?", (incident_id,)
            ).fetchone()
            if row is None:
                raise KeyError("Incident was not found.")
            incident = json.loads(row["payload"])
            changed_at = iso_now()
            incident["status"] = status
            if status == "acknowledged":
                incident["acknowledgedAt"] = changed_at
                incident["acknowledgedBy"] = administrator
            else:
                incident["resolvedAt"] = changed_at
                incident["resolvedBy"] = administrator
                incident["resolutionReason"] = "operator-resolved"
                incident["resolutionNotes"] = resolution_notes.strip() if resolution_notes else ""
            self._upsert_generic(connection, "incidents", row["account_id"], incident)
            return incident

    def update_facility_status(self, facility_id: str, status: str) -> dict[str, Any]:
        if status not in {"open", "temporarily-closed"}:
            raise ValueError("Facility status must be open or temporarily-closed.")
        with self._lock, self._connection() as connection:
            cursor = connection.execute(
                "UPDATE facilities SET operating_status = ?, updated_at = ? WHERE id = ?",
                (status, iso_now(), facility_id),
            )
            if cursor.rowcount != 1:
                raise KeyError("Facility was not found.")
            return dict(connection.execute("SELECT * FROM facilities WHERE id = ?", (facility_id,)).fetchone())

    def delete_account(self, account_id: str) -> None:
        with self._lock, self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            for table in ENTITY_TABLES.values():
                connection.execute(f"DELETE FROM {table} WHERE account_id = ?", (account_id,))
            connection.commit()
