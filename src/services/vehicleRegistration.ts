export const normalizeRegistration = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z0-9 -]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 15);

export const compactRegistration = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function isIndianRegistrationValid(value: string) {
  const compact = compactRegistration(value);
  const standardIndianPlate = /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}$/;
  const bharatSeriesPlate = /^\d{2}BH\d{4}[A-Z]{1,2}$/;
  return standardIndianPlate.test(compact) || bharatSeriesPlate.test(compact);
}

export const registrationFromVehicleLabel = (value: string) =>
  value.includes('·') ? value.split('·').slice(1).join('·').trim() : value.trim();
