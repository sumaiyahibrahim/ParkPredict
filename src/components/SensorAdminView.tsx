import { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  ClipboardList,
  Download,
  Gauge,
  Radio,
  RotateCcw,
  Router,
  Save,
  Search,
  ShieldCheck,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { SENSOR_BAYS, SENSOR_BAY_COUNT, SENSOR_DEVICE_ID } from '../services/iot/config';
import {
  deriveBayOperations,
  type BayOperation,
  type DemoBooking,
  type ParkingIncident,
} from '../services/bookingOperations';
import type { SensorBay, SensorConnection, SensorMode } from '../services/iot/types';
import {
  isIndianRegistrationValid,
  registrationFromVehicleLabel,
} from '../services/vehicleRegistration';

type Props = {
  onSignOut: () => void;
  mode: SensorMode;
  connection: SensorConnection;
  bays: SensorBay[];
  facilityId: string;
  bookingFacilityIds: string[];
  bookings: DemoBooking[];
  sessions: AdminParkingSession[];
  incidents: ParkingIncident[];
  accounts: AdminAccountRecord[];
  auditEvents: AdminAuditEvent[];
  operations: BayOperation[];
  onUpdateIncident: (
    incidentId: string,
    status: 'acknowledged' | 'resolved',
    resolutionNotes?: string,
  ) => void;
};
type AdminAccountRecord = {
  id: string;
  name: string;
  email: string;
  phone: string;
  vehicle: string;
  createdAt: string;
  lastSeenAt: string;
};
type AdminAuditEvent = {
  id: string;
  eventType: string;
  actorType: 'Driver' | 'Administrator' | 'System';
  actorName: string;
  actorEmail?: string;
  actorPhone?: string;
  vehicle?: string;
  reference?: string;
  facility?: string;
  bay?: string;
  status: 'Info' | 'Success' | 'Attention';
  occurredAt: string;
  details: string;
};
type AdminParkingSession = {
  id: string;
  facility: string;
  area: string;
  vehicle: string;
  startedAt: string;
  endedAt?: string;
  plannedEndAt?: string;
  driverName?: string;
  driverEmail?: string;
  driverPhone?: string;
  accountId?: string;
};
type LogStatus =
  | 'Reserved'
  | 'Checked in'
  | 'Exit pending'
  | 'Conflict'
  | 'Overstay'
  | 'Completed'
  | 'Cancelled'
  | 'No-show'
  | 'Active';
type AdminLogRow = {
  id: string;
  recordType: 'Reservation' | 'Parking timer';
  reference: string;
  vehicle: string;
  driverName: string;
  driverEmail: string;
  driverPhone: string;
  facility: string;
  bay: string;
  status: LogStatus;
  createdAt: string;
  scheduledStart?: string;
  scheduledEnd?: string;
  checkedInAt?: string;
  completedAt?: string;
  duration: string;
  note: string;
  sortAt: string;
};
type AdminSection = 'overview' | 'bays' | 'drivers' | 'activity' | 'incidents' | 'setup';
type Calibration = {
  facilityId: string;
  bayId: string;
  sensorId: string;
  emptyBaselineCm: number;
  occupiedThresholdCm: number;
  clearThresholdCm: number;
  minimumValidCm: number;
  maximumValidCm: number;
};
type FacilityRecord = {
  id: string;
  name: string;
  address: string;
  operating_status: 'open' | 'temporarily-closed';
  total_bays: number;
  operating_hours: string;
};
const formatTime = (value?: string) =>
  !value || Number.isNaN(Date.parse(value))
    ? 'No reading received'
    : new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' });
import { gatewayRoot as apiRoot } from '../services/iot/gateway';
const FACILITY_LABELS: Record<string, string> = {
  'demo:white-town': 'SMVEC College Parking',
  'demo:smvmch': 'SMVMCH Hospital Parking',
};
const facilityLabel = (facilityId: string) => FACILITY_LABELS[facilityId] || facilityId;
const defaults = (facilityId: string): Calibration[] =>
  SENSOR_BAYS.map((bay) => ({ facilityId, ...bay }));
const compactTime = (value?: string) =>
  !value || Number.isNaN(Date.parse(value))
    ? '—'
    : new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const sensorCause = (bay?: SensorBay) => {
  if (!bay) return 'No reading received';
  if (!bay.deviceOnline) return 'Disconnected';
  if (bay.state === 'Stale') return 'Stale';
  if (!bay.sensorReady && bay.distanceCm == null) return 'Invalid Echo';
  if (bay.state === 'Uncertain') return 'Out of range';
  return 'Healthy';
};
const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
const bookingStatus = (booking: DemoBooking, hasOpenIncident: boolean): LogStatus => {
  if (hasOpenIncident || booking.operationalStatus === 'conflict') return 'Conflict';
  if (booking.status === 'cancelled' || booking.operationalStatus === 'cancelled')
    return 'Cancelled';
  if (booking.status === 'no-show' || booking.operationalStatus === 'no-show') return 'No-show';
  if (booking.status === 'completed' || booking.arrivalStatus === 'completed') return 'Completed';
  if (booking.operationalStatus === 'overstay') return 'Overstay';
  if (booking.operationalStatus === 'exit-requested') return 'Exit pending';
  if (booking.arrivalStatus === 'checked-in') return 'Checked in';
  return 'Reserved';
};

export function SensorAdminView({
  onSignOut,
  mode,
  connection,
  bays,
  facilityId,
  bookingFacilityIds,
  bookings,
  sessions,
  incidents,
  accounts,
  auditEvents,
  operations,
  onUpdateIncident,
}: Props) {
  const root = apiRoot();
  const publicPreview = !root;
  const [selectedFacilityId, setSelectedFacilityId] = useState(() =>
    bookingFacilityIds.includes('demo:smvmch') ? 'demo:smvmch' : facilityId,
  );
  const readings = bays.filter((bay) => bay.facilityId === selectedFacilityId);
  const [calibrations, setCalibrations] = useState<Calibration[]>(() => defaults(facilityId));
  const [message, setMessage] = useState('');
  const [workingBay, setWorkingBay] = useState('');
  const [logQuery, setLogQuery] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'active' | 'completed' | 'attention'>('all');
  const [logFacility, setLogFacility] = useState('all');
  const [logFrom, setLogFrom] = useState('');
  const [logTo, setLogTo] = useState('');
  const [adminSection, setAdminSection] = useState<AdminSection>('overview');
  const [incidentNotes, setIncidentNotes] = useState<Record<string, string>>({});
  const [facilities, setFacilities] = useState<FacilityRecord[]>([]);
  const token = sessionStorage.getItem('parkpredict_admin_token') || '';
  const reporting = readings.filter(
    (bay) =>
      bay.sensorReady &&
      bay.deviceOnline &&
      (bay.state === 'Available' || bay.state === 'Occupied'),
  ).length;
  const liveConnected = mode === 'live' && connection === 'connected';
  const liveAvailable = liveConnected
    ? readings.filter((bay) => bay.state === 'Available').length
    : 0;
  const liveOccupied = liveConnected
    ? readings.filter((bay) => bay.state === 'Occupied').length
    : 0;
  const uncertain = readings.filter((bay) => bay.state === 'Uncertain').length;
  const stale = readings.filter((bay) => bay.state === 'Stale').length;
  const activeBookings = bookings.filter(
    (booking) => booking.status === 'upcoming' && booking.lotId === selectedFacilityId,
  );
  const openIncidents = incidents.filter(
    (incident) => incident.status === 'open' && incident.facility === selectedFacilityId,
  );
  const facilityIncidents = incidents.filter(
    (incident) => incident.facility === selectedFacilityId,
  );
  const displayedOperations =
    selectedFacilityId === facilityId
      ? operations
      : deriveBayOperations(bookings, incidents, selectedFacilityId);
  const attentionBookings = bookings.filter(
    (booking) =>
      booking.status === 'upcoming' &&
      booking.lotId === selectedFacilityId &&
      ['overstay', 'exit-requested', 'verification-pending'].includes(booking.operationalStatus),
  );
  const sensorAttention = mode === 'live' ? uncertain + stale : 0;
  const attentionCount = openIncidents.length + attentionBookings.length + sensorAttention;
  const selectedFacility = facilities.find((item) => item.id === selectedFacilityId);
  const lastReading = useMemo(
    () =>
      readings.reduce<string | undefined>(
        (latest, bay) =>
          !latest || Date.parse(bay.observedAt) > Date.parse(latest) ? bay.observedAt : latest,
        undefined,
      ),
    [readings],
  );
  const logRows = useMemo<AdminLogRow[]>(() => {
    const reservationRows = bookings.map((booking) => {
      const incident = incidents.find(
        (item) => item.bookingId === booking.id && item.status === 'open',
      );
      const status = bookingStatus(booking, Boolean(incident));
      const completedAt = booking.completedAt || booking.noShowAt;
      const note = incident
        ? `Unauthorized occupancy detected; incident ${incident.id}`
        : booking.originalBay && booking.originalBay !== booking.bay
          ? `Reassigned from ${booking.originalBay}`
          : booking.completionReason === 'sensor-cleared'
            ? 'Departure verified by bay sensor'
            : booking.completionReason === 'manual-no-sensor'
              ? 'Completed without sensor verification'
              : booking.notificationMessage || '—';
      return {
        id: booking.id,
        recordType: 'Reservation' as const,
        reference: booking.reference,
        vehicle: booking.vehicle,
        driverName: booking.driverName || 'User details unavailable',
        driverEmail: booking.driverEmail || 'Not recorded',
        driverPhone: booking.driverPhone || 'Not recorded',
        facility: facilityLabel(booking.lotId || booking.facility),
        bay: booking.bay || 'Unassigned',
        status,
        createdAt: booking.createdAt,
        scheduledStart: booking.scheduledStart,
        scheduledEnd: booking.scheduledEnd,
        checkedInAt: booking.checkedInAt,
        completedAt,
        duration: `${booking.duration} hr${booking.duration === 1 ? '' : 's'}`,
        note,
        sortAt:
          booking.completedAt ||
          booking.noShowAt ||
          booking.exitRequestedAt ||
          booking.checkedInAt ||
          booking.createdAt,
      };
    });
    const timerRows = sessions.map((session) => ({
      id: session.id,
      recordType: 'Parking timer' as const,
      reference: `TIMER-${session.id.slice(-6).toUpperCase()}`,
      vehicle: session.vehicle,
      driverName: session.driverName || 'User details unavailable',
      driverEmail: session.driverEmail || 'Not recorded',
      driverPhone: session.driverPhone || 'Not recorded',
      facility: session.facility,
      bay: session.area || 'Self-reported',
      status: (session.endedAt ? 'Completed' : 'Active') as LogStatus,
      createdAt: session.startedAt,
      scheduledStart: session.startedAt,
      scheduledEnd: session.plannedEndAt,
      checkedInAt: session.startedAt,
      completedAt: session.endedAt,
      duration: session.endedAt
        ? `${Math.max(1, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60000))} min`
        : 'In progress',
      note: 'Self-reported parking timer',
      sortAt: session.endedAt || session.startedAt,
    }));
    return [...reservationRows, ...timerRows].sort(
      (a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt),
    );
  }, [bookings, incidents, sessions]);
  const filteredLogRows = useMemo(() => {
    const query = logQuery.trim().toLowerCase();
    return logRows.filter((row) => {
      const matchesQuery =
        !query ||
        [
          row.driverName,
          row.driverEmail,
          row.driverPhone,
          row.reference,
          row.vehicle,
          row.facility,
          row.bay,
          row.status,
          row.note,
        ]
          .join(' ')
          .toLowerCase()
          .includes(query);
      const matchesFilter =
        logFilter === 'all' ||
        (logFilter === 'active' &&
          ['Reserved', 'Checked in', 'Exit pending', 'Active', 'Overstay'].includes(row.status)) ||
        (logFilter === 'completed' && row.status === 'Completed') ||
        (logFilter === 'attention' &&
          ['Conflict', 'Overstay', 'Cancelled', 'No-show'].includes(row.status));
      const rowTime = Date.parse(row.sortAt);
      const matchesFacility = logFacility === 'all' || row.facility === logFacility;
      const matchesFrom = !logFrom || rowTime >= Date.parse(`${logFrom}T00:00:00`);
      const matchesTo = !logTo || rowTime <= Date.parse(`${logTo}T23:59:59.999`);
      return matchesQuery && matchesFilter && matchesFacility && matchesFrom && matchesTo;
    });
  }, [logFacility, logFilter, logFrom, logQuery, logRows, logTo]);
  const averageDurationMinutes = useMemo(() => {
    const completed = logRows.filter(
      (row) =>
        row.completedAt &&
        row.checkedInAt &&
        Date.parse(row.completedAt) >= Date.parse(row.checkedInAt),
    );
    if (!completed.length) return 0;
    return Math.round(
      completed.reduce(
        (total, row) =>
          total + (Date.parse(row.completedAt!) - Date.parse(row.checkedInAt!)) / 60_000,
        0,
      ) / completed.length,
    );
  }, [logRows]);
  const exportLog = (scope: 'all' | 'reservations' | 'audit' | 'incidents' | 'sensor' = 'all') => {
    const headings = [
      'Record type',
      'Driver name',
      'Driver email',
      'Driver phone',
      'Reference',
      'Vehicle',
      'Facility',
      'Bay',
      'Status',
      'Created',
      'Scheduled arrival',
      'Scheduled end',
      'Checked in',
      'Completed',
      'Duration',
      'Notes',
    ];
    const parkingRows = (scope === 'all' || scope === 'reservations' ? filteredLogRows : []).map(
      (row) =>
        [
          row.recordType,
          row.driverName,
          row.driverEmail,
          row.driverPhone,
          row.reference,
          row.vehicle,
          row.facility,
          row.bay,
          row.status,
          compactTime(row.createdAt),
          compactTime(row.scheduledStart),
          compactTime(row.scheduledEnd),
          compactTime(row.checkedInAt),
          compactTime(row.completedAt),
          row.duration,
          row.note,
        ]
          .map(csvCell)
          .join(','),
    );
    const auditRows = (scope === 'all' || scope === 'audit' ? auditEvents : []).map((event) =>
      [
        'Audit event',
        event.actorName,
        event.actorEmail || '',
        event.actorPhone || '',
        event.reference || event.id,
        event.vehicle || '',
        event.facility || '',
        event.bay || '',
        event.status,
        compactTime(event.occurredAt),
        '',
        '',
        '',
        '',
        '',
        `${event.eventType}: ${event.details}`,
      ]
        .map(csvCell)
        .join(','),
    );
    const incidentRows = (scope === 'incidents' ? facilityIncidents : []).map((incident) =>
      [
        'Incident',
        incident.acknowledgedBy || '',
        '',
        '',
        incident.reference,
        '',
        facilityLabel(incident.facility),
        incident.bayId,
        incident.status,
        compactTime(incident.detectedAt),
        '',
        '',
        compactTime(incident.acknowledgedAt),
        compactTime(incident.resolvedAt),
        '',
        incident.resolutionNotes || incident.reason,
      ]
        .map(csvCell)
        .join(','),
    );
    const sensorRows = (scope === 'sensor' ? readings : []).map((bay) =>
      [
        'Sensor health',
        '',
        '',
        '',
        bay.sensorId,
        '',
        facilityLabel(bay.facilityId),
        bay.bayId,
        bay.state,
        compactTime(bay.observedAt),
        '',
        '',
        '',
        '',
        '',
        `${sensorCause(bay)}; distance=${bay.distanceCm ?? 'none'}; device=${bay.deviceId}`,
      ]
        .map(csvCell)
        .join(','),
    );
    const blob = new Blob(
      [
        [
          headings.map(csvCell).join(','),
          ...parkingRows,
          ...auditRows,
          ...incidentRows,
          ...sensorRows,
        ].join('\n'),
      ],
      {
        type: 'text/csv;charset=utf-8',
      },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parkpredict-${scope}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (!root || !token) return;
    setCalibrations(defaults(selectedFacilityId));
    fetch(`${root}/api/admin/calibration?facilityId=${encodeURIComponent(selectedFacilityId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            (await response.json().catch(() => null))?.detail || 'Calibration could not be loaded.',
          );
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data.calibrations) || !data.calibrations.length) return;
        const saved = new Map(
          (data.calibrations as Calibration[]).map((item) => [item.bayId, item] as const),
        );
        setCalibrations(defaults(selectedFacilityId).map((item) => saved.get(item.bayId) || item));
      })
      .catch((error) =>
        setMessage(error instanceof Error ? error.message : 'Calibration could not be loaded.'),
      );
  }, [selectedFacilityId, root, token]);
  useEffect(() => {
    if (!root || !token) return;
    fetch(`${root}/api/admin/facilities`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.detail || 'Facilities could not be loaded.');
        return data;
      })
      .then((data) => setFacilities(Array.isArray(data.facilities) ? data.facilities : []))
      .catch(() => undefined);
  }, [root, token]);
  const changeFacilityStatus = async (status: FacilityRecord['operating_status']) => {
    if (!root || !token) {
      setMessage('Facility status requires the shared gateway.');
      return;
    }
    try {
      const response = await fetch(
        `${root}/api/admin/facilities/${encodeURIComponent(selectedFacilityId)}/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ operatingStatus: status }),
        },
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Facility status could not be updated.');
      setFacilities((items) =>
        items.map((item) => (item.id === selectedFacilityId ? data.facility : item)),
      );
      setMessage(
        status === 'open'
          ? `${facilityLabel(selectedFacilityId)} reopened.`
          : `${facilityLabel(selectedFacilityId)} marked temporarily closed.`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Facility status could not be updated.');
    }
  };

  const change = (bayId: string, field: keyof Calibration, value: string) => {
    const number = Number(value);
    setCalibrations((rows) =>
      rows.map((row) =>
        row.bayId === bayId ? { ...row, [field]: Number.isFinite(number) ? number : 0 } : row,
      ),
    );
    setMessage('');
  };
  const save = async (row: Calibration) => {
    if (publicPreview) {
      setMessage(
        'Values updated in this browser only. Connect the local gateway to save calibration.',
      );
      return;
    }
    setWorkingBay(row.bayId);
    try {
      const response = await fetch(
        `${root}/api/admin/calibration/${encodeURIComponent(row.facilityId)}/${encodeURIComponent(row.bayId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(row),
        },
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.detail || 'Calibration could not be saved.');
      setCalibrations((rows) =>
        rows.map((item) => (item.bayId === row.bayId ? data.calibration : item)),
      );
      setMessage(`${row.bayId} calibration saved by the gateway.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Calibration could not be saved.');
    } finally {
      setWorkingBay('');
    }
  };
  const captureEmpty = async (row: Calibration) => {
    if (publicPreview) {
      setMessage('Empty capture requires the local gateway and a fresh sensor reading.');
      return;
    }
    setWorkingBay(row.bayId);
    try {
      const response = await fetch(
        `${root}/api/admin/calibration/${encodeURIComponent(row.facilityId)}/${encodeURIComponent(row.bayId)}/capture-empty`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.detail || 'Empty baseline could not be captured.');
      setCalibrations((rows) =>
        rows.map((item) => (item.bayId === row.bayId ? data.calibration : item)),
      );
      setMessage(`${row.bayId} empty baseline captured and saved.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Empty baseline could not be captured.');
    } finally {
      setWorkingBay('');
    }
  };

  return (
    <main className="admin-page sensor-admin-page">
      <div className="admin-toolbar">
        <div>
          <div className="eyebrow">PARKPREDICT · OPERATOR CONSOLE</div>
          <h1>Parking operations console</h1>
          <p>Monitor facilities, parking activity, reservations, incidents, and sensor health.</p>
        </div>
        <div className="sensor-admin-toolbar-actions">
          <button className="back-button operator-logout" onClick={onSignOut}>
            Log out
          </button>
        </div>
      </div>
      <section className="admin-facility-switcher" aria-label="Facility management">
        <label>
          Facility
          <select
            value={selectedFacilityId}
            onChange={(event) => setSelectedFacilityId(event.target.value)}
          >
            {bookingFacilityIds.map((id) => (
              <option value={id} key={id}>
                {facilityLabel(id)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <small>OPERATING STATUS</small>
          <b>
            {selectedFacility?.operating_status === 'temporarily-closed'
              ? 'Temporarily closed'
              : 'Open'}
          </b>
        </div>
        <div>
          <small>TOTAL BAYS</small>
          <b>{selectedFacility?.total_bays || SENSOR_BAY_COUNT}</b>
        </div>
        <button
          type="button"
          className={selectedFacility?.operating_status === 'temporarily-closed' ? 'reopen' : ''}
          onClick={() =>
            void changeFacilityStatus(
              selectedFacility?.operating_status === 'temporarily-closed'
                ? 'open'
                : 'temporarily-closed',
            )
          }
        >
          {selectedFacility?.operating_status === 'temporarily-closed'
            ? 'Reopen facility'
            : 'Mark temporarily closed'}
        </button>
      </section>
      {attentionCount > 0 && (
        <button
          type="button"
          className="admin-attention-banner"
          onClick={() => setAdminSection(openIncidents.length ? 'incidents' : 'overview')}
        >
          <span className="admin-attention-pulse" aria-hidden="true" />
          <TriangleAlert size={21} />
          <span>
            <b>
              {attentionCount} item{attentionCount === 1 ? '' : 's'} need administrator attention
            </b>
            <small>
              {openIncidents.length > 0
                ? `${openIncidents.length} unacknowledged incident${openIncidents.length === 1 ? '' : 's'}`
                : attentionBookings.length > 0
                  ? `${attentionBookings.length} active parking exception${attentionBookings.length === 1 ? '' : 's'}`
                  : `${sensorAttention} bay reading${sensorAttention === 1 ? '' : 's'} unavailable`}
            </small>
          </span>
          <strong>Review now</strong>
        </button>
      )}

      <nav className="admin-section-nav" aria-label="Administrator pages">
        {(
          [
            ['overview', Router, 'Overview'],
            ['bays', Radio, 'Live bays'],
            ['drivers', UserRound, 'Drivers'],
            ['activity', ClipboardList, 'Activity log'],
            ['incidents', BellRing, 'Incidents'],
            ['setup', Gauge, 'Sensor setup'],
          ] as const
        ).map(([section, Icon, label]) => (
          <button
            type="button"
            className={adminSection === section ? 'selected' : ''}
            onClick={() => setAdminSection(section)}
            aria-current={adminSection === section ? 'page' : undefined}
            key={section}
          >
            <Icon size={16} />
            <span>{label}</span>
            {section === 'incidents' && openIncidents.length > 0 && (
              <strong>{openIncidents.length}</strong>
            )}
            {section === 'overview' && attentionCount > 0 && (
              <i className="admin-nav-alert-dot" aria-label="Attention required" />
            )}
          </button>
        ))}
      </nav>

      {adminSection === 'overview' && (
        <div className="admin-section-page">
          <section className="sensor-admin-card admin-gateway-overview">
            <div className="sensor-admin-card-title">
              <span>
                <Router size={18} />
              </span>
              <div>
                <h2>Gateway overview</h2>
                <p>Current status for {facilityLabel(selectedFacilityId)}.</p>
              </div>
            </div>
            <div className="admin-overview-grid">
              <div>
                <small>FACILITY</small>
                <b>{facilityLabel(selectedFacilityId)}</b>
              </div>
              <div>
                <small>DEVICE</small>
                <b>{liveConnected ? readings[0]?.deviceId || SENSOR_DEVICE_ID : 'Not connected'}</b>
              </div>
              <div>
                <small>GATEWAY</small>
                <b>{root ? new URL(root).host : 'Not connected'}</b>
              </div>
              <div>
                <small>FIRMWARE</small>
                <b>Not reported by current firmware</b>
              </div>
              <div>
                <small>CONNECTION</small>
                <b>{liveConnected ? 'Live' : 'Offline'}</b>
              </div>
              <div>
                <small>{liveConnected ? 'LAST READING' : 'CURRENT FEED'}</small>
                <b>{liveConnected ? formatTime(lastReading) : 'No live reading received'}</b>
              </div>
              <div>
                <small>{liveConnected ? 'HEALTHY' : 'NOT LIVE'}</small>
                <b>
                  {liveConnected ? reporting : 0}/{SENSOR_BAY_COUNT}
                </b>
              </div>
              <div>
                <small>UNCERTAIN / STALE</small>
                <b>{liveConnected ? `${uncertain} / ${stale}` : 'Not evaluated offline'}</b>
              </div>
            </div>
          </section>
          <section className="admin-command-grid" aria-label="Operational summary">
            <article>
              <span className="admin-command-icon healthy">
                <Radio size={19} />
              </span>
              <small>REPORTING BAYS</small>
              <b>
                {liveConnected ? reporting : 0} / {SENSOR_BAY_COUNT}
              </b>
              <p>{liveConnected ? 'Fresh, valid sensor readings' : 'Gateway is offline'}</p>
            </article>
            <article>
              <span className="admin-command-icon">
                <ClipboardList size={19} />
              </span>
              <small>ACTIVE RESERVATIONS</small>
              <b>{activeBookings.length}</b>
              <p>Upcoming or checked-in parking passes</p>
            </article>
            <article className={openIncidents.length ? 'needs-attention' : ''}>
              <span className="admin-command-icon alert">
                <TriangleAlert size={19} />
              </span>
              <small>OPEN INCIDENTS</small>
              <b>{openIncidents.length}</b>
              <p>
                {openIncidents.length
                  ? 'Operator acknowledgement required'
                  : 'No unresolved conflicts'}
              </p>
            </article>
            <article>
              <span className="admin-command-icon">
                <ShieldCheck size={19} />
              </span>
              <small>AUDIT RECORDS</small>
              <b>{logRows.length + auditEvents.length}</b>
              <p>Parking records and system events</p>
            </article>
            <article>
              <span className="admin-command-icon">
                <UserRound size={19} />
              </span>
              <small>DRIVER ACCOUNTS</small>
              <b>{accounts.length}</b>
              <p>Accounts used on this installation</p>
            </article>
          </section>
          <section className="sensor-admin-card admin-recent-activity">
            <div className="sensor-admin-card-title">
              <span>
                <ClipboardList size={18} />
              </span>
              <div>
                <h2>Recent activity</h2>
                <p>Latest verified application events across signed-in driver accounts.</p>
              </div>
              <button type="button" onClick={() => setAdminSection('activity')}>
                View full log
              </button>
            </div>
            {logRows.slice(0, 5).map((row) => (
              <article key={`${row.recordType}-${row.id}`}>
                <div>
                  <b>{row.driverName}</b>
                  <span>
                    {row.vehicle} · {row.reference}
                  </span>
                </div>
                <div>
                  <b>
                    {row.facility} · {row.bay}
                  </b>
                  <span>{compactTime(row.sortAt)}</span>
                </div>
                <span
                  className={`admin-log-status ${row.status.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  {row.status}
                </span>
              </article>
            ))}
            {!logRows.length && (
              <div className="operator-empty-state">No parking activity has been recorded yet.</div>
            )}
          </section>
        </div>
      )}

      {adminSection === 'bays' && (
        <div className="admin-section-page">
          <section className="sensor-admin-card admin-live-bays-card">
            <div className="sensor-admin-card-title">
              <span>
                <Radio size={18} />
              </span>
              <div>
                <h2>Live bay status</h2>
                <p>
                  {liveConnected
                    ? `${reporting} of ${SENSOR_BAY_COUNT} bays are reporting current readings.`
                    : 'Connect the parking gateway to receive current occupancy.'}
                </p>
              </div>
              <span className={`admin-live-status ${liveConnected ? 'online' : 'offline'}`}>
                {liveConnected ? 'LIVE' : 'OFFLINE'}
              </span>
            </div>
            <div className="admin-live-summary">
              <span>
                <b>{liveConnected ? reporting : 0}</b>
                <small>Reporting</small>
              </span>
              <span>
                <b>{liveAvailable}</b>
                <small>Available</small>
              </span>
              <span>
                <b>{liveOccupied}</b>
                <small>Occupied</small>
              </span>
              <span>
                <b>{liveConnected ? uncertain + stale : SENSOR_BAY_COUNT}</b>
                <small>Needs attention</small>
              </span>
            </div>
            <div className="admin-live-bay-grid">
              {calibrations.map((config) => {
                const bay = readings.find((item) => item.bayId === config.bayId);
                const operation = displayedOperations.find((item) => item.bayId === config.bayId);
                const shownState = liveConnected
                  ? operation?.state || bay?.state || 'Unknown'
                  : 'Unknown';
                return (
                  <article
                    className={`admin-live-bay ${shownState.toLowerCase()}`}
                    key={config.bayId}
                  >
                    <div className="admin-live-bay-head">
                      <span className={'reading-state-dot ' + shownState.toLowerCase()} />
                      <b>Bay {config.bayId}</b>
                      <span className={'reading-state ' + shownState.toLowerCase()}>
                        {shownState}
                      </span>
                    </div>
                    <dl>
                      <div>
                        <dt>Sensor</dt>
                        <dd>{bay?.sensorId || config.sensorId}</dd>
                      </div>
                      <div>
                        <dt>Distance</dt>
                        <dd>
                          {!liveConnected || bay?.distanceCm == null
                            ? '—'
                            : `${bay.distanceCm.toFixed(1)} cm`}
                        </dd>
                      </div>
                      <div>
                        <dt>Health</dt>
                        <dd>{liveConnected ? sensorCause(bay) : 'Offline'}</dd>
                      </div>
                      <div>
                        <dt>Updated</dt>
                        <dd>{liveConnected ? compactTime(bay?.observedAt) : 'Not live'}</dd>
                      </div>
                    </dl>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {adminSection === 'drivers' && (
        <section className="sensor-admin-card admin-driver-directory admin-section-page">
          <div className="sensor-admin-card-title">
            <span>
              <UserRound size={18} />
            </span>
            <div>
              <h2>Driver account directory</h2>
              <p>Validated profiles used on this ParkPredict installation.</p>
            </div>
            <strong className="admin-directory-count">
              {accounts.length} account{accounts.length === 1 ? '' : 's'}
            </strong>
          </div>
          {accounts.length ? (
            <div className="admin-driver-grid">
              {accounts.map((account) => {
                const accountBookings = bookings.filter(
                  (booking) => booking.accountId === account.id,
                );
                const accountSessions = sessions.filter(
                  (session) => session.accountId === account.id,
                );
                const active = accountBookings.filter(
                  (booking) => booking.status === 'upcoming',
                ).length;
                return (
                  <article key={account.id}>
                    <span className="admin-driver-avatar">
                      {account.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="admin-driver-identity">
                      <b>{account.name}</b>
                      <span>{account.email}</span>
                      <span>{account.phone}</span>
                    </div>
                    <div className="admin-driver-vehicle">
                      <small>REGISTERED VEHICLE</small>
                      <b>{account.vehicle}</b>
                    </div>
                    <div className="admin-driver-metrics">
                      <span>
                        <b>{active}</b> active
                      </span>
                      <span>
                        <b>{accountBookings.length + accountSessions.length}</b> records
                      </span>
                    </div>
                    <small className="admin-driver-last-seen">
                      Last active {compactTime(account.lastSeenAt)}
                    </small>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="operator-empty-state">
              No driver accounts have been used on this installation yet.
            </div>
          )}
          <p className="admin-log-footnote">
            Passwords, one-time codes, arrival PINs and administrator secrets are never stored in
            this directory.
          </p>
        </section>
      )}

      {adminSection === 'incidents' && (
        <section className="sensor-admin-card operations-panel admin-section-page">
          <div className="sensor-admin-card-title">
            <span>
              <BellRing size={18} />
            </span>
            <div>
              <h2>Reservations and conflict alerts</h2>
              <p>Reservation state is matched with the physical sensor reading for each bay.</p>
            </div>
            <strong
              className={
                openIncidents.length ? 'operator-alert-count active' : 'operator-alert-count'
              }
            >
              {openIncidents.length} open
            </strong>
          </div>
          <div className="operator-reservation-list">
            {activeBookings.length ? (
              activeBookings.map((booking) => {
                const bayId = (booking.bay || '').replace(/^Bay\s+/i, '');
                const incident = incidents.find(
                  (item) => item.bookingId === booking.id && item.status !== 'resolved',
                );
                return (
                  <article
                    className={`operator-reservation ${incident ? 'has-conflict' : ''}`}
                    key={booking.id}
                  >
                    <div>
                      <span className="operator-reservation-bay">{bayId || '—'}</span>
                      <div>
                        <b>{booking.reference}</b>
                        <small>
                          {booking.operationalStatus === 'reassigned'
                            ? `Reassigned from ${booking.originalBay}`
                            : booking.arrivalStatus === 'checked-in'
                              ? `${booking.operationalStatus === 'overstay' ? 'Overstay' : booking.operationalStatus === 'exit-requested' ? 'Exit requested' : 'Driver checked in'} · until ${new Date(booking.parkingEndsAt || booking.scheduledEnd).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                              : `Reserved · ${new Date(booking.scheduledStart).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`}
                        </small>
                      </div>
                    </div>
                    <span
                      className={`operation-status ${incident ? 'conflict' : booking.operationalStatus === 'overstay' ? 'conflict' : booking.arrivalStatus === 'checked-in' ? 'checked-in' : 'reserved'}`}
                    >
                      {incident
                        ? 'Conflict'
                        : booking.operationalStatus === 'overstay'
                          ? 'Overstay'
                          : booking.operationalStatus === 'exit-requested'
                            ? 'Exit pending'
                            : booking.arrivalStatus === 'checked-in'
                              ? 'Checked in'
                              : 'Reserved'}
                    </span>
                  </article>
                );
              })
            ) : (
              <div className="operator-empty-state">
                Create a parking pass to see its reserved bay here.
              </div>
            )}
          </div>
          {facilityIncidents.length > 0 && (
            <div className="incident-log">
              <div className="incident-log-heading">
                <b>Incident log</b>
                <span>Reservation duration and driver details are preserved</span>
              </div>
              {facilityIncidents.map((incident) => (
                <article
                  className={`incident-row ${incident.status !== 'open' ? 'is-closed' : ''}`}
                  key={incident.id}
                >
                  <TriangleAlert size={16} />
                  <div>
                    <b>{incident.bayId} occupied before driver check-in</b>
                    <span>
                      {incident.reference} ·{' '}
                      {incident.replacementBayId
                        ? `moved to ${incident.replacementBayId}`
                        : incident.status === 'open'
                          ? 'manual reassignment required'
                          : 'conflict closed'}{' '}
                      ·{' '}
                      {new Date(incident.detectedAt).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <span className={`incident-state ${incident.status}`}>{incident.status}</span>
                  <div className="incident-actions">
                    {incident.status === 'open' && (
                      <button onClick={() => onUpdateIncident(incident.id, 'acknowledged')}>
                        Acknowledge
                      </button>
                    )}
                    {incident.status !== 'resolved' && (
                      <>
                        <input
                          value={incidentNotes[incident.id] || ''}
                          onChange={(event) =>
                            setIncidentNotes((items) => ({
                              ...items,
                              [incident.id]: event.target.value,
                            }))
                          }
                          placeholder="Resolution note"
                          aria-label={`Resolution note for ${incident.reference}`}
                        />
                        <button
                          disabled={!incidentNotes[incident.id]?.trim()}
                          onClick={() =>
                            onUpdateIncident(
                              incident.id,
                              'resolved',
                              incidentNotes[incident.id]?.trim(),
                            )
                          }
                        >
                          Resolve
                        </button>
                      </>
                    )}
                  </div>
                  {incident.acknowledgedAt && (
                    <small>
                      Acknowledged by {incident.acknowledgedBy || 'administrator'} ·{' '}
                      {compactTime(incident.acknowledgedAt)}
                    </small>
                  )}
                  {incident.resolutionNotes && (
                    <small>Resolution: {incident.resolutionNotes}</small>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {adminSection === 'activity' && (
        <section className="sensor-admin-card admin-activity-log admin-section-page">
          <div className="sensor-admin-card-title admin-log-title">
            <span>
              <ClipboardList size={18} />
            </span>
            <div>
              <h2>Vehicle and parking activity log</h2>
              <p>Recorded reservations, arrivals, parking sessions, departures, and exceptions.</p>
            </div>
            <button
              type="button"
              className="admin-log-export"
              onClick={() => exportLog('all')}
              disabled={!filteredLogRows.length && !auditEvents.length}
            >
              <Download size={15} /> Export all CSV
            </button>
          </div>
          <div className="admin-export-options" aria-label="Separate report exports">
            <button type="button" onClick={() => exportLog('reservations')}>
              Reservations CSV
            </button>
            <button type="button" onClick={() => exportLog('incidents')}>
              Incidents CSV
            </button>
            <button type="button" onClick={() => exportLog('sensor')}>
              Sensor health CSV
            </button>
            <button type="button" onClick={() => exportLog('audit')}>
              Audit events CSV
            </button>
          </div>
          <div className="admin-log-summary" aria-label="Activity log summary">
            <div>
              <small>TOTAL RECORDS</small>
              <b>{logRows.length}</b>
            </div>
            <div>
              <small>ACTIVE</small>
              <b>
                {
                  logRows.filter((row) =>
                    ['Reserved', 'Checked in', 'Exit pending', 'Active', 'Overstay'].includes(
                      row.status,
                    ),
                  ).length
                }
              </b>
            </div>
            <div>
              <small>COMPLETED</small>
              <b>{logRows.filter((row) => row.status === 'Completed').length}</b>
            </div>
            <div>
              <small>NEEDS ATTENTION</small>
              <b>
                {
                  logRows.filter((row) =>
                    ['Conflict', 'Overstay', 'Cancelled', 'No-show'].includes(row.status),
                  ).length
                }
              </b>
            </div>
            <div>
              <small>CANCELLATIONS</small>
              <b>{logRows.filter((row) => row.status === 'Cancelled').length}</b>
            </div>
            <div>
              <small>NO-SHOWS</small>
              <b>{logRows.filter((row) => row.status === 'No-show').length}</b>
            </div>
            <div>
              <small>CONFLICTS</small>
              <b>{logRows.filter((row) => row.status === 'Conflict').length}</b>
            </div>
            <div>
              <small>AVG. COMPLETED DURATION</small>
              <b>{averageDurationMinutes ? `${averageDurationMinutes} min` : '—'}</b>
            </div>
          </div>
          <div className="admin-log-controls">
            <label className="admin-log-search">
              <Search size={15} />
              <input
                value={logQuery}
                onChange={(event) => setLogQuery(event.target.value)}
                placeholder="Search driver, vehicle, reference, bay or facility"
                aria-label="Search activity log"
              />
            </label>
            <label className="admin-log-field">
              Facility
              <select value={logFacility} onChange={(event) => setLogFacility(event.target.value)}>
                <option value="all">All facilities</option>
                {[...new Set(logRows.map((row) => row.facility))].map((name) => (
                  <option value={name} key={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="admin-log-field">
              From
              <input
                type="date"
                value={logFrom}
                onChange={(event) => setLogFrom(event.target.value)}
              />
            </label>
            <label className="admin-log-field">
              To
              <input type="date" value={logTo} onChange={(event) => setLogTo(event.target.value)} />
            </label>
            <div className="admin-log-filters" aria-label="Filter activity log">
              {(['all', 'active', 'completed', 'attention'] as const).map((filter) => (
                <button
                  type="button"
                  className={logFilter === filter ? 'selected' : ''}
                  onClick={() => setLogFilter(filter)}
                  key={filter}
                >
                  {filter === 'all'
                    ? 'All records'
                    : filter === 'attention'
                      ? 'Needs attention'
                      : filter[0].toUpperCase() + filter.slice(1)}
                </button>
              ))}
            </div>
          </div>
          {filteredLogRows.length ? (
            <div className="admin-log-table-wrap">
              <table className="admin-log-table">
                <thead>
                  <tr>
                    <th>Driver</th>
                    <th>Vehicle / record</th>
                    <th>Facility / bay</th>
                    <th>Status</th>
                    <th>Reserved</th>
                    <th>Arrival</th>
                    <th>Departure</th>
                    <th>Duration</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogRows.map((row) => (
                    <tr key={`${row.recordType}-${row.id}`}>
                      <td>
                        <b>{row.driverName}</b>
                        <span>{row.driverEmail}</span>
                        <small>{row.driverPhone}</small>
                      </td>
                      <td>
                        <b>{row.vehicle}</b>
                        <span>{row.reference}</span>
                        <small>
                          {row.recordType} ·{' '}
                          {isIndianRegistrationValid(registrationFromVehicleLabel(row.vehicle))
                            ? 'valid plate format'
                            : 'unverified plate format'}
                        </small>
                      </td>
                      <td>
                        <b>{row.facility}</b>
                        <span>{row.bay}</span>
                      </td>
                      <td>
                        <span
                          className={`admin-log-status ${row.status.toLowerCase().replace(/\s+/g, '-')}`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td>
                        <b>{compactTime(row.createdAt)}</b>
                        <span>Arrival: {compactTime(row.scheduledStart)}</span>
                      </td>
                      <td>
                        <b>{compactTime(row.checkedInAt)}</b>
                        <span>Planned end: {compactTime(row.scheduledEnd)}</span>
                      </td>
                      <td>
                        <b>{compactTime(row.completedAt)}</b>
                      </td>
                      <td>
                        <b>{row.duration}</b>
                      </td>
                      <td className="admin-log-note">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="operator-empty-state admin-log-empty">
              {logRows.length
                ? 'No activity matches this search or filter.'
                : 'No vehicle activity has been recorded yet. New reservations and parking sessions will appear here automatically.'}
            </div>
          )}
          <p className="admin-log-footnote">
            Records use confirmed application events. The ultrasonic sensor reports physical
            presence only and cannot identify a vehicle registration.
          </p>
          <div className="admin-audit-timeline">
            <div className="admin-audit-heading">
              <div>
                <h3>Account and system event trail</h3>
                <p>
                  Sign-ins, reservations, verification, extensions, incidents and operator actions.
                </p>
              </div>
              <strong>{auditEvents.length} events</strong>
            </div>
            {auditEvents.length ? (
              auditEvents.slice(0, 30).map((event) => (
                <article key={event.id}>
                  <span className={`admin-audit-marker ${event.status.toLowerCase()}`} />
                  <div className="admin-audit-event">
                    <b>{event.eventType}</b>
                    <span>{event.details}</span>
                  </div>
                  <div className="admin-audit-actor">
                    <b>{event.actorName}</b>
                    <span>
                      {event.actorType}
                      {event.vehicle ? ` · ${event.vehicle}` : ''}
                    </span>
                  </div>
                  <div className="admin-audit-context">
                    <b>{event.reference || event.facility || 'ParkPredict'}</b>
                    <span>
                      {[event.facility, event.bay].filter(Boolean).join(' · ') || 'Account event'}
                    </span>
                  </div>
                  <time dateTime={event.occurredAt}>{compactTime(event.occurredAt)}</time>
                </article>
              ))
            ) : (
              <div className="operator-empty-state">
                No account or system events have been recorded yet.
              </div>
            )}
          </div>
        </section>
      )}

      {adminSection === 'setup' && (
        <section className="sensor-admin-card calibration-panel admin-section-page">
          <div className="sensor-admin-card-title">
            <span>
              <Gauge size={18} />
            </span>
            <div>
              <h2>Per-bay calibration</h2>
              <p>
                Keep the bay empty before capturing a baseline. Occupied and clear thresholds are
                separate to prevent flicker.
              </p>
            </div>
          </div>
          <div className="calibration-grid">
            {calibrations.map((row) => (
              <article className="calibration-card" key={row.bayId}>
                <div className="calibration-card-head">
                  <b>{row.bayId}</b>
                  <small>{row.sensorId}</small>
                </div>
                <label>
                  Empty baseline (cm)
                  <input
                    type="number"
                    min="2"
                    max="400"
                    step="0.1"
                    value={row.emptyBaselineCm}
                    onChange={(event) => change(row.bayId, 'emptyBaselineCm', event.target.value)}
                  />
                </label>
                <label>
                  Occupied threshold (cm)
                  <input
                    type="number"
                    min="2"
                    max="400"
                    step="0.1"
                    value={row.occupiedThresholdCm}
                    onChange={(event) =>
                      change(row.bayId, 'occupiedThresholdCm', event.target.value)
                    }
                  />
                </label>
                <label>
                  Clear threshold (cm)
                  <input
                    type="number"
                    min="2"
                    max="400"
                    step="0.1"
                    value={row.clearThresholdCm}
                    onChange={(event) => change(row.bayId, 'clearThresholdCm', event.target.value)}
                  />
                </label>
                <div className="calibration-valid-range">
                  <label>
                    Minimum
                    <input
                      type="number"
                      min="1"
                      max="400"
                      step="0.1"
                      value={row.minimumValidCm}
                      onChange={(event) => change(row.bayId, 'minimumValidCm', event.target.value)}
                    />
                  </label>
                  <label>
                    Maximum
                    <input
                      type="number"
                      min="2"
                      max="500"
                      step="0.1"
                      value={row.maximumValidCm}
                      onChange={(event) => change(row.bayId, 'maximumValidCm', event.target.value)}
                    />
                  </label>
                </div>
                <div className="calibration-actions">
                  <button
                    type="button"
                    onClick={() => void captureEmpty(row)}
                    disabled={Boolean(workingBay)}
                  >
                    <RotateCcw size={14} /> Capture empty
                  </button>
                  <button
                    type="button"
                    onClick={() => void save(row)}
                    disabled={Boolean(workingBay)}
                  >
                    <Save size={14} /> Save
                  </button>
                </div>
              </article>
            ))}
          </div>
          {message && (
            <p className="sensor-config-message" role="status">
              {message}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
