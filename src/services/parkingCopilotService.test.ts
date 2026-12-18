import { describe, expect, it } from 'vitest';
import { answerParkingQuestion, type CopilotContext } from './parkingCopilotService';

const baseContext = (overrides: Partial<CopilotContext> = {}): CopilotContext => ({
  location: 'Puducherry, India',
  radiusKm: 0.5,
  available: 2,
  capacity: 4,
  vehicle: 'Car',
  ev: false,
  accessible: false,
  activeParking: false,
  savedSessions: 0,
  savedBookings: 0,
  mappedPlaces: 2,
  places: [],
  ...overrides,
});

describe('ParkPilot safety and reservation answers', () => {
  it('labels fallback bay values as offline rather than live', () => {
    const answer = answerParkingQuestion(
      'Which bay is free?',
      baseContext({
        sensorSummary: {
          mode: 'demo',
          available: 2,
          occupied: 2,
          total: 4,
          reporting: 4,
          connected: false,
          bays: [
            {
              bayId: 'A1',
              state: 'Available',
              distanceCm: 11,
              observedAt: new Date(0).toISOString(),
              sensorReady: false,
              deviceOnline: false,
            },
          ],
        },
      }),
    );

    expect(answer.text).toContain('offline reference');
    expect(answer.text).toContain('Live occupancy is unavailable');
    expect(answer.text).toContain('connect the ESP32');
  });

  it('never calls fallback records reporting sensors', () => {
    const answer = answerParkingQuestion(
      'Is the ESP32 live?',
      baseContext({
        sensorSummary: {
          mode: 'demo',
          available: 2,
          occupied: 2,
          total: 4,
          reporting: 4,
          connected: false,
        },
      }),
    );

    expect(answer.text).toContain('records');
    expect(answer.text).toContain('Live occupancy is unavailable');
    expect(answer.text).not.toContain('sensors are reporting');
  });

  it('does not offer ParkPredict reservations for mapped-only parking', () => {
    const answer = answerParkingQuestion(
      'Can I reserve Quai de Pondichery?',
      baseContext({
        places: [
          {
            name: 'White Town Heritage Parking',
            distanceKm: 0.1,
            pricePerHour: 35,
            free: false,
            availability: '2 of 4 bays available',
            source: 'sensor',
          },
          {
            name: 'Quai de Pondichery Parking',
            distanceKm: 0.4,
            pricePerHour: null,
            free: false,
            availability: 'Live occupancy is not published',
            source: 'mapped',
          },
        ],
      }),
    );

    expect(answer.text).toContain('cannot be reserved there');
    expect(answer.action).toBe('find');
  });

  it('offers the reservation flow for the SMVMCH sensor-model facility', () => {
    const answer = answerParkingQuestion(
      'Can I reserve SMVMCH Hospital Parking?',
      baseContext({
        location: 'Madhagadipet, Puducherry',
        places: [
          {
            name: 'SMVEC College Parking',
            distanceKm: 0.2,
            pricePerHour: 0,
            free: true,
            availability: '2 of 4 bays available',
            source: 'sensor',
          },
          {
            name: 'SMVMCH Hospital Parking',
            distanceKm: 0.7,
            pricePerHour: 0,
            free: true,
            availability: '2 of 4 bays available',
            source: 'sensor',
          },
        ],
      }),
    );

    expect(answer.text).toContain('SMVMCH Hospital Parking');
    expect(answer.text).toContain('connected four-bay facility');
    expect(answer.action).toBe('booking');
  });

  it('keeps an uncertain bay unavailable', () => {
    const answer = answerParkingQuestion(
      'Is A3 available?',
      baseContext({
        sensorSummary: {
          mode: 'live',
          available: 0,
          occupied: 0,
          uncertain: 1,
          total: 4,
          reporting: 1,
          connected: true,
          bays: [
            {
              bayId: 'A3',
              state: 'Uncertain',
              distanceCm: null,
              observedAt: new Date().toISOString(),
              sensorReady: false,
              deviceOnline: true,
            },
          ],
        },
      }),
    );

    expect(answer.text).toContain('excluded from the available count');
    expect(answer.text).toContain('cannot be selected');
  });
});
