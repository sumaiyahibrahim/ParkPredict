import type { DemoBooking, ParkingIncident } from './bookingOperations';

export type PlatformBundle = {
  accounts: Record<string, unknown>[];
  vehicles: Record<string, unknown>[];
  bookings: DemoBooking[];
  sessions: Record<string, unknown>[];
  incidents: ParkingIncident[];
  notifications: Record<string, unknown>[];
  auditEvents: Record<string, unknown>[];
  facilities?: Record<string, unknown>[];
  bays?: Record<string, unknown>[];
  serverTime?: string;
};

import { gatewayRoot as apiRoot } from './iot/gateway';

async function request<T>(path: string, init?: RequestInit, timeoutMs = 3500): Promise<T> {
  const root = apiRoot();
  if (!root) throw new Error('Shared gateway is not configured.');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${root}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        typeof body?.detail === 'string'
          ? body.detail
          : `Gateway request failed (${response.status}).`,
      );
    return body as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function readServerTime() {
  return request<{ serverTime: string; epochMs: number }>('/api/platform/time', undefined, 2500);
}

export async function readPlatformState(accountId: string) {
  return request<PlatformBundle>(`/api/platform/state/${encodeURIComponent(accountId)}`);
}

export async function syncPlatformState(accountId: string, bundle: PlatformBundle) {
  return request<PlatformBundle>(`/api/platform/state/${encodeURIComponent(accountId)}`, {
    method: 'POST',
    body: JSON.stringify(bundle),
  });
}

export async function deletePlatformAccount(accountId: string) {
  const root = apiRoot();
  if (!root) throw new Error('Shared gateway is not configured.');
  const response = await fetch(`${root}/api/platform/state/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
  });
  if (!response.ok && response.status !== 204) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'Account deletion failed.');
  }
}

export async function createSharedReservation(accountId: string, booking: DemoBooking) {
  return request<{ booking: DemoBooking; serverTime: string; shared: true }>(
    '/api/platform/reservations',
    { method: 'POST', body: JSON.stringify({ accountId, booking }) },
    5000,
  );
}

export async function updateSharedReservation(accountId: string, booking: DemoBooking) {
  return request<{ booking: DemoBooking; serverTime: string; shared: true }>(
    `/api/platform/reservations/${encodeURIComponent(booking.id)}`,
    { method: 'PUT', body: JSON.stringify({ accountId, booking }) },
    5000,
  );
}

export async function readAdminPlatformState(token: string) {
  return request<PlatformBundle>('/api/admin/platform-state', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function updateAdminIncident(
  token: string,
  incidentId: string,
  status: 'acknowledged' | 'resolved',
  resolutionNotes?: string,
) {
  return request<{ incident: ParkingIncident }>(
    `/api/admin/incidents/${encodeURIComponent(incidentId)}`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ status, resolutionNotes }),
    },
    5000,
  );
}
