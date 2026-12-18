import { describe, expect, it } from 'vitest';
import { rankParkingLots } from './recommendationEngine';

describe('rankParkingLots', () => {
  it('returns finite scores when every listed facility has a zero price', () => {
    const ranked = rankParkingLots(
      [
        { id: 'one', name: 'One', lat: 11.9, lon: 79.6, distanceKm: 0, hourlyRate: 0 },
        { id: 'two', name: 'Two', lat: 11.91, lon: 79.61, distanceKm: 0, hourlyRate: 0 },
      ],
      { lat: 11.9, lon: 79.6 },
      { target: new Date('2026-10-25T10:00:00+05:30') },
    );

    expect(ranked).toHaveLength(2);
    expect(ranked.every((lot) => Number.isFinite(lot.score))).toBe(true);
    expect(ranked.every((lot) => lot.factors.dataReliability === 0)).toBe(true);
  });

  it('keeps every score within the displayed 0 to 100 range', () => {
    const [ranked] = rankParkingLots(
      [
        {
          id: 'best',
          name: 'Best',
          lat: 11.9,
          lon: 79.6,
          distanceKm: 0,
          hourlyRate: 0,
          capacity: 4,
          available: 4,
          amenities: ['EV charging', 'Accessible'],
        },
      ],
      { lat: 11.9, lon: 79.6 },
      { needsEv: true, needsAccessible: true, target: new Date('2026-10-25T03:00:00+05:30') },
    );

    expect(ranked.score).toBeGreaterThanOrEqual(0);
    expect(ranked.score).toBeLessThanOrEqual(100);
  });
});
