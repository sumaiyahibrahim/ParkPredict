import unittest
from backend.app.http_sensor import status_observations

class SensorTests(unittest.TestCase):
    def test_firmware_payload(self):
        configs = [dict(facilityId="demo:smvmch", bayId=f"A{i}", sensorId=f"s{i}") for i in range(1,5)]
        rows = status_observations(dict(slot1="occupied", distance1=14.2, slot2="available", slot3="unknown"), configs, "2026-01-01T00:00:00Z")
        self.assertEqual([r["state"] for r in rows], ["Occupied", "Available", "Uncertain", "Uncertain"])
        self.assertEqual(rows[0]["distanceCm"], 14.2)
        self.assertIsNone(rows[1]["distanceCm"])
        self.assertFalse(rows[3]["sensorReady"])
