import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet.markercluster';
import {
  Search,
  LocateFixed,
  SlidersHorizontal,
  MapPin,
  ChevronDown,
  X,
  Navigation,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  CircleAlert,
  CarFront,
  Menu,
  ArrowLeft,
  ArrowUpRight,
  KeyRound,
  ParkingCircle,
  CircleHelp,
  Settings2,
  Route,
  UserRound,
  Clock3,
  History,
  MapPinned,
  CircleParking,
  ChartNoAxesCombined,
  LogIn,
  TrendingUp,
  Radio,
  House,
  BellRing,
  Volume2,
  Download,
} from 'lucide-react';
import {
  reversePlace,
  searchNearbyParking,
  searchPlace,
  type OSMPoint as Point,
  type OSMParkingPlace as Place,
} from './services/openStreetMap';
import { predictAvailability } from './services/predictionEngine';
import { rankParkingLots } from './services/recommendationEngine';
import {
  supabase,
  supabaseAuthConfigured,
  requestSignInCode,
  confirmSignInCode,
  signOutUser,
} from './services/auth';
import { answerParkingQuestion, type CopilotAction } from './services/parkingCopilotService';
import {
  isIndianRegistrationValid,
  normalizeRegistration,
  registrationFromVehicleLabel,
} from './services/vehicleRegistration';
import { useSensorFeed } from './services/iot/useSensorFeed';
import { SENSOR_FACILITY_ID, SENSOR_BAY_COUNT, SENSOR_BAY_IDS } from './services/iot/config';
import { SensorDashboard } from './components/SensorDashboard';
import type { SensorBay } from './services/iot/types';
import { SensorAdminView } from './components/SensorAdminView';
import {
  bayIdFromLabel,
  deriveBayOperations,
  makeBookingPin,
  normalizeBooking,
  readDemoBookings,
  readParkingIncidents,
  type DemoBooking,
  type ParkingIncident,
} from './services/bookingOperations';
import {
  createSharedReservation,
  deletePlatformAccount,
  readAdminPlatformState,
  readPlatformState,
  readServerTime,
  syncPlatformState,
  updateAdminIncident,
  updateSharedReservation,
} from './services/platformApi';

const DEFAULT: Point = {
  lat: 11.922592,
  lon: 79.62771,
  label: 'SMVMCH Hospital Parking, Pondicherry',
};
const DEMO_LOTS: Place[] = [
  {
    id: 'demo:white-town',
    name: 'SMVEC College Parking',
    lat: 11.916944,
    lon: 79.635556,
    tags: {
      capacity: '4',
      amenity: 'parking',
      fee: 'no',
      hourly_rate: '0',
      'addr:street': 'Mariamman Koil Street, Madhagadipet',
      'parkpredict:sensor_demo': 'shared-four-bay-model',
    },
    distance: 0.1,
  },
  {
    id: 'demo:smvmch',
    name: 'SMVMCH Hospital Parking',
    lat: 11.922592,
    lon: 79.62771,
    tags: {
      capacity: '4',
      amenity: 'parking',
      fee: 'no',
      hourly_rate: '0',
      'addr:street': 'Kalvi Vallal N. Kesavan Salai, Kalitheerthalkuppam',
      'parkpredict:sensor_demo': 'shared-four-bay-model',
    },
    distance: 0.1,
  },
];
const DEMO_LOT = DEMO_LOTS.find((lot) => lot.id === SENSOR_FACILITY_ID) || DEMO_LOTS[1];
const isSensorDemoId = (id?: string | null) => id === SENSOR_FACILITY_ID;
// Genuine car-parking records from OpenStreetMap plus named Puducherry directory listings.
// These provide resilient city results when the public nearby-search endpoint is busy.
const PUDUCHERRY_CAR_PARKS: Place[] = [
  {
    id: 'directory:municipality-central-parking',
    name: 'Puducherry Municipality Central Parking Place',
    lat: 11.9358579,
    lon: 79.8307464,
    tags: {
      amenity: 'parking',
      'addr:street': 'Jawaharlal Nehru Street',
      source: 'local_directory',
    },
    distance: 0,
  },
  {
    id: 'node/5278857730',
    name: 'Ambalathadaiyar Madam Street Car Parking',
    lat: 11.9361121,
    lon: 79.8328715,
    tags: {
      amenity: 'parking',
      'addr:street': 'Ambalathadaiyar Madam Street',
    },
    distance: 0,
  },
  {
    id: 'node/5283578730',
    name: 'Quai de Gingy Car Parking',
    lat: 11.9340291,
    lon: 79.8325298,
    tags: {
      amenity: 'parking',
      'addr:street': 'Quai de Gingy / Rue Netaji Subash Chandra Bose',
    },
    distance: 0,
  },
  {
    id: 'node/5283578722',
    name: 'Grand Bazaar Hospital Car Parking',
    lat: 11.9337027,
    lon: 79.8324944,
    tags: {
      amenity: 'parking',
      'addr:street': 'Quai de Gingy / Rue Netaji Subash Chandra Bose',
    },
    distance: 0,
  },
  {
    id: 'node/13570264144',
    name: 'Saradhambal Nagar Hospital Parking',
    lat: 11.936593,
    lon: 79.8025656,
    tags: {
      amenity: 'parking',
      'addr:street': 'Saradhambal Nagar',
    },
    distance: 0,
  },
  {
    id: 'directory:vm-private-parking',
    name: 'VM Parking · Private Car and Bus Parking',
    lat: 11.9317503,
    lon: 79.8104807,
    tags: {
      amenity: 'parking',
      'addr:street': 'Nellithoppu Road',
      source: 'local_directory',
    },
    distance: 0,
  },
  {
    id: 'directory:paid-vehicle-amonkoil',
    name: 'Paid Vehicle Parking · Daily and Monthly',
    lat: 11.9344453,
    lon: 79.8153319,
    tags: {
      amenity: 'parking',
      'addr:street': '47, Amonkoil Street',
      source: 'local_directory',
    },
    distance: 0,
  },
  {
    id: 'directory:paid-car-amonkoil',
    name: 'Paid Car Parking · Amonkoil Street',
    lat: 11.9342603,
    lon: 79.8154701,
    tags: {
      amenity: 'parking',
      'addr:street': 'Amonkoil Street',
      source: 'local_directory',
    },
    distance: 0,
  },
  {
    id: 'directory:residential-car-parking-ozhukarai',
    name: 'Residential Car Parking · Ozhukarai',
    lat: 11.9490883,
    lon: 79.8061914,
    tags: {
      amenity: 'parking',
      'addr:street': '32, Kumaran Street, Ozhukarai',
      source: 'local_directory',
    },
    distance: 0,
  },
  {
    id: 'directory:la-courtyard-parking',
    name: 'La Courtyard Car Parking',
    lat: 11.9676624,
    lon: 79.8378289,
    tags: {
      amenity: 'parking',
      'addr:street': 'Kottamedu, Kottakuppam',
      source: 'local_directory',
    },
    distance: 0,
  },
];
import { gatewayRoot } from './services/iot/gateway';
function iotApiUrl(path: string) {
  const root = gatewayRoot();
  return root ? root.replace(/\/+$/, '') + path : null;
}
const distanceKm = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const rad = (v: number) => (v * Math.PI) / 180,
    dl = rad(b.lat - a.lat),
    dn = rad(b.lon - a.lon),
    h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dn / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};
const demoSpaces = (id: string, base: number) => {
  const listedIndex = DEMO_LOTS.findIndex((p) => p.id === id);
  const offset = listedIndex >= 0 ? (listedIndex % 5) - 2 : 0;
  return Math.max(1, Math.min(18, base + offset));
};
type AssistantLine = {
  role: 'assistant' | 'user';
  text: string;
  source?: string;
  action?: CopilotAction;
  time?: string;
};
type ParkingSession = {
  id: string;
  facility: string;
  area: string;
  vehicle: string;
  driverName?: string;
  driverEmail?: string;
  driverPhone?: string;
  accountId?: string;
  startedAt: string;
  endedAt?: string;
  plannedEndAt?: string;
  demo: boolean;
  recordSource?: 'user';
};
type DriverProfile = {
  name: string;
  email: string;
  phone: string;
  alerts: boolean;
  localDemo?: boolean;
  lastSignInAt?: string;
};
type DriverVehicle = {
  id: string;
  registration: string;
  type: string;
  isDefault: boolean;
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
type PlatformFacility = {
  id: string;
  name: string;
  address: string;
  operating_status: 'open' | 'temporarily-closed';
  total_bays: number;
  operating_hours: string;
};
type AppNotification = {
  id: number | string;
  message: string;
  title: string;
  tone: 'success' | 'warning' | 'info';
  createdAt: string;
  read?: boolean;
  target?: AppPanel | 'bookings' | 'incidents';
};
type AppPanel = 'home' | 'driver' | 'activity' | 'admin' | 'insights' | 'bookings' | 'auth';
const DRIVER_PANELS: AppPanel[] = ['home', 'driver', 'activity', 'insights', 'bookings'];
function quarantineCorruptStorage(key: string) {
  try {
    const raw = localStorage.getItem(key);
    if (raw != null) localStorage.setItem(`${key}:corrupt:${Date.now()}`, raw.slice(0, 100_000));
    localStorage.removeItem(key);
  } catch {
    /* Storage recovery is best-effort. */
  }
}
function readInitialPanel(): AppPanel {
  try {
    if (sessionStorage.getItem('parkpredict_admin_token')) return 'admin';
    if (!readProfile()) return 'auth';
    const saved = sessionStorage.getItem('parkpredict_active_page_v1') as AppPanel | null;
    return saved && DRIVER_PANELS.includes(saved) ? saved : 'home';
  } catch {
    return 'home';
  }
}
function readProfile(): DriverProfile | null {
  const key = 'parkpredict_driver_profile_v1';
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') as DriverProfile | null;
  } catch {
    quarantineCorruptStorage(key);
    return null;
  }
}
const profileStorageId = (profile: DriverProfile) => {
  const identity = profile.email.trim().toLowerCase() || profile.phone.replace(/\D/g, '');
  return encodeURIComponent(identity || profile.name.trim().toLowerCase());
};
const scopedStorageKey = (base: string, profile: DriverProfile | null) =>
  profile ? `${base}:${profileStorageId(profile)}` : `${base}:signed-out`;

function removeObsoleteActivityData() {
  const migrationKey = 'parkpredict_clean_activity_v6';
  try {
    if (localStorage.getItem(migrationKey) === 'complete') return;
    const removablePrefixes = [
      'parkpredict_demo_bookings_v1',
      'parkpredict_parking_sessions_v1',
      'parkpredict_parking_incidents_v1',
      'parkpredict_notifications_v1',
    ];
    Object.keys(localStorage).forEach((key) => {
      if (
        removablePrefixes.some((prefix) => key === prefix || key.startsWith(`${prefix}:`)) ||
        [
          'parkpredict_clean_activity_v4',
          'parkpredict_clean_activity_v5',
          'parkpredict_admin_bookings_v1',
          'parkpredict_admin_sessions_v1',
          'parkpredict_admin_incidents_v1',
          'parkpredict_admin_accounts_v1',
          'parkpredict_admin_audit_v1',
        ].includes(key)
      )
        localStorage.removeItem(key);
    });
    const profile = JSON.parse(
      localStorage.getItem('parkpredict_driver_profile_v1') || 'null',
    ) as DriverProfile | null;
    if (profile && (profile.localDemo || /^(demo|test)\s+driver$/i.test(profile.name.trim()))) {
      localStorage.removeItem('parkpredict_driver_profile_v1');
      localStorage.removeItem('parkpredict_vehicle_registration_v1');
      localStorage.removeItem('parkpredict_alert_phone_v1');
    }
    sessionStorage.removeItem('parkpredict_active_page_v1');
    localStorage.setItem(migrationKey, 'complete');
  } catch {
    /* A blocked storage API must not prevent the application from loading. */
  }
}

removeObsoleteActivityData();

function prepareScopedStorage(base: string, profile: DriverProfile | null) {
  return scopedStorageKey(base, profile);
}
const validName = (value: string) => /^[A-Za-z][A-Za-z .'-]{1,59}$/.test(value.trim());
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
function notificationPresentation(message: string) {
  if (/conflict|occupied|overstay|wrong|cannot|failed|unavailable|error/i.test(message))
    return { title: 'Attention required', tone: 'warning' as const };
  if (/reserved|confirmed|saved|completed|extended|free|available|released/i.test(message))
    return { title: 'Update confirmed', tone: 'success' as const };
  return { title: 'ParkPredict update', tone: 'info' as const };
}
function notificationTarget(message: string): AppPanel {
  if (/reservation|booking|check-in|PIN|no-show|reassigned|conflict|overstay/i.test(message))
    return 'bookings';
  if (/timer|parking ends|departure|completed/i.test(message)) return 'activity';
  if (/bay|availability|sensor|ESP32|gateway/i.test(message)) return 'driver';
  return 'home';
}
function readParkingSessions(profile: DriverProfile | null = readProfile()): ParkingSession[] {
  const key = prepareScopedStorage('parkpredict_parking_sessions_v1', profile);
  try {
    const sessions = JSON.parse(localStorage.getItem(key) || '[]') as ParkingSession[];
    return Array.isArray(sessions)
      ? sessions
          .filter(
            (session) =>
              /^(SMVEC College Parking|SMVMCH Hospital Parking)$/i.test(session.facility) &&
              isIndianRegistrationValid(registrationFromVehicleLabel(session.vehicle)),
          )
          .map((session) => ({
            ...session,
            recordSource: 'user' as const,
          }))
      : [];
  } catch {
    quarantineCorruptStorage(key);
    return [];
  }
}
function readNotifications(profile: DriverProfile | null = readProfile()): AppNotification[] {
  const key = scopedStorageKey('parkpredict_notifications_v1', profile);
  try {
    const items = JSON.parse(localStorage.getItem(key) || '[]') as AppNotification[];
    return Array.isArray(items) ? items.slice(0, 8) : [];
  } catch {
    quarantineCorruptStorage(key);
    return [];
  }
}
function readDriverVehicles(profile: DriverProfile | null = readProfile()): DriverVehicle[] {
  if (!profile) return [];
  const key = scopedStorageKey('parkpredict_vehicles_v1', profile);
  try {
    const items = JSON.parse(localStorage.getItem(key) || '[]') as DriverVehicle[];
    if (!Array.isArray(items)) return [];
    const seen = new Set<string>();
    const valid = items.filter((item) => {
      const registration = normalizeRegistration(item?.registration || '');
      const key = registration.replace(/\s/g, '');
      if (!item?.id || !isIndianRegistrationValid(registration) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const selectedIndex = valid.findIndex((item) => item.isDefault);
    const defaultIndex = selectedIndex < 0 ? 0 : selectedIndex;
    return valid.map((item, index) => ({
      ...item,
      registration: normalizeRegistration(item.registration),
      isDefault: index === defaultIndex,
    }));
  } catch {
    quarantineCorruptStorage(key);
    return [];
  }
}
const durationLabel = (hours: number) =>
  hours < 1 ? `${Math.round(hours * 60)} min` : `${hours} hr${hours === 1 ? '' : 's'}`;
const isPhoneValid = (value: string) => {
  const compact = value.trim().replace(/[\s().-]/g, '');
  if (!compact) return true;
  return compact.startsWith('+')
    ? /^\+[1-9]\d{10,14}$/.test(compact)
    : /^[6-9]\d{9}$/.test(compact);
};
const countdownLabel = (endsAt: string | undefined, now: number) => {
  if (!endsAt) return '--:--';
  const seconds = Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 1000));
  const hours = Math.floor(seconds / 3600),
    minutes = Math.floor((seconds % 3600) / 60),
    secs = seconds % 60;
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};
const ARRIVAL_EARLY_MINUTES = 15,
  ARRIVAL_GRACE_MINUTES = 15,
  RESERVED_BAY_VERIFICATION_SECONDS = 30,
  OVERSTAY_GRACE_MINUTES = 5,
  OVERSTAY_BLOCK_MINUTES = 15,
  OVERSTAY_FEE_PER_BLOCK = 20,
  BAY_TURNOVER_MINUTES = 5;
const nextBookingTime = () => {
  const date = new Date(Date.now() + 10 * 60_000);
  date.setSeconds(0, 0);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};
const localDateTimeValue = (iso: string) => {
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};
const windowsOverlap = (
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number,
) =>
  firstStart < secondEnd + BAY_TURNOVER_MINUTES * 60_000 &&
  secondStart < firstEnd + BAY_TURNOVER_MINUTES * 60_000;
const overstayFee = (endsAt: string | undefined, now: number) => {
  if (!endsAt) return 0;
  const billable = Math.max(0, now - Date.parse(endsAt) - OVERSTAY_GRACE_MINUTES * 60_000);
  return billable <= 0
    ? 0
    : Math.ceil(billable / (OVERSTAY_BLOCK_MINUTES * 60_000)) * OVERSTAY_FEE_PER_BLOCK;
};
const alertBeforeMs = (durationHours: number) => {
  const minutes = durationHours * 60;
  return (minutes <= 15 ? 2 : minutes <= 30 ? 5 : minutes <= 120 ? 10 : 15) * 60_000;
};
const elapsedLabel = (start: string, end: string | number = Date.now()) => {
  const minutes = Math.max(
    0,
    Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60000),
  );
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
};
const formatKm = (n: number) => (n < 1 ? `${Math.round(n * 1000)} m` : `${n.toFixed(1)} km`);
const amenity = (tags: Record<string, string>) =>
  [
    tags.fee === 'no' ? 'Free parking' : null,
    tags.access === 'yes' ? 'Public access' : null,
    tags.covered === 'yes' ? 'Covered' : null,
    tags.ev_charging === 'yes' ||
    tags.charging === 'yes' ||
    tags['amenity:charging_station'] ||
    tags['socket:type2']
      ? 'EV charging listed'
      : null,
    tags.wheelchair === 'yes' ? 'Accessible' : null,
    tags.charge ? `Listed charge: ${tags.charge}` : null,
  ].filter(Boolean) as string[];
const copilotActionLabel = (action: CopilotAction) =>
  (
    ({
      directions: 'Open directions',
      find: 'Open parking search',
      booking: 'Reserve a bay',
      reservations: 'Open reservations',
      profile: 'Edit vehicle',
      predictions: 'Open forecast',
      activity: 'Open parking timer',
      history: 'Open history',
      extend: 'Extend timer',
      ev: 'Show EV options',
      airport: 'Search airport parking',
    }) satisfies Record<CopilotAction, string>
  )[action];

export default function App() {
  const sensorFeed = useSensorFeed();
  const [point, setPoint] = useState<Point>(DEFAULT),
    [query, setQuery] = useState('SMVMCH Hospital Parking, Pondicherry'),
    [places, setPlaces] = useState<Place[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [radius, setRadius] = useState(5),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [searched, setSearched] = useState(false),
    [retrievedAt, setRetrievedAt] = useState<Date | null>(null),
    [mapWarning, setMapWarning] = useState(''),
    [panel, setPanel] = useState<AppPanel>(readInitialPanel),
    [assistant, setAssistant] = useState(false),
    [mobileResults, setMobileResults] = useState(false),
    [notice, setNotice] = useState(''),
    [demoBooking, setDemoBooking] = useState(false),
    [bookingBusy, setBookingBusy] = useState(false),
    [editingBookingId, setEditingBookingId] = useState<string | null>(null),
    [sharedDataStatus, setSharedDataStatus] = useState<'checking' | 'shared' | 'device-only'>(
      'checking',
    ),
    [platformFacilities, setPlatformFacilities] = useState<PlatformFacility[]>([]),
    [bookingLotId, setBookingLotId] = useState(DEMO_LOT.id),
    [demoTicket, setDemoTicket] = useState(false),
    [demoDuration, setDemoDuration] = useState('2'),
    [demoStartAt, setDemoStartAt] = useState(nextBookingTime),
    [demoBayId, setDemoBayId] = useState(''),
    [vehicleSetup, setVehicleSetup] = useState(false),
    [accountEditing, setAccountEditing] = useState(false),
    [vehicleType] = useState('Car'),
    [vehicleRegistration, setVehicleRegistration] = useState(() => {
      try {
        return localStorage.getItem('parkpredict_vehicle_registration_v1') || '';
      } catch {
        return '';
      }
    }),
    [vehicles, setVehicles] = useState<DriverVehicle[]>(() => readDriverVehicles()),
    [vehicleProfileError, setVehicleProfileError] = useState(''),
    [demoAvailable] = useState(7),
    [assistantDraft, setAssistantDraft] = useState(''),
    [assistantBusy, setAssistantBusy] = useState(false),
    [assistantLines, setAssistantLines] = useState<AssistantLine[]>([
      {
        role: 'assistant',
        text: 'Hi! I can compare parking options, explain bay status, and help with directions, prices, passes, forecasts, or your parking session.',
        source: 'ParkPilot · live app context',
      },
    ]),
    [parkingSessions, setParkingSessions] = useState<ParkingSession[]>(() => readParkingSessions()),
    [demoBookings, setDemoBookings] = useState<DemoBooking[]>(() => {
      const savedProfile = readProfile();
      return readDemoBookings(prepareScopedStorage('parkpredict_demo_bookings_v1', savedProfile));
    }),
    [clockNow, setClockNow] = useState(Date.now()),
    [profile, setProfile] = useState<DriverProfile | null>(readProfile),
    [accountOpen, setAccountOpen] = useState(false),
    [authRole, setAuthRole] = useState<'driver' | 'admin' | null>(null),
    [operatorToken, setOperatorToken] = useState(() => {
      try {
        return sessionStorage.getItem('parkpredict_admin_token') || '';
      } catch {
        return '';
      }
    }),
    [operatorUsername, setOperatorUsername] = useState(''),
    [operatorPassword, setOperatorPassword] = useState(''),
    [operatorLoginError, setOperatorLoginError] = useState(''),
    [operatorAuthOpen, setOperatorAuthOpen] = useState(false),
    [operatorBusy, setOperatorBusy] = useState(false),
    [accountName, setAccountName] = useState(''),
    [accountEmail, setAccountEmail] = useState(''),
    [accountPhone, setAccountPhone] = useState(() => {
      try {
        return localStorage.getItem('parkpredict_alert_phone_v1') || '';
      } catch {
        return '';
      }
    }),
    [accountAlerts, setAccountAlerts] = useState(true),
    [authMethod, setAuthMethod] = useState<'email' | 'phone'>('email'),
    [authCode, setAuthCode] = useState(''),
    [authAwaitingCode, setAuthAwaitingCode] = useState(false),
    [authBusy, setAuthBusy] = useState(false),
    [authMessage, setAuthMessage] = useState(''),
    [currentLocation, setCurrentLocation] = useState<{
      lat: number;
      lon: number;
      accuracy: number;
    } | null>(null),
    [locating, setLocating] = useState(false);
  const [parkingIncidents, setParkingIncidents] = useState<ParkingIncident[]>(() => {
    const savedProfile = readProfile();
    return readParkingIncidents(
      prepareScopedStorage('parkpredict_parking_incidents_v1', savedProfile),
    );
  });
  const [adminBookings, setAdminBookings] = useState<DemoBooking[]>(() =>
    readDemoBookings('parkpredict_admin_bookings_v1'),
  );
  const [adminSessions, setAdminSessions] = useState<ParkingSession[]>(() => {
    try {
      const parsed = JSON.parse(
        localStorage.getItem('parkpredict_admin_sessions_v1') || '[]',
      ) as ParkingSession[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [adminIncidents, setAdminIncidents] = useState<ParkingIncident[]>(() =>
    readParkingIncidents('parkpredict_admin_incidents_v1'),
  );
  const [adminAccounts, setAdminAccounts] = useState<AdminAccountRecord[]>(() => {
    try {
      const parsed = JSON.parse(
        localStorage.getItem('parkpredict_admin_accounts_v1') || '[]',
      ) as AdminAccountRecord[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [adminAuditEvents, setAdminAuditEvents] = useState<AdminAuditEvent[]>(() => {
    try {
      const parsed = JSON.parse(
        localStorage.getItem('parkpredict_admin_audit_v1') || '[]',
      ) as AdminAuditEvent[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const recordAdminEvent = useCallback(
    (event: Omit<AdminAuditEvent, 'id' | 'occurredAt'> & { occurredAt?: string }) => {
      setAdminAuditEvents((items) =>
        [
          {
            ...event,
            id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            occurredAt: event.occurredAt || new Date().toISOString(),
          },
          ...items,
        ].slice(0, 1000),
      );
    },
    [],
  );
  const [notifications, setNotifications] = useState<AppNotification[]>(() => readNotifications());
  const [notificationCenterOpen, setNotificationCenterOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const notificationAudio = useRef<AudioContext | null>(null);
  const serverClockOffset = useRef(0);
  const ensureNotificationAudio = useCallback(() => {
    const AudioContextConstructor =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextConstructor) return null;
    if (!notificationAudio.current) notificationAudio.current = new AudioContextConstructor();
    if (notificationAudio.current.state === 'suspended') void notificationAudio.current.resume();
    return notificationAudio.current;
  }, []);
  const playNotificationChime = useCallback(() => {
    const audio = ensureNotificationAudio();
    if (!audio || audio.state !== 'running') return;
    const now = audio.currentTime;
    [
      { delay: 0, frequency: 740 },
      { delay: 0.16, frequency: 988 },
    ].forEach(({ delay, frequency }) => {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, now + delay);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.16, now + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.18);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start(now + delay);
      oscillator.stop(now + delay + 0.2);
    });
  }, [ensureNotificationAudio]);
  const vehicleDisplay = vehicleRegistration
    ? `${vehicleType} · ${vehicleRegistration}`
    : vehicleType;
  const vehicleRegistrationIsValid = isIndianRegistrationValid(vehicleRegistration);
  const saveVehicleProfile = () => {
    const registration = normalizeRegistration(vehicleRegistration);
    setVehicleRegistration(registration);
    if (!isIndianRegistrationValid(registration)) {
      setVehicleProfileError(
        'Enter a valid Indian registration number, for example TN 09 BK 4521 or 22 BH 1234 AA.',
      );
      return;
    }
    setVehicleProfileError('');
    const id = normalizeRegistration(registration).replace(/\s/g, '');
    setVehicles((items) => {
      const existing = items.find((item) => item.id === id);
      if (existing) return items.map((item) => ({ ...item, isDefault: item.id === existing.id }));
      return [
        ...items.map((item) => ({ ...item, isDefault: false })),
        { id, registration, type: vehicleType, isDefault: true },
      ];
    });
    setVehicleSetup(false);
    setNotice('Vehicle saved and selected for new reservations.');
    recordAdminEvent({
      eventType: 'Vehicle profile updated',
      actorType: 'Driver',
      actorName: profile?.name || 'Signed-in driver',
      actorEmail: profile?.email,
      actorPhone: profile?.phone,
      vehicle: `${vehicleType} · ${registration}`,
      status: 'Info',
      details: 'A valid Indian vehicle registration was added to the driver account.',
    });
  };
  useEffect(() => {
    if (!profile) return;
    setParkingSessions(readParkingSessions(profile));
    setDemoBookings(
      readDemoBookings(prepareScopedStorage('parkpredict_demo_bookings_v1', profile)),
    );
    setParkingIncidents(
      readParkingIncidents(prepareScopedStorage('parkpredict_parking_incidents_v1', profile)),
    );
    setNotifications(readNotifications(profile));
    setUnreadNotifications(0);
    setNotificationCenterOpen(false);
    const registrationKey = prepareScopedStorage('parkpredict_vehicle_registration_v1', profile);
    const storedRegistration = localStorage.getItem(registrationKey) || '';
    const savedRegistration = isIndianRegistrationValid(storedRegistration)
      ? storedRegistration
      : isIndianRegistrationValid(vehicleRegistration)
        ? normalizeRegistration(vehicleRegistration)
        : '';
    const savedVehicles = readDriverVehicles(profile);
    setVehicleRegistration(savedRegistration);
    setVehicles(
      savedVehicles.length || !isIndianRegistrationValid(savedRegistration)
        ? savedVehicles
        : [
            {
              id: normalizeRegistration(savedRegistration).replace(/\s/g, ''),
              registration: normalizeRegistration(savedRegistration),
              type: 'Car',
              isDefault: true,
            },
          ],
    );
  }, [profile?.email, profile?.phone]);
  useEffect(() => {
    if (!profile) return;
    const now = new Date().toISOString();
    const id = profileStorageId(profile);
    setAdminAccounts((items) => {
      const existing = items.find((item) => item.id === id);
      const account: AdminAccountRecord = {
        id,
        name: profile.name,
        email: profile.email,
        phone: profile.phone,
        vehicle: vehicleDisplay,
        createdAt: existing?.createdAt || now,
        lastSeenAt: now,
      };
      return [account, ...items.filter((item) => item.id !== id)];
    });
  }, [profile?.email, profile?.name, profile?.phone, vehicleDisplay]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(
        scopedStorageKey('parkpredict_parking_sessions_v1', profile),
        JSON.stringify(parkingSessions),
      );
    } catch {
      /* Local history stays optional if storage is unavailable. */
    }
  }, [parkingSessions]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(
        scopedStorageKey('parkpredict_demo_bookings_v1', profile),
        JSON.stringify(demoBookings),
      );
    } catch {
      /* Reservation history remains available in memory when browser storage is unavailable. */
    }
  }, [demoBookings]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(
        scopedStorageKey('parkpredict_parking_incidents_v1', profile),
        JSON.stringify(parkingIncidents),
      );
    } catch {
      /* Incident history remains available in memory when browser storage is unavailable. */
    }
  }, [parkingIncidents]);
  useEffect(() => {
    if (!profile) return;
    setAdminBookings((existing) => {
      const merged = new Map(existing.map((item) => [item.id, item] as const));
      demoBookings.forEach((item) => merged.set(item.id, item));
      return [...merged.values()];
    });
  }, [demoBookings]);
  useEffect(() => {
    if (!profile) return;
    setAdminSessions((existing) => {
      const merged = new Map(existing.map((item) => [item.id, item] as const));
      parkingSessions.forEach((item) => merged.set(item.id, item));
      return [...merged.values()];
    });
  }, [parkingSessions]);
  useEffect(() => {
    if (!profile) return;
    setAdminIncidents((existing) => {
      const merged = new Map(existing.map((item) => [item.id, item] as const));
      parkingIncidents.forEach((item) => merged.set(item.id, item));
      return [...merged.values()];
    });
  }, [parkingIncidents]);
  useEffect(() => {
    try {
      localStorage.setItem('parkpredict_admin_bookings_v1', JSON.stringify(adminBookings));
    } catch {
      /* The consolidated operator log is optional if browser storage is unavailable. */
    }
  }, [adminBookings]);
  useEffect(() => {
    try {
      localStorage.setItem('parkpredict_admin_sessions_v1', JSON.stringify(adminSessions));
    } catch {
      /* The consolidated operator log is optional if browser storage is unavailable. */
    }
  }, [adminSessions]);
  useEffect(() => {
    try {
      localStorage.setItem('parkpredict_admin_incidents_v1', JSON.stringify(adminIncidents));
    } catch {
      /* The consolidated operator log is optional if browser storage is unavailable. */
    }
  }, [adminIncidents]);
  useEffect(() => {
    try {
      localStorage.setItem('parkpredict_admin_accounts_v1', JSON.stringify(adminAccounts));
    } catch {
      /* The local driver directory is optional if browser storage is unavailable. */
    }
  }, [adminAccounts]);
  useEffect(() => {
    try {
      localStorage.setItem('parkpredict_admin_audit_v1', JSON.stringify(adminAuditEvents));
    } catch {
      /* The consolidated audit trail is optional if browser storage is unavailable. */
    }
  }, [adminAuditEvents]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(
        scopedStorageKey('parkpredict_notifications_v1', profile),
        JSON.stringify(notifications),
      );
    } catch {
      /* Account notification history stays optional if storage is unavailable. */
    }
  }, [notifications]);
  useEffect(() => {
    if (!profile) return;
    const accountId = profileStorageId(profile);
    const account = adminAccounts.find((item) => item.id === accountId) || {
      id: accountId,
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      vehicle: vehicleDisplay,
      createdAt: new Date(clockNow).toISOString(),
      lastSeenAt: new Date(clockNow).toISOString(),
    };
    const ownReferences = new Set(demoBookings.map((booking) => booking.reference));
    const timeout = window.setTimeout(() => {
      void syncPlatformState(accountId, {
        accounts: [{ ...account }],
        vehicles: vehicles.map((item) => ({ ...item, id: `${accountId}:${item.id}`, accountId })),
        bookings: demoBookings,
        sessions: parkingSessions.map((item) => ({ ...item })),
        incidents: parkingIncidents,
        notifications: notifications.map((item) => ({ ...item, id: String(item.id) })),
        auditEvents: adminAuditEvents
          .filter(
            (item) =>
              item.actorEmail === profile.email ||
              Boolean(item.reference && ownReferences.has(item.reference)),
          )
          .map((item) => ({ ...item })),
      })
        .then(() => setSharedDataStatus('shared'))
        .catch(() => setSharedDataStatus('device-only'));
    }, 700);
    return () => window.clearTimeout(timeout);
  }, [
    profile,
    vehicleDisplay,
    vehicleRegistration,
    vehicles,
    demoBookings,
    parkingSessions,
    parkingIncidents,
    notifications,
    adminAuditEvents,
    adminAccounts,
  ]);
  useEffect(() => {
    if (!profile) return;
    let active = true;
    const accountId = profileStorageId(profile);
    const mergeFromGateway = async () => {
      try {
        const bundle = await readPlatformState(accountId);
        if (!active) return;
        const remoteBookings = bundle.bookings
          .map((item) => normalizeBooking(item))
          .filter((item): item is DemoBooking => Boolean(item));
        setDemoBookings((current) => {
          const merged = new Map(current.map((item) => [item.id, item] as const));
          remoteBookings.forEach((item) => merged.set(item.id, item));
          const next = [...merged.values()];
          return JSON.stringify(next) === JSON.stringify(current) ? current : next;
        });
        setParkingSessions((current) => {
          const remote = bundle.sessions as ParkingSession[];
          const merged = new Map(current.map((item) => [item.id, item] as const));
          remote.forEach((item) => merged.set(item.id, item));
          const next = [...merged.values()];
          return JSON.stringify(next) === JSON.stringify(current) ? current : next;
        });
        setParkingIncidents((current) => {
          const merged = new Map(current.map((item) => [item.id, item] as const));
          bundle.incidents.forEach((item) => merged.set(item.id, item));
          const next = [...merged.values()];
          return JSON.stringify(next) === JSON.stringify(current) ? current : next;
        });
        setNotifications((current) => {
          const remote = bundle.notifications as AppNotification[];
          const merged = new Map(current.map((item) => [String(item.id), item] as const));
          remote.forEach((item) => merged.set(String(item.id), item));
          const next = [...merged.values()]
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .slice(0, 50);
          return JSON.stringify(next) === JSON.stringify(current) ? current : next;
        });
        const remoteVehicles = (bundle.vehicles as DriverVehicle[]).filter((item) =>
          isIndianRegistrationValid(item.registration),
        );
        if (remoteVehicles.length) {
          const selected = remoteVehicles.find((item) => item.isDefault) || remoteVehicles[0];
          const normalized = remoteVehicles.map((item) => ({
            ...item,
            id: item.id.includes(':') ? item.id.split(':').slice(-1)[0] || item.id : item.id,
            registration: normalizeRegistration(item.registration),
            isDefault: item.id === selected.id,
          }));
          setVehicles(normalized);
          setVehicleRegistration(normalizeRegistration(selected.registration));
        }
        setSharedDataStatus('shared');
        if (Array.isArray(bundle.facilities))
          setPlatformFacilities(bundle.facilities as PlatformFacility[]);
      } catch {
        if (active) setSharedDataStatus('device-only');
      }
    };
    void mergeFromGateway();
    const timer = window.setInterval(mergeFromGateway, 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [profile?.email, profile?.phone]);
  useEffect(() => {
    if (!operatorToken) return;
    let active = true;
    const refreshAdminState = async () => {
      try {
        const bundle = await readAdminPlatformState(operatorToken);
        if (!active) return;
        setAdminBookings(
          bundle.bookings
            .map((item) => normalizeBooking(item))
            .filter((item): item is DemoBooking => Boolean(item)),
        );
        setAdminSessions(bundle.sessions as ParkingSession[]);
        setAdminIncidents(bundle.incidents);
        setAdminAccounts(bundle.accounts as AdminAccountRecord[]);
        setAdminAuditEvents(bundle.auditEvents as AdminAuditEvent[]);
      } catch (error) {
        if (error instanceof Error && /expired|invalid|401/i.test(error.message)) {
          sessionStorage.removeItem('parkpredict_admin_token');
          setOperatorToken('');
          setPanel(profile ? 'home' : 'auth');
          setNotice('Administrator session expired. Sign in again to continue.');
        }
        /* Existing local admin data remains available for ordinary gateway outages. */
      }
    };
    void refreshAdminState();
    const timer = window.setInterval(refreshAdminState, 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [operatorToken]);
  useEffect(() => {
    const bookingById = new Map(demoBookings.map((booking) => [booking.id, booking] as const));
    const hasClosableIncident = parkingIncidents.some((incident) => {
      const booking = bookingById.get(incident.bookingId);
      return (
        incident.status !== 'resolved' &&
        (!booking || booking.status !== 'upcoming' || booking.arrivalStatus === 'checked-in')
      );
    });
    if (!hasClosableIncident) return;
    const resolvedAt = new Date(clockNow).toISOString();
    setParkingIncidents((items) =>
      items.map((incident) => {
        const booking = bookingById.get(incident.bookingId);
        if (
          incident.status === 'resolved' ||
          (booking?.status === 'upcoming' && booking.arrivalStatus !== 'checked-in')
        )
          return incident;
        return {
          ...incident,
          status: 'resolved',
          resolvedAt,
          resolutionReason:
            booking?.status === 'cancelled'
              ? 'booking-cancelled'
              : booking?.arrivalStatus === 'checked-in'
                ? 'driver-checked-in'
                : 'booking-closed',
        };
      }),
    );
  }, [demoBookings, parkingIncidents, clockNow]);
  useEffect(() => {
    const hasClosedConflictMetadata = demoBookings.some(
      (booking) =>
        booking.status !== 'upcoming' &&
        Boolean(booking.incidentId || booking.notificationMessage || booking.conflictAt),
    );
    if (!hasClosedConflictMetadata) return;
    setDemoBookings((items) =>
      items.map((booking) => {
        if (booking.status === 'upcoming') return booking;
        return {
          ...booking,
          operationalStatus:
            booking.status === 'cancelled'
              ? 'cancelled'
              : booking.status === 'no-show'
                ? 'no-show'
                : 'completed',
          incidentId: undefined,
          notificationMessage: undefined,
          conflictAt: undefined,
        };
      }),
    );
  }, [demoBookings]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(scopedStorageKey('parkpredict_alert_phone_v1', profile), accountPhone);
    } catch {
      /* Optional local demo notification contact. */
    }
  }, [accountPhone]);
  useEffect(() => {
    try {
      if (profile?.localDemo)
        localStorage.setItem('parkpredict_driver_profile_v1', JSON.stringify(profile));
      else localStorage.removeItem('parkpredict_driver_profile_v1');
    } catch {
      /* Optional browser profile. */
    }
  }, [profile]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem('parkpredict_vehicle_type_v1', vehicleType);
      localStorage.setItem(
        scopedStorageKey('parkpredict_vehicle_registration_v1', profile),
        vehicleRegistration,
      );
      localStorage.removeItem('parkpredict_vehicle_ev_v1');
      localStorage.removeItem('parkpredict_vehicle_accessible_v1');
    } catch {
      /* Vehicle profile is optional until the driver creates a pass. */
    }
  }, [profile, vehicleType, vehicleRegistration]);
  useEffect(() => {
    if (!profile) return;
    try {
      localStorage.setItem(
        scopedStorageKey('parkpredict_vehicles_v1', profile),
        JSON.stringify(vehicles),
      );
    } catch {
      /* Vehicle management remains available in memory if browser storage is unavailable. */
    }
  }, [profile, vehicles]);
  useEffect(() => {
    let active = true;
    const synchronizeClock = async () => {
      const requestedAt = Date.now();
      try {
        const response = await readServerTime();
        const receivedAt = Date.now();
        const midpoint = requestedAt + (receivedAt - requestedAt) / 2;
        serverClockOffset.current = response.epochMs - midpoint;
        if (active) {
          setClockNow(receivedAt + serverClockOffset.current);
          setSharedDataStatus((status) => (status === 'device-only' ? status : 'shared'));
        }
      } catch {
        serverClockOffset.current = 0;
        if (active) setSharedDataStatus('device-only');
      }
    };
    void synchronizeClock();
    const clockTimer = window.setInterval(
      () => setClockNow(Date.now() + serverClockOffset.current),
      1000,
    );
    const syncTimer = window.setInterval(synchronizeClock, 60_000);
    return () => {
      active = false;
      window.clearInterval(clockTimer);
      window.clearInterval(syncTimer);
    };
  }, []);
  useEffect(() => {
    if (!profile || !DRIVER_PANELS.includes(panel)) return;
    try {
      sessionStorage.setItem('parkpredict_active_page_v1', panel);
    } catch {
      /* Page restoration is optional when storage is unavailable. */
    }
  }, [panel, profile]);
  useEffect(() => {
    const unlockAudio = () => {
      ensureNotificationAudio();
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [ensureNotificationAudio]);
  useEffect(() => {
    if (!notice) return;
    const presentation = notificationPresentation(notice);
    setNotifications((items) =>
      [
        {
          id: Date.now(),
          message: notice,
          title: presentation.title,
          tone: presentation.tone,
          createdAt: new Date(clockNow).toISOString(),
          read: false,
          target: notificationTarget(notice),
        },
        ...items,
      ].slice(0, 8),
    );
    setUnreadNotifications((count) => count + 1);
    setNotificationCenterOpen(true);
    playNotificationChime();
    setNotice('');
  }, [notice, playNotificationChime, clockNow]);
  useEffect(() => {
    const previous = previousDemoAvailability.current;
    if (
      profile?.alerts &&
      places.some((p) => p.id.startsWith('demo:')) &&
      previous <= 0 &&
      demoAvailable > 0
    ) {
      const message = 'Madhagadipet campus parking now shows spaces available.';
      setNotice(message);
      if ('Notification' in window && Notification.permission === 'granted')
        new Notification('ParkPredict availability update', { body: message });
    }
    previousDemoAvailability.current = demoAvailable;
  }, [demoAvailable, profile, places]);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (alive && user)
        setProfile({
          name: String(user.user_metadata.full_name || ''),
          email: user.email || '',
          phone: user.phone || String(user.user_metadata.phone || ''),
          alerts: true,
          localDemo: false,
          lastSignInAt: new Date().toISOString(),
        });
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      if (user)
        setProfile({
          name: String(user.user_metadata.full_name || ''),
          email: user.email || '',
          phone: user.phone || String(user.user_metadata.phone || ''),
          alerts: true,
          localDemo: false,
          lastSignInAt: new Date().toISOString(),
        });
      else setProfile(readProfile());
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);
  const mapEl = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    markerGroup = useRef<L.MarkerClusterGroup | null>(null),
    searchPointMarker = useRef<L.Marker | null>(null),
    locationMarker = useRef<L.Marker | null>(null),
    locationAccuracy = useRef<L.Circle | null>(null),
    radiusRef = useRef(radius),
    previousDemoAvailability = useRef(demoAvailable),
    searchRequest = useRef(0),
    bayClearSince = useRef<Record<string, number>>({}),
    reservedBayOccupiedSince = useRef<Record<string, number>>({});
  useEffect(() => {
    radiusRef.current = radius;
  }, [radius]);
  useEffect(() => {
    if (panel !== 'driver' || !mapEl.current || map.current) return;
    const m = L.map(mapEl.current, { zoomControl: false, attributionControl: true }).setView(
      [point.lat, point.lon],
      14,
    );
    m.attributionControl.setPrefix(false);
    const tileUrl =
      import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    L.tileLayer(tileUrl, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    if (!window.matchMedia('(max-width: 650px)').matches)
      L.control.zoom({ position: 'bottomright' }).addTo(m);
    markerGroup.current = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        return L.divIcon({
          className: 'parking-cluster-icon',
          html: `<button type="button" aria-label="Zoom to ${count} parking places">${count}</button>`,
          iconSize: [42, 42],
        });
      },
    });
    m.addLayer(markerGroup.current);
    map.current = m;
    m.on('tileerror', () =>
      setMapWarning(
        'Map tiles could not be loaded. Check the tile provider settings or connection.',
      ),
    );
    m.on('tileload', () => setMapWarning(''));
    m.on('click', (e) => {
      const p = {
        lat: e.latlng.lat,
        lon: e.latlng.lng,
        label: `Map point · ${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`,
      };
      setPoint(p);
      setQuery('');
      setSelected(null);
      void runSearch(p, radiusRef.current, true);
    });
    return () => {
      m.remove();
      map.current = null;
      markerGroup.current = null;
      searchPointMarker.current = null;
      locationMarker.current = null;
      locationAccuracy.current = null;
    };
  }, [panel]);

  useEffect(() => {
    if (map.current) map.current.flyTo([point.lat, point.lon], 14, { duration: 0.8 });
  }, [point]);
  useEffect(() => {
    if (!map.current || !searched) return;
    const icon = L.divIcon({
      className: 'search-point-icon',
      html: '<span></span>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    if (searchPointMarker.current) {
      searchPointMarker.current.setLatLng([point.lat, point.lon]);
      searchPointMarker.current.setIcon(icon);
    } else
      searchPointMarker.current = L.marker([point.lat, point.lon], {
        icon,
        title: 'Search point',
        keyboard: false,
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(map.current);
    searchPointMarker.current.getElement()?.setAttribute('aria-label', 'Search point');
    searchPointMarker.current.getElement()?.setAttribute('role', 'img');
  }, [point, searched, panel]);
  useEffect(() => {
    if (!map.current || !currentLocation) return;
    const latlng: L.LatLngExpression = [currentLocation.lat, currentLocation.lon];
    const icon = L.divIcon({
      className: 'user-location-icon',
      html: '<span class="user-location-pulse"></span><span class="user-location-dot"></span>',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    if (locationMarker.current) locationMarker.current.setLatLng(latlng).setIcon(icon);
    else
      locationMarker.current = L.marker(latlng, {
        icon,
        title: 'Your current location',
        zIndexOffset: 2000,
      }).addTo(map.current);
    locationMarker.current.bindTooltip('You are here', {
      direction: 'top',
      offset: [0, -13],
      className: 'user-location-tooltip',
    });
    locationMarker.current.getElement()?.setAttribute('aria-label', 'Your current location');
    if (locationAccuracy.current)
      locationAccuracy.current.setLatLng(latlng).setRadius(currentLocation.accuracy);
    else
      locationAccuracy.current = L.circle(latlng, {
        radius: currentLocation.accuracy,
        color: '#2878d0',
        weight: 1,
        fillColor: '#4b9bff',
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(map.current);
  }, [currentLocation, panel]);
  useEffect(() => {
    markerGroup.current?.clearLayers();
    if (!map.current || !markerGroup.current) return;
    visiblePlaces.forEach((p) => {
      const sample = p.id.startsWith('demo:');
      const bayReadings = isSensorDemoId(p.id)
        ? sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId)
        : [];
      const currentReadings = bayReadings.filter(
        (bay) => bay.state === 'Available' || bay.state === 'Occupied',
      );
      const sensorFree = currentReadings.filter((bay) => bay.state === 'Available').length;
      const sensorOccupied = currentReadings.filter((bay) => bay.state === 'Occupied').length;
      const sensorKnown =
        sensorFeed.mode === 'live' &&
        currentReadings.length === SENSOR_BAY_COUNT &&
        currentReadings.every((bay) => bay.state === 'Available' || bay.state === 'Occupied');
      const status = sensorKnown
        ? sensorFree / currentReadings.length >= 0.6
          ? 'occupancy-open'
          : sensorFree > 0
            ? 'occupancy-busy'
            : 'occupancy-critical'
        : 'occupancy-unknown';
      const html = `<div class="map-pin ${sample ? 'sample-map-pin' : ''} ${sensorKnown ? 'sensor-map-pin' : ''} ${selected === p.id ? 'active' : ''} ${status}"><span>${sensorKnown ? sensorFree : '?'}</span></div>`;
      const icon = L.divIcon({
        className: 'park-marker',
        html,
        iconSize: [32, 38],
        iconAnchor: [16, 38],
      });
      const marker = L.marker([p.lat, p.lon], { icon });
      marker.on('click', () => {
        setSelected(p.id);
        map.current?.flyTo([p.lat, p.lon], 16);
      });
      markerGroup.current?.addLayer(marker);
      const sensorLabel = sensorKnown
        ? `, ${sensorFree} sensor-reported empty and ${sensorOccupied} occupied bays`
        : '';
      marker
        .getElement()
        ?.setAttribute('aria-label', `${p.name}, ${formatKm(p.distance)} away${sensorLabel}`);
      marker.getElement()?.setAttribute('role', 'button');
    });
  }, [places, selected, demoAvailable, sensorFeed.bays, sensorFeed.mode, panel]);
  const runSearch = useCallback(async (p: Point, r: number, reverse = false) => {
    const requestId = ++searchRequest.current;
    setLoading(true);
    setError('');
    setSearched(true);
    setRetrievedAt(null);
    setSelected(null);
    setPoint(p);
    const localSamples =
      distanceKm(p, DEFAULT) <= 25
        ? DEMO_LOTS.map((lot) => ({ ...lot, distance: distanceKm(p, lot) })).filter(
            (lot) => lot.distance <= r,
          )
        : [];
    const verifiedMapPlaces =
      distanceKm(p, DEFAULT) <= 25
        ? PUDUCHERRY_CAR_PARKS.map((lot) => ({ ...lot, distance: distanceKm(p, lot) })).filter(
            (lot) => lot.distance <= r,
          )
        : [];
    // The two Madhagadipet campus listings share the portable four-bay prototype feed.
    // Every other result is a real map or city-directory record without claimed live bays.
    const immediate = [...localSamples, ...verifiedMapPlaces].sort(
      (a, b) => a.distance - b.distance,
    );
    setPlaces(immediate);
    setSelected(null);
    setLoading(false);
    if (reverse)
      void reversePlace(p)
        .then((center) => {
          if (searchRequest.current === requestId) setPoint(center);
        })
        .catch(() => {});
    try {
      const { places: out, retrievedAt: retrieved } = await searchNearbyParking(p, r);
      if (searchRequest.current !== requestId) return;
      setRetrievedAt(retrieved);
      const combined = Array.from(
        new Map([...immediate, ...out].map((place) => [place.id, place])).values(),
      ).sort((a, b) => a.distance - b.distance);
      setPlaces(combined);
      setSelected((current) =>
        current && combined.some((place) => place.id === current) ? current : null,
      );
    } catch {
      if (searchRequest.current === requestId) {
        setPlaces(immediate);
        setSelected((current) => current || null);
      }
    } finally {
      if (searchRequest.current === requestId) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (panel === 'driver' && !searched && !loading) void runSearch(point, radius);
  }, [panel, searched, loading, runSearch, point, radius]);
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) {
      setError('Enter a destination, address, or nearby landmark.');
      setSearched(true);
      return;
    }
    const q = query.trim().toLowerCase();
    const normalized = (value: string) =>
      value
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const demoMatch = DEMO_LOTS.find(
      (lot) =>
        normalized(lot.name.split('·')[0].trim()).includes(q) ||
        q.includes(normalized(lot.name.split('·')[0].trim())) ||
        normalized(lot.tags['addr:street'] || '').includes(q) ||
        q.includes(normalized(lot.tags['addr:street'] || '~')),
    );
    const isLocalArea = /madhagadipet|madagadipet|puducherry|pondicherry|pondy/.test(q);
    if (demoMatch || isLocalArea) {
      const lot = demoMatch || DEMO_LOT;
      setQuery('');
      await runSearch(
        { lat: lot.lat, lon: lot.lon, label: lot.name.split('·')[0].trim() + ', Puducherry' },
        radius,
      );
      return;
    }
    setLoading(true);
    setError('');
    setRetrievedAt(null);
    setSearched(true);
    try {
      const p = await searchPlace(query.trim());
      if (!p) {
        setPlaces([]);
        setError('We couldn’t find that place. Try a nearby landmark or full address.');
        setLoading(false);
        return;
      }
      setQuery('');
      await runSearch(p, radius);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Place lookup failed.');
    } finally {
      setLoading(false);
    }
  };
  const radiusChange = (n: number) => {
    setRadius(n);
    if (searched) void runSearch(point, n);
  };
  const useLocation = () => {
    if (!window.isSecureContext) {
      setError(
        'Automatic phone location is blocked on a local HTTP address. You can still search Madhagadipet manually, or use an HTTPS deployment for GPS access.',
      );
      return;
    }
    if (!navigator.geolocation) {
      setError('Location is unavailable in this browser. Search for a destination instead.');
      return;
    }
    setLocating(true);
    setError('');
    const applyPosition = (pos: GeolocationPosition) => {
      setLocating(false);
      const nextLocation = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      };
      setCurrentLocation(nextLocation);
      const p = { lat: nextLocation.lat, lon: nextLocation.lon, label: 'Your current location' };
      setQuery('');
      void runSearch(p, radius, true);
    };
    const finalError = (err: GeolocationPositionError) => {
      setLocating(false);
      setError(
        err.code === err.PERMISSION_DENIED
          ? 'Location permission is blocked. Allow location for ParkPredict in your browser settings, then try again.'
          : err.code === err.TIMEOUT
            ? 'Location took too long. Turn on phone location and precise location, then try again.'
            : 'Your phone could not determine its location. Turn on location services or search for a destination.',
      );
    };
    navigator.geolocation.getCurrentPosition(
      applyPosition,
      (firstError) => {
        if (firstError.code === firstError.PERMISSION_DENIED) {
          finalError(firstError);
          return;
        }
        navigator.geolocation.getCurrentPosition(applyPosition, finalError, {
          enableHighAccuracy: false,
          timeout: 15000,
          maximumAge: 300000,
        });
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };
  const currentParking = parkingSessions.find((s) => !s.endedAt);
  const currentBooking = demoBookings.find(
    (item) => item.status === 'upcoming' && item.arrivalStatus === 'checked-in',
  );
  const hasActiveParking = Boolean(currentParking || currentBooking);
  const startParking = (place: Place, durationHours = Number(demoDuration)) => {
    if (hasActiveParking) {
      setNotice('You already have an active parking session. Complete it before starting another.');
      setPanel(currentBooking ? 'bookings' : 'activity');
      return;
    }
    const demo = place.id.startsWith('demo:');
    const startedAt = new Date();
    const session: ParkingSession = {
      id: `park-${clockNow}`,
      facility: place.name,
      area: place.tags['addr:street']
        ? `${place.tags['addr:street']}, Puducherry`
        : `${place.name}, Puducherry`,
      vehicle: vehicleDisplay,
      driverName: profile?.name,
      driverEmail: profile?.email,
      driverPhone: profile?.phone,
      accountId: profile ? profileStorageId(profile) : undefined,
      startedAt: startedAt.toISOString(),
      plannedEndAt: new Date(startedAt.getTime() + durationHours * 3600000).toISOString(),
      demo,
    };
    setParkingSessions((sessions) => [session, ...sessions]);
    recordAdminEvent({
      eventType: 'Parking timer started',
      actorType: 'Driver',
      actorName: profile?.name || 'Signed-in driver',
      actorEmail: profile?.email,
      actorPhone: profile?.phone,
      vehicle: vehicleDisplay,
      facility: place.name,
      status: 'Success',
      details: `Self-reported parking timer started for ${durationHours} hour${durationHours === 1 ? '' : 's'}.`,
    });
    const message = `Parking timer started at ${place.name}. This timer is self-reported and does not reserve a bay.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Parking timer started', message);
    setPanel('activity');
  };
  const endParking = (id: string) => {
    const session = parkingSessions.find((item) => item.id === id);
    setParkingSessions((sessions) =>
      sessions.map((s) => (s.id === id ? { ...s, endedAt: new Date().toISOString() } : s)),
    );
    recordAdminEvent({
      eventType: 'Parking timer completed',
      actorType: 'Driver',
      actorName: session?.driverName || profile?.name || 'Signed-in driver',
      actorEmail: session?.driverEmail || profile?.email,
      actorPhone: session?.driverPhone || profile?.phone,
      vehicle: session?.vehicle || vehicleDisplay,
      facility: session?.facility,
      status: 'Success',
      details: 'Self-reported parking session moved to completed history.',
    });
    const message = session
      ? `Parking at ${session.facility} completed and moved to history.`
      : 'Parking session completed.';
    setNotice(message);
    sendBrowserNotification('ParkPredict · Parking completed', message);
  };
  const extendParking = (id: string) => {
    const session = parkingSessions.find((item) => item.id === id);
    setParkingSessions((sessions) =>
      sessions.map((s) =>
        s.id === id
          ? {
              ...s,
              plannedEndAt: new Date(
                Math.max(clockNow, new Date(s.plannedEndAt || clockNow).getTime()) + 3600000,
              ).toISOString(),
            }
          : s,
      ),
    );
    recordAdminEvent({
      eventType: 'Parking timer extended',
      actorType: 'Driver',
      actorName: session?.driverName || profile?.name || 'Signed-in driver',
      actorEmail: session?.driverEmail || profile?.email,
      actorPhone: session?.driverPhone || profile?.phone,
      vehicle: session?.vehicle || vehicleDisplay,
      facility: session?.facility,
      status: 'Info',
      details: 'Self-reported parking timer extended by one hour.',
    });
    const message = session
      ? `Parking at ${session.facility} extended by one hour.`
      : 'Parking extended by one hour.';
    setNotice(message);
    sendBrowserNotification('ParkPredict · Parking extended', message);
  };
  const completeBooking = (id: string, reason: 'sensor-cleared' | 'manual-no-sensor') => {
    const booking = demoBookings.find((item) => item.id === id);
    const completedAt = new Date().toISOString();
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'completed',
              arrivalStatus: 'completed',
              operationalStatus: 'completed',
              completedAt,
              completionReason: reason,
              overstayFee: overstayFee(item.parkingEndsAt, clockNow),
              incidentId: undefined,
              notificationMessage: undefined,
              conflictAt: undefined,
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Reserved parking completed',
      actorType: reason === 'sensor-cleared' ? 'System' : 'Driver',
      actorName: booking?.driverName || profile?.name || 'Signed-in driver',
      actorEmail: booking?.driverEmail || profile?.email,
      actorPhone: booking?.driverPhone || profile?.phone,
      vehicle: booking?.vehicle,
      reference: booking?.reference,
      facility: booking?.facility,
      bay: booking?.bay,
      status: 'Success',
      details:
        reason === 'sensor-cleared'
          ? 'Departure verified after the bay sensor reported clear.'
          : 'Parking completed without live sensor verification.',
    });
    const message =
      reason === 'sensor-cleared'
        ? 'Vehicle departure confirmed by the bay sensor. Parking is complete.'
        : 'Parking completed without bay-sensor verification.';
    setNotice(message);
    sendBrowserNotification(
      'ParkPredict · Parking completed',
      booking ? `${message} ${booking.reference} has moved to completed parking.` : message,
    );
  };
  const endBookingParking = (id: string): 'completed' | 'pending' | 'missing' => {
    const booking = demoBookings.find((item) => item.id === id);
    if (!booking) return 'missing';
    if (sensorFeed.mode !== 'live') {
      completeBooking(id, 'manual-no-sensor');
      return 'completed';
    }
    const bay = sensorFeed.bays.find(
      (item) =>
        item.facilityId === sensorFeed.facilityId && item.bayId === bayIdFromLabel(booking.bay),
    );
    if (!bay) {
      completeBooking(id, 'manual-no-sensor');
      return 'completed';
    }
    if (bay.state === 'Available' && bay.sensorReady && bay.deviceOnline) {
      completeBooking(id, 'sensor-cleared');
      return 'completed';
    }
    const requestedAt = new Date().toISOString();
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              exitRequestedAt: requestedAt,
              operationalStatus:
                bay.state === 'Occupied' ? 'exit-requested' : 'verification-pending',
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Departure requested',
      actorType: 'Driver',
      actorName: booking.driverName || profile?.name || 'Signed-in driver',
      actorEmail: booking.driverEmail || profile?.email,
      actorPhone: booking.driverPhone || profile?.phone,
      vehicle: booking.vehicle,
      reference: booking.reference,
      facility: booking.facility,
      bay: booking.bay,
      status: bay.state === 'Occupied' ? 'Attention' : 'Info',
      details:
        bay.state === 'Occupied'
          ? 'Departure requested while the bay sensor still reports occupied.'
          : 'Departure is awaiting a fresh clear sensor reading.',
    });
    setNotice(
      bay.state === 'Occupied'
        ? 'Vehicle still detected. Remove it from the bay to complete parking.'
        : 'The bay reading is unavailable. Parking remains active until the sensor confirms the bay is clear.',
    );
    return 'pending';
  };
  const extendBookingParking = (id: string) => {
    const booking = demoBookings.find((item) => item.id === id);
    if (!booking?.parkingEndsAt) return;
    const oldEnd = Date.parse(booking.parkingEndsAt);
    const newEnd = Math.max(clockNow, oldEnd) + 15 * 60_000;
    const conflict = demoBookings.some(
      (item) =>
        item.id !== id &&
        item.lotId === booking.lotId &&
        item.bay === booking.bay &&
        item.status === 'upcoming' &&
        windowsOverlap(
          Date.parse(item.scheduledStart),
          Date.parse(item.scheduledEnd),
          oldEnd,
          newEnd,
        ),
    );
    if (conflict) {
      setNotice('This session cannot be extended because another reservation follows it.');
      return;
    }
    const addedHours = (newEnd - oldEnd) / 3_600_000;
    const hourlyRate = booking.duration > 0 ? booking.total / booking.duration : 0;
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              duration: item.duration + addedHours,
              total: Math.round(item.total + hourlyRate * addedHours),
              parkingEndsAt: new Date(newEnd).toISOString(),
              scheduledEnd: new Date(newEnd).toISOString(),
              operationalStatus: 'checked-in',
              overstayStartedAt: undefined,
              overstayFee: 0,
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Reserved parking extended',
      actorType: 'Driver',
      actorName: booking.driverName || profile?.name || 'Signed-in driver',
      actorEmail: booking.driverEmail || profile?.email,
      actorPhone: booking.driverPhone || profile?.phone,
      vehicle: booking.vehicle,
      reference: booking.reference,
      facility: booking.facility,
      bay: booking.bay,
      status: 'Success',
      details: 'Parking duration extended by 15 minutes after conflict validation.',
    });
    const message = 'Parking extended by 15 minutes. The updated end time is shown on the pass.';
    setNotice(message);
    sendBrowserNotification('ParkPredict · Parking extended', message);
  };
  const sendBrowserNotification = (title: string, body: string) => {
    if (!(profile?.alerts ?? accountAlerts) || !('Notification' in window)) return;
    if (Notification.permission === 'granted') new Notification(title, { body });
    else if (Notification.permission === 'default')
      void Notification.requestPermission().then((permission) => {
        if (permission === 'granted') new Notification(title, { body });
      });
  };
  const notifyDemoBooking = (reference: string, facility: string, scheduledStart: string) => {
    const time = new Date(scheduledStart).toLocaleString([], {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    const body = `Your booking ${reference} is reserved at ${facility} for ${time}. Open Parking passes to view the arrival PIN. It will be automatically cancelled if you do not check in within ${ARRIVAL_GRACE_MINUTES} minutes after the reserved arrival time.`;
    setNotice(
      `Booking ${reference} reserved for ${time}. Check in on time to prevent automatic cancellation.`,
    );
    sendBrowserNotification('ParkPredict · Parking booking ready', body);
  };
  const flagBookingConflict = (bookingId: string) => {
    const booking = demoBookings.find((item) => item.id === bookingId);
    if (
      !booking ||
      booking.status !== 'upcoming' ||
      booking.arrivalStatus === 'checked-in' ||
      parkingIncidents.some((item) => item.bookingId === bookingId && item.status === 'open')
    )
      return;
    const originalBayId = bayIdFromLabel(booking.originalBay || booking.bay);
    const reservedByOthers = new Set(
      demoBookings
        .filter(
          (item) =>
            item.id !== booking.id &&
            item.status === 'upcoming' &&
            item.lotId === booking.lotId &&
            windowsOverlap(
              Date.parse(booking.scheduledStart),
              Date.parse(booking.scheduledEnd),
              Date.parse(item.scheduledStart),
              Date.parse(item.scheduledEnd),
            ),
        )
        .map((item) => bayIdFromLabel(item.bay)),
    );
    const candidates = sensorFeed.bays
      .filter(
        (bay) =>
          bay.facilityId === sensorFeed.facilityId &&
          bay.state === 'Available' &&
          bay.sensorReady &&
          bay.deviceOnline &&
          bay.bayId !== originalBayId &&
          !reservedByOthers.has(bay.bayId),
      )
      .sort((a, b) => {
        const original = Number(originalBayId.replace(/\D/g, ''));
        const rank = (id: string) => {
          const value = Number(id.replace(/\D/g, ''));
          return value > original ? value - original : 100 + value;
        };
        return rank(a.bayId) - rank(b.bayId);
      });
    const replacementBayId = candidates[0]?.bayId;
    const now = new Date(clockNow).toISOString();
    const incidentId = `INC-${Date.now().toString().slice(-8)}`;
    const message = replacementBayId
      ? `${originalBayId} was occupied before your check-in. Your booking has been moved to ${replacementBayId}; the reserved duration is unchanged.`
      : `${originalBayId} was occupied before your check-in. The operator has been alerted and will assign another bay.`;
    const incident: ParkingIncident = {
      id: incidentId,
      bookingId: booking.id,
      reference: booking.reference,
      facility: booking.lotId || sensorFeed.facilityId,
      bayId: originalBayId,
      replacementBayId,
      detectedAt: now,
      status: 'open',
      reason: 'reserved-bay-occupied-before-check-in',
      operatorNotified: true,
      bookingHolderNotified: true,
      originalDuration: booking.duration,
      originalPrice: booking.total,
    };
    setParkingIncidents((items) => [incident, ...items]);
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === booking.id
          ? {
              ...item,
              bay: replacementBayId ? `Bay ${replacementBayId}` : item.bay,
              operationalStatus: replacementBayId ? 'reassigned' : 'conflict',
              conflictAt: now,
              incidentId,
              notificationMessage: message,
              reassignmentHistory: [
                ...(item.reassignmentHistory || []),
                {
                  fromBay: originalBayId,
                  toBay: replacementBayId,
                  reason: 'Reserved bay occupied before verified check-in',
                  changedAt: now,
                },
              ],
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: replacementBayId
        ? 'Reserved bay automatically reassigned'
        : 'Reserved bay conflict',
      actorType: 'System',
      actorName: booking.driverName || 'Reservation holder',
      actorEmail: booking.driverEmail,
      actorPhone: booking.driverPhone,
      vehicle: booking.vehicle,
      reference: booking.reference,
      facility: booking.facility,
      bay: originalBayId,
      status: 'Attention',
      details: replacementBayId
        ? `Unexpected occupancy detected; booking moved automatically to ${replacementBayId}.`
        : 'Unexpected occupancy detected and no safe replacement bay was available.',
    });
    setNotice(message);
    sendBrowserNotification(
      replacementBayId ? 'ParkPredict · Bay reassigned' : 'ParkPredict · Reserved-bay conflict',
      message,
    );
  };
  const confirmBookingArrival = (bookingId: string, pin: string) => {
    const booking = demoBookings.find((item) => item.id === bookingId);
    if (!booking || booking.status !== 'upcoming') return false;
    if (pin.trim() !== booking.pin) {
      setNotice('Incorrect PIN. Check the four-digit PIN on this booking and try again.');
      recordAdminEvent({
        eventType: 'Arrival verification failed',
        actorType: 'Driver',
        actorName: booking.driverName || profile?.name || 'Signed-in driver',
        actorEmail: booking.driverEmail || profile?.email,
        actorPhone: booking.driverPhone || profile?.phone,
        vehicle: booking.vehicle,
        reference: booking.reference,
        facility: booking.facility,
        bay: booking.bay,
        status: 'Attention',
        details: 'Incorrect arrival PIN entered. The PIN value was not stored.',
      });
      return false;
    }
    const now = clockNow,
      start = Date.parse(booking.scheduledStart);
    if (now < start - ARRIVAL_EARLY_MINUTES * 60_000) {
      setNotice(`Check-in opens ${ARRIVAL_EARLY_MINUTES} minutes before the reserved time.`);
      return false;
    }
    if (now > start + ARRIVAL_GRACE_MINUTES * 60_000) {
      setNotice('The arrival grace period has ended. This pass can no longer be checked in.');
      return false;
    }
    const activeBooking = demoBookings.find(
      (item) =>
        item.id !== bookingId && item.status === 'upcoming' && item.arrivalStatus === 'checked-in',
    );
    if (activeBooking || currentParking) {
      setNotice(
        activeBooking
          ? `You are already checked in at ${activeBooking.facility}. Complete that parking session before checking in elsewhere.`
          : 'You already have an active parking timer. End it before confirming this reservation.',
      );
      return false;
    }
    const checkedInAt = new Date(now).toISOString();
    const parkingEndsAt = booking.scheduledEnd;
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === bookingId
          ? {
              ...item,
              arrivalStatus: 'checked-in',
              arrivalMethod: 'booking-pin',
              checkedInAt,
              parkingEndsAt,
              operationalStatus: 'checked-in',
              notificationMessage: undefined,
              incidentId: undefined,
              conflictAt: undefined,
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Driver checked in',
      actorType: 'Driver',
      actorName: booking.driverName || profile?.name || 'Signed-in driver',
      actorEmail: booking.driverEmail || profile?.email,
      actorPhone: booking.driverPhone || profile?.phone,
      vehicle: booking.vehicle,
      reference: booking.reference,
      facility: booking.facility,
      bay: booking.bay,
      status: 'Success',
      details: 'Arrival verified using the booking PIN. The PIN value was not stored.',
    });
    setNotice(
      `${bayIdFromLabel(booking.bay)} parking confirmed and now marked occupied. Parking ends at ${new Date(parkingEndsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`,
    );
    sendBrowserNotification(
      'ParkPredict · Parking started',
      `You are checked in at ${booking.facility}. Your reserved time ends at ${new Date(parkingEndsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`,
    );
    return true;
  };
  const createDemoBooking = async () => {
    if (bookingBusy) return;
    const savedPhone = profile?.phone?.trim() || '';
    const phone = savedPhone && isPhoneValid(savedPhone) ? savedPhone : accountPhone.trim();
    const start = Date.parse(demoStartAt),
      duration = Number(demoDuration),
      end = start + duration * 3_600_000;
    if (!isIndianRegistrationValid(vehicleRegistration)) {
      setVehicleProfileError(
        'Add a valid Indian registration number before creating a pass, for example TN 09 BK 4521.',
      );
      setDemoBooking(false);
      setVehicleSetup(true);
      return;
    }
    if (!phone) {
      setNotice('Enter a phone number in the booking form to create the confirmation.');
      return;
    }
    if (!isPhoneValid(phone)) {
      setNotice(
        'Enter a valid 10-digit Indian mobile number or an international number beginning with +.',
      );
      return;
    }
    if (!Number.isFinite(start) || start < clockNow - 60_000) {
      setNotice('Choose a future arrival time.');
      return;
    }
    if (start > clockNow + 30 * 24 * 3_600_000) {
      setNotice('Reservations can be scheduled up to 30 days ahead.');
      return;
    }
    const personalConflict = demoBookings.some(
      (item) =>
        item.id !== editingBookingId &&
        item.status === 'upcoming' &&
        windowsOverlap(start, end, Date.parse(item.scheduledStart), Date.parse(item.scheduledEnd)),
    );
    if (personalConflict) {
      setNotice('This time overlaps another reservation on your account. Choose a different time.');
      return;
    }
    const lot = bookingLot;
    const facilityRecord = platformFacilities.find((item) => item.id === lot.id);
    if (facilityRecord?.operating_status === 'temporarily-closed') {
      setNotice(`${lot.name} is temporarily closed and is not accepting reservations.`);
      return;
    }
    if (!selectedDemoBay || !bookingBayOptions.includes(selectedDemoBay)) {
      setNotice('That bay is not available for the selected time. Choose another bay.');
      return;
    }
    const listedRate = Number(lot.tags.hourly_rate);
    const hourlyRate = Number.isFinite(listedRate) && listedRate >= 0 ? listedRate : 40;
    const total = Math.max(0, Math.round(hourlyRate * duration));
    const existingBooking = editingBookingId
      ? demoBookings.find((item) => item.id === editingBookingId)
      : undefined;
    const id =
      existingBooking?.id ||
      `PP-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Date.now().toString().slice(-5)}`;
    const bay = 'Bay ' + selectedDemoBay;
    const facility = lot.name;
    const scheduledStart = new Date(start).toISOString(),
      scheduledEnd = new Date(end).toISOString();
    let booking: DemoBooking = {
      id,
      reference: id,
      facility,
      lotId: lot.id,
      bay,
      originalBay: bay,
      vehicle: vehicleDisplay,
      driverName: profile?.name,
      driverEmail: profile?.email,
      driverPhone: phone,
      accountId: profile ? profileStorageId(profile) : undefined,
      duration,
      total,
      createdAt: existingBooking?.createdAt || new Date(clockNow).toISOString(),
      scheduledStart,
      scheduledEnd,
      status: 'upcoming',
      demo: true,
      pin: existingBooking?.pin || makeBookingPin(id),
      arrivalStatus: 'pending',
      operationalStatus: 'reserved',
      syncStatus: 'device-only',
      modifiedAt: existingBooking ? new Date(clockNow).toISOString() : undefined,
      reassignmentHistory: existingBooking?.reassignmentHistory || [],
    };
    if (profile) {
      setBookingBusy(true);
      try {
        const shared = existingBooking
          ? await updateSharedReservation(profileStorageId(profile), booking)
          : await createSharedReservation(profileStorageId(profile), booking);
        booking = { ...shared.booking, syncStatus: 'shared' };
        const gatewayTime = Date.parse(shared.serverTime);
        if (Number.isFinite(gatewayTime)) serverClockOffset.current = gatewayTime - Date.now();
        setSharedDataStatus('shared');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Shared reservation failed.';
        if (
          /just reserved|already has an active|belongs to another|temporarily closed|required|identifiers must match/i.test(
            message,
          )
        ) {
          setNotice(message);
          setBookingBusy(false);
          return;
        }
        setSharedDataStatus('device-only');
        booking = { ...booking, syncStatus: 'device-only' };
      } finally {
        setBookingBusy(false);
      }
    }
    setDemoBookings((items) =>
      existingBooking
        ? [booking, ...items.filter((item) => item.id !== existingBooking.id)]
        : [booking, ...items],
    );
    recordAdminEvent({
      eventType: existingBooking ? 'Reservation modified' : 'Reservation created',
      actorType: 'Driver',
      actorName: booking.driverName || profile?.name || 'Signed-in driver',
      actorEmail: booking.driverEmail || profile?.email,
      actorPhone: booking.driverPhone || profile?.phone,
      vehicle: booking.vehicle,
      reference: booking.reference,
      facility: booking.facility,
      bay: booking.bay,
      status: 'Success',
      details: existingBooking
        ? `Reservation updated to ${booking.bay} for ${durationLabel(booking.duration)}.`
        : `Reservation created for ${booking.duration} hour${booking.duration === 1 ? '' : 's'}.`,
    });
    setDemoTicket(true);
    if (existingBooking) {
      const message = `${booking.reference} was updated to ${booking.bay} for ${new Date(scheduledStart).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`;
      setNotice(message);
      sendBrowserNotification('ParkPredict · Reservation updated', message);
    } else notifyDemoBooking(id, facility, scheduledStart);
    setEditingBookingId(null);
    if (booking.syncStatus === 'device-only')
      setNotice(
        'The gateway is offline, so this reservation is saved on this device only. Reconnect before relying on it from another phone.',
      );
  };
  const cancelBooking = (id: string, reason = 'Plans changed') => {
    const booking = demoBookings.find((item) => item.id === id);
    if (!booking || booking.status !== 'upcoming') {
      setNotice('This reservation is no longer active and cannot be cancelled.');
      return;
    }
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'cancelled',
              operationalStatus: 'cancelled',
              incidentId: undefined,
              notificationMessage: undefined,
              conflictAt: undefined,
              cancellationReason: reason,
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Reservation cancelled',
      actorType: 'Driver',
      actorName: booking.driverName || profile?.name || 'Signed-in driver',
      actorEmail: booking.driverEmail || profile?.email,
      actorPhone: booking.driverPhone || profile?.phone,
      vehicle: booking.vehicle,
      reference: booking.reference,
      facility: booking.facility,
      bay: booking.bay,
      status: 'Attention',
      details: `Reservation cancelled by the driver (${reason}); the bay was released.`,
    });
    const message = `${booking.reference} for ${booking.bay} was cancelled (${reason}). The reservation and any open conflict were closed.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Reservation cancelled', message);
  };
  const modifyBooking = (id: string) => {
    const booking = demoBookings.find(
      (item) => item.id === id && item.status === 'upcoming' && item.arrivalStatus === 'pending',
    );
    if (!booking) {
      setNotice('Only an upcoming reservation can be modified.');
      return;
    }
    setEditingBookingId(booking.id);
    setBookingLotId(booking.lotId || DEMO_LOT.id);
    setDemoStartAt(localDateTimeValue(booking.scheduledStart));
    setDemoDuration(String(booking.duration));
    setDemoBayId(bayIdFromLabel(booking.bay));
    setDemoTicket(false);
    setDemoBooking(true);
  };
  const askAssistant = (question = assistantDraft) => {
    const q = question.trim();
    if (!q || assistantBusy) return;
    setAssistantDraft('');
    setAssistantLines((lines) => [
      ...lines,
      { role: 'user', text: q, time: new Date().toISOString() },
    ]);
    setAssistantBusy(true);
    window.setTimeout(() => {
      const monitored = sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId);
      const assistantReservation =
        demoBookings.find((item) => item.status === 'upcoming') ||
        demoBookings.find((item) => item.status === 'no-show' || item.status === 'cancelled');
      const assistantPlaces = visiblePlaces.slice(0, 12).map((place) => {
        const readings = isSensorDemoId(place.id) ? monitored : [];
        const free = readings.filter((bay) => bay.state === 'Available').length;
        const known = readings.filter(
          (bay) => bay.state === 'Available' || bay.state === 'Occupied',
        ).length;
        const rate = Number(place.tags.hourly_rate);
        return {
          name: place.name,
          distanceKm: place.distance,
          pricePerHour: isSensorDemoId(place.id) && Number.isFinite(rate) ? rate : null,
          free: place.tags.fee === 'no',
          availability:
            isSensorDemoId(place.id) && known
              ? `${free} of ${SENSOR_BAY_COUNT} bays available`
              : 'Live bay availability unavailable',
          source: isSensorDemoId(place.id) ? ('sensor' as const) : ('mapped' as const),
        };
      });
      const response = answerParkingQuestion(q, {
        location: point.label,
        radiusKm: radius,
        available: demoAvailable,
        capacity: 18,
        vehicle: vehicleDisplay,
        ev: false,
        accessible: false,
        activeParking:
          Boolean(currentParking) ||
          demoBookings.some(
            (item) => item.status === 'upcoming' && item.arrivalStatus === 'checked-in',
          ),
        savedSessions: parkingSessions.length,
        savedBookings: demoBookings.filter((item) => item.status === 'upcoming').length,
        mappedPlaces: places.length,
        selectedPlace: places.find((place) => place.id === selected)?.name,
        sharedData: sharedDataStatus === 'shared',
        reservation: assistantReservation
          ? {
              reference: assistantReservation.reference,
              facility: assistantReservation.facility,
              bay: assistantReservation.bay,
              status: assistantReservation.status,
              scheduledStart: assistantReservation.scheduledStart,
              cancellationReason: assistantReservation.cancellationReason,
            }
          : undefined,
        places: assistantPlaces,
        sensorSummary: {
          mode: sensorFeed.mode,
          available: monitored.filter((bay) => bay.state === 'Available').length,
          occupied: monitored.filter((bay) => bay.state === 'Occupied').length,
          uncertain: monitored.filter((bay) => bay.state === 'Uncertain').length,
          stale: monitored.filter((bay) => bay.state === 'Stale').length,
          total: SENSOR_BAY_COUNT,
          reporting: monitored.filter(
            (bay) =>
              bay.sensorReady &&
              bay.deviceOnline &&
              (bay.state === 'Available' || bay.state === 'Occupied'),
          ).length,
          connected: sensorFeed.connection === 'connected' || sensorFeed.connection === 'demo',
          bays: monitored,
        },
      });
      setAssistantLines((lines) => [
        ...lines,
        {
          role: 'assistant',
          text: response.text,
          source: 'ParkPredict assistant · live app context',
          action: response.action,
          time: new Date().toISOString(),
        },
      ]);
      setAssistantBusy(false);
    }, 180);
  };
  const runCopilotAction = async (action?: CopilotAction) => {
    if (action === 'activity' || action === 'history') {
      setPanel('activity');
      setAssistant(false);
    } else if (action === 'predictions') {
      setPanel('insights');
      setAssistant(false);
    } else if (action === 'find') {
      setPanel('driver');
      setAssistant(false);
    } else if (action === 'directions') {
      const target = places.find((place) => place.id === selected) || places[0];
      if (target) openDirections(target);
      else setNotice('Choose a parking option first.');
    } else if (action === 'reservations') {
      setPanel('bookings');
      setAssistant(false);
    } else if (action === 'profile') {
      setVehicleSetup(true);
      setAssistant(false);
    } else if (action === 'extend') {
      if (currentParking) {
        extendParking(currentParking.id);
      } else setPanel('activity');
    } else if (action === 'ev') {
      setPanel('driver');
      setNotice('EV charger data is not verified. Check the facility details before travelling.');
      setAssistant(false);
    } else if (action === 'booking') {
      const selectedSensorLot = DEMO_LOTS.find(
        (lot) => lot.id === selected && isSensorDemoId(selected),
      );
      setBookingLotId(selectedSensorLot?.id || DEMO_LOT.id);
      setEditingBookingId(null);
      setDemoBooking(true);
      setAssistant(false);
    } else if (action === 'airport') {
      setPanel('home');
      setAssistant(false);
      setLoading(true);
      try {
        const place = await searchPlace('Puducherry Airport');
        if (place) {
          setQuery('');
          await runSearch(place, radius);
        } else setNotice('Puducherry Airport was not found. Try searching manually.');
      } catch (error) {
        setNotice(error instanceof Error ? error.message : 'Airport search failed.');
      } finally {
        setLoading(false);
      }
    }
  };
  const active = places.find((p) => p.id === selected);
  // The portable four-bay model can represent either named Madhagadipet campus facility.
  // All other mapped lots remain discovery-only until they have connected hardware.
  const bookingLot = DEMO_LOTS.find((lot) => lot.id === bookingLotId) || DEMO_LOT;
  const bookingFacilityClosed =
    platformFacilities.find((facility) => facility.id === bookingLot.id)?.operating_status ===
    'temporarily-closed';
  const bookingStartMs = Date.parse(demoStartAt),
    bookingDurationHours = Number(demoDuration),
    bookingEndMs = bookingStartMs + bookingDurationHours * 3_600_000;
  const bookedBayIds = new Set(
    demoBookings
      .filter(
        (item) =>
          item.id !== editingBookingId &&
          item.status === 'upcoming' &&
          item.arrivalStatus === 'pending' &&
          item.lotId === bookingLot.id &&
          windowsOverlap(
            bookingStartMs,
            bookingEndMs,
            Date.parse(item.scheduledStart),
            Date.parse(item.scheduledEnd),
          ),
      )
      .map((item) => (item.bay || '').replace(/^Bay /, '')),
  );
  const checkedInBayIds = new Set(
    demoBookings
      .filter(
        (item) =>
          item.status === 'upcoming' &&
          item.arrivalStatus === 'checked-in' &&
          item.lotId === bookingLot.id,
      )
      .map((item) => bayIdFromLabel(item.bay)),
  );
  const nearArrival = bookingStartMs <= clockNow + 30 * 60_000;
  const liveBayById = new Map(
    sensorFeed.bays
      .filter((bay) => bay.facilityId === sensorFeed.facilityId)
      .map((bay) => [bay.bayId, bay] as const),
  );
  const bookingBayChoices = SENSOR_BAY_IDS.map((bayId) => {
    const liveBay = liveBayById.get(bayId);
    const alreadyReserved = bookedBayIds.has(bayId);
    const checkedInHere = checkedInBayIds.has(bayId);
    const currentlyOccupied =
      checkedInHere || Boolean(liveBay?.sensorReady && liveBay.state === 'Occupied');
    const currentlyAvailable = Boolean(liveBay?.sensorReady && liveBay.state === 'Available');

    return {
      bayId,
      disabled:
        bookingFacilityClosed ||
        alreadyReserved ||
        currentlyOccupied ||
        (nearArrival && sensorFeed.mode === 'live' && !currentlyAvailable),
      label: alreadyReserved
        ? 'Reserved for selected time'
        : bookingFacilityClosed
          ? 'Facility temporarily closed'
          : checkedInHere
            ? 'Occupied · driver checked in'
            : currentlyOccupied
              ? liveBay?.deviceOnline
                ? 'Occupied now · unavailable'
                : 'Last reported occupied · unavailable'
              : nearArrival && currentlyAvailable
                ? liveBay?.deviceOnline
                  ? 'Available now'
                  : 'Last reported available'
                : nearArrival
                  ? 'Sensor unavailable · status not confirmed'
                  : 'Available for selected time',
    };
  });
  const bookingBayOptions = bookingBayChoices
    .filter((choice) => !choice.disabled)
    .map((choice) => choice.bayId);
  const selectedDemoBay = bookingBayOptions.includes(demoBayId)
    ? demoBayId
    : bookingBayOptions[0] || '';
  const displayedSensorFacilityId = isSensorDemoId(selected) ? selected! : sensorFeed.facilityId;
  const bayOperations = deriveBayOperations(
    demoBookings,
    parkingIncidents,
    displayedSensorFacilityId,
    clockNow,
  );
  const adminBayOperations = deriveBayOperations(
    adminBookings,
    adminIncidents,
    displayedSensorFacilityId,
    clockNow,
  );
  const visiblePlaces = places;
  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      name: accountName.trim(),
      email: accountEmail.trim(),
      phone: accountPhone.trim(),
      alerts: accountAlerts,
      localDemo: true,
      lastSignInAt: profile?.lastSignInAt || new Date(clockNow).toISOString(),
    };
    setProfile(next);
    setAccountOpen(false);
    setPanel('home');
    setNotice('Profile saved. Welcome to ParkPredict.');
    recordAdminEvent({
      eventType: 'Driver account signed in',
      actorType: 'Driver',
      actorName: next.name,
      actorEmail: next.email,
      actorPhone: next.phone,
      vehicle: vehicleDisplay,
      status: 'Info',
      details: 'Driver profile validated and opened on this device.',
    });
    if (accountAlerts && 'Notification' in window && Notification.permission === 'default')
      void Notification.requestPermission();
  };
  const submitAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const candidateProfile: DriverProfile = {
      name: accountName.trim(),
      email: accountEmail.trim(),
      phone: accountPhone.trim(),
      alerts: accountAlerts,
      localDemo: !supabaseAuthConfigured,
    };
    const existingVehicles = readDriverVehicles(candidateProfile);
    const existingDefault = existingVehicles.find((item) => item.isDefault) || existingVehicles[0];
    const registration = normalizeRegistration(
      vehicleRegistration || existingDefault?.registration || '',
    );
    setVehicleRegistration(registration);
    if (!validName(accountName)) {
      setAuthMessage('Enter a valid full name using letters, spaces, apostrophes or hyphens.');
      return;
    }
    if (authMethod === 'email' && !validEmail(accountEmail)) {
      setAuthMessage('Enter a valid email address.');
      return;
    }
    if (authMethod === 'phone' && (!accountPhone.trim() || !isPhoneValid(accountPhone))) {
      setAuthMessage(
        'Enter a valid 10-digit Indian mobile number or an international number beginning with +.',
      );
      return;
    }
    if (authMethod === 'email' && accountPhone.trim() && !isPhoneValid(accountPhone)) {
      setAuthMessage(
        'Remove the optional phone number or enter a valid 10-digit Indian mobile number.',
      );
      return;
    }
    if (authMethod === 'phone' && accountEmail.trim() && !validEmail(accountEmail)) {
      setAuthMessage('Remove the optional email or enter a valid email address.');
      return;
    }
    if (!existingDefault && !isIndianRegistrationValid(registration)) {
      setAuthMessage(
        'Enter a valid Indian car registration number, for example TN 09 BK 4521 or 22 BH 1234 AA.',
      );
      return;
    }
    if (existingVehicles.length) setVehicles(existingVehicles);
    else if (isIndianRegistrationValid(registration))
      setVehicles([
        {
          id: registration.replace(/\s/g, ''),
          registration,
          type: 'Car',
          isDefault: true,
        },
      ]);
    if (!supabaseAuthConfigured) {
      saveProfile(e);
      return;
    }
    setAuthBusy(true);
    setAuthMessage('');
    try {
      if (!authAwaitingCode) {
        await requestSignInCode({
          method: authMethod,
          email: accountEmail.trim(),
          phone: accountPhone.trim(),
          name: accountName.trim(),
        });
        setAuthAwaitingCode(true);
        setAuthMessage(
          `A one-time code was requested for your ${authMethod}. Check your inbox or phone.`,
        );
      } else {
        const user = await confirmSignInCode({
          method: authMethod,
          email: accountEmail.trim(),
          phone: accountPhone.trim(),
          token: authCode.trim(),
        });
        if (!user) throw new Error('Verification returned no user.');
        setProfile({
          name: String(user.user_metadata.full_name || accountName.trim()),
          email: user.email || accountEmail.trim(),
          phone: user.phone || accountPhone.trim(),
          alerts: accountAlerts,
          localDemo: false,
          lastSignInAt: new Date(clockNow).toISOString(),
        });
        setAccountOpen(false);
        setAuthAwaitingCode(false);
        setAuthCode('');
        setPanel('home');
        setNotice('Signed in. Welcome to ParkPredict.');
        recordAdminEvent({
          eventType: 'Driver account verified',
          actorType: 'Driver',
          actorName: String(user.user_metadata.full_name || accountName.trim()),
          actorEmail: user.email || accountEmail.trim(),
          actorPhone: user.phone || accountPhone.trim(),
          vehicle: vehicleDisplay,
          status: 'Success',
          details: 'Driver identity was verified by the configured authentication provider.',
        });
      }
    } catch (error) {
      setAuthMessage(
        error instanceof Error
          ? error.message
          : 'Sign-in could not be completed. Check the provider setup and try again.',
      );
    } finally {
      setAuthBusy(false);
    }
  };
  useEffect(() => {
    if (!(profile?.alerts ?? accountAlerts) || !currentParking?.plannedEndAt) return;
    const remaining = new Date(currentParking.plannedEndAt).getTime() - clockNow;
    if (remaining > 0 && remaining <= 10 * 60_000) {
      const key = `parkpredict_expiry_notified_${currentParking.id}_${currentParking.plannedEndAt}`;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        const message = 'Your parking timer ends in about 10 minutes.';
        setNotice(message);
        if ('Notification' in window && Notification.permission === 'granted')
          new Notification('ParkPredict · Parking ends soon', { body: message });
      }
    }
  }, [accountAlerts, profile, currentParking, clockNow]);
  useEffect(() => {
    const late = demoBookings.find(
      (item) =>
        item.status === 'upcoming' &&
        item.arrivalStatus === 'pending' &&
        clockNow > Date.parse(item.scheduledStart) + ARRIVAL_GRACE_MINUTES * 60_000,
    );
    if (!late) return;
    const noShowAt = new Date().toISOString();
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === late.id
          ? {
              ...item,
              status: 'no-show',
              operationalStatus: 'no-show',
              noShowAt,
              incidentId: undefined,
              notificationMessage: undefined,
              conflictAt: undefined,
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Reservation closed as no-show',
      actorType: 'System',
      actorName: late.driverName || 'Reservation holder',
      actorEmail: late.driverEmail,
      actorPhone: late.driverPhone,
      vehicle: late.vehicle,
      reference: late.reference,
      facility: late.facility,
      bay: late.bay,
      status: 'Attention',
      occurredAt: noShowAt,
      details: `Check-in was not completed within the ${ARRIVAL_GRACE_MINUTES}-minute grace period.`,
    });
    const message = `Reservation ${late.reference} was automatically cancelled as a no-show because check-in was not completed within ${ARRIVAL_GRACE_MINUTES} minutes. ${bayIdFromLabel(late.bay)} is available again.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Reservation automatically cancelled', message);
  }, [clockNow, demoBookings]);
  useEffect(() => {
    const expired = demoBookings.find(
      (item) =>
        item.status === 'upcoming' &&
        item.arrivalStatus === 'checked-in' &&
        item.parkingEndsAt &&
        Date.parse(item.parkingEndsAt) <= clockNow &&
        item.operationalStatus !== 'overstay',
    );
    if (!expired) return;
    const fee = overstayFee(expired.parkingEndsAt, clockNow);
    setDemoBookings((items) =>
      items.map((item) =>
        item.id === expired.id
          ? {
              ...item,
              operationalStatus: 'overstay',
              overstayStartedAt: item.overstayStartedAt || item.parkingEndsAt,
              overstayFee: fee,
            }
          : item,
      ),
    );
    recordAdminEvent({
      eventType: 'Parking overstay detected',
      actorType: 'System',
      actorName: expired.driverName || 'Checked-in driver',
      actorEmail: expired.driverEmail,
      actorPhone: expired.driverPhone,
      vehicle: expired.vehicle,
      reference: expired.reference,
      facility: expired.facility,
      bay: expired.bay,
      status: 'Attention',
      details: 'Reserved time ended while the parking session remained active.',
    });
    const message = `Reserved time ended at ${expired.facility}. The bay remains occupied; move the vehicle or extend if available.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Overstay detected', message);
  }, [clockNow, demoBookings]);
  useEffect(() => {
    const active = demoBookings.filter(
      (item) =>
        item.status === 'upcoming' && item.arrivalStatus === 'checked-in' && item.parkingEndsAt,
    );
    active.forEach((booking) => {
      const fee = overstayFee(booking.parkingEndsAt, clockNow);
      if (fee !== Number(booking.overstayFee || 0))
        setDemoBookings((items) =>
          items.map((item) => (item.id === booking.id ? { ...item, overstayFee: fee } : item)),
        );
      if (sensorFeed.mode !== 'live' || !isSensorDemoId(booking.lotId)) return;
      const bay = sensorFeed.bays.find(
        (item) =>
          item.facilityId === sensorFeed.facilityId && item.bayId === bayIdFromLabel(booking.bay),
      );
      if (!booking.exitRequestedAt) {
        delete bayClearSince.current[booking.id];
        return;
      }
      if (bay?.state === 'Available' && bay.sensorReady && bay.deviceOnline) {
        const since = bayClearSince.current[booking.id] || clockNow;
        bayClearSince.current[booking.id] = since;
        if (clockNow - since >= 5_000) completeBooking(booking.id, 'sensor-cleared');
      } else {
        delete bayClearSince.current[booking.id];
        if (
          booking.exitRequestedAt &&
          booking.operationalStatus !== 'verification-pending' &&
          bay &&
          (bay.state === 'Stale' || bay.state === 'Uncertain' || !bay.deviceOnline)
        )
          setDemoBookings((items) =>
            items.map((item) =>
              item.id === booking.id
                ? { ...item, operationalStatus: 'verification-pending' }
                : item,
            ),
          );
      }
    });
  }, [clockNow, demoBookings, sensorFeed.mode, sensorFeed.bays]);
  useEffect(() => {
    const future = demoBookings.find(
      (item) =>
        item.status === 'upcoming' &&
        item.arrivalStatus === 'pending' &&
        Date.parse(item.scheduledStart) > clockNow &&
        Date.parse(item.scheduledStart) - clockNow <= 30 * 60_000,
    );
    if (!future) return;
    const key = `parkpredict_arrival_reminder_${future.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    const message = `Your reservation at ${future.facility} starts at ${new Date(future.scheduledStart).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Check-in opens ${ARRIVAL_EARLY_MINUTES} minutes before arrival.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Reservation starts soon', message);
  }, [clockNow, demoBookings]);
  useEffect(() => {
    const blocked = demoBookings.find(
      (item) =>
        item.status === 'upcoming' &&
        item.arrivalStatus === 'pending' &&
        clockNow >= Date.parse(item.scheduledStart) - ARRIVAL_EARLY_MINUTES * 60_000 &&
        demoBookings.some(
          (active) =>
            active.id !== item.id &&
            active.status === 'upcoming' &&
            active.arrivalStatus === 'checked-in' &&
            active.lotId === item.lotId &&
            active.bay === item.bay,
        ),
    );
    if (blocked) flagBookingConflict(blocked.id);
  }, [clockNow, demoBookings]);
  useEffect(() => {
    const opened = demoBookings.find((item) => {
      if (item.status !== 'upcoming' || item.arrivalStatus !== 'pending') return false;
      const start = Date.parse(item.scheduledStart);
      return (
        clockNow >= start - ARRIVAL_EARLY_MINUTES * 60_000 &&
        clockNow <= start + ARRIVAL_GRACE_MINUTES * 60_000
      );
    });
    if (!opened) return;
    const key = `parkpredict_checkin_open_${opened.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    const message = `Check-in is now open for ${opened.reference} at ${opened.facility}. Open your pass and enter the arrival PIN.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Check-in is open', message);
  }, [clockNow, demoBookings]);
  useEffect(() => {
    if (sensorFeed.mode !== 'live') return;
    const pending = demoBookings.filter(
      (item) =>
        item.status === 'upcoming' &&
        item.arrivalStatus === 'pending' &&
        clockNow >= Date.parse(item.scheduledStart) - ARRIVAL_EARLY_MINUTES * 60_000 &&
        clockNow <= Date.parse(item.scheduledStart) + ARRIVAL_GRACE_MINUTES * 60_000,
    );
    const pendingIds = new Set(pending.map((item) => item.id));
    Object.keys(reservedBayOccupiedSince.current).forEach((id) => {
      if (!pendingIds.has(id)) delete reservedBayOccupiedSince.current[id];
    });
    pending.forEach((booking) => {
      const bayId = bayIdFromLabel(booking.bay);
      const bay = sensorFeed.bays.find(
        (item) => item.facilityId === sensorFeed.facilityId && item.bayId === bayId,
      );
      const occupied =
        bay?.state === 'Occupied' && Boolean(bay.sensorReady) && Boolean(bay.deviceOnline);
      if (!occupied) {
        delete reservedBayOccupiedSince.current[booking.id];
        return;
      }
      const detectedAt = reservedBayOccupiedSince.current[booking.id];
      if (!detectedAt) {
        reservedBayOccupiedSince.current[booking.id] = clockNow;
        const message = `A vehicle was detected in reserved bay ${bayId}. Enter the booking PIN within ${RESERVED_BAY_VERIFICATION_SECONDS} seconds to confirm it is yours.`;
        setNotice(message);
        sendBrowserNotification('ParkPredict · Confirm reserved bay', message);
        return;
      }
      if (clockNow - detectedAt >= RESERVED_BAY_VERIFICATION_SECONDS * 1000)
        flagBookingConflict(booking.id);
    });
  }, [clockNow, demoBookings, sensorFeed.mode, sensorFeed.bays]);
  useEffect(() => {
    const activeBooking = demoBookings.find(
      (item) =>
        item.status === 'upcoming' && item.arrivalStatus === 'checked-in' && item.parkingEndsAt,
    );
    if (!activeBooking?.parkingEndsAt) return;
    const remaining = Date.parse(activeBooking.parkingEndsAt) - clockNow;
    const warningAt = alertBeforeMs(activeBooking.duration);
    if (remaining <= 0 || remaining > warningAt) return;
    const key = `parkpredict_booking_warning_${activeBooking.id}_${activeBooking.parkingEndsAt}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    const minutes = Math.max(1, Math.ceil(remaining / 60_000));
    const message = `Your parking at ${activeBooking.facility} ends in about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    setNotice(message);
    sendBrowserNotification('ParkPredict · Parking ends soon', message);
  }, [clockNow, demoBookings]);
  const showAccount = () => {
    if (profile) {
      setAccountName(profile.name || '');
      setAccountEmail(profile.email || '');
      setAccountPhone(profile.phone || '');
      setAccountAlerts(profile.alerts ?? true);
      setAccountEditing(false);
      setAccountOpen(true);
      return;
    }
    setAuthRole(null);
    setAuthMessage('');
    setPanel('auth');
  };
  const saveAccountEdits = () => {
    if (!profile) return;
    if (!validName(accountName) || !validEmail(accountEmail) || !isPhoneValid(accountPhone)) {
      setNotice('Enter a valid name, email address and phone number before saving.');
      return;
    }
    const next: DriverProfile = {
      ...profile,
      name: accountName.trim(),
      email: accountEmail.trim(),
      phone: accountPhone.trim(),
      alerts: accountAlerts,
    };
    const previousAccountId = profileStorageId(profile);
    const nextAccountId = profileStorageId(next);
    if (previousAccountId !== nextAccountId) {
      [
        'parkpredict_parking_sessions_v1',
        'parkpredict_demo_bookings_v1',
        'parkpredict_parking_incidents_v1',
        'parkpredict_notifications_v1',
        'parkpredict_alert_phone_v1',
        'parkpredict_vehicle_registration_v1',
        'parkpredict_vehicles_v1',
      ].forEach((base) => {
        const oldKey = scopedStorageKey(base, profile);
        const newKey = scopedStorageKey(base, next);
        const value = localStorage.getItem(oldKey);
        if (value != null && localStorage.getItem(newKey) == null)
          localStorage.setItem(newKey, value);
      });
      setDemoBookings((items) =>
        items.map((booking) => ({ ...booking, accountId: nextAccountId })),
      );
      setParkingSessions((items) =>
        items.map((session) => ({ ...session, accountId: nextAccountId })),
      );
      void deletePlatformAccount(previousAccountId).catch(() => undefined);
    }
    setProfile(next);
    setAccountEditing(false);
    setNotice('Account details updated.');
    recordAdminEvent({
      eventType: 'Driver account updated',
      actorType: 'Driver',
      actorName: next.name,
      actorEmail: next.email,
      actorPhone: next.phone,
      vehicle: vehicleDisplay,
      status: 'Info',
      details: 'Driver name, contact details or notification preferences were updated.',
    });
  };
  const exportPersonalHistory = () => {
    const headings = [
      'Record',
      'Reference',
      'Facility',
      'Bay',
      'Vehicle',
      'Status',
      'Started',
      'Ended',
    ];
    const rows = [
      ...demoBookings.map((booking) => [
        'Reservation',
        booking.reference,
        booking.facility,
        booking.bay || '',
        booking.vehicle,
        booking.status,
        booking.scheduledStart,
        booking.completedAt || booking.noShowAt || booking.scheduledEnd,
      ]),
      ...parkingSessions.map((session) => [
        'Parking timer',
        session.id,
        session.facility,
        session.area,
        session.vehicle,
        session.endedAt ? 'completed' : 'active',
        session.startedAt,
        session.endedAt || session.plannedEndAt || '',
      ]),
    ];
    const csv = [headings, ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `parkpredict-my-history-${new Date(clockNow).toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const removeDriverVehicle = (vehicle: DriverVehicle) => {
    const inUse =
      demoBookings.some(
        (booking) =>
          booking.status === 'upcoming' && booking.vehicle.includes(vehicle.registration),
      ) ||
      parkingSessions.some(
        (session) => !session.endedAt && session.vehicle.includes(vehicle.registration),
      );
    if (inUse) {
      setNotice('This vehicle is attached to an active reservation or parking session.');
      return;
    }
    setVehicles((items) => {
      const next = items.filter((item) => item.id !== vehicle.id);
      if (vehicle.isDefault && next.length) next[0] = { ...next[0], isDefault: true };
      return next;
    });
    if (vehicle.isDefault) {
      const replacement = vehicles.find((item) => item.id !== vehicle.id);
      setVehicleRegistration(replacement?.registration || '');
    }
    setNotice(`${vehicle.registration} removed from your account.`);
  };
  const makeDefaultVehicle = (vehicle: DriverVehicle) => {
    setVehicles((items) => items.map((item) => ({ ...item, isDefault: item.id === vehicle.id })));
    setVehicleRegistration(vehicle.registration);
    setNotice(`${vehicle.registration} selected for new reservations.`);
  };
  const deleteCurrentAccount = async () => {
    if (!profile) return;
    if (
      !window.confirm(
        'Delete this ParkPredict account and all of its saved parking data? This cannot be undone.',
      )
    )
      return;
    const accountId = profileStorageId(profile);
    const ownBookingIds = new Set(demoBookings.map((item) => item.id));
    try {
      await deletePlatformAccount(accountId);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Account deletion could not be completed: ${error.message}`
          : 'Account deletion could not be completed. Try again when the service is connected.',
      );
      return;
    }
    [
      'parkpredict_parking_sessions_v1',
      'parkpredict_demo_bookings_v1',
      'parkpredict_parking_incidents_v1',
      'parkpredict_notifications_v1',
      'parkpredict_alert_phone_v1',
      'parkpredict_vehicle_registration_v1',
      'parkpredict_vehicles_v1',
    ].forEach((key) => localStorage.removeItem(scopedStorageKey(key, profile)));
    localStorage.removeItem('parkpredict_driver_profile_v1');
    setDemoBookings([]);
    setParkingSessions([]);
    setParkingIncidents([]);
    setNotifications([]);
    setAdminAccounts((items) => items.filter((item) => item.id !== accountId));
    setAdminBookings((items) => items.filter((item) => item.accountId !== accountId));
    setAdminSessions((items) => items.filter((item) => item.accountId !== accountId));
    setAdminIncidents((items) => items.filter((item) => !ownBookingIds.has(item.bookingId)));
    setAdminAuditEvents((items) =>
      items.filter(
        (item) => item.actorEmail !== profile.email && item.actorPhone !== profile.phone,
      ),
    );
    setVehicles([]);
    setVehicleRegistration('');
    setProfile(null);
    setAccountOpen(false);
    setPanel('auth');
    setAuthRole(null);
    await signOutUser().catch(() => undefined);
  };
  const loginOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    setOperatorBusy(true);
    setOperatorLoginError('');
    const url = iotApiUrl('/api/admin/login');
    if (!url) {
      setOperatorToken('local-admin-session');
      setOperatorPassword('');
      setOperatorAuthOpen(false);
      setPanel('admin');
      setNotice('Local admin console opened. Connect the gateway to configure physical hardware.');
      recordAdminEvent({
        eventType: 'Administrator signed in',
        actorType: 'Administrator',
        actorName: operatorUsername.trim() || 'Local administrator',
        status: 'Info',
        details: 'Administrator opened the local operations console.',
      });
      setOperatorBusy(false);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: operatorUsername.trim(), password: operatorPassword }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(result.detail || 'Admin sign-in failed. Check the gateway settings.');
      if (typeof result.access_token !== 'string')
        throw new Error('Gateway returned no admin session.');
      setOperatorToken(result.access_token);
      sessionStorage.setItem('parkpredict_admin_token', result.access_token);
      setOperatorPassword('');
      setOperatorAuthOpen(false);
      setPanel('admin');
      recordAdminEvent({
        eventType: 'Administrator signed in',
        actorType: 'Administrator',
        actorName: operatorUsername.trim() || 'Gateway administrator',
        status: 'Success',
        details: 'Administrator identity was verified by the FastAPI gateway.',
      });
    } catch (error) {
      const gatewayUnavailable =
        error instanceof TypeError ||
        (error instanceof Error && /failed to fetch|networkerror|load failed/i.test(error.message));
      setOperatorLoginError(
        error instanceof DOMException && error.name === 'AbortError'
          ? 'The admin gateway did not respond within 8 seconds. Check its URL and availability.'
          : gatewayUnavailable
            ? 'The ParkPredict gateway is offline. Start the gateway, then try signing in again.'
            : error instanceof Error
              ? error.message
              : 'Admin sign-in could not be completed.',
      );
    } finally {
      window.clearTimeout(timeout);
      setOperatorBusy(false);
    }
  };
  const showFindParking = () => {
    setMobileResults(false);
    if (window.matchMedia('(max-width: 650px)').matches) setSelected(null);
    setPanel('driver');
  };
  const openDirections = (place: Place) => {
    const url = new URL('https://www.google.com/maps/dir/');
    url.searchParams.set('api', '1');
    url.searchParams.set(
      'destination',
      place.tags.source === 'local_directory'
        ? `${place.name}, ${place.tags['addr:street'] || ''}, Puducherry`
        : `${place.lat},${place.lon}`,
    );
    url.searchParams.set('travelmode', 'driving');
    const route = url.toString();
    const routeTab = window.open(route, '_blank');
    if (routeTab) routeTab.opener = null;
    else window.location.assign(route);
  };
  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          className="brand"
          onClick={() => {
            setPanel(operatorToken ? 'admin' : profile ? 'home' : 'auth');
            setAssistant(false);
          }}
          aria-label="ParkPredict home"
        >
          <span className="brand-mark">
            <ParkingCircle size={21} />
          </span>
          <span>
            parkpredict<span className="brand-dot">.</span>
          </span>
        </button>
        {panel !== 'auth' && (
          <nav className="top-nav" aria-label="Primary navigation">
            {operatorToken ? (
              <button className="admin-nav nav-active" onClick={() => setPanel('admin')}>
                <Settings2 size={16} />
                <span>Admin</span>
              </button>
            ) : (
              <>
                <button
                  className={panel === 'home' ? 'nav-active' : ''}
                  onClick={() => setPanel('home')}
                >
                  <House size={16} />
                  <span>Home</span>
                </button>
                <button
                  className={panel === 'driver' ? 'nav-active' : ''}
                  onClick={showFindParking}
                >
                  <Search size={16} />
                  <span>Find</span>
                </button>
                <button
                  className={panel === 'insights' ? 'nav-active' : ''}
                  onClick={() => setPanel('insights')}
                >
                  <ChartNoAxesCombined size={16} />
                  <span>Forecast</span>
                </button>
                <button
                  className={panel === 'activity' ? 'nav-active' : ''}
                  onClick={() => setPanel('activity')}
                >
                  <Clock3 size={16} />
                  <span>History</span>
                  {hasActiveParking && <span className="nav-active-dot" />}
                </button>
                <button
                  className={panel === 'bookings' ? 'nav-active' : ''}
                  onClick={() => setPanel('bookings')}
                >
                  <ParkingCircle size={16} />
                  <span>Passes</span>
                </button>
              </>
            )}
          </nav>
        )}
        <div className="top-actions">
          {!operatorToken && profile && (
            <button
              type="button"
              className={`notification-center-trigger ${notificationCenterOpen ? 'is-open' : ''}`}
              onClick={() => {
                setNotificationCenterOpen((open) => !open);
                setUnreadNotifications(0);
                setNotifications((items) => items.map((item) => ({ ...item, read: true })));
              }}
              aria-label={`${notificationCenterOpen ? 'Close' : 'Open'} notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`}
              aria-expanded={notificationCenterOpen}
              title="Notifications"
            >
              <BellRing size={18} />
              {unreadNotifications > 0 && (
                <b aria-hidden="true">{Math.min(unreadNotifications, 9)}</b>
              )}
            </button>
          )}
          {!operatorToken && profile && (
            <button className="vehicle-chip" onClick={() => setVehicleSetup(true)}>
              <CarFront size={16} />
              <span>{vehicleRegistration || vehicleType}</span>
              <ChevronDown size={14} />
            </button>
          )}
          <button
            className="avatar"
            aria-label={
              operatorToken
                ? 'Admin account'
                : profile
                  ? `Account for ${profile.name}`
                  : 'Sign in as driver or admin'
            }
            onClick={operatorToken ? () => setPanel('admin') : showAccount}
          >
            {operatorToken ? 'A' : profile?.name?.[0]?.toUpperCase() || <UserRound size={16} />}
          </button>
        </div>
      </header>
      {panel === 'auth' ? (
        <AuthPage
          role={authRole}
          onRoleChange={setAuthRole}
          onBack={() => {
            setAuthRole(null);
            setPanel(profile ? 'home' : 'auth');
          }}
          driver={{
            name: accountName,
            email: accountEmail,
            phone: accountPhone,
            vehicleRegistration,
            vehicleRegistrationValid: vehicleRegistrationIsValid,
            method: authMethod,
            awaitingCode: authAwaitingCode,
            code: authCode,
            busy: authBusy,
            message: authMessage,
            alerts: accountAlerts,
            hasSavedVehicle: Boolean(
              readDriverVehicles({
                name: accountName.trim(),
                email: accountEmail.trim(),
                phone: accountPhone.trim(),
                alerts: accountAlerts,
                localDemo: !supabaseAuthConfigured,
              }).length,
            ),
          }}
          onDriverChange={(key, value) => {
            if (key === 'name') setAccountName(value);
            else if (key === 'email') setAccountEmail(value);
            else if (key === 'phone') setAccountPhone(value);
            else if (key === 'code') setAuthCode(value);
            else if (key === 'vehicle') setVehicleRegistration(normalizeRegistration(value));
          }}
          onDriverMethodChange={(method) => {
            setAuthMethod(method);
            setAuthAwaitingCode(false);
            setAuthMessage('');
          }}
          onDriverAlertsChange={setAccountAlerts}
          onDriverSubmit={submitAccount}
          admin={{
            username: operatorUsername,
            password: operatorPassword,
            busy: operatorBusy,
            error: operatorLoginError,
          }}
          onAdminChange={(key, value) =>
            key === 'username' ? setOperatorUsername(value) : setOperatorPassword(value)
          }
          onAdminSubmit={loginOperator}
        />
      ) : panel === 'home' ? (
        <HomeView
          sessions={parkingSessions.length}
          hasActiveSession={hasActiveParking}
          sensorMode={sensorFeed.mode}
          sensorConnection={sensorFeed.connection}
          sensorBays={sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId)}
          onFind={showFindParking}
          onPredict={() => setPanel('insights')}
          onBookings={() => setPanel('bookings')}
          onActivity={() => setPanel('activity')}
          onCopilot={() => {
            showFindParking();
            setAssistant(true);
          }}
        />
      ) : panel === 'bookings' ? (
        <BookingsView
          bookings={demoBookings}
          sessions={parkingSessions}
          now={clockNow}
          onCancel={cancelBooking}
          onModify={modifyBooking}
          onFind={showFindParking}
          onActivity={() => setPanel('activity')}
          onViewPass={(id) => {
            const booking = demoBookings.find((item) => item.id === id);
            if (booking?.lotId && isSensorDemoId(booking.lotId)) setBookingLotId(booking.lotId);
            setDemoBookings((items) => {
              const chosen = items.find((item) => item.id === id);
              return chosen ? [chosen, ...items.filter((item) => item.id !== id)] : items;
            });
            setDemoTicket(true);
            setDemoBooking(true);
          }}
          onNavigate={(id) => {
            const booking = demoBookings.find((item) => item.id === id);
            const lot = DEMO_LOTS.find((item) => item.id === booking?.lotId) || DEMO_LOT;
            openDirections(lot);
          }}
          onCheckIn={confirmBookingArrival}
          onEndBooking={endBookingParking}
          onExtendBooking={extendBookingParking}
        />
      ) : panel === 'admin' ? (
        operatorToken ? (
          <SensorAdminView
            onSignOut={() => {
              recordAdminEvent({
                eventType: 'Administrator signed out',
                actorType: 'Administrator',
                actorName: operatorUsername.trim() || 'Parking administrator',
                status: 'Info',
                details: 'Administrator ended the operations-console session.',
              });
              setOperatorToken('');
              sessionStorage.removeItem('parkpredict_admin_token');
              setPanel(profile ? 'home' : 'auth');
              setAuthRole(null);
              setNotice('Admin signed out.');
            }}
            mode={sensorFeed.mode}
            connection={sensorFeed.connection}
            bays={sensorFeed.bays}
            facilityId={sensorFeed.facilityId}
            bookingFacilityIds={DEMO_LOTS.map((lot) => lot.id)}
            bookings={adminBookings}
            sessions={adminSessions}
            incidents={adminIncidents}
            accounts={adminAccounts}
            auditEvents={adminAuditEvents}
            operations={adminBayOperations}
            onUpdateIncident={(id, status, resolutionNotes) => {
              const incident = adminIncidents.find((item) => item.id === id);
              const changedAt = new Date(clockNow).toISOString();
              const update = (items: ParkingIncident[]) =>
                items.map((item) =>
                  item.id === id
                    ? status === 'acknowledged'
                      ? {
                          ...item,
                          status,
                          acknowledgedAt: changedAt,
                          acknowledgedBy: operatorUsername.trim() || 'Parking administrator',
                        }
                      : {
                          ...item,
                          status,
                          resolvedAt: changedAt,
                          resolutionReason: 'operator-resolved' as const,
                          resolutionNotes,
                        }
                    : item,
                );
              setAdminIncidents(update);
              setParkingIncidents(update);
              void updateAdminIncident(operatorToken, id, status, resolutionNotes)
                .then(({ incident: savedIncident }) => {
                  const mergeSaved = (items: ParkingIncident[]) =>
                    items.map((item) => (item.id === id ? savedIncident : item));
                  setAdminIncidents(mergeSaved);
                  setParkingIncidents(mergeSaved);
                })
                .catch((error) => {
                  setNotice(
                    error instanceof Error
                      ? error.message
                      : 'The incident update could not be saved to the gateway.',
                  );
                });
              recordAdminEvent({
                eventType: status === 'resolved' ? 'Incident resolved' : 'Incident acknowledged',
                actorType: 'Administrator',
                actorName: operatorUsername.trim() || 'Parking administrator',
                reference: incident?.reference,
                facility: incident?.facility,
                bay: incident?.bayId,
                status: 'Success',
                details: incident
                  ? `Incident ${incident.id} was ${status}.${resolutionNotes ? ` Resolution: ${resolutionNotes}` : ''}`
                  : `Incident was ${status}.`,
              });
            }}
          />
        ) : (
          <AdminAccessView onBack={showFindParking} onSignIn={() => setOperatorAuthOpen(true)} />
        )
      ) : panel === 'activity' ? (
        <ParkingActivityView
          sessions={parkingSessions}
          bookings={demoBookings}
          now={clockNow}
          onEnd={endParking}
          onExtend={extendParking}
          onEndBooking={endBookingParking}
          onExtendBooking={extendBookingParking}
          onPasses={() => setPanel('bookings')}
          onFind={showFindParking}
        />
      ) : panel === 'insights' ? (
        <InsightsView
          places={places}
          origin={point}
          radiusKm={radius}
          now={clockNow}
          available={demoAvailable}
          sensorBays={sensorFeed.bays}
          sensorFacilityIds={[SENSOR_FACILITY_ID]}
          hardwareFacilityId={sensorFeed.facilityId}
          sensorMode={sensorFeed.mode}
          sensorConnection={sensorFeed.connection}
          onBack={showFindParking}
          onSelect={(id) => {
            setSelected(id);
            showFindParking();
          }}
        />
      ) : (
        <main className="workspace">
          <aside className={`results-panel ${mobileResults ? 'mobile-open' : ''}`}>
            <div className="find-setup-panel">
              <div className="panel-heading find-mobile-actions">
                <button className="mobile-assistant-trigger" onClick={() => setAssistant(true)}>
                  <Sparkles size={14} /> ParkPilot
                </button>
                <button
                  className="mobile-close icon-button"
                  onClick={() => setMobileResults(false)}
                  aria-label="Close results"
                >
                  <X />
                </button>
              </div>
              <div className="search-controls">
                <form className="search-box" onSubmit={submit}>
                  <MapPin size={18} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search destination or landmark"
                    aria-label="Search a place or address"
                  />
                  <button type="submit" aria-label="Search" disabled={loading}>
                    <Search size={18} />
                  </button>
                </form>
                <div className="search-tools">
                  <button
                    className="location-action"
                    onClick={useLocation}
                    disabled={loading || locating}
                  >
                    {locating ? <span className="spinner" /> : <LocateFixed size={15} />}{' '}
                    {locating ? 'Locating…' : currentLocation ? 'Update location' : 'Use location'}
                  </button>
                  <label className="radius-control">
                    <SlidersHorizontal size={15} /> Radius{' '}
                    <select
                      value={radius}
                      onChange={(e) => radiusChange(Number(e.target.value))}
                      aria-label="Search radius"
                    >
                      <option value={0.5}>500 m</option>
                      <option value={1}>1 km</option>
                      <option value={2}>2 km</option>
                      <option value={5}>5 km</option>
                    </select>
                  </label>
                </div>
              </div>
              <button className="vehicle-inline" onClick={() => setVehicleSetup(true)}>
                <CarFront size={14} /> {vehicleDisplay}
              </button>
              {isSensorDemoId(selected) && (
                <SensorDashboard
                  mode={sensorFeed.mode}
                  onModeChange={sensorFeed.setMode}
                  connection={sensorFeed.connection}
                  bays={sensorFeed.bays}
                  facilityId={sensorFeed.facilityId}
                  operations={bayOperations}
                />
              )}
              {selected && !isSensorDemoId(selected) && active && (
                <section
                  className="sensor-dashboard facility-status-card"
                  aria-label="Facility availability"
                >
                  <div className="sensor-dashboard-top">
                    <div className="sensor-title">
                      <span className="sensor-icon">
                        <Radio size={16} />
                      </span>
                      <div>
                        <b>Facility availability</b>
                        <small>Mapped parking listing</small>
                      </div>
                    </div>
                    <span className="facility-offline-badge">No sensor feed</span>
                  </div>
                  <div className="facility-status-unavailable">
                    <CircleAlert size={17} />
                    <div>
                      <b>No live bay readings</b>
                      <span>
                        {active.name} is a real mapped parking location, but it is not connected to
                        ParkPredict sensors.
                      </span>
                    </div>
                  </div>
                </section>
              )}
            </div>
            <section className="parking-options-panel">
              <div className="parking-options-heading" aria-live="polite" aria-atomic="true">
                <h2>
                  {searched
                    ? `${places.length} nearby parking option${places.length === 1 ? '' : 's'}`
                    : 'Choose a destination'}
                </h2>
                {searched && places.length > 0 && (
                  <span
                    className="source-tag"
                    title={
                      retrievedAt
                        ? `Map results refreshed ${retrievedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : 'Verified Puducherry city listings'
                    }
                  >
                    Map + city listings
                  </span>
                )}
              </div>
              <div className="result-list">
                {loading && places.length === 0 && (
                  <div className="loading-state">
                    <span className="spinner" />
                    Finding nearby parking…
                  </div>
                )}
                {loading && places.length > 0 && (
                  <div className="loading-inline">
                    <span className="spinner" />
                    Checking mapped parking…
                  </div>
                )}
                {error && (
                  <div className="state-card error-card" role="status">
                    <CircleHelp size={19} />
                    <div>
                      <b>
                        {/location|GPS|HTTPS/i.test(error)
                          ? 'Location unavailable'
                          : 'Search unavailable'}
                      </b>
                      <p>{error}</p>
                      <button
                        onClick={() => {
                          setError('');
                          setQuery('Madhagadipet, Puducherry');
                          void runSearch(DEFAULT, radius);
                        }}
                      >
                        Show Madhagadipet parking
                      </button>
                    </div>
                  </div>
                )}
                {!loading && !error && searched && places.length === 0 && (
                  <div className="state-card" role="status">
                    <MapPin size={19} />
                    <div>
                      <b>No mapped parking found</b>
                      <p>
                        No verified parking listings were found within {radius} km of this
                        destination. Try a wider radius or another nearby place.
                      </p>
                      {radius < 20 && (
                        <button
                          onClick={() => radiusChange(radius < 5 ? 5 : radius < 10 ? 10 : 20)}
                        >
                          Search {radius < 5 ? 5 : radius < 10 ? 10 : 20} km instead{' '}
                          <ArrowUpRight size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {!loading && !error && places.length > 0 && visiblePlaces.length === 0 && (
                  <div className="state-card" role="status">
                    <SlidersHorizontal size={18} />
                    <div>
                      <b>No places match these filters</b>
                      <p>
                        Turn off the covered parking filter or search a wider area. Facility details
                        may be missing from mapped listings.
                      </p>
                    </div>
                  </div>
                )}
                {!loading && !searched && (
                  <div className="empty-intro">
                    <div className="intro-icon">
                      <Search size={21} />
                    </div>
                    <b>Where are you going?</b>
                    <p>
                      Search a destination or click anywhere on the map to see nearby mapped
                      parking.
                    </p>
                    <div className="hint-row">
                      <span>ADDRESS</span>
                      <span>LANDMARK</span>
                      <span>MAP POINT</span>
                    </div>
                  </div>
                )}
                {visiblePlaces.map((p) => (
                  <div className="place-result-wrap" key={p.id}>
                    <article
                      className={`place-card ${selected === p.id ? 'selected' : ''}`}
                      onClick={() => {
                        setSelected(p.id);
                        map.current?.flyTo([p.lat, p.lon], 16);
                        setMobileResults(false);
                      }}
                    >
                      <div className="place-top">
                        <span className="place-symbol">
                          <ParkingCircle size={18} />
                        </span>
                        <span className="distance">{formatKm(p.distance)}</span>
                      </div>
                      <h2>
                        <button
                          type="button"
                          className="place-title-button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelected(p.id);
                            map.current?.flyTo([p.lat, p.lon], 16);
                            setMobileResults(false);
                          }}
                        >
                          {p.name}
                        </button>
                      </h2>
                      <p className="address">
                        {p.tags['addr:street']
                          ? `${p.tags['addr:housenumber'] || ''} ${p.tags['addr:street']}`.trim()
                          : `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`}
                      </p>
                      <div className="availability">
                        <span
                          className={
                            p.id.startsWith('demo:')
                              ? 'availability-dot demo-dot'
                              : 'availability-dot'
                          }
                        />
                        {isSensorDemoId(p.id)
                          ? sensorFeed.mode === 'demo'
                            ? `Offline · live occupancy unavailable`
                            : `${sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId && (bay.state === 'Available' || bay.state === 'Occupied')).length === SENSOR_BAY_COUNT ? sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId && bay.state === 'Available').length + ' of ' + SENSOR_BAY_COUNT + ' bays empty' : 'Live count unknown · ' + sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId && (bay.state === 'Available' || bay.state === 'Occupied')).length + '/' + SENSOR_BAY_COUNT + ' reporting'}`
                          : 'Live bay availability unavailable'}
                      </div>
                      {isSensorDemoId(p.id) && (
                        <div className="sensor-facility-summary">
                          <Radio size={13} />
                          <span>
                            {sensorFeed.mode === 'demo'
                              ? 'Connect ESP32 for current bay status'
                              : 'Ultrasonic bay sensors'}
                            :{' '}
                            {
                              sensorFeed.bays.filter(
                                (bay) =>
                                  bay.facilityId === sensorFeed.facilityId &&
                                  (bay.state === 'Available' || bay.state === 'Occupied'),
                              ).length
                            }
                            /{SENSOR_BAY_COUNT}{' '}
                            {sensorFeed.mode === 'demo' ? 'reference records' : 'reporting'} ·{' '}
                            {
                              sensorFeed.bays.filter(
                                (bay) =>
                                  bay.facilityId === sensorFeed.facilityId &&
                                  bay.state === 'Available',
                              ).length
                            }{' '}
                            empty ·{' '}
                            {
                              sensorFeed.bays.filter(
                                (bay) =>
                                  bay.facilityId === sensorFeed.facilityId &&
                                  bay.state === 'Occupied',
                              ).length
                            }{' '}
                            occupied
                          </span>
                        </div>
                      )}
                      {amenity(p.tags).length > 0 && (
                        <div className="amenities">
                          {amenity(p.tags)
                            .slice(0, 3)
                            .map((a) => (
                              <span key={a}>{a}</span>
                            ))}
                        </div>
                      )}
                      {isSensorDemoId(p.id) && (
                        <div className="card-actions booking-card-action">
                          <button
                            className="book-space-button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelected(p.id);
                              setBookingLotId(p.id);
                              setEditingBookingId(null);
                              setDemoTicket(false);
                              setDemoStartAt(nextBookingTime());
                              setDemoBooking(true);
                            }}
                          >
                            <ParkingCircle size={14} /> Reserve bay
                          </button>
                        </div>
                      )}
                      {selected === p.id && (
                        <div className="card-actions">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openDirections(p);
                            }}
                          >
                            <Route size={15} /> Drive
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              isSensorDemoId(p.id)
                                ? (setBookingLotId(p.id),
                                  setEditingBookingId(null),
                                  setDemoTicket(false),
                                  setDemoBooking(true))
                                : setNotice(
                                    'Reservations are available only at the two Madhagadipet facilities represented by the four-bay sensor model.',
                                  );
                            }}
                          >
                            {isSensorDemoId(p.id) ? 'Reserve bay' : 'Booking unavailable'}
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              startParking(p);
                            }}
                          >
                            <Clock3 size={14} />
                            {currentParking ? 'Timer active' : 'Start parking timer'}
                          </button>
                        </div>
                      )}
                    </article>
                  </div>
                ))}
              </div>
            </section>
          </aside>
          <section className="map-area" aria-label="Interactive parking map">
            <div ref={mapEl} className="map-canvas" />
            <div className="map-label">
              <span className="live-dot" />
              Interactive map <span>·</span> Tap anywhere to search
            </div>
            {mapWarning && (
              <div className="map-warning" role="status">
                {mapWarning}
              </div>
            )}
            {active && (
              <div className="map-detail">
                <button
                  className="close-detail"
                  onClick={() => setSelected(null)}
                  aria-label="Close facility details"
                >
                  <X size={16} />
                </button>
                <div className="detail-kicker">
                  {isSensorDemoId(active.id)
                    ? 'FOUR BAY SENSOR PARKING'
                    : active.id.startsWith('demo:')
                      ? 'PARKING FACILITY'
                      : 'MAPPED PARKING'}{' '}
                  <span>{formatKm(active.distance)}</span>
                </div>
                <h3>{active.name}</h3>
                <p>
                  {isSensorDemoId(active.id)
                    ? sensorFeed.mode === 'demo'
                      ? 'Offline · live occupancy unavailable'
                      : `${sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId && (bay.state === 'Available' || bay.state === 'Occupied')).length === SENSOR_BAY_COUNT ? sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId && bay.state === 'Available').length + ' of ' + SENSOR_BAY_COUNT + ' bays open' : 'Live count unknown · ' + sensorFeed.bays.filter((bay) => bay.facilityId === sensorFeed.facilityId && (bay.state === 'Available' || bay.state === 'Occupied')).length + '/' + SENSOR_BAY_COUNT + ' reporting'}`
                    : 'Live bay availability unavailable'}
                </p>
                <button className="detail-cta" onClick={() => openDirections(active)}>
                  <Navigation size={15} /> Get directions <ArrowUpRight size={14} />
                </button>
                {isSensorDemoId(active.id) && (
                  <button
                    className="detail-bay-layout detail-book"
                    onClick={() => {
                      setDemoTicket(false);
                      setBookingLotId(active.id);
                      setEditingBookingId(null);
                      setDemoStartAt(nextBookingTime());
                      setDemoBooking(true);
                    }}
                  >
                    <ParkingCircle size={14} /> Reserve bay
                  </button>
                )}
              </div>
            )}
            {currentLocation && (
              <div className="location-map-chip">
                <span />
                You are here · GPS accuracy about{' '}
                {Math.max(1, Math.round(currentLocation.accuracy))} m
              </div>
            )}
            <button className="show-results" onClick={() => setMobileResults(true)}>
              <Menu size={16} />
              <span className="show-results-label">
                {places.length ? `View ${places.length} places` : 'Search parking'}
              </span>
            </button>
            {currentLocation && (
              <div className="map-legend">
                <span>
                  <i className="legend-user-location" />
                  You are here
                </span>
              </div>
            )}
          </section>
        </main>
      )}
      {panel === 'driver' && (
        <>
          <button
            className={`assistant-fab ${assistant ? 'is-open' : ''} ${mobileResults ? 'mobile-hidden' : ''}`}
            onClick={() => setAssistant(!assistant)}
            aria-label="Open ParkPilot parking assistant"
          >
            <Sparkles size={18} />
            <span>Ask ParkPilot</span>
          </button>
          {assistant && (
            <section className="assistant-panel" aria-label="ParkPilot parking assistant">
              <header>
                <div className="assistant-avatar">
                  <Sparkles size={16} />
                </div>
                <div>
                  <b>ParkPilot</b>
                  <small>Your parking assistant</small>
                </div>
                <button onClick={() => setAssistant(false)} aria-label="Close assistant">
                  <X size={17} />
                </button>
              </header>
              <div className="assistant-body">
                <div className="assistant-mode">
                  <span className="mode-demo" />
                  Uses current search, bay, vehicle, and session data
                </div>
                {assistantLines.map((line, i) => (
                  <div key={i} className={`chat-line ${line.role === 'user' ? 'chat-user' : ''}`}>
                    <div className="assistant-message">
                      <p>{line.text}</p>
                    </div>
                    {line.time && (
                      <small className="chat-time">
                        {new Date(line.time).toLocaleTimeString([], {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </small>
                    )}
                    {line.source && <small className="chat-source">{line.source}</small>}
                    {line.action && (
                      <button
                        className="chat-action"
                        onClick={() => void runCopilotAction(line.action)}
                      >
                        {copilotActionLabel(line.action)} <ArrowUpRight size={12} />
                      </button>
                    )}
                  </div>
                ))}
                {assistantBusy && (
                  <div className="assistant-message assistant-typing">ParkPilot is thinking…</div>
                )}
                <div className="suggested-questions">
                  <button onClick={() => void askAssistant('Which bay is free?')}>
                    Which bay is free?
                  </button>
                  <button onClick={() => void askAssistant('What is the nearest parking?')}>
                    Find the nearest
                  </button>
                  <button onClick={() => void askAssistant('Compare the parking facilities')}>
                    Compare facilities
                  </button>
                </div>
              </div>
              <form
                className="assistant-input"
                onSubmit={(e) => {
                  e.preventDefault();
                  void askAssistant();
                }}
              >
                <input
                  value={assistantDraft}
                  onChange={(e) => setAssistantDraft(e.target.value)}
                  placeholder="Ask ParkPilot…"
                  aria-label="Ask ParkPilot"
                />
                <button
                  aria-label="Send question"
                  disabled={assistantBusy || !assistantDraft.trim()}
                >
                  <ArrowUpRight size={17} />
                </button>
              </form>
              <div className="assistant-foot">Answers use your current ParkPredict data</div>
            </section>
          )}
        </>
      )}
      {accountOpen && (
        <div className="demo-modal-backdrop" onClick={() => setAccountOpen(false)}>
          <form
            className="demo-modal account-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={
              profile
                ? (e) => {
                    e.preventDefault();
                  }
                : submitAccount
            }
          >
            <button
              type="button"
              className="demo-modal-close"
              onClick={() => setAccountOpen(false)}
              aria-label="Close account"
            >
              <X size={18} />
            </button>
            <span className="demo-badge">
              {profile ? 'DRIVER ACCOUNT' : 'SIGN IN · CREATE ACCOUNT'}
            </span>
            <h2 id="account-title">{profile ? profile.name : 'Your ParkPredict account'}</h2>
            {profile ? (
              <>
                <p>
                  {profile.email}
                  <br />
                  {profile.phone}
                </p>
                <div className="account-status">
                  <ShieldCheck size={16} /> Signed in
                </div>
                <div className="account-detail-grid">
                  <span>
                    <small>LAST SIGN-IN</small>
                    <b>
                      {profile.lastSignInAt
                        ? new Date(profile.lastSignInAt).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                        : 'Not recorded'}
                    </b>
                  </span>
                  <span>
                    <small>SAVED VEHICLES</small>
                    <b>{vehicles.length}</b>
                  </span>
                </div>
                {accountEditing ? (
                  <div className="account-edit-fields">
                    <label className="duration-label">
                      Name
                      <input
                        value={accountName}
                        onChange={(event) => setAccountName(event.target.value)}
                      />
                    </label>
                    <label className="duration-label">
                      Email
                      <input
                        type="email"
                        value={accountEmail}
                        disabled={!profile.localDemo}
                        onChange={(event) => setAccountEmail(event.target.value)}
                      />
                      {!profile.localDemo && (
                        <small>Verified email changes must use the identity provider.</small>
                      )}
                    </label>
                    <label className="duration-label">
                      Phone
                      <input
                        type="tel"
                        value={accountPhone}
                        onChange={(event) => setAccountPhone(event.target.value)}
                      />
                    </label>
                    <div className="account-inline-actions">
                      <button
                        type="button"
                        className="outline-button"
                        onClick={() => setAccountEditing(false)}
                      >
                        Cancel
                      </button>
                      <button type="button" className="demo-confirm" onClick={saveAccountEdits}>
                        Save account details
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="outline-button account-wide-button"
                    onClick={() => setAccountEditing(true)}
                  >
                    Edit name and contact details
                  </button>
                )}
                <label className="vehicle-option">
                  <input
                    type="checkbox"
                    checked={accountAlerts}
                    onChange={(e) => {
                      const value = e.target.checked;
                      setAccountAlerts(value);
                      setProfile((current) => (current ? { ...current, alerts: value } : null));
                    }}
                  />{' '}
                  Enable in-browser session reminders
                </label>
                <section className="account-vehicles" aria-label="Saved vehicles">
                  <div className="account-vehicles-heading">
                    <div>
                      <b>My vehicles</b>
                      <span>Your default vehicle is selected automatically when you reserve.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        setVehicleSetup(true);
                      }}
                    >
                      Add vehicle
                    </button>
                  </div>
                  {vehicles.length ? (
                    vehicles.map((vehicle) => (
                      <article key={vehicle.id} className={vehicle.isDefault ? 'is-default' : ''}>
                        <CarFront size={17} />
                        <div>
                          <b>{vehicle.registration}</b>
                          <span>
                            {vehicle.type} ·{' '}
                            {vehicle.isDefault ? 'Default vehicle' : 'Saved vehicle'}
                          </span>
                        </div>
                        {!vehicle.isDefault && (
                          <button type="button" onClick={() => makeDefaultVehicle(vehicle)}>
                            Make default
                          </button>
                        )}
                        <button type="button" onClick={() => removeDriverVehicle(vehicle)}>
                          Remove
                        </button>
                      </article>
                    ))
                  ) : (
                    <p>No saved vehicle. Add a valid Indian registration before reserving.</p>
                  )}
                </section>
                <div className="account-data-actions">
                  <button type="button" className="outline-button" onClick={exportPersonalHistory}>
                    <Download size={15} /> Export my parking history
                  </button>
                  <button
                    type="button"
                    className="account-delete-button"
                    onClick={() => void deleteCurrentAccount()}
                  >
                    Delete account and data
                  </button>
                </div>
                <button
                  type="button"
                  className="demo-confirm"
                  onClick={async () => {
                    try {
                      await signOutUser();
                      setProfile(null);
                      setAccountName('');
                      setAccountEmail('');
                      setAccountPhone('');
                      setVehicleRegistration('');
                      localStorage.removeItem('parkpredict_alert_phone_v1');
                      localStorage.removeItem('parkpredict_vehicle_registration_v1');
                      setAccountOpen(false);
                      setPanel('auth');
                      setAuthRole(null);
                      setNotice('Signed out.');
                    } catch (e) {
                      setNotice(e instanceof Error ? e.message : 'Could not sign out.');
                    }
                  }}
                >
                  <LogIn size={15} /> Sign out
                </button>
              </>
            ) : (
              <>
                <p>
                  Use a one-time code for verified sign-in when Supabase is configured. Otherwise,
                  create a local profile on this device.
                </p>
                <div className="auth-method-switch">
                  <button
                    type="button"
                    className={authMethod === 'email' ? 'selected' : ''}
                    onClick={() => {
                      setAuthMethod('email');
                      setAuthAwaitingCode(false);
                      setAuthMessage('');
                    }}
                  >
                    Email code
                  </button>
                  <button
                    type="button"
                    className={authMethod === 'phone' ? 'selected' : ''}
                    onClick={() => {
                      setAuthMethod('phone');
                      setAuthAwaitingCode(false);
                      setAuthMessage('');
                    }}
                  >
                    Phone code
                  </button>
                </div>
                <label className="duration-label">
                  Name
                  <input
                    autoComplete="name"
                    required
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="Your name"
                  />
                </label>
                <label className="duration-label">
                  Email
                  <input
                    type="email"
                    autoComplete="email"
                    required={authMethod === 'email'}
                    value={accountEmail}
                    onChange={(e) => setAccountEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </label>
                <label className="duration-label">
                  Phone number
                  <input
                    type="tel"
                    autoComplete="tel"
                    required={authMethod === 'phone'}
                    value={accountPhone}
                    onChange={(e) => setAccountPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </label>
                {authAwaitingCode && (
                  <label className="duration-label">
                    One-time code
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      value={authCode}
                      onChange={(e) => setAuthCode(e.target.value)}
                      placeholder="Enter the code"
                    />
                  </label>
                )}
                <label className="vehicle-option">
                  <input
                    type="checkbox"
                    checked={accountAlerts}
                    onChange={(e) => {
                      const value = e.target.checked;
                      setAccountAlerts(value);
                      setProfile((current) => (current ? { ...current, alerts: value } : null));
                    }}
                  />{' '}
                  Enable in-browser parking reminders
                </label>
                {authMessage && (
                  <div className="account-status" role="status">
                    {authMessage}
                  </div>
                )}
                <div className="demo-disclaimer">
                  {supabaseAuthConfigured
                    ? 'Email or phone verification is handled by your Supabase project.'
                    : 'Local access saves your contact details only on this device; no password, verification, secure account, or SMS is provided.'}{' '}
                  In-browser reminders can appear while this page is open. Session and availability
                  SMS require a separate messaging backend.
                </div>
                <button className="demo-confirm" disabled={authBusy}>
                  {authBusy
                    ? 'Please wait…'
                    : supabaseAuthConfigured
                      ? authAwaitingCode
                        ? 'Verify and sign in'
                        : 'Send one-time code'
                      : 'Save device profile'}
                </button>
              </>
            )}
          </form>
        </div>
      )}
      {operatorAuthOpen && (
        <div
          className="demo-modal-backdrop"
          onClick={() => {
            setOperatorAuthOpen(false);
            setOperatorPassword('');
            setOperatorLoginError('');
          }}
        >
          <form
            className="demo-modal operator-login-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="operator-login-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={loginOperator}
          >
            <button
              type="button"
              className="demo-modal-close"
              onClick={() => {
                setOperatorAuthOpen(false);
                setOperatorPassword('');
                setOperatorLoginError('');
              }}
              aria-label="Close admin sign in"
            >
              <X size={18} />
            </button>
            <span className="demo-badge">AUTHORIZED TECHNICIAN</span>
            <h2 id="operator-login-title">Sensor setup sign in</h2>
            <p>
              Use the gateway technician credentials. Driver accounts cannot open device
              configuration.
            </p>
            <label className="duration-label">
              Technician username
              <input
                autoComplete="username"
                required
                value={operatorUsername}
                onChange={(e) => setOperatorUsername(e.target.value)}
                placeholder="Configured on the gateway"
              />
            </label>
            <label className="duration-label">
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={operatorPassword}
                onChange={(e) => setOperatorPassword(e.target.value)}
                placeholder="Technician password"
              />
            </label>
            {operatorLoginError && (
              <div className="account-status" role="alert">
                {operatorLoginError}
              </div>
            )}
            <div className="demo-disclaimer">
              Admin credentials are checked by the FastAPI gateway. Calibration changes are saved by
              the local gateway. Hardware controls require a running gateway.
            </div>
            <button className="demo-confirm" disabled={operatorBusy}>
              {operatorBusy ? 'Checking gateway…' : 'Sign in to Sensor Setup'}
            </button>
          </form>
        </div>
      )}
      {vehicleSetup && (
        <div
          className="demo-modal-backdrop"
          onClick={() => {
            setVehicleSetup(false);
            setVehicleProfileError('');
          }}
        >
          <section
            className="demo-modal vehicle-profile-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vehicle-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="demo-modal-close"
              onClick={() => {
                setVehicleSetup(false);
                setVehicleProfileError('');
              }}
              aria-label="Close vehicle profile"
            >
              <X size={18} />
            </button>
            <span className="demo-badge">YOUR CAR</span>
            <h2 id="vehicle-title">Car profile</h2>
            <p>Used on parking passes so the operator can match a booking to the correct car.</p>
            <div className="vehicle-profile-purpose">
              <CarFront size={19} />
              <span>
                <b>
                  {vehicles.length
                    ? `${vehicles.length} saved vehicle${vehicles.length === 1 ? '' : 's'}`
                    : 'Add your vehicle'}
                </b>
                <small>The newly added vehicle becomes your default for future reservations.</small>
              </span>
            </div>
            <label className="duration-label">
              Car registration number
              <input
                value={vehicleRegistration}
                onChange={(e) => {
                  setVehicleRegistration(normalizeRegistration(e.target.value));
                  setVehicleProfileError('');
                }}
                placeholder="TN 09 BK 4521"
                autoComplete="off"
                aria-describedby="vehicle-registration-help"
              />
            </label>
            <small id="vehicle-registration-help" className="vehicle-registration-help">
              Required for parking passes. Indian state and Bharat Series formats are accepted.
            </small>
            {vehicleRegistration && !vehicleProfileError && (
              <div
                className={`vehicle-registration-status ${vehicleRegistrationIsValid ? 'valid' : 'invalid'}`}
                role="status"
              >
                {vehicleRegistrationIsValid ? (
                  <>
                    <CheckCircle2 size={14} /> Valid registration format
                  </>
                ) : (
                  <>
                    <CircleAlert size={14} /> Complete a valid number such as TN 09 BK 4521
                  </>
                )}
              </div>
            )}
            {vehicleProfileError && (
              <div className="vehicle-profile-error" role="alert">
                {vehicleProfileError}
              </div>
            )}
            <button type="button" className="demo-confirm" onClick={saveVehicleProfile}>
              Save car
            </button>
          </section>
        </div>
      )}
      {demoBooking && (
        <div className="demo-modal-backdrop" onClick={() => setDemoBooking(false)}>
          <section
            className="demo-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="demo-modal-close"
              onClick={() => setDemoBooking(false)}
              aria-label="Close booking"
            >
              <X size={18} />
            </button>
            {demoTicket ? (
              <>
                <div className="ticket-mark">✓</div>
                <span className="demo-badge">PARKING PASS</span>
                <h2 id="demo-title">Your parking pass</h2>
                <p>{demoBookings[0]?.facility || DEMO_LOT.name} · Puducherry</p>
                <div className="ticket-reference">
                  {demoBookings[0]?.reference || 'PP-CHN-8842'}{' '}
                  <span>Booking reference for support and verification</span>
                </div>
                <div className="ticket-details">
                  <div>
                    <small>RESERVED TIME</small>
                    <b>
                      {new Date(demoBookings[0]?.scheduledStart || clockNow).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </b>
                    <span>{durationLabel(demoBookings[0]?.duration ?? Number(demoDuration))}</span>
                  </div>
                  <div>
                    <small>ASSIGNED BAY</small>
                    <b>{demoBookings[0]?.bay || 'Bay A-14'}</b>
                    <span>Surface parking</span>
                  </div>
                  <div>
                    <small>VEHICLE</small>
                    <b>{demoBookings[0]?.vehicle || vehicleDisplay}</b>
                    <span>Vehicle profile</span>
                  </div>
                  <div>
                    <small>STATUS</small>
                    <b>Reserved</b>
                    <span>Use the arrival PIN to confirm parking</span>
                  </div>
                </div>
                <div className="pass-pin-card">
                  <KeyRound size={20} />
                  <span>
                    <small>ARRIVAL PIN</small>
                    <strong>{demoBookings[0]?.pin || '0000'}</strong>
                    <em>
                      Enter this PIN during the arrival window. If you do not check in within{' '}
                      {ARRIVAL_GRACE_MINUTES} minutes after the reserved time, the reservation is
                      automatically cancelled and the bay is released.
                    </em>
                  </span>
                </div>
                <button
                  className="demo-confirm"
                  onClick={() => {
                    setDemoBooking(false);
                    setPanel('bookings');
                  }}
                >
                  <ParkingCircle size={15} />
                  Open reservations
                </button>
              </>
            ) : (
              <>
                <span className="demo-badge">
                  {editingBookingId ? 'MODIFY RESERVATION' : 'RESERVE PARKING'}
                </span>
                <h2 id="demo-title">
                  {editingBookingId ? 'Update your reservation' : 'Reserve a parking bay'}
                </h2>
                <p>
                  Reserve one of the four sensor-equipped bays at {bookingLot.name} for a specific
                  arrival time.
                </p>
                <div className="booking-time-grid">
                  <label className="duration-label">
                    Arrival date and time
                    <input
                      type="datetime-local"
                      value={demoStartAt}
                      min={localDateTimeValue(new Date().toISOString())}
                      max={localDateTimeValue(
                        new Date(clockNow + 30 * 24 * 3_600_000).toISOString(),
                      )}
                      onChange={(event) => {
                        setDemoStartAt(event.target.value);
                        setDemoBayId('');
                      }}
                    />
                  </label>
                  <label className="duration-label">
                    Parking duration
                    <select
                      value={demoDuration}
                      onChange={(event) => {
                        setDemoDuration(event.target.value);
                        setDemoBayId('');
                      }}
                    >
                      {[1 / 6, 0.25, 0.5, 1, 2, 3, 4, 6, 8].map((hours) => (
                        <option key={hours} value={hours}>
                          {durationLabel(hours)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="duration-label">
                  Choose bay · occupancy status
                  <select
                    required
                    value={selectedDemoBay}
                    onChange={(event) => setDemoBayId(event.target.value)}
                  >
                    {!bookingBayOptions.length && (
                      <option value="">No bay available · occupied or reserved</option>
                    )}
                    {bookingBayChoices.length ? (
                      bookingBayChoices.map((choice) => (
                        <option key={choice.bayId} value={choice.bayId} disabled={choice.disabled}>
                          {choice.bayId} · {choice.label}
                        </option>
                      ))
                    ) : (
                      <option value="">No bay currently available</option>
                    )}
                  </select>
                  {!bookingBayOptions.length && (
                    <small>
                      {bookingFacilityClosed
                        ? 'This facility is temporarily closed and cannot accept reservations.'
                        : 'No confirmed free bays. Check the live sensor feed or choose a later arrival.'}
                    </small>
                  )}
                </label>
                <div className="booking-vehicle-card">
                  <span>
                    <CarFront size={17} />
                    <small>VEHICLE</small>
                    <strong>{vehicleDisplay}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDemoBooking(false);
                      setVehicleSetup(true);
                    }}
                  >
                    Edit
                  </button>
                </div>
                <label className="duration-label">
                  Phone for confirmation
                  <input
                    type="tel"
                    autoComplete="tel"
                    value={
                      profile?.phone && isPhoneValid(profile.phone) ? profile.phone : accountPhone
                    }
                    disabled={Boolean(profile?.phone && isPhoneValid(profile.phone))}
                    onChange={(e) => setAccountPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </label>
                <div className="demo-booking-summary">
                  <b>Arrival</b>
                  <span>
                    {Number.isFinite(bookingStartMs)
                      ? new Date(bookingStartMs).toLocaleString([], {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : 'Choose a valid time'}
                  </span>
                  <b>Vehicle</b>
                  <span>{vehicleDisplay}</span>
                  <b>Contact for alert</b>
                  <span>
                    {(profile?.phone && isPhoneValid(profile.phone)
                      ? profile.phone
                      : accountPhone) || 'Add a phone in your profile for the confirmation message'}
                  </span>
                  <b>Selected bay</b>
                  <span>
                    {selectedDemoBay
                      ? 'Bay ' +
                        selectedDemoBay +
                        ' · ' +
                        (isSensorDemoId(bookingLot.id)
                          ? bookingBayChoices.find((choice) => choice.bayId === selectedDemoBay)
                              ?.label || 'available for selected time'
                          : 'available for selected time')
                      : 'No bay currently available'}
                  </span>
                  <b>Alert</b>
                  <span>
                    Confirmation for{' '}
                    {(profile?.phone && isPhoneValid(profile.phone)
                      ? profile.phone
                      : accountPhone) || 'no phone number saved'}
                  </span>
                  <b>Reservation control</b>
                  <span>
                    {sharedDataStatus === 'shared'
                      ? 'Gateway time and shared bay lock ready'
                      : sharedDataStatus === 'checking'
                        ? 'Checking shared gateway…'
                        : 'Device-only fallback · cross-device lock unavailable'}
                  </span>
                </div>
                <button
                  type="button"
                  className="demo-confirm"
                  onClick={() => void createDemoBooking()}
                  disabled={!selectedDemoBay || bookingBusy}
                >
                  {bookingBusy
                    ? 'Confirming bay…'
                    : editingBookingId
                      ? 'Save reservation changes'
                      : 'Reserve bay'}
                </button>
              </>
            )}
          </section>
        </div>
      )}
      <aside
        className={`notification-center ${notificationCenterOpen ? 'is-open' : ''}`}
        aria-label="Notification center"
        aria-live="assertive"
        aria-hidden={!notificationCenterOpen}
      >
        <header>
          <div>
            <strong>Notifications</strong>
            <span>
              <Volume2 size={13} /> Sound on
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setNotificationCenterOpen(false);
              setUnreadNotifications(0);
              setNotifications((items) => items.map((item) => ({ ...item, read: true })));
            }}
            aria-label="Close notification center"
          >
            <X size={18} />
          </button>
        </header>
        <div className="notification-center-list">
          {notifications.length ? (
            notifications.map((item, index) => (
              <article
                className={`notification-card notification-card-${item.tone} ${item.read === false ? 'is-unread' : ''}`}
                key={item.id}
                role={index === 0 ? 'alert' : undefined}
                tabIndex={0}
                onClick={() => {
                  setNotifications((items) =>
                    items.map((notice) =>
                      notice.id === item.id ? { ...notice, read: true } : notice,
                    ),
                  );
                  if (item.target && item.target !== 'incidents') setPanel(item.target);
                  setNotificationCenterOpen(false);
                  setUnreadNotifications(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') event.currentTarget.click();
                }}
              >
                <span className="notification-card-icon" aria-hidden="true">
                  {item.tone === 'warning' ? <CircleAlert size={19} /> : <CheckCircle2 size={19} />}
                </span>
                <div>
                  <div className="notification-card-heading">
                    <strong>{item.title}</strong>
                    <time dateTime={item.createdAt}>
                      {Number.isNaN(Date.parse(item.createdAt))
                        ? item.createdAt
                        : new Date(item.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                    </time>
                  </div>
                  <p>{item.message}</p>
                </div>
              </article>
            ))
          ) : (
            <div className="notification-center-empty">
              <BellRing size={22} />
              <strong>No notifications yet</strong>
              <span>Reservation and parking updates will appear here.</span>
            </div>
          )}
        </div>
        {notifications.length > 0 && (
          <button
            type="button"
            className="notification-clear"
            onClick={() => {
              setNotifications([]);
              setUnreadNotifications(0);
            }}
          >
            Clear notifications
          </button>
        )}
      </aside>
    </div>
  );
}

type AuthPageProps = {
  role: 'driver' | 'admin' | null;
  onRoleChange: (role: 'driver' | 'admin' | null) => void;
  onBack: () => void;
  driver: {
    name: string;
    email: string;
    phone: string;
    vehicleRegistration: string;
    vehicleRegistrationValid: boolean;
    method: 'email' | 'phone';
    awaitingCode: boolean;
    code: string;
    busy: boolean;
    message: string;
    alerts: boolean;
    hasSavedVehicle: boolean;
  };
  onDriverChange: (key: 'name' | 'email' | 'phone' | 'code' | 'vehicle', value: string) => void;
  onDriverMethodChange: (method: 'email' | 'phone') => void;
  onDriverAlertsChange: (enabled: boolean) => void;
  onDriverSubmit: (event: React.FormEvent) => void;
  admin: { username: string; password: string; busy: boolean; error: string };
  onAdminChange: (key: 'username' | 'password', value: string) => void;
  onAdminSubmit: (event: React.FormEvent) => void;
};
function AuthPage({
  role,
  onRoleChange,
  onBack,
  driver,
  onDriverChange,
  onDriverMethodChange,
  onDriverAlertsChange,
  onDriverSubmit,
  admin,
  onAdminChange,
  onAdminSubmit,
}: AuthPageProps) {
  if (role === 'admin' && !iotApiUrl('/api/admin/login'))
    return (
      <main className="auth-page">
        <div className="auth-page-heading">
          <div>
            <span className="eyebrow">PARKPREDICT ACCESS</span>
            <h1>Parking administration</h1>
            <p>Open the parking operations console.</p>
          </div>
          <button className="back-button" onClick={onBack}>
            <ArrowLeft size={15} /> Back to account types
          </button>
        </div>
        <div className="auth-page-card">
          <form className="auth-role-form" onSubmit={onAdminSubmit}>
            <span className="demo-badge">PARKING ADMINISTRATION</span>
            <h2>Parking admin console</h2>
            <p>Review facilities, reservations, incidents, drivers and sensor status.</p>
            <div className="demo-disclaimer">
              Hardware changes require a connected IoT gateway and authorized administrator access.
            </div>
            <button className="demo-confirm" disabled={admin.busy}>
              {admin.busy ? 'Opening console…' : 'Open admin console'}
            </button>
            <button type="button" className="auth-back-role" onClick={() => onRoleChange(null)}>
              Choose a different account type
            </button>
          </form>
        </div>
      </main>
    );
  return (
    <main className="auth-page">
      <div className="auth-page-heading">
        <div>
          {!role && (
            <div className="auth-project-identity">
              <h2>AI-Powered Hybrid Parking Prediction System</h2>
              <span className="auth-team-label">TEAM MEMBERS</span>
              <ul className="auth-team-members" aria-label="Project team members">
                <li>
                  <strong>Sumaiyah A</strong>
                  <b>23TH0301</b>
                </li>
                <li>
                  <strong>Parkavi P</strong>
                  <b>23TH0267</b>
                </li>
                <li>
                  <strong>Ashvitha V</strong>
                  <b>23TH0208</b>
                </li>
              </ul>
            </div>
          )}
          <h1>Sign in to continue</h1>
          <p>Choose the account type that matches how you use ParkPredict.</p>
        </div>
        {role && (
          <button className="back-button" onClick={onBack}>
            <ArrowLeft size={15} /> Back to account types
          </button>
        )}
      </div>
      <div className="auth-page-card">
        <div className="auth-role-switch" role="tablist" aria-label="Account type">
          <button
            type="button"
            role="tab"
            aria-selected={role === null}
            className={role === null ? 'selected' : ''}
            onClick={() => onRoleChange(null)}
          >
            Choose role
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={role === 'driver'}
            className={role === 'driver' ? 'selected' : ''}
            onClick={() => onRoleChange('driver')}
          >
            <CarFront size={15} /> Driver
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={role === 'admin'}
            className={role === 'admin' ? 'selected' : ''}
            onClick={() => onRoleChange('admin')}
          >
            <ShieldCheck size={15} /> Admin
          </button>
        </div>
        {role === null ? (
          <div className="auth-role-options">
            <button className="auth-role-card" onClick={() => onRoleChange('driver')}>
              <span className="auth-role-icon">
                <CarFront size={21} />
              </span>
              <b>Driver</b>
              <span>
                Search parking, view bay status, manage your profile and parking activity.
              </span>
              <strong>
                Driver sign in <ArrowUpRight size={14} />
              </strong>
            </button>
            <button className="auth-role-card" onClick={() => onRoleChange('admin')}>
              <span className="auth-role-icon admin">
                <ShieldCheck size={21} />
              </span>
              <b>Parking admin</b>
              <span>Monitor facilities, reservations, incidents, drivers and sensor health.</span>
              <strong>
                Admin sign in <ArrowUpRight size={14} />
              </strong>
            </button>
          </div>
        ) : role === 'driver' ? (
          <form className="auth-role-form" onSubmit={onDriverSubmit}>
            <span className="demo-badge">DRIVER ACCOUNT</span>
            <h2>Welcome, driver</h2>
            <div className="auth-method-switch">
              <button
                type="button"
                className={driver.method === 'email' ? 'selected' : ''}
                onClick={() => onDriverMethodChange('email')}
              >
                Email
              </button>
              <button
                type="button"
                className={driver.method === 'phone' ? 'selected' : ''}
                onClick={() => onDriverMethodChange('phone')}
              >
                Phone
              </button>
            </div>
            <label className="duration-label">
              Name
              <input
                autoComplete="name"
                required
                value={driver.name}
                onChange={(e) => onDriverChange('name', e.target.value)}
                placeholder="Your name"
              />
            </label>
            <label className="duration-label">
              Email
              <input
                type="email"
                autoComplete="email"
                required={driver.method === 'email'}
                value={driver.email}
                onChange={(e) => onDriverChange('email', e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <label className="duration-label">
              Phone number
              <input
                type="tel"
                autoComplete="tel"
                required={driver.method === 'phone'}
                value={driver.phone}
                onChange={(e) => onDriverChange('phone', e.target.value)}
                placeholder="+91 98765 43210"
              />
            </label>
            {!driver.hasSavedVehicle && (
              <>
                <label className="duration-label">
                  Car registration number
                  <input
                    autoComplete="off"
                    required
                    value={driver.vehicleRegistration}
                    onChange={(e) => onDriverChange('vehicle', e.target.value)}
                    placeholder="TN 09 BK 4521"
                  />
                </label>
                {driver.vehicleRegistration && (
                  <div
                    className={`vehicle-registration-status ${driver.vehicleRegistrationValid ? 'valid' : 'invalid'}`}
                    role="status"
                  >
                    {driver.vehicleRegistrationValid ? (
                      <>
                        <CheckCircle2 size={14} /> Valid registration format
                      </>
                    ) : (
                      <>
                        <CircleAlert size={14} /> Enter a complete Indian registration number
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            {driver.awaitingCode && (
              <label className="duration-label">
                One-time code
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={driver.code}
                  onChange={(e) => onDriverChange('code', e.target.value)}
                  placeholder="Enter the code"
                />
              </label>
            )}
            <label className="vehicle-option">
              <input
                type="checkbox"
                checked={driver.alerts}
                onChange={(e) => onDriverAlertsChange(e.target.checked)}
              />{' '}
              Enable in-browser parking reminders
            </label>
            {driver.message && (
              <div className="account-status" role="status">
                {driver.message}
              </div>
            )}
            <button className="demo-confirm" disabled={driver.busy}>
              {driver.busy
                ? 'Please wait…'
                : supabaseAuthConfigured
                  ? driver.awaitingCode
                    ? 'Verify and sign in'
                    : 'Send one-time code'
                  : 'Continue as driver'}
            </button>
            <button type="button" className="auth-back-role" onClick={() => onRoleChange(null)}>
              Choose a different account type
            </button>
          </form>
        ) : (
          <form className="auth-role-form" onSubmit={onAdminSubmit}>
            <span className="demo-badge">AUTHORIZED ADMIN</span>
            <h2>Parking admin sign in</h2>
            <label className="duration-label">
              Admin username
              <input
                autoComplete="username"
                required
                value={admin.username}
                onChange={(e) => onAdminChange('username', e.target.value)}
                placeholder="Configured on the gateway"
              />
            </label>
            <label className="duration-label">
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={admin.password}
                onChange={(e) => onAdminChange('password', e.target.value)}
                placeholder="Admin password"
              />
            </label>
            {admin.error && (
              <div className="account-status" role="alert">
                {admin.error}
              </div>
            )}
            <button className="demo-confirm" disabled={admin.busy}>
              {admin.busy ? 'Verifying…' : 'Sign in as admin'}
            </button>
            <button type="button" className="auth-back-role" onClick={() => onRoleChange(null)}>
              Choose a different account type
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

function AdminAccessView({ onBack, onSignIn }: { onBack: () => void; onSignIn: () => void }) {
  return (
    <main className="admin-page sensor-admin-page admin-access-page">
      <div className="admin-toolbar">
        <div>
          <div className="eyebrow">PARKPREDICT · RESTRICTED AREA</div>
          <h1>Administrator access</h1>
          <p>Parking operations and sensor controls are available to authorized staff only.</p>
        </div>
        <button className="back-button" onClick={onBack}>
          <ArrowLeft size={15} /> Back to parking
        </button>
      </div>
      <section className="admin-access-card">
        <span className="admin-access-icon">
          <ShieldCheck size={25} />
        </span>
        <h2>Protected parking operations</h2>
        <p>
          Sign in with the gateway administrator account to review facilities, reservations,
          incidents, drivers, activity records and sensor configuration. Driver access remains
          separate and read-only for hardware settings.
        </p>
        <button className="sensor-config-submit" onClick={onSignIn}>
          <KeyRound size={15} /> Admin sign in
        </button>
        <small>
          Credentials are verified by the shared gateway and are not stored in the browser.
        </small>
      </section>
    </main>
  );
}

function HomeView({
  sessions,
  hasActiveSession,
  sensorMode,
  sensorConnection,
  sensorBays,
  onFind,
  onPredict,
  onBookings,
  onActivity,
  onCopilot,
}: {
  sessions: number;
  hasActiveSession: boolean;
  sensorMode: 'demo' | 'live';
  sensorConnection: 'demo' | 'connecting' | 'connected' | 'disconnected' | 'error';
  sensorBays: SensorBay[];
  onFind: () => void;
  onPredict: () => void;
  onBookings: () => void;
  onActivity: () => void;
  onCopilot: () => void;
}) {
  const available = sensorBays.filter((bay) => bay.state === 'Available').length;
  const occupied = sensorBays.filter((bay) => bay.state === 'Occupied').length;
  const known = available + occupied;
  const previewBays =
    known > 0
      ? sensorBays.slice(0, SENSOR_BAY_COUNT)
      : [
          { bayId: 'A1', state: 'Available' as const },
          { bayId: 'A2', state: 'Occupied' as const },
          { bayId: 'A3', state: 'Available' as const },
          { bayId: 'A4', state: 'Occupied' as const },
        ];
  const previewAvailable = known > 0 ? available : 2;
  const previewOccupied = known > 0 ? occupied : 2;
  const liveFeed = sensorMode === 'live' && sensorConnection === 'connected' && known > 0;
  const feedLabel = liveFeed ? 'LIVE' : 'OFFLINE';
  const stateLabel = (state: SensorBay['state']) =>
    state === 'Available'
      ? 'Free'
      : state === 'Occupied'
        ? 'Occupied'
        : state === 'Stale'
          ? 'Stale'
          : 'Unknown';
  const features = [
    {
      icon: <MapPin size={19} />,
      number: '01',
      title: 'Discover nearby parking',
      copy: 'Search Pondicherry locations and compare mapped parking facilities by distance.',
      action: onFind,
      label: 'Explore the map',
    },
    {
      icon: <Radio size={19} />,
      number: '02',
      title: 'See physical bay status',
      copy: 'View four HC-SR04 bay readings processed by the ESP32 as available, occupied or unavailable.',
      action: onFind,
      label: 'Open bay status',
    },
    {
      icon: <ChartNoAxesCombined size={19} />,
      number: '03',
      title: 'Reserve and verify arrival',
      copy: 'Choose an eligible bay, receive a parking pass and confirm arrival with a four-digit PIN.',
      action: onBookings,
      label: 'Open parking passes',
    },
    {
      icon: <ParkingCircle size={19} />,
      number: '04',
      title: 'Handle parking exceptions',
      copy: 'Automatically cancel no-shows and surface reserved-bay conflicts for the administrator.',
      action: onActivity,
      label: 'Review activity',
    },
    {
      icon: <Clock3 size={19} />,
      number: '05',
      title: 'Plan with a forecast',
      copy: 'Review data-driven occupancy estimates that remain clearly separated from live sensor readings.',
      action: onPredict,
      label: 'View forecast',
    },
    {
      icon: <Sparkles size={19} />,
      number: '06',
      title: 'Ask ParkPilot',
      copy: 'Ask about current parking, reservations, passes and forecasts using the data already in ParkPredict.',
      action: onCopilot,
      label: 'Ask a question',
    },
  ];
  return (
    <main className="home-page landing-page project-home">
      <section className="project-hero">
        <div className="project-hero-copy">
          <span className="project-kicker">
            <i /> PARKPREDICT <span> / </span> AI-POWERED HYBRID PARKING
          </span>
          <h1>
            From live bay sensing <em>to verified parking.</em>
          </h1>
          <p>
            Find parking across Pondicherry, check current bay availability, reserve an eligible
            space and manage your complete parking journey in one place.
          </p>
          <div className="project-hero-actions">
            <button className="project-primary" onClick={onFind}>
              <MapPin size={17} /> Find parking <ArrowUpRight size={15} />
            </button>
            <button className="project-secondary" onClick={onBookings}>
              View parking passes <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
        <aside className="project-snapshot" aria-label="Parking sensor status">
          <div className="snapshot-heading">
            <div>
              <span className="snapshot-overline">PARKING AVAILABILITY</span>
              <h2>SMVMCH Hospital Parking</h2>
            </div>
            <span className={'snapshot-source ' + (!liveFeed ? 'sample' : '')}>
              <i />
              {feedLabel}
            </span>
          </div>
          <div className="snapshot-counts">
            <div>
              <span>Available now</span>
              <b>{previewAvailable}</b>
            </div>
            <div>
              <span>Occupied</span>
              <b>{previewOccupied}</b>
            </div>
            <div>
              <span>Bays reporting</span>
              <b>{(liveFeed ? known : 0) + '/' + SENSOR_BAY_COUNT}</b>
            </div>
          </div>
          <div className="snapshot-bays">
            {previewBays.map((bay) => (
              <div
                className={'snapshot-bay state-' + bay.state.toLowerCase()}
                key={'home-preview:' + bay.bayId}
              >
                <span className="snapshot-bay-light" />
                <b>{bay.bayId}</b>
                <small>{stateLabel(bay.state)}</small>
              </div>
            ))}
          </div>
          <div className="snapshot-caption">
            <span>{liveFeed ? 'Live parking availability' : 'Live occupancy unavailable'}</span>
            <button onClick={onFind}>
              Open parking map <ArrowUpRight size={13} />
            </button>
          </div>
        </aside>
        <div className="project-hero-bottom">
          <span>SEARCH</span>
          <i />
          <span>SENSE</span>
          <i />
          <span>RESERVE</span>
        </div>
      </section>
      <section className="project-section project-capabilities" id="project-capabilities">
        <div className="project-section-heading">
          <div>
            <span className="project-section-kicker">WHAT YOU CAN DO</span>
            <h2>One clear flow from search to parking.</h2>
          </div>
          <p>
            A hybrid workflow that keeps physical occupancy and application-managed reservations as
            separate, verifiable facts.
          </p>
        </div>
        <div className="project-feature-grid">
          {features.map((feature) => (
            <article className="project-feature-card" key={feature.number}>
              <span className="project-feature-number">{feature.number}</span>
              <span className="project-feature-icon">{feature.icon}</span>
              <h3>{feature.title}</h3>
              <p>{feature.copy}</p>
              <button onClick={feature.action}>
                {feature.label}
                <ArrowUpRight size={14} />
              </button>
            </article>
          ))}
        </div>
      </section>
      <section className="project-flow" id="project-flow">
        <div className="project-flow-intro">
          <span className="project-section-kicker">HOW PARKPREDICT WORKS</span>
          <h2>From destination search to a verified parking session.</h2>
          <p>
            Live occupancy is shown only when the connected facility reports fresh sensor data;
            uncertain and stale readings are never advertised as free.
          </p>
          <button onClick={onFind}>
            Start a search <ArrowUpRight size={14} />
          </button>
        </div>
        <div className="project-flow-steps">
          <article>
            <span>01</span>
            <div>
              <b>Choose a destination</b>
              <small>Search by place name or use your current location.</small>
            </div>
            <MapPin size={18} />
          </article>
          <article>
            <span>02</span>
            <div>
              <b>Compare nearby facilities</b>
              <small>See mapped listings, distance, and any reported bay readings.</small>
            </div>
            <Radio size={18} />
          </article>
          <article>
            <span>03</span>
            <div>
              <b>Reserve, verify and complete</b>
              <small>
                Create a pass, check in with the arrival PIN, extend if allowed and complete the
                session.
              </small>
            </div>
            <Navigation size={18} />
          </article>
        </div>
      </section>
      <section className="project-data-note">
        <ShieldCheck size={19} />
        <div>
          <b>Clear data, clear expectations</b>
          <p>
            OpenStreetMap provides mapped parking discovery. Only sensor-equipped facilities can
            provide live bay occupancy. Forecasts are estimates, while reservations, account
            activity and administrator logs are stored on this installation.
          </p>
        </div>
      </section>
      <footer className="project-footer">
        <div className="project-footer-main">
          <div className="project-footer-brand">
            <button
              className="project-footer-logo"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <span className="brand-mark">
                <ParkingCircle size={20} />
              </span>
              <span>
                ParkPredict<span className="brand-dot">.</span>
              </span>
            </button>
            <p>
              Smart parking discovery, availability prediction, reservation and journey management.
            </p>
            <span>
              <MapPin size={14} /> Pondicherry
            </span>
          </div>
          <div className="project-footer-links">
            <b>DISCOVER</b>
            <button onClick={onFind}>Find parking</button>
            <button onClick={onPredict}>Availability forecast</button>
            <button onClick={onCopilot}>Parking copilot</button>
          </div>
          <div className="project-footer-links">
            <b>YOUR PARKING</b>
            <button onClick={onBookings}>Reservations</button>
            <button onClick={onActivity}>Parking history</button>
            <span>
              {hasActiveSession
                ? 'Parking timer is active'
                : sessions + ' saved session' + (sessions === 1 ? '' : 's')}
            </span>
          </div>
          <div className="project-footer-note">
            <span className="project-section-kicker">ABOUT PARKPREDICT</span>
            <p>
              Parking availability, predictive planning, verified reservations, ParkPilot guidance
              and administrator oversight in one connected platform.
            </p>
            <span>
              <ShieldCheck size={14} /> Sensor readings are labelled offline or live.
            </span>
          </div>
        </div>
        <div className="project-footer-bottom">
          <span>ParkPredict · AI-Powered Hybrid Parking Prediction System</span>
          <span>Map data © OpenStreetMap contributors</span>
        </div>
      </footer>
    </main>
  );
}
function BookingsView({
  bookings,
  sessions,
  now,
  onCancel,
  onModify,
  onFind,
  onActivity,
  onViewPass,
  onNavigate,
  onCheckIn,
  onEndBooking,
  onExtendBooking,
}: {
  bookings: DemoBooking[];
  sessions: ParkingSession[];
  now: number;
  onCancel: (id: string, reason: string) => void;
  onModify: (id: string) => void;
  onFind: () => void;
  onActivity: () => void;
  onViewPass: (id: string) => void;
  onNavigate: (id: string) => void;
  onCheckIn: (id: string, pin: string) => boolean;
  onEndBooking: (id: string) => 'completed' | 'pending' | 'missing';
  onExtendBooking: (id: string) => void;
}) {
  const [tab, setTab] = useState<'upcoming' | 'active' | 'completed' | 'cancelled'>(() => {
    if (
      bookings.some(
        (booking) => booking.status === 'upcoming' && booking.arrivalStatus === 'checked-in',
      ) ||
      sessions.some((session) => !session.endedAt)
    )
      return 'active';
    if (
      bookings.some(
        (booking) => booking.status === 'upcoming' && booking.arrivalStatus === 'pending',
      )
    )
      return 'upcoming';
    if (
      bookings.some(
        (booking) => booking.status === 'completed' || booking.arrivalStatus === 'completed',
      ) ||
      sessions.some((session) => Boolean(session.endedAt))
    )
      return 'completed';
    return 'upcoming';
  });
  const [pins, setPins] = useState<Record<string, string>>({});
  const [cancellationReasons, setCancellationReasons] = useState<Record<string, string>>({});
  const upcoming = bookings.filter((b) => b.status === 'upcoming' && b.arrivalStatus === 'pending');
  const activeBookings = bookings.filter(
    (b) => b.status === 'upcoming' && b.arrivalStatus === 'checked-in',
  );
  const completedBookings = bookings.filter(
    (b) => b.status === 'completed' || b.arrivalStatus === 'completed',
  );
  const cancelled = bookings.filter((b) => b.status === 'cancelled' || b.status === 'no-show');
  const activeSessions = sessions.filter((s) => !s.endedAt),
    completedSessions = sessions.filter((s) => Boolean(s.endedAt));
  const count =
    tab === 'upcoming'
      ? upcoming.length
      : tab === 'active'
        ? activeBookings.length + activeSessions.length
        : tab === 'completed'
          ? completedBookings.length + completedSessions.length
          : cancelled.length;
  const passList =
    tab === 'upcoming'
      ? upcoming
      : tab === 'active'
        ? activeBookings
        : tab === 'completed'
          ? completedBookings
          : cancelled;
  const sessionList =
    tab === 'active' ? activeSessions : tab === 'completed' ? completedSessions : [];
  const previousLifecycleCounts = useRef({
    active: activeBookings.length,
    completed: completedBookings.length,
  });
  useEffect(() => {
    const previous = previousLifecycleCounts.current;
    if (
      tab === 'active' &&
      previous.active > activeBookings.length &&
      completedBookings.length > previous.completed
    )
      setTab('completed');
    previousLifecycleCounts.current = {
      active: activeBookings.length,
      completed: completedBookings.length,
    };
  }, [activeBookings.length, completedBookings.length, tab]);
  const verifyPin = (bookingId: string) => {
    const value = pins[bookingId] || '';
    if (onCheckIn(bookingId, value)) {
      setPins((values) => ({ ...values, [bookingId]: '' }));
      setTab('active');
    }
  };
  return (
    <main className="bookings-page">
      <div className="bookings-toolbar">
        <div>
          <h1>Parking passes</h1>
          <p>Upcoming reservations, active parking and completed stays.</p>
        </div>
      </div>
      <div className="booking-tabs">
        <button className={tab === 'upcoming' ? 'selected' : ''} onClick={() => setTab('upcoming')}>
          Upcoming <span>{upcoming.length}</span>
        </button>
        <button className={tab === 'active' ? 'selected' : ''} onClick={() => setTab('active')}>
          Active <span>{activeBookings.length + activeSessions.length}</span>
        </button>
        <button
          className={tab === 'completed' ? 'selected' : ''}
          onClick={() => setTab('completed')}
        >
          Completed <span>{completedBookings.length + completedSessions.length}</span>
        </button>
        <button
          className={tab === 'cancelled' ? 'selected' : ''}
          onClick={() => setTab('cancelled')}
        >
          Closed <span>{cancelled.length}</span>
        </button>
      </div>
      {passList.map((b) => {
        const isActive = b.status === 'upcoming' && b.arrivalStatus === 'checked-in';
        const isCompleted = b.status === 'completed' || b.arrivalStatus === 'completed';
        const start = Date.parse(b.scheduledStart),
          end = Date.parse(b.parkingEndsAt || b.scheduledEnd);
        const arrivalDeadline = start + ARRIVAL_GRACE_MINUTES * 60_000;
        const checkInOpen = now >= start - ARRIVAL_EARLY_MINUTES * 60_000 && now <= arrivalDeadline;
        const early = now < start - ARRIVAL_EARLY_MINUTES * 60_000;
        const overtimeMinutes = Math.max(0, Math.ceil((now - end) / 60_000));
        const lastReassignment = b.reassignmentHistory?.[b.reassignmentHistory.length - 1];
        const statusLabel =
          b.status === 'no-show'
            ? 'NO SHOW'
            : b.status === 'cancelled'
              ? 'CANCELLED'
              : isCompleted
                ? 'COMPLETED'
                : b.operationalStatus === 'overstay'
                  ? 'OVERSTAY'
                  : b.operationalStatus === 'exit-requested'
                    ? 'WAITING FOR VEHICLE EXIT'
                    : b.operationalStatus === 'verification-pending'
                      ? 'SENSOR VERIFICATION'
                      : isActive
                        ? 'PARKING ACTIVE'
                        : b.operationalStatus === 'reassigned'
                          ? 'BAY REASSIGNED'
                          : b.operationalStatus === 'conflict'
                            ? 'OPERATOR ASSISTANCE'
                            : 'RESERVED';
        return (
          <article className={`booking-card operation-${b.operationalStatus}`} key={b.id}>
            <div className="booking-card-head">
              <span
                className={`booking-operation-badge ${isActive ? 'checked-in' : isCompleted ? 'completed' : b.operationalStatus}`}
              >
                {statusLabel}
              </span>
              <span>
                {new Date(b.scheduledStart).toLocaleDateString([], {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            </div>
            {b.notificationMessage && (
              <div className="booking-conflict-notice" role="alert">
                <CircleAlert size={18} />
                <div>
                  <b>Reserved bay occupied</b>
                  <span>{b.notificationMessage}</span>
                </div>
              </div>
            )}
            {b.operationalStatus === 'overstay' && (
              <div className="booking-overstay-notice" role="alert">
                <CircleAlert size={18} />
                <div>
                  <b>Reserved time has ended</b>
                  <span>
                    The bay remains occupied. Remove the vehicle or extend the session if the next
                    time slot is free.
                  </span>
                </div>
              </div>
            )}
            {(b.operationalStatus === 'exit-requested' ||
              b.operationalStatus === 'verification-pending') && (
              <div className="booking-exit-notice">
                <Radio size={17} />
                <div>
                  <b>
                    {b.operationalStatus === 'exit-requested'
                      ? 'Vehicle still detected'
                      : 'Waiting for a reliable sensor reading'}
                  </b>
                  <span>
                    The booking will complete only after the bay sensor reports it clear for five
                    seconds.
                  </span>
                </div>
              </div>
            )}
            <h2>{b.facility}</h2>
            <p>
              {DEMO_LOTS.find((lot) => lot.id === b.lotId)?.tags['addr:street'] || 'Puducherry'},
              Puducherry
            </p>
            {isActive && (
              <div
                className={`booking-countdown ${now > end ? 'countdown-overstay' : ''}`}
                role="timer"
                aria-live="polite"
              >
                <span>
                  <small>{now > end ? 'TIME OVER' : 'TIME REMAINING'}</small>
                  <strong>
                    {now > end ? `+${overtimeMinutes} min` : countdownLabel(b.parkingEndsAt, now)}
                  </strong>
                </span>
                <span>
                  <small>{now > end ? 'SCHEDULED END' : 'PARKING ENDS'}</small>
                  <b>
                    {new Date(end).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </b>
                </span>
              </div>
            )}
            <div className="booking-facts">
              <span>
                <small>RESERVED TIME</small>
                <b>
                  {new Date(b.scheduledStart).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </b>
              </span>
              <span>
                <small>DURATION</small>
                <b>{durationLabel(b.duration)}</b>
              </span>
              <span>
                <small>
                  {b.originalBay && b.originalBay !== b.bay ? 'NEW BAY' : 'ASSIGNED BAY'}
                </small>
                <b>{b.bay || 'Not assigned'}</b>
                {b.originalBay && b.originalBay !== b.bay && <em>Previously {b.originalBay}</em>}
              </span>
            </div>
            <div className="booking-reference">
              Booking reference <b>{b.reference}</b>
              {b.arrivalStatus === 'pending' && b.status === 'upcoming' && (
                <span>
                  Arrival PIN <strong>{b.pin}</strong>
                </span>
              )}
              <span>{b.vehicle}</span>
              {isCompleted && b.completionReason && (
                <span>
                  {b.completionReason === 'sensor-cleared'
                    ? 'Departure verified by bay sensor'
                    : 'Completed without connected sensor verification'}
                </span>
              )}
              {b.status === 'cancelled' && b.cancellationReason && (
                <span>Cancellation reason: {b.cancellationReason}</span>
              )}
              {lastReassignment && (
                <span>
                  Reassignment: {lastReassignment.fromBay} →{' '}
                  {lastReassignment.toBay || 'operator review'} · {lastReassignment.reason}
                </span>
              )}
            </div>
            {b.status === 'upcoming' && b.arrivalStatus === 'pending' && (
              <section className="arrival-verification">
                <div>
                  <KeyRound size={17} />
                  <span>
                    <b>
                      {early
                        ? 'Check-in is not open yet'
                        : checkInOpen
                          ? 'Confirm you parked with your PIN'
                          : 'Arrival window closed'}
                    </b>
                    <small>
                      {early
                        ? `Check-in available in ${countdownLabel(new Date(start - ARRIVAL_EARLY_MINUTES * 60_000).toISOString(), now)}.`
                        : checkInOpen
                          ? `Enter the four-digit PIN. Auto-cancellation in ${countdownLabel(new Date(arrivalDeadline).toISOString(), now)} if you do not check in.`
                          : `The ${ARRIVAL_GRACE_MINUTES}-minute arrival grace period has ended.`}
                    </small>
                  </span>
                </div>
                <div className="booking-pin-entry">
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={4}
                    value={pins[b.id] || ''}
                    onChange={(event) =>
                      setPins((values) => ({
                        ...values,
                        [b.id]: event.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    placeholder="4-digit PIN"
                    aria-label={`Four-digit PIN for booking ${b.reference}`}
                    disabled={!checkInOpen}
                  />
                  <button
                    onClick={() => verifyPin(b.id)}
                    disabled={!checkInOpen || (pins[b.id] || '').length !== 4}
                  >
                    I've parked
                  </button>
                </div>
              </section>
            )}
            {isActive && (
              <div className="checked-in-confirmation">
                <CheckCircle2 size={17} />
                <span>
                  <b>Parking confirmed with booking PIN</b>
                  <small>
                    {b.exitRequestedAt
                      ? 'Exit requested; sensor confirmation is pending.'
                      : `Checked in ${b.checkedInAt ? new Date(b.checkedInAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'now'}. The bay sensor remains authoritative for departure.`}
                  </small>
                </span>
              </div>
            )}
            <div className="booking-actions">
              <button className="outline-button" onClick={() => onViewPass(b.id)}>
                <ParkingCircle size={14} /> Pass
              </button>
              <button className="outline-button" onClick={() => onNavigate(b.id)}>
                <Navigation size={14} /> Directions
              </button>
              {isActive && (
                <button
                  className="outline-button extend-booking-button"
                  onClick={() => onExtendBooking(b.id)}
                >
                  Extend parking +15 min
                </button>
              )}
              {isActive && (
                <button
                  className="end-booking-button"
                  onClick={() => {
                    if (onEndBooking(b.id) === 'completed') setTab('completed');
                  }}
                >
                  I’m leaving
                </button>
              )}
              {b.status === 'upcoming' && b.arrivalStatus === 'pending' && (
                <>
                  <button className="outline-button" onClick={() => onModify(b.id)}>
                    Modify
                  </button>
                  <select
                    className="booking-cancel-reason"
                    value={cancellationReasons[b.id] || 'Plans changed'}
                    aria-label={`Cancellation reason for ${b.reference}`}
                    onChange={(event) =>
                      setCancellationReasons((items) => ({
                        ...items,
                        [b.id]: event.target.value,
                      }))
                    }
                  >
                    <option>Plans changed</option>
                    <option>Arrival time changed</option>
                    <option>Wrong facility or bay</option>
                    <option>Vehicle unavailable</option>
                  </select>
                  <button
                    className="cancel-booking"
                    onClick={() => onCancel(b.id, cancellationReasons[b.id] || 'Plans changed')}
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </article>
        );
      })}
      {sessionList.map((session) => (
        <article className="booking-card session-booking-card" key={session.id}>
          <div className="booking-card-head">
            <span className={session.demo ? 'demo-badge' : 'session-badge'}>
              {session.endedAt
                ? 'COMPLETED TIMER'
                : session.demo
                  ? 'PARKING TIMER'
                  : 'SELF-REPORTED TIMER'}
            </span>
            <span>
              {new Date(session.startedAt).toLocaleDateString([], {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          </div>
          <h2>{session.facility}</h2>
          <p>{session.area}</p>
          <div className="booking-facts">
            <span>
              <small>VEHICLE</small>
              <b>{session.vehicle}</b>
            </span>
            <span>
              <small>STARTED</small>
              <b>
                {new Date(session.startedAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </b>
            </span>
            <span>
              <small>DURATION</small>
              <b>
                {session.endedAt
                  ? elapsedLabel(session.startedAt, session.endedAt)
                  : elapsedLabel(session.startedAt)}
              </b>
            </span>
          </div>
          <div className="booking-actions">
            <button className="outline-button" onClick={onActivity}>
              <Clock3 size={14} /> Manage timer
            </button>
          </div>
        </article>
      ))}
      {!count && (
        <div className="booking-empty">
          <span className="home-quick-icon">
            <ParkingCircle size={21} />
          </span>
          <h2>
            {tab === 'upcoming'
              ? 'No upcoming passes'
              : tab === 'active'
                ? 'No active parking'
                : tab === 'completed'
                  ? 'No completed parking'
                  : 'No closed passes'}
          </h2>
          <p>
            {tab === 'upcoming'
              ? 'Create a reservation for now or a future arrival time.'
              : tab === 'active'
                ? 'Check in during the arrival window to start a parking session.'
                : 'Parking records saved on this device will appear here.'}
          </p>
          <button
            className="home-primary"
            onClick={tab === 'active' || tab === 'completed' ? onActivity : onFind}
          >
            {tab === 'active' || tab === 'completed' ? 'Open parking history' : 'Find parking'}{' '}
            <ArrowUpRight size={14} />
          </button>
        </div>
      )}
    </main>
  );
}
function InsightsView({
  places,
  origin,
  radiusKm,
  now,
  available,
  sensorBays,
  sensorFacilityIds,
  hardwareFacilityId,
  sensorMode,
  sensorConnection,
  onBack,
  onSelect,
}: {
  places: Place[];
  origin: Point;
  radiusKm: number;
  now: number;
  available: number;
  sensorBays: ReturnType<typeof useSensorFeed>['bays'];
  sensorFacilityIds: string[];
  hardwareFacilityId: string;
  sensorMode: 'demo' | 'live';
  sensorConnection: ReturnType<typeof useSensorFeed>['connection'];
  onBack: () => void;
  onSelect: (id: string) => void;
}) {
  const fallbackPlaces = [...DEMO_LOTS, ...PUDUCHERRY_CAR_PARKS]
    .map((place) => ({ ...place, distance: distanceKm(origin, place) }))
    .filter((place) => place.distance <= radiusKm)
    .sort((a, b) => a.distance - b.distance);
  const predictionPlaces = places.length ? places : fallbackPlaces;
  const toLocalInput = (date: Date) => {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  };
  const [targetValue, setTargetValue] = useState(() => toLocalInput(new Date()));
  const [targetError, setTargetError] = useState('');
  const [lotId, setLotId] = useState(() => {
    const saved = sessionStorage.getItem('parkpredict_forecast_lot_v1');
    return (
      predictionPlaces.find((place) => place.id === saved)?.id ||
      predictionPlaces.find((place) => place.id === DEMO_LOT.id)?.id ||
      predictionPlaces[0]?.id ||
      DEMO_LOT.id
    );
  });
  useEffect(() => {
    if (!predictionPlaces.some((place) => place.id === lotId)) {
      setLotId(
        predictionPlaces.find((place) => place.id === DEMO_LOT.id)?.id ||
          predictionPlaces[0]?.id ||
          DEMO_LOT.id,
      );
      return;
    }
    sessionStorage.setItem('parkpredict_forecast_lot_v1', lotId);
  }, [lotId, predictionPlaces]);
  const target = new Date(targetValue);
  const ranked = rankParkingLots(
    predictionPlaces.map((p) => {
      const isSensorLot = sensorFacilityIds.includes(p.id);
      const readings = isSensorLot
        ? sensorBays.filter((bay) => bay.facilityId === hardwareFacilityId)
        : [];
      const expectedBays = isSensorLot ? SENSOR_BAY_COUNT : 0;
      const readingsReliable =
        sensorMode === 'live' && sensorConnection === 'connected' && expectedBays > 0
          ? readings.length === expectedBays &&
            readings.every((bay) => bay.state === 'Available' || bay.state === 'Occupied')
          : sensorMode === 'live' &&
            sensorConnection === 'connected' &&
            readings.length > 0 &&
            readings.every((bay) => bay.state === 'Available' || bay.state === 'Occupied');
      const sensorFree = readingsReliable
        ? readings.filter((bay) => bay.state === 'Available').length
        : null;
      const listedRate = Number(p.tags.hourly_rate);
      return {
        id: p.id,
        name: p.name,
        lat: p.lat,
        lon: p.lon,
        distanceKm: p.distance,
        capacity: expectedBays || Number(p.tags.capacity) || undefined,
        available: readings.length && readingsReliable ? sensorFree : null,
        hourlyRate: Number.isFinite(listedRate) && listedRate >= 0 ? listedRate : null,
        amenities: amenity(p.tags),
        tags: p.tags,
      };
    }),
    origin,
    { needsEv: false, needsAccessible: false, target },
  );
  const selectedLot =
    ranked.find((lot) => lot.id === lotId) ||
    ranked.find((lot) => lot.id === DEMO_LOT.id) ||
    ranked[0];
  const currentSensorBays =
    selectedLot && sensorFacilityIds.includes(selectedLot.id)
      ? sensorBays.filter((bay) => bay.facilityId === hardwareFacilityId)
      : [];
  const sensorCoverage = currentSensorBays.filter(
    (bay) => bay.state === 'Available' || bay.state === 'Occupied',
  ).length;
  const currentSensorFree = currentSensorBays.filter((bay) => bay.state === 'Available').length;
  const hasKnownCapacity = Number(selectedLot?.capacity) > 0;
  const forecast =
    selectedLot?.forecast ||
    predictAvailability({ lotId: 'sample', capacity: 18, currentAvailable: available, target });
  const dateLabel = target.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const weekend = target.getDay() === 0 || target.getDay() === 6;
  return (
    <main className="insights-page">
      <div className="insights-toolbar">
        <div>
          <div className="eyebrow">PARKING INTELLIGENCE · LIVE + ESTIMATE</div>
          <h1>Live availability &amp; forecast</h1>
          <p>
            Use current bay readings to see what is open now, then compare a time-of-day estimate
            before you leave.
          </p>
        </div>
        <button className="back-button" onClick={onBack}>
          ← Find parking
        </button>
      </div>
      <div className="insights-note">
        <TrendingUp size={17} />
        <span>Forecasts are planning estimates, not guaranteed availability.</span>
      </div>
      <section className="forecast-panel">
        <div className="prediction-controls">
          <label>
            Parking area
            <select value={selectedLot?.id || ''} onChange={(e) => setLotId(e.target.value)}>
              {ranked.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  {lot.name}
                  {sensorFacilityIds.includes(lot.id)
                    ? ' · sensor lot'
                    : lot.id.startsWith('demo:')
                      ? ' · parking area'
                      : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Arrival date &amp; time
            <input
              type="datetime-local"
              min={toLocalInput(new Date())}
              value={targetValue}
              onChange={(e) => {
                if (!e.target.value) return;
                if (Date.parse(e.target.value) < now - 60_000) {
                  setTargetError('Choose the current time or a future arrival time.');
                  return;
                }
                setTargetError('');
                setTargetValue(e.target.value);
              }}
              aria-invalid={Boolean(targetError)}
            />
            {targetError && <small className="field-error">{targetError}</small>}
          </label>
          <button
            type="button"
            className="prediction-now-button"
            onClick={() => {
              setTargetError('');
              setTargetValue(toLocalInput(new Date(now)));
            }}
          >
            Use current time
          </button>
          <span className="prediction-location">
            <MapPin size={15} />
            {origin.label || 'Puducherry'} · Pondicherry time{' '}
            {new Date(now).toLocaleTimeString('en-IN', {
              hour: 'numeric',
              minute: '2-digit',
              second: '2-digit',
              timeZone: 'Asia/Kolkata',
            })}
          </span>
        </div>
        <div
          className={`forecast-current ${selectedLot && sensorFacilityIds.includes(selectedLot.id) ? 'sensor-current' : 'sample-current'}`}
        >
          <span className="current-status-dot" />
          <div>
            <b>
              {selectedLot && sensorFacilityIds.includes(selectedLot.id)
                ? sensorMode !== 'live' || sensorConnection !== 'connected'
                  ? 'Live count unavailable'
                  : sensorCoverage === SENSOR_BAY_COUNT
                    ? `${currentSensorFree} of ${SENSOR_BAY_COUNT} bays open now`
                    : `Live count unknown · ${sensorCoverage}/${SENSOR_BAY_COUNT} bays reporting`
                : 'Live bay availability unavailable'}
            </b>
            <span>
              {selectedLot && sensorFacilityIds.includes(selectedLot.id)
                ? sensorMode !== 'live' || sensorConnection !== 'connected'
                  ? 'Offline · live occupancy unavailable'
                  : 'ESP32 sensor feed · updates when bay messages arrive'
                : 'Mapped facility · no connected bay sensors'}
            </span>
          </div>
        </div>
        <div className="forecast-panel-head">
          <div>
            <span className="demo-badge">
              {selectedLot?.id.startsWith('demo:') ? 'PLANNING ESTIMATE' : 'HISTORICAL PATTERN'}
            </span>
            <h2>{forecast.adviceHeadline}</h2>
            <p>
              {selectedLot?.name || 'No parking listings in this search'} · arrival{' '}
              {target.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
            </p>
          </div>
          <div className="forecast-confidence">
            <b>Estimate</b>
            <span>unvalidated estimate</span>
          </div>
        </div>
        <div className="forecast-stats">
          <article>
            <b>{forecast.predictedOccupancyPct}%</b>
            <span>predicted occupancy</span>
          </article>
          <article>
            <b>{hasKnownCapacity ? forecast.predictedAvailableSpots : 'Not available'}</b>
            <span>
              {hasKnownCapacity ? 'predicted spaces at arrival' : 'capacity is not published'}
            </span>
          </article>
          <article>
            <b>{forecast.bestParkingWindow}</b>
            <span>best forecast window · local time</span>
          </article>
        </div>
        <div
          className="forecast-chart"
          role="img"
          aria-label="24 hour predicted parking occupancy chart"
        >
          {forecast.hourlyCurve.map((hour, i) => (
            <div
              className="forecast-bar-col"
              key={hour.time}
              title={
                new Date(hour.time).toLocaleTimeString([], { hour: 'numeric' }) +
                ': ' +
                hour.occupancyPct +
                '% predicted occupancy' +
                (hasKnownCapacity ? `; ${hour.availableSpots} available` : '')
              }
            >
              <span
                className={
                  hour.occupancyPct > 88
                    ? 'bar-critical'
                    : hour.occupancyPct > 75
                      ? 'bar-crowded'
                      : hour.occupancyPct >= 60
                        ? 'bar-moderate'
                        : 'bar-optimal'
                }
                style={{ height: hour.occupancyPct + '%' }}
              />
              <small>
                {i % 3 === 0 ? new Date(hour.time).toLocaleTimeString([], { hour: 'numeric' }) : ''}
              </small>
            </div>
          ))}
        </div>
        <div className="forecast-legend">
          <span>
            <i className="legend-optimal" />
            Under 60%
          </span>
          <span>
            <i className="legend-moderate" />
            60–75%
          </span>
          <span>
            <i className="legend-crowded" />
            75–88%
          </span>
          <span>
            <i className="legend-critical" />
            Over 88%
          </span>
        </div>
        <p className="forecast-method">
          {selectedLot &&
          sensorFacilityIds.includes(selectedLot.id) &&
          sensorMode === 'live' &&
          sensorConnection === 'connected' &&
          sensorCoverage === SENSOR_BAY_COUNT
            ? `Current occupancy uses all ${SENSOR_BAY_COUNT} fresh bay readings. Future values combine this live baseline with the ${weekend ? 'weekend' : 'weekday'} time pattern.`
            : 'A planning estimate is shown until complete live sensor readings are available.'}
        </p>
      </section>
      <section className="forecast-validation-card" aria-label="Forecast validation status">
        <div>
          <div className="eyebrow">MODEL VALIDATION</div>
          <h2>Accuracy is not yet established</h2>
          <p>
            The forecast combines time-based demand patterns with current occupancy whenever fresh
            sensor readings are available. Accuracy metrics will appear after enough timestamped bay
            observations have been collected and validated.
          </p>
        </div>
        <span>
          <small>MAE</small>
          <b>Not available</b>
        </span>
        <span>
          <small>VALIDATED DATASET</small>
          <b>Not collected</b>
        </span>
        <span>
          <small>CURRENT METHOD</small>
          <b>Rule-based estimate</b>
        </span>
      </section>
      <section className="recommendation-panel">
        <div className="recommendation-title">
          <div>
            <div className="eyebrow">100-POINT SCORING MODEL · {dateLabel}</div>
            <h2>Recommended parking</h2>
          </div>
          <span>{ranked.length} options</span>
        </div>
        {ranked.length ? (
          ranked.map((lot, i) => (
            <article className="ranked-lot" key={lot.id}>
              <span className="rank-number">{String(i + 1).padStart(2, '0')}</span>
              <div className="ranked-lot-main">
                <b>{lot.name}</b>
                <span>{lot.reasons.join(' · ')}</span>
                <div className="rank-badges">
                  {lot.badges.map((b) => (
                    <i key={b}>{b}</i>
                  ))}
                </div>
              </div>
              <div className="rank-score">
                <b>{lot.score}</b>
                <span>score</span>
              </div>
              <button className="outline-button" onClick={() => onSelect(lot.id)}>
                View lot
              </button>
            </article>
          ))
        ) : (
          <div className="history-empty">
            No places available to rank yet. Madhagadipet parking areas are shown once search is
            started.
          </div>
        )}
        <div className="score-breakdown">
          <span>Distance 25</span>
          <span>Current spaces 20</span>
          <span>Forecast 25</span>
          <span>Live data reliability 15</span>
          <span>Preferences 15</span>
        </div>
        <p className="forecast-method">
          Unknown live capacity or amenities score as unavailable. Numeric space estimates appear
          only when capacity is published. Ranking helps compare listings; it cannot promise a
          space.
        </p>
      </section>
    </main>
  );
}
type SampleBay = { id: string; free: boolean };
function ParkingScene({ place, spots }: { place: Place; spots: SampleBay[] }) {
  const index = Math.max(
    0,
    DEMO_LOTS.findIndex((item) => item.id === place.id),
  );
  const themes = [
    {
      sky: '#d8b58d',
      haze: '#ebd8bd',
      facade: '#c7ad8b',
      roof: '#6e675e',
      road: '#343a39',
      mark: '#ead8a1',
      sign: '#805b36',
    },
    {
      sky: '#9ec5dd',
      haze: '#d9e6e8',
      facade: '#dad7cc',
      roof: '#647b83',
      road: '#3d4546',
      mark: '#e9df9b',
      sign: '#4b7978',
    },
    {
      sky: '#9bb79e',
      haze: '#d7ddc8',
      facade: '#e5d7b6',
      roof: '#54745d',
      road: '#3b403c',
      mark: '#eddfa0',
      sign: '#477257',
    },
    {
      sky: '#d2a37d',
      haze: '#e5c8a2',
      facade: '#d4c5ad',
      roof: '#5d5b53',
      road: '#333a39',
      mark: '#e8d98f',
      sign: '#8c593b',
    },
    {
      sky: '#a9bed2',
      haze: '#d5dce2',
      facade: '#bfc6c4',
      roof: '#535c5e',
      road: '#353a3e',
      mark: '#eddf9d',
      sign: '#45657c',
    },
    {
      sky: '#b7c8a0',
      haze: '#e3dfc1',
      facade: '#d9c7a6',
      roof: '#63735c',
      road: '#383c37',
      mark: '#efdf9a',
      sign: '#647548',
    },
    {
      sky: '#91b7c4',
      haze: '#d9e4dc',
      facade: '#d9c8af',
      roof: '#54717a',
      road: '#394243',
      mark: '#f3df9b',
      sign: '#438296',
    },
    {
      sky: '#d49c76',
      haze: '#e9c9a1',
      facade: '#e1d1b7',
      roof: '#686055',
      road: '#353b3b',
      mark: '#ecd893',
      sign: '#91633b',
    },
  ];
  const theme = themes[index % themes.length],
    uid = `scene-${index}`,
    target = spots.find((spot) => spot.free)?.id;
  const cars = ['#d8ddd7', '#67858a', '#b47d5d', '#858c91', '#d1bd80'];
  return (
    <svg
      viewBox="0 0 760 360"
      role="img"
      aria-label={`Parking layout for ${place.name}; not a live sensor view`}
    >
      <defs>
        <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={theme.sky} />
          <stop offset="1" stopColor={theme.haze} />
        </linearGradient>
        <linearGradient id={`${uid}-road`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={theme.road} />
          <stop offset="1" stopColor="#202624" />
        </linearGradient>
        <linearGradient id={`${uid}-car`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#f5f7f3" />
          <stop offset=".42" stopColor={theme.facade} />
          <stop offset="1" stopColor="#59615c" />
        </linearGradient>
        <pattern id={`${uid}-windows`} width="58" height="35" patternUnits="userSpaceOnUse">
          <rect x="7" y="6" width="34" height="18" rx="2" fill="#345457" opacity=".72" />
          <path d="M24 6v18M7 15h34" stroke="#d6ded3" strokeOpacity=".3" />
        </pattern>
        <filter id={`${uid}-shadow`} x="-.3" y="-.3" width="1.6" height="1.8">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <filter id={`${uid}-grain`}>
          <feTurbulence type="fractalNoise" baseFrequency=".72" numOctaves="2" />
          <feColorMatrix values=".2 0 0 0 .2 .2 0 0 0 .2 .2 0 0 0 .2 0 0 0 .08 0" />
        </filter>
      </defs>
      <rect width="760" height="360" fill={`url(#${uid}-sky)`} />
      <circle cx={100 + ((index * 73) % 570)} cy="58" r="27" fill="#fff5d9" opacity=".32" />
      <path d={`M0 117 L760 ${96 + (index % 3) * 11} L760 206 L0 222Z`} fill={theme.facade} />
      <path d={`M0 117 L760 ${96 + (index % 3) * 11} L760 130 L0 151Z`} fill={theme.roof} />
      <path
        d={`M${20 + (index % 4) * 6} 145 L740 122 L740 194 L20 213Z`}
        fill={`url(#${uid}-windows)`}
        opacity=".88"
      />
      <path d="M0 201L760 181V360H0Z" fill={`url(#${uid}-road)`} />
      <path d="M0 206L760 186" stroke="#fff" strokeOpacity=".24" strokeWidth="3" />
      <path d="M0 225L760 206" stroke="#f9f4e4" strokeOpacity=".16" strokeWidth="2" />
      <path d="M0 277L760 251" stroke="#d3d8d0" strokeOpacity=".22" strokeWidth="2" />
      <path d="M0 330L760 303" stroke="#141b19" strokeOpacity=".7" strokeWidth="5" />
      {Array.from({ length: SENSOR_BAY_COUNT }, (_, i) => {
        const x = 42 + i * 142 + (index % 3) * 9,
          y = 198 + i * 3;
        const chosen = spots.findIndex((spot) => spot.id === target) === i;
        return (
          <g key={spots[i]?.id || i}>
            <path
              d={`M${x} ${y} l111 -4 l31 143 l-140 8Z`}
              fill={chosen ? '#49d78a' : '#a7b2aa'}
              fillOpacity={chosen ? '.25' : '.035'}
              stroke={chosen ? '#73ffac' : theme.mark}
              strokeOpacity={chosen ? '.98' : '.82'}
              strokeWidth={chosen ? 4 : 2}
              strokeDasharray={chosen ? 'none' : '10 5'}
            />
            {spots[i] && !spots[i].free && (
              <g transform={`translate(${x + 41},${y + 33}) rotate(${-3 + (index % 5)} 32 52)`}>
                <ellipse
                  cx="37"
                  cy="103"
                  rx="39"
                  ry="12"
                  fill="#111716"
                  opacity=".72"
                  filter={`url(#${uid}-shadow)`}
                />
                <path
                  d="M9 31 Q12 19 25 15 L48 12 Q58 14 66 30 L74 42 L77 78 Q74 89 65 91 L12 91 Q4 87 4 77 L5 47Z"
                  fill={cars[(i + index) % cars.length]}
                  stroke="#e0e5de"
                  strokeOpacity=".7"
                  strokeWidth="2"
                />
                <path
                  d="M18 31 Q22 21 30 20 L47 18 Q55 20 61 32 L65 42 L14 44Z"
                  fill="#597078"
                  stroke="#d8e1dd"
                  strokeOpacity=".52"
                />
                <path
                  d="M14 49L66 47M14 70L68 68"
                  stroke="#f1f2e8"
                  strokeOpacity=".4"
                  strokeWidth="2"
                />
                <rect x="1" y="46" width="7" height="13" rx="3" fill="#fae6af" />
                <rect x="73" y="44" width="7" height="13" rx="3" fill="#f0d7a6" />
                <ellipse cx="13" cy="78" rx="7" ry="12" fill="#171b1b" />
                <ellipse cx="67" cy="77" rx="7" ry="12" fill="#171b1b" />
              </g>
            )}
            <rect
              x={x + 39}
              y={y + 116}
              width="72"
              height="23"
              rx="5"
              fill={chosen ? '#c8ffdb' : '#0a1413dd'}
              stroke={chosen ? '#74f7a4' : '#ffffff26'}
            />
            <text
              x={x + 75}
              y={y + 132}
              fill={chosen ? '#135333' : '#f3f5f1'}
              textAnchor="middle"
              fontFamily="monospace"
              fontSize="12"
              fontWeight="800"
            >
              {spots[i]?.id || `A${i + 1}`} · {spots[i]?.free ? 'FREE' : 'TAKEN'}
            </text>
            {chosen && (
              <path
                d={`M24 339 C60 325 96 319 ${x + 68} ${y + 143}`}
                fill="none"
                stroke="#85ffad"
                strokeWidth="5"
                strokeDasharray="8 7"
              />
            )}
          </g>
        );
      })}
      <rect
        width="760"
        height="360"
        filter={`url(#${uid}-grain)`}
        opacity=".22"
        pointerEvents="none"
      />
      <rect x="525" y="28" width="202" height="31" rx="4" fill={theme.sign} opacity=".92" />
      <text
        x="626"
        y="48"
        fill="#fffaf0"
        fontFamily="monospace"
        fontWeight="800"
        fontSize="12"
        textAnchor="middle"
      >
        {place.tags['addr:street'] || 'PUDUCHERRY'} · LOT {String(index + 1).padStart(2, '0')}
      </text>
      <text x="20" y="346" fill="#d3ddd5" fontFamily="monospace" fontSize="11" letterSpacing=".6">
        PARKING BAY LAYOUT
      </text>
    </svg>
  );
}
export function DemoBayLayoutModal({
  place,
  available,
  updatedAt,
  onClose,
  onDirections,
}: {
  place: Place;
  available: number;
  updatedAt: Date;
  onClose: () => void;
  onDirections: () => void;
}) {
  const lotAvailable = demoSpaces(place.id, available);
  const spots = Array.from({ length: SENSOR_BAY_COUNT }, (_, i) => ({
    id: `A${i + 1}`,
    free: lotAvailable > 0 && i < Math.ceil((lotAvailable / 18) * 8),
  }));
  return (
    <div className="demo-modal-backdrop bay-layout-backdrop" onClick={onClose}>
      <section
        className="bay-layout-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bay-layout-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bay-layout-modal-head">
          <div>
            <span className="demo-badge">PARKING BAY LAYOUT</span>
            <h2 id="bay-layout-title">Parking bay overview</h2>
            <p>
              {place.name} · illustration updated{' '}
              {updatedAt.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </p>
          </div>
          <button className="demo-modal-close" onClick={onClose} aria-label="Close bay layout">
            <X size={18} />
          </button>
        </header>
        <div className="bay-layout-stage">
          <ParkingScene place={place} spots={spots} />
          <div className="bay-layout-status">BAY AVAILABILITY</div>
          <div className="bay-layout-time">
            {updatedAt.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}{' '}
            · LOT{' '}
            {String(
              Math.max(
                0,
                DEMO_LOTS.findIndex((p) => p.id === place.id),
              ) + 1,
            ).padStart(2, '0')}
          </div>
          <div className="bay-layout-suggestion">
            {spots.find((s) => s.free)?.id
              ? `${spots.find((s) => s.free)?.id} · OPEN BAY`
              : 'NO SPACE AVAILABLE'}
          </div>
        </div>
        <div className="bay-layout-summary">
          <div>
            <b>{lotAvailable} / 18</b>
            <span>estimated spaces shown open</span>
          </div>
          <div>
            <b>{spots.find((s) => s.free)?.id || '—'}</b>
            <span>suggested bay · estimated data</span>
          </div>
          <div>
            <b>Not measured</b>
            <span>detection accuracy</span>
          </div>
        </div>
        <div className="bay-layout-disclaimer">
          Estimated availability only. This is not a live sensor reading. Confirm signs and
          availability on site.
        </div>
        <div className="bay-layout-actions">
          <button className="outline-button" onClick={onClose}>
            Back to lot
          </button>
          <button className="demo-confirm" onClick={onDirections}>
            <Navigation size={15} /> Directions to lot entrance <ArrowUpRight size={14} />
          </button>
        </div>
      </section>
    </div>
  );
}
type ParkingActivityProps = {
  sessions: ParkingSession[];
  bookings: DemoBooking[];
  now: number;
  onEnd: (id: string) => void;
  onExtend: (id: string) => void;
  onEndBooking: (id: string) => 'completed' | 'pending' | 'missing';
  onExtendBooking: (id: string) => void;
  onPasses: () => void;
  onFind: () => void;
};
function ParkingActivityView({
  sessions,
  bookings,
  now,
  onEnd,
  onExtend,
  onEndBooking,
  onExtendBooking,
  onPasses,
  onFind,
}: ParkingActivityProps) {
  const active = sessions.find((s) => !s.endedAt),
    completed = sessions.filter((s) => s.endedAt),
    activeBooking = bookings.find(
      (booking) => booking.status === 'upcoming' && booking.arrivalStatus === 'checked-in',
    ),
    completedBookings = bookings.filter(
      (booking) => booking.status === 'completed' || booking.arrivalStatus === 'completed',
    );
  const activeBookingEnd = Date.parse(
    activeBooking?.parkingEndsAt || activeBooking?.scheduledEnd || '',
  );

  return (
    <main className="activity-page">
      <div className="activity-toolbar">
        <div>
          <div className="eyebrow">PARKING ACTIVITY</div>
          <h1>Parking history</h1>
          <p>Review active timers and completed parking sessions.</p>
        </div>
        <button className="back-button" onClick={onFind}>
          ← Find parking
        </button>
      </div>
      <div className="activity-notice">
        <ShieldCheck size={17} />
        <span>
          {activeBooking
            ? 'Your PIN-confirmed reservation is the active parking session. Its completed record is synchronized with the shared gateway when connected.'
            : 'Parking timers record your activity but do not reserve a parking space. They synchronize with the shared gateway when connected.'}
        </span>
      </div>
      {activeBooking ? (
        <section className="active-parking-card">
          <div className="active-parking-head">
            <span className="active-pulse" />
            ACTIVE RESERVED PARKING <span className="session-badge">CONFIRMED</span>
          </div>
          <h2>{activeBooking.facility}</h2>
          <p>
            <MapPinned size={15} /> {activeBooking.bay || 'Assigned bay'} · {activeBooking.vehicle}
          </p>
          <div className="active-parking-stats">
            <div>
              <small>TIME REMAINING</small>
              <b>{countdownLabel(activeBooking.parkingEndsAt, now)}</b>
            </div>
            <div>
              <small>ASSIGNED BAY</small>
              <b>{activeBooking.bay || '—'}</b>
            </div>
            <div>
              <small>CONFIRMED</small>
              <b>
                {new Date(
                  activeBooking.checkedInAt || activeBooking.scheduledStart,
                ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </b>
            </div>
          </div>
          <p className="planned-end">
            Parking ends ·{' '}
            {new Date(activeBookingEnd).toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit',
            })}{' '}
            · {Math.max(0, Math.ceil((activeBookingEnd - now) / 60000))} min left
          </p>
          <div className="session-actions">
            <button className="extend-button" onClick={() => onExtendBooking(activeBooking.id)}>
              Extend 15 min
            </button>
            <button className="outline-button" onClick={onPasses}>
              Open pass
            </button>
            <button className="end-parking-button" onClick={() => onEndBooking(activeBooking.id)}>
              I’m leaving
            </button>
          </div>
          <div className="demo-disclaimer">
            This session began when the correct booking PIN was entered. In Live mode, departure is
            completed after the bay sensor reports clear.
          </div>
        </section>
      ) : active ? (
        <section className="active-parking-card">
          <div className="active-parking-head">
            <span className="active-pulse" />
            ACTIVE PARKING TIMER{' '}
            <span className={active.demo ? 'demo-badge' : 'session-badge'}>YOUR TIMER</span>
          </div>
          <h2>{active.facility}</h2>
          <p>
            <MapPinned size={15} /> {active.area}
          </p>
          <div className="active-parking-stats">
            <div>
              <small>PARKING FOR</small>
              <b>{elapsedLabel(active.startedAt, now)}</b>
            </div>
            <div>
              <small>VEHICLE</small>
              <b>{active.vehicle}</b>
            </div>
            <div>
              <small>STARTED</small>
              <b>
                {new Date(active.startedAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </b>
            </div>
          </div>
          {active.plannedEndAt && (
            <p className="planned-end">
              Planned end ·{' '}
              {new Date(active.plannedEndAt).toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
              })}{' '}
              · {Math.max(0, Math.ceil((new Date(active.plannedEndAt).getTime() - now) / 60000))}{' '}
              min left
            </p>
          )}
          <div className="session-actions">
            <button className="extend-button" onClick={() => onExtend(active.id)}>
              Extend 1 hour
            </button>
            <button className="end-parking-button" onClick={() => onEnd(active.id)}>
              End parking
            </button>
          </div>
          {active.demo && (
            <div className="demo-disclaimer">
              This self-reported timer does not confirm an on-site parking session.
            </div>
          )}
        </section>
      ) : (
        <section className="no-active-parking">
          <div className="activity-icon">
            <CircleParking size={22} />
          </div>
          <div>
            <h2>No active parking</h2>
            <p>Start a parking timer after you park to record the location and duration.</p>
            <button className="outline-button" onClick={onFind}>
              Find parking
            </button>
          </div>
        </section>
      )}
      <section className="history-section">
        <div className="history-section-head">
          <div>
            <div className="eyebrow">COMPLETED</div>
            <h2>Past sessions</h2>
          </div>
          <span>
            {completed.length + completedBookings.length}{' '}
            {completed.length + completedBookings.length === 1 ? 'session' : 'sessions'}
          </span>
        </div>
        {completed.length || completedBookings.length ? (
          <>
            {completedBookings.map((booking) => (
              <article className="history-session" key={booking.id}>
                <span className="history-marker">
                  <ParkingCircle size={16} />
                </span>
                <div className="history-session-main">
                  <b>{booking.facility}</b>
                  <span>
                    {booking.bay || 'Assigned bay'} · {booking.vehicle}
                  </span>
                  <small>
                    {new Date(booking.checkedInAt || booking.scheduledStart).toLocaleDateString(
                      [],
                      {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      },
                    )}{' '}
                    · completed{' '}
                    {new Date(
                      booking.completedAt || booking.parkingEndsAt || booking.scheduledEnd,
                    ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </small>
                </div>
                <strong>{durationLabel(booking.duration)}</strong>
              </article>
            ))}
            {completed.map((s) => (
              <article className="history-session" key={s.id}>
                <span className="history-marker">
                  <History size={16} />
                </span>
                <div className="history-session-main">
                  <b>{s.facility}</b>
                  <span>
                    {s.area} · {s.vehicle}
                  </span>
                  <small>
                    {new Date(s.startedAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}{' '}
                    ·{' '}
                    {new Date(s.startedAt).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}{' '}
                    –{' '}
                    {new Date(s.endedAt!).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </small>
                </div>
                <strong>{elapsedLabel(s.startedAt, s.endedAt)}</strong>
              </article>
            ))}
          </>
        ) : (
          <div className="history-empty">
            <History size={19} />
            <b>No completed sessions</b>
            <span>Completed reservations and parking timers will appear here.</span>
          </div>
        )}
      </section>
    </main>
  );
}
