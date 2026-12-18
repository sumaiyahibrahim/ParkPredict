import { describe, expect, it } from 'vitest';
import {
  isIndianRegistrationValid,
  normalizeRegistration,
  registrationFromVehicleLabel,
} from './vehicleRegistration';

describe('Indian vehicle registration validation', () => {
  it.each(['TN 09 BK 4521', 'TN09BK4521', 'PY 01 AB 1234', 'DL1CAA0001', '22 BH 1234 AA'])(
    'accepts %s',
    (value) => expect(isIndianRegistrationValid(value)).toBe(true),
  );

  it.each(['TN 4521', '123456', 'TN-XX-BK-4521', 'CAR TN09BK4521', 'TN09BK'])(
    'rejects %s',
    (value) => expect(isIndianRegistrationValid(value)).toBe(false),
  );

  it('normalizes typed plate text', () => {
    expect(normalizeRegistration('tn 09/bk 4521')).toBe('TN 09BK 4521');
  });

  it('extracts the plate from the saved vehicle label', () => {
    expect(registrationFromVehicleLabel('Car · TN 09 BK 4521')).toBe('TN 09 BK 4521');
  });
});
