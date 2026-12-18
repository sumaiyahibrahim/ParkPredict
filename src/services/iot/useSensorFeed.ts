import { liveUrl } from './gateway';
import { useEffect, useMemo, useState } from 'react';
import { SENSOR_BAYS, SENSOR_FACILITY_ID } from './config';
import { SensorConnectionManager } from './sensorConnectionManager';
import { markStaleBays } from './occupancyStateManager';
import type { SensorBay, SensorFeedState, SensorMode } from './types';

const demoDistances: Record<string, number> = { A1: 11, A2: 5, A3: 10.8, A4: 4.5 };

function makeDemoBays(): SensorBay[] {
  const now = new Date().toISOString();
  return SENSOR_BAYS.map((config) => ({
    facilityId: SENSOR_FACILITY_ID,
    deviceId: 'demo-esp32',
    sensorId: config.sensorId,
    bayId: config.bayId,
    state: config.bayId === 'A2' || config.bayId === 'A4' ? 'Occupied' : 'Available',
    observedAt: now,
    sensorReady: true,
    deviceOnline: true,
    distanceCm: demoDistances[config.bayId],
  }));
}

export function useSensorFeed() {
  const [mode, setModeState] = useState<SensorMode>(() => (liveUrl() ? 'live' : 'demo'));
  const [state, setState] = useState<SensorFeedState>(() => ({
    mode,
    connection: mode === 'live' ? 'connecting' : 'demo',
    bays: mode === 'live' ? [] : makeDemoBays(),
  }));
  const [freshnessTick, setFreshnessTick] = useState(0);
  const setMode = setModeState;

  useEffect(() => {
    const timer = window.setInterval(() => setFreshnessTick((value) => value + 1), 2_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (mode === 'demo') {
      setState({
        mode,
        connection: 'demo',
        bays: makeDemoBays(),
        message: 'Offline ultrasonic data',
      });
      return;
    }
    const manager = new SensorConnectionManager(setState);
    manager.start(mode);
    return () => manager.stop();
  }, [mode]);

  const bays = useMemo(
    () => (state.mode !== mode ? [] : mode === 'demo' ? state.bays : markStaleBays(state.bays)),
    [mode, state, freshnessTick],
  );

  return {
    mode,
    setMode,
    connection: mode === 'demo' ? 'demo' : state.connection,
    bays,
    facilityId: SENSOR_FACILITY_ID,
  } as const;
}
