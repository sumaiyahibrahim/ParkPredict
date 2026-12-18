import { CircleAlert, Radio } from 'lucide-react';
import { SENSOR_BAY_COUNT } from '../services/iot/config';
import type { BayOperation } from '../services/bookingOperations';
import type { SensorBay, SensorConnection, SensorMode } from '../services/iot/types';

type Props = {
  mode: SensorMode;
  onModeChange: (mode: SensorMode) => void;
  connection: SensorConnection;
  bays: SensorBay[];
  facilityId: string;
  operations?: BayOperation[];
};
const time = (value: string) =>
  new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function SensorDashboard({
  mode,
  onModeChange,
  connection,
  bays,
  facilityId,
  operations = [],
}: Props) {
  const visible = bays.filter((bay) => bay.facilityId === facilityId);
  const unavailableBayIds = new Set(operations.map((item) => item.bayId));
  const occupiedByCheckIn = new Set(
    operations.filter((item) => item.state === 'Occupied').map((item) => item.bayId),
  );
  const occupied =
    visible.filter((bay) => bay.state === 'Occupied' && !unavailableBayIds.has(bay.bayId)).length +
    visible.filter((bay) => occupiedByCheckIn.has(bay.bayId)).length;
  const available = visible.filter(
    (bay) => bay.state === 'Available' && !unavailableBayIds.has(bay.bayId),
  ).length;
  const reporting = visible.filter(
    (bay) =>
      bay.sensorReady &&
      bay.deviceOnline &&
      (bay.state === 'Available' || bay.state === 'Occupied'),
  ).length;
  const unavailable = visible.filter(
    (bay) => bay.state === 'Uncertain' || bay.state === 'Stale',
  ).length;
  const latest = visible.reduce<string | null>(
    (value, bay) =>
      !value || Date.parse(bay.observedAt) > Date.parse(value) ? bay.observedAt : value,
    null,
  );
  const sourceLabel =
    mode === 'demo'
      ? 'Offline · live occupancy unavailable'
      : connection === 'connected'
        ? reporting
          ? 'Live data'
          : 'Gateway online · Waiting for sensors'
        : connection === 'connecting'
          ? 'Connecting'
          : 'Offline';

  return (
    <section className="sensor-dashboard" aria-label="Parking bay availability">
      <div className="sensor-dashboard-top">
        <div className="sensor-title">
          <span className="sensor-icon">
            <Radio size={16} />
          </span>
          <div>
            <b>{mode === 'demo' ? 'Bay status' : 'Live bay status'}</b>
            <small>
              {sourceLabel}
              {mode !== 'demo' && latest ? ` · Updated ${time(latest)}` : ''}
            </small>
          </div>
        </div>
        <div className="sensor-mode-switch" role="group" aria-label="Availability data source">
          <button
            type="button"
            className={mode === 'demo' ? 'selected' : ''}
            onClick={() => onModeChange('demo')}
          >
            Offline
          </button>
          <button
            type="button"
            className={mode === 'live' ? 'selected' : ''}
            onClick={() => onModeChange('live')}
          >
            Live
          </button>
        </div>
      </div>

      <div className="sensor-summary">
        <div className="sensor-summary-primary">
          <strong>{mode === 'live' && !reporting ? '—' : available}</strong>
          <span>{mode === 'demo' ? 'reference free' : 'available'}</span>
        </div>
        <div className="sensor-summary-stats">
          <span>
            <b>{occupied}</b> {mode === 'demo' ? 'reference occupied' : 'occupied'}
          </span>
          <span>
            <b>
              {mode === 'demo' ? visible.length : reporting}/{SENSOR_BAY_COUNT}
            </b>{' '}
            {mode === 'demo' ? 'reference records' : 'reporting'}
          </span>
          {unavailable > 0 && (
            <span>
              <b>{unavailable}</b> unavailable
            </span>
          )}
        </div>
      </div>

      {mode === 'live' && visible.length === 0 ? (
        <div className="sensor-empty-state">
          <CircleAlert size={16} />
          <span>
            Connect ESP32 for current occupancy. Bays remain unavailable until it reports.
          </span>
        </div>
      ) : (
        <div className="sensor-bay-grid">
          {visible.map((bay) => {
            const operation = operations.find((item) => item.bayId === bay.bayId);
            const displayState = operation?.state || bay.state;
            return (
              <div
                className={`sensor-bay ${displayState.toLowerCase()}`}
                key={`${bay.facilityId}:${bay.bayId}`}
                title={operation ? `${operation.state} · ${operation.bookingReference}` : undefined}
              >
                <div className="sensor-bay-name">
                  <b>{bay.bayId}</b>
                  <span className="sensor-bay-dot" />
                </div>
                <strong>{displayState === 'Available' ? 'Free' : displayState}</strong>
                {mode === 'live' &&
                  bay.deviceOnline &&
                  bay.state !== 'Stale' &&
                  bay.distanceCm != null && <small>{bay.distanceCm.toFixed(1)} cm</small>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
