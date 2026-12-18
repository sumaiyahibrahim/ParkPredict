import { describe, expect, it } from 'vitest';
import {
  deriveBayOperations,
  normalizeBooking,
  type DemoBooking,
  type ParkingIncident,
} from './bookingOperations';

const booking = (overrides: Partial<DemoBooking> = {}): DemoBooking => ({
  id: 'booking-1',
  reference: 'PP-TEST-1',
  facility: 'SMVEC College Parking',
  lotId: 'demo:white-town',
  bay: 'Bay A1',
  originalBay: 'Bay A1',
  vehicle: 'Car · PY01AB1234',
  duration: 1,
  total: 0,
  createdAt: '2026-10-23T04:00:00.000Z',
  scheduledStart: '2026-10-23T04:30:00.000Z',
  scheduledEnd: '2026-10-23T05:30:00.000Z',
  status: 'upcoming',
  demo: true,
  pin: '1234',
  arrivalStatus: 'pending',
  operationalStatus: 'reserved',
  ...overrides,
});

const incident = (overrides: Partial<ParkingIncident> = {}): ParkingIncident => ({
  id: 'incident-1',
  bookingId: 'booking-1',
  reference: 'PP-TEST-1',
  facility: 'demo:white-town',
  bayId: 'A1',
  detectedAt: '2026-10-23T04:35:00.000Z',
  status: 'open',
  reason: 'reserved-bay-occupied-before-check-in',
  operatorNotified: true,
  bookingHolderNotified: true,
  originalDuration: 1,
  originalPrice: 0,
  ...overrides,
});

describe('booking conflict lifecycle', () => {
  it('shows only open incidents as current bay conflicts', () => {
    const now = Date.parse('2026-10-23T04:40:00.000Z');

    expect(deriveBayOperations([booking()], [incident()], 'demo:white-town', now)).toEqual([
      { bayId: 'A1', state: 'Conflict', bookingReference: 'PP-TEST-1' },
    ]);
    expect(
      deriveBayOperations(
        [booking()],
        [incident({ status: 'resolved', resolvedAt: '2026-10-23T04:41:00.000Z' })],
        'demo:white-town',
        now,
      ),
    ).toEqual([{ bayId: 'A1', state: 'Reserved', bookingReference: 'PP-TEST-1' }]);
    expect(
      deriveBayOperations(
        [booking()],
        [incident({ status: 'acknowledged' })],
        'demo:white-town',
        now,
      ),
    ).toEqual([{ bayId: 'A1', state: 'Reserved', bookingReference: 'PP-TEST-1' }]);
  });

  it('normalizes cancelled passes as cancelled rather than conflicted', () => {
    const normalized = normalizeBooking(
      booking({
        status: 'cancelled',
        operationalStatus: 'conflict',
        incidentId: 'incident-1',
        notificationMessage: 'Old conflict',
      }),
    );

    expect(normalized?.status).toBe('cancelled');
    expect(normalized?.operationalStatus).toBe('cancelled');
  });
});
