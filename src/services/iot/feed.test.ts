import { it, expect } from 'vitest';
import { parseSensorMessage } from './sensorDataHandler';
import { markStaleBays, mergeBayReadings } from './occupancyStateManager';
const bay = {
  facilityId: 'demo:smvmch',
  deviceId: 'esp32-http-01',
  sensorId: 'ultrasonic-a1',
  bayId: 'A1',
  observedAt: new Date(1000).toISOString(),
  state: 'Available' as const,
  deviceOnline: true,
  sensorReady: true,
  distanceCm: 25,
};
it('marks disconnected and expired bays stale', () => {
  expect(markStaleBays([{ ...bay, deviceOnline: false }], 12000, 1500)[0].state).toBe('Stale');
  expect(markStaleBays([bay], 12000, 14000)[0].state).toBe('Stale');
});
it('isolates matching bay names and accepts a fresh update', () => {
  const old = markStaleBays([bay, { ...bay, facilityId: 'other' }], 12000, 14000);
  const next = mergeBayReadings(old, [{ ...bay, observedAt: new Date(15000).toISOString() }]);
  expect(next).toHaveLength(2);
  expect(next.find((b) => b.facilityId === bay.facilityId)?.state).toBe('Available');
});
it('rejects unreadable frames and unready availability', () => {
  expect(parseSensorMessage('{')).toBeNull();
  expect(
    parseSensorMessage({ type: 'bay_update', bay: { ...bay, sensorReady: false } }),
  ).toMatchObject({ bay: { state: 'Uncertain' } });
});
