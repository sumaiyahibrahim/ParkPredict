from __future__ import annotations

import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

from backend.app.platform_store import PlatformStore, ReservationConflict, utc_now


def booking(
    booking_id: str,
    account_id: str,
    bay: str = "A1",
    start_offset_minutes: int = 0,
) -> dict:
    start = utc_now() + timedelta(minutes=start_offset_minutes)
    return {
        "id": booking_id,
        "accountId": account_id,
        "reference": f"PP-{booking_id}",
        "lotId": "demo:white-town",
        "facility": "SMVEC College Parking",
        "bay": bay,
        "vehicle": f"PY 01 AB {1000 + len(booking_id)}",
        "scheduledStart": start.isoformat(),
        "scheduledEnd": (start + timedelta(hours=1)).isoformat(),
        "status": "upcoming",
        "arrivalStatus": "pending",
        "operationalStatus": "reserved",
    }


class PlatformStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_directory = tempfile.TemporaryDirectory()
        self.store = PlatformStore(Path(self.temp_directory.name) / "platform.db")

    def tearDown(self) -> None:
        self.temp_directory.cleanup()

    def test_atomic_bay_lock_blocks_second_account(self) -> None:
        self.store.create_reservation("driver-one", booking("one", "driver-one"))
        with self.assertRaises(ReservationConflict):
            self.store.create_reservation("driver-two", booking("two", "driver-two"))

    def test_no_show_is_closed_by_server_time(self) -> None:
        item = booking("late", "driver-one", start_offset_minutes=-20)
        self.store.create_reservation("driver-one", item)
        expired = self.store.expire_no_shows(grace_minutes=15)
        self.assertEqual(len(expired), 1)
        self.assertEqual(expired[0]["status"], "no-show")
        snapshot = self.store.snapshot("driver-one")
        self.assertEqual(snapshot["bookings"][0]["status"], "no-show")
        self.assertEqual(snapshot["notifications"][0]["target"], "bookings")

    def test_account_sync_keeps_multiple_saved_vehicles(self) -> None:
        self.store.sync(
            "driver-one",
            {
                "vehicles": [
                    {"id": "driver-one:first", "registration": "PY 01 AB 1234"},
                    {"id": "driver-one:second", "registration": "PY 01 CD 5678"},
                ]
            },
        )
        snapshot = self.store.snapshot("driver-one")
        self.assertEqual(len(snapshot["vehicles"]), 2)
        self.assertEqual(
            {item["registration"] for item in snapshot["vehicles"]},
            {"PY 01 AB 1234", "PY 01 CD 5678"},
        )

        self.store.sync(
            "driver-one",
            {"vehicles": [{"id": "driver-one:replacement", "registration": "PY 01 EF 9012"}]},
        )
        replacement = self.store.snapshot("driver-one")["vehicles"]
        self.assertEqual(len(replacement), 1)
        self.assertEqual(replacement[0]["registration"], "PY 01 EF 9012")

    def test_account_deletion_removes_all_account_records(self) -> None:
        self.store.sync(
            "driver-delete",
            {
                "accounts": [{"id": "driver-delete", "name": "Delete Test"}],
                "vehicles": [
                    {"id": "driver-delete:car", "registration": "PY 01 AB 1234"}
                ],
                "notifications": [{"id": "notice-delete", "message": "Test"}],
                "auditEvents": [{"id": "audit-delete", "eventType": "Test"}],
            },
        )
        self.store.create_reservation(
            "driver-delete", booking("delete-booking", "driver-delete")
        )

        self.store.delete_account("driver-delete")
        snapshot = self.store.snapshot("driver-delete")

        for collection in (
            "accounts",
            "vehicles",
            "bookings",
            "sessions",
            "incidents",
            "notifications",
            "auditEvents",
        ):
            self.assertEqual(snapshot[collection], [])

    def test_reserved_bay_requires_continuous_occupancy_before_conflict(self) -> None:
        item = booking("conflict", "driver-one")
        self.store.create_reservation("driver-one", item)
        first_seen = utc_now()
        base_observation = {
            "facilityId": "demo:white-town",
            "bayId": "A1",
            "deviceId": "test-device",
            "sensorReady": True,
            "distanceCm": 5.0,
        }
        self.store.record_sensor_observation(
            {**base_observation, "state": "Occupied", "observedAt": first_seen.isoformat()}
        )
        self.assertFalse(self.store.snapshot("driver-one")["incidents"])

        self.store.record_sensor_observation(
            {
                **base_observation,
                "state": "Available",
                "observedAt": (first_seen + timedelta(seconds=10)).isoformat(),
            }
        )
        self.store.record_sensor_observation(
            {
                **base_observation,
                "state": "Occupied",
                "observedAt": (first_seen + timedelta(seconds=15)).isoformat(),
            }
        )
        self.store.record_sensor_observation(
            {
                **base_observation,
                "state": "Occupied",
                "observedAt": (first_seen + timedelta(seconds=46)).isoformat(),
            }
        )
        snapshot = self.store.snapshot("driver-one")
        self.assertEqual(snapshot["bookings"][0]["operationalStatus"], "conflict")
        self.assertEqual(snapshot["incidents"][0]["status"], "open")
        self.assertFalse(snapshot["notifications"][0]["read"])

        stale_browser_copy = {**item, "operationalStatus": "reserved"}
        self.store.sync("driver-one", {"bookings": [stale_browser_copy]})
        protected = self.store.snapshot("driver-one")["bookings"][0]
        self.assertEqual(protected["operationalStatus"], "conflict")

        acknowledged = self.store.update_incident(
            "CONFLICT-conflict", "acknowledged", "Test administrator"
        )
        self.assertEqual(acknowledged["acknowledgedBy"], "Test administrator")
        resolved = self.store.update_incident(
            "CONFLICT-conflict", "resolved", "Test administrator", "Driver verified at gate."
        )
        self.assertEqual(resolved["status"], "resolved")
        self.assertEqual(resolved["resolutionNotes"], "Driver verified at gate.")


if __name__ == "__main__":
    unittest.main()
