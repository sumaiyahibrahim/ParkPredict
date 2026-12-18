import { describe, expect, it } from 'vitest';
import { predictAvailability } from './predictionEngine';

describe('predictAvailability', () => {
  it('uses fresh current occupancy exactly for a current-time forecast', () => {
    const forecast = predictAvailability({
      lotId: 'demo:smvmch',
      capacity: 4,
      currentAvailable: 2,
      target: new Date(),
    });

    expect(forecast.predictedOccupancyPct).toBe(50);
    expect(forecast.predictedAvailableSpots).toBe(2);
  });

  it('shows full occupancy when all four live bays are occupied', () => {
    const forecast = predictAvailability({
      lotId: 'demo:smvmch',
      capacity: 4,
      currentAvailable: 0,
      target: new Date(),
    });

    expect(forecast.predictedOccupancyPct).toBe(100);
    expect(forecast.predictedAvailableSpots).toBe(0);
  });
});
