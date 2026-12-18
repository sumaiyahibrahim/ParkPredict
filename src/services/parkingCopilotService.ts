export type CopilotAction =
  | 'activity'
  | 'extend'
  | 'predictions'
  | 'ev'
  | 'airport'
  | 'booking'
  | 'history'
  | 'find'
  | 'directions'
  | 'reservations'
  | 'profile';

type SensorContextBay = {
  bayId: string;
  state: 'Available' | 'Occupied' | 'Uncertain' | 'Stale';
  distanceCm: number | null;
  observedAt: string;
  sensorReady: boolean;
  deviceOnline: boolean;
};

export type CopilotPlace = {
  name: string;
  distanceKm: number;
  pricePerHour: number | null;
  free: boolean;
  availability: string;
  source: 'sensor' | 'sample' | 'mapped';
};

export type CopilotContext = {
  location: string;
  radiusKm: number;
  available: number;
  capacity: number;
  vehicle: string;
  ev: boolean;
  accessible: boolean;
  activeParking: boolean;
  savedSessions: number;
  savedBookings: number;
  mappedPlaces: number;
  selectedPlace?: string;
  sharedData?: boolean;
  reservation?: {
    reference: string;
    facility: string;
    bay?: string;
    status: string;
    scheduledStart: string;
    cancellationReason?: string;
  };
  places?: CopilotPlace[];
  sensorSummary?: {
    mode: 'demo' | 'live';
    available: number;
    occupied: number;
    uncertain?: number;
    stale?: number;
    total: number;
    reporting?: number;
    connected: boolean;
    bays?: SensorContextBay[];
  };
};

type CopilotAnswer = { text: string; action?: CopilotAction };

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9₹]+/g, ' ')
    .trim();
const money = (value: number | null) =>
  value == null ? 'price not listed' : value === 0 ? 'free' : `₹${value}/hr`;
const distance = (value: number) =>
  value < 1 ? `${Math.round(value * 1000)} m` : `${value.toFixed(1)} km`;
const includesAny = (value: string, phrases: string[]) =>
  phrases.some((phrase) => value.includes(phrase));

function referencedPlace(question: string, places: CopilotPlace[]) {
  const ordinal = question.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th)\b/)?.[1];
  const ordinalIndex: Record<string, number> = {
    first: 0,
    '1st': 0,
    second: 1,
    '2nd': 1,
    third: 2,
    '3rd': 2,
    fourth: 3,
    '4th': 3,
    fifth: 4,
    '5th': 4,
  };
  if (ordinal && places[ordinalIndex[ordinal]]) return places[ordinalIndex[ordinal]];
  const genericWords = new Set([
    'parking',
    'park',
    'car',
    'vehicle',
    'place',
    'facility',
    'paid',
    'public',
  ]);
  const matches = places
    .map((place) => {
      const words = normalize(place.name)
        .split(' ')
        .filter((word) => word.length > 2 && !genericWords.has(word));
      const matchedWords = words.filter((word) => question.includes(word));
      return {
        place,
        score: matchedWords.reduce((score, word) => score + word.length, 0),
      };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score);
  return matches[0]?.place;
}

export function answerParkingQuestion(question: string, context: CopilotContext): CopilotAnswer {
  const q = normalize(question);
  const sensors = context.sensorSummary;
  if (includesAny(q, ['what does offline', 'what is offline', 'offline mean']))
    return {
      text: 'Offline means the parking gateway is not providing current readings, so live bay availability cannot be confirmed.',
      action: 'find',
    };
  if (includesAny(q, ['what does stale', 'what is stale', 'stale mean']))
    return {
      text: 'Stale means a bay had a reading earlier, but it is now older than the allowed freshness window. ParkPredict keeps that bay unavailable until a fresh valid reading arrives.',
      action: 'find',
    };
  if (includesAny(q, ['what does uncertain', 'what is uncertain', 'uncertain mean']))
    return {
      text: 'Uncertain means the sensor response is missing, invalid, or outside the configured distance range. It is a fail-safe state and is never counted as Available.',
      action: 'find',
    };
  if (includesAny(q, ['what does reserved', 'what is reserved', 'reserved mean']))
    return {
      text: 'Reserved is an application state: a driver owns a time window for the bay. It does not prove the bay is physically clear; the ultrasonic reading remains a separate fact.',
      action: 'reservations',
    };
  if (includesAny(q, ['what does conflict', 'what is conflict', 'conflict mean']))
    return {
      text: 'Conflict means the reserved bay became physically occupied before the booking holder completed PIN check-in. ParkPredict first looks for a safe replacement and alerts both the driver and administrator.',
      action: 'reservations',
    };
  if (includesAny(q, ['when can i check in', 'check in available', 'check-in available'])) {
    if (!context.reservation)
      return { text: 'You have no upcoming reservation to check in to.', action: 'booking' };
    const opens = new Date(Date.parse(context.reservation.scheduledStart) - 15 * 60_000);
    const closes = new Date(Date.parse(context.reservation.scheduledStart) + 15 * 60_000);
    return {
      text: `${context.reservation.reference} can be checked in from ${opens.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} until ${closes.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Open the pass and enter its four-digit PIN.`,
      action: 'reservations',
    };
  }
  if (includesAny(q, ['why was my booking cancelled', 'why cancelled', 'why canceled']))
    return context.reservation?.status === 'no-show'
      ? {
          text: `${context.reservation.reference} was cancelled as a no-show because PIN check-in was not completed within the 15-minute late-arrival grace period.`,
          action: 'reservations',
        }
      : context.reservation?.status === 'cancelled'
        ? {
            text: `${context.reservation.reference} was cancelled${context.reservation.cancellationReason ? ` because “${context.reservation.cancellationReason}” was selected` : ''}.`,
            action: 'reservations',
          }
        : {
            text: 'I cannot find a cancelled reservation in the current account data.',
            action: 'reservations',
          };
  if (includesAny(q, ['confirmed live readings', 'which facility is live', 'live facility']))
    return sensors?.mode === 'live' && (sensors.reporting || 0) > 0
      ? {
          text: `${context.selectedPlace || 'The selected sensor-equipped facility'} has ${sensors.reporting}/${sensors.total} fresh reporting bays. Only those live readings are used to confirm current occupancy.`,
          action: 'find',
        }
      : {
          text: 'No facility in the current view has confirmed fresh live readings. Connect the ESP32 gateway for current occupancy.',
          action: 'find',
        };
  if (
    includesAny(q, [
      'why can t i reserve',
      'why cannot i reserve',
      'cannot reserve',
      'not reservable',
    ])
  )
    return {
      text:
        sensors?.mode === 'live'
          ? 'A bay can be unavailable because it is occupied, already reserved for an overlapping time, stale, uncertain, outside operating rules, or the facility is temporarily closed. Select the bay list to see its exact current reason.'
          : 'Live availability is not confirmed while the ESP32 is offline. A shared reservation also needs the gateway so another device cannot take the same bay.',
      action: 'booking',
    };
  const places = [...(context.places || [])].sort((a, b) => a.distanceKm - b.distanceKm);
  const place = referencedPlace(q, places);
  const requestedBay = q.match(/\ba\s?([1-4])\b/i)?.[1];
  const bayId = requestedBay ? `A${requestedBay}` : undefined;
  const bay = bayId ? sensors?.bays?.find((item) => item.bayId.toUpperCase() === bayId) : undefined;

  if (!q)
    return {
      text: 'Ask me where to park, which bay is free, what an option costs, how far it is, or how booking works.',
    };
  if (includesAny(q, ['hello', 'hi ', 'hey', 'good morning', 'good evening']) || q === 'hi')
    return {
      text: `Hi! I can see ${places.length} parking option${places.length === 1 ? '' : 's'} around ${context.location}. Ask me for the nearest, cheapest, free, or sensor-confirmed option.`,
    };
  if (includesAny(q, ['what can you do', 'help me', 'how can you help', 'your features']))
    return {
      text: 'I can compare visible parking options, explain live bay readings, identify free bays, answer price and distance questions, guide bookings, open directions, manage parking timers, and explain forecasts or sensor reliability.',
    };

  if (bayId) {
    if (!bay)
      return {
        text: `${bayId} has no current reading. For safety it remains unavailable until a fresh sensor update arrives.`,
      };
    if (includesAny(q, ['updated', 'last reading', 'when']))
      return {
        text: `${bayId} was updated at ${new Date(bay.observedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}. It is currently ${bay.state.toLowerCase()}.`,
      };
    if (includesAny(q, ['distance', 'reading', 'centimeter', 'cm']))
      return {
        text:
          bay.distanceCm == null
            ? `${bayId} has no valid ultrasonic reading, so it cannot be treated as available.`
            : `${bayId} measures ${bay.distanceCm.toFixed(1)} cm and is classified as ${bay.state.toLowerCase()}.`,
      };
    if (bay.state === 'Uncertain' || bay.state === 'Stale')
      return {
        text: `${bayId} is ${bay.state.toLowerCase()}, so it is excluded from the available count and cannot be selected.`,
      };
    return {
      text: `${bayId} is ${bay.state.toLowerCase()}. ${bay.state === 'Available' ? 'It can be selected while the reading remains fresh and online.' : 'Choose one of the green free bays instead.'}`,
    };
  }

  if (place) {
    if (includesAny(q, ['book', 'reserve', 'reservation', 'ticket', 'pass']))
      return place.source === 'sensor'
        ? {
            text: `${place.name} is the connected four-bay facility. Open Reserve bay to choose an eligible A1–A4 bay; occupied, uncertain, stale, or overlapping-reserved bays are excluded.`,
            action: 'booking',
          }
        : {
            text: `${place.name} is a mapped parking location without a ParkPredict sensor or reservation connection. I can show directions, but a ParkPredict bay cannot be reserved there.`,
            action: 'find',
          };
    if (includesAny(q, ['direction', 'navigate', 'route', 'how do i get', 'take me']))
      return {
        text: `${place.name} is ${distance(place.distanceKm)} away. I can open driving directions to it.`,
        action: 'directions',
      };
    if (includesAny(q, ['price', 'cost', 'rate', 'charge', 'free']))
      return { text: `${place.name} is ${money(place.pricePerHour)}. ${place.availability}` };
    if (includesAny(q, ['available', 'space', 'occupancy', 'full', 'empty']))
      return {
        text: `${place.name}: ${place.availability} ${place.source === 'sensor' ? 'This status comes from the four-bay sensor feed.' : place.source === 'sample' ? 'This is estimated availability.' : 'The mapped listing does not provide verified live occupancy.'}`,
      };
    return {
      text: `${place.name} is ${distance(place.distanceKm)} away, ${money(place.pricePerHour)}, and currently shows: ${place.availability}`,
    };
  }

  if (includesAny(q, ['nearest', 'closest', 'near me', 'nearby', 'shortest walk'])) {
    const nearest = places[0];
    return nearest
      ? {
          text: `The closest visible option is ${nearest.name}, ${distance(nearest.distanceKm)} away. ${nearest.availability}`,
          action: 'directions',
        }
      : {
          text: 'No parking results are visible yet. Search a destination or tap the map first.',
          action: 'find',
        };
  }
  if (
    includesAny(q, [
      'how many parking',
      'number of parking',
      'how many options',
      'why 8',
      'why eight',
    ])
  )
    return {
      text: `${context.mappedPlaces} parking option${context.mappedPlaces === 1 ? ' is' : 's are'} currently visible within ${context.radiusKm < 1 ? `${Math.round(context.radiusKm * 1000)} m` : `${context.radiusKm} km`}. Nearby options appear immediately; mapped OpenStreetMap listings are added when available.`,
    };
  if (includesAny(q, ['cheapest', 'lowest price', 'least expensive', 'budget'])) {
    const priced = places
      .filter((item) => item.pricePerHour != null)
      .sort((a, b) => Number(a.pricePerHour) - Number(b.pricePerHour));
    return priced[0]
      ? {
          text: `${priced[0].name} is the lowest-priced visible option at ${money(priced[0].pricePerHour)}, ${distance(priced[0].distanceKm)} away.`,
        }
      : {
          text: 'None of the current mapped listings provides a usable price. Missing map data should not be treated as free parking.',
        };
  }
  if (includesAny(q, ['free parking', 'free option', 'without payment'])) {
    const free = places.find((item) => item.free);
    return free
      ? {
          text: `${free.name} is marked as a free parking option and is ${distance(free.distanceKm)} away. Confirm signs and facility rules when you arrive.`,
        }
      : {
          text: 'No visible option is currently marked free. A missing price does not mean a facility is free.',
        };
  }
  if (includesAny(q, ['direction', 'navigate', 'route', 'take me'])) {
    const target = places.find((item) => item.name === context.selectedPlace) || places[0];
    return target
      ? {
          text: `I can open driving directions to ${target.name}, ${distance(target.distanceKm)} away.`,
          action: 'directions',
        }
      : { text: 'Select a parking result first, then ask me to open directions.', action: 'find' };
  }
  if (
    includesAny(q, [
      'where am i searching',
      'destination',
      'current location',
      'search area',
      'where is this',
    ])
  )
    return {
      text: `The current destination is ${context.location}, and the search radius is ${context.radiusKm < 1 ? `${Math.round(context.radiusKm * 1000)} metres` : `${context.radiusKm} kilometres`}.`,
      action: 'find',
    };
  if (includesAny(q, ['which bay', 'select a bay', 'where should i park', 'best bay'])) {
    if (sensors?.mode === 'demo') {
      const shownAvailable =
        sensors.bays?.filter((item) => item.state === 'Available').map((item) => item.bayId) || [];
      return {
        text: shownAvailable.length
          ? `${shownAvailable.join(' and ')} appear only in the offline reference. Live occupancy is unavailable; connect the ESP32 for current bay status.`
          : 'The offline reference shows no open bay. Live occupancy is unavailable; connect the ESP32 for current bay status.',
      };
    }
    const selectable =
      sensors?.bays
        ?.filter((item) => item.state === 'Available' && item.sensorReady && item.deviceOnline)
        .map((item) => item.bayId) || [];
    return {
      text: selectable.length
        ? `${selectable.join(' and ')} ${selectable.length === 1 ? 'is' : 'are'} currently free with fresh sensor readings. Choose the most convenient available bay when you reach the facility.`
        : 'No bay currently has a fresh, online Available reading. Please wait for an update or choose another facility.',
    };
  }
  if (
    includesAny(q, [
      'live',
      'sensor',
      'esp32',
      'ultrasonic',
      'occupancy',
      'reporting',
      'available spaces',
      'empty bays',
      'full',
    ])
  ) {
    if (!sensors?.total)
      return {
        text: 'No ultrasonic readings are available. OpenStreetMap provides locations but does not provide live bay occupancy.',
        action: 'find',
      };
    if (sensors.mode === 'demo')
      return {
        text: `The offline reference contains ${sensors.available} available and ${sensors.occupied} occupied bay values across ${sensors.total} records. Live occupancy is unavailable; connect the ESP32 for current bay status.`,
      };
    return {
      text: `The live ESP32 feed shows ${sensors.available} available and ${sensors.occupied} occupied bays. ${sensors.reporting ?? 0}/${sensors.total} sensors are reporting. Uncertain or stale bays are never counted as free.`,
    };
  }
  if (includesAny(q, ['fine', 'penalty', 'overstay', 'late leaving', 'time ended', 'extra charge']))
    return {
      text: 'There is a 5-minute exit grace period. If the bay remains occupied after that, it shows an estimated ₹20 overstay fee for each started 15-minute block. The bay stays unavailable until its sensor confirms the vehicle has left. Payment is not collected in the app.',
      action: 'reservations',
    };
  if (
    includesAny(q, [
      'i am leaving',
      'end parking',
      'finish parking',
      'remove car',
      'vehicle still detected',
    ])
  )
    return {
      text: 'Selecting “I’m leaving” sends an exit request; it cannot free the bay. With a connected sensor, the session completes only after the bay reports Available continuously for five seconds. Stale or uncertain readings keep the bay unavailable.',
      action: 'reservations',
    };
  if (
    includesAny(q, [
      'book later',
      'future booking',
      'schedule',
      'tonight',
      'tomorrow',
      'birthday',
      '8 pm',
      '9 pm',
    ])
  )
    return {
      text: 'Choose an arrival date and time, duration, and a bay that has no overlapping reservation. Check-in opens 15 minutes early and closes 15 minutes after the scheduled start. The reserved end time stays fixed if you arrive late.',
      action: 'booking',
    };
  if (
    includesAny(q, ['no show', 'miss booking', 'late arrival', 'arrival grace', 'check in early'])
  )
    return {
      text: 'Check-in opens 15 minutes before arrival. If you do not enter the correct PIN within 15 minutes after the scheduled start, the reservation becomes a no-show and the reserved time slot is released.',
      action: 'reservations',
    };
  if (includesAny(q, ['book', 'reserve', 'reservation', 'ticket', 'pass', 'payment', 'pay']))
    return {
      text: `ParkPredict can schedule reservations and prevent overlapping time slots. ${context.savedBookings} open pass${context.savedBookings === 1 ? ' is' : 'es are'} visible. ${context.sharedData ? 'This session is connected to the shared gateway database and server time.' : 'The shared gateway is unavailable, so new data may remain on this device only.'}`,
      action: context.savedBookings ? 'reservations' : 'booking',
    };
  if (includesAny(q, ['find my car', 'locate my car', 'where did i park', 'parking timer']))
    return context.activeParking
      ? {
          text: 'You have an active parking timer. Open Parking History to see the saved facility and elapsed time. The app does not continuously track the vehicle with GPS.',
          action: 'activity',
        }
      : {
          text: 'There is no active parking timer. Start one from a parking result after you park.',
          action: 'activity',
        };
  if (includesAny(q, ['extend', 'more time', 'add time']))
    return context.activeParking
      ? {
          text: 'Your active timer can be extended by one hour. This changes the local timer only and does not extend a real facility booking.',
          action: 'extend',
        }
      : { text: 'There is no active timer to extend.', action: 'activity' };
  if (includesAny(q, ['history', 'previous parking', 'past parking', 'last parked']))
    return {
      text: `You have ${context.savedSessions} saved parking session${context.savedSessions === 1 ? '' : 's'} on this device.`,
      action: 'history',
    };
  if (includesAny(q, ['vehicle', 'my car', 'car profile', 'registration', 'accessible']))
    return {
      text: `Your current vehicle profile is ${context.vehicle}${context.ev ? ' with EV charging requested' : ''}${context.accessible ? ' with accessible parking requested' : ''}. You can edit it before comparing or booking.`,
      action: 'profile',
    };
  if (includesAny(q, ['ev', 'electric', 'charger', 'charging']))
    return {
      text: 'I can prioritize facilities whose map data explicitly lists EV charging. Missing tags do not prove that charging is unavailable.',
      action: 'ev',
    };
  if (includesAny(q, ['forecast', 'prediction', 'busy later', 'future availability']))
    return {
      text: 'Forecasts estimate future demand from the project model and remain separate from current ultrasonic readings. Open Forecast to compare the selected time.',
      action: 'predictions',
    };
  if (includesAny(q, ['how does this work', 'what is parkpredict', 'explain the app', 'project']))
    return {
      text: 'ParkPredict finds parking around a destination, adds mapped OpenStreetMap listings, shows four-bay ultrasonic occupancy when the ESP32 feed is available, and provides forecasting, booking, directions, reminders, and parking history.',
    };
  if (includesAny(q, ['thank', 'thanks', 'okay', 'got it']))
    return {
      text: 'You’re welcome. Ask me for the nearest option, a specific bay, prices, directions, or booking help whenever you need it.',
    };

  return {
    text: `I could not confidently connect that question to the current parking journey. I can help with the ${places.length} visible options around ${context.location}, bay availability, distance, pricing, directions, booking, forecasts, vehicle settings, or parking history. Try asking in your own words with the place or bay name.`,
  };
}
