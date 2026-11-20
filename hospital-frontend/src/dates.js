// Date helpers for the whole app. "Today" and "now" always mean Lagos time,
// whatever the timezone of the device. Keep in step with DateRules.java on the backend.
const ZONE = 'Africa/Lagos';

function lagosParts(options) {
  const out = {};
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hourCycle: 'h23', ...options });
  for (const part of formatter.formatToParts(new Date())) out[part.type] = part.value;
  return out;
}

// Today in Lagos as yyyy-MM-dd (the format date inputs use)
export function todayLagos() {
  const p = lagosParts({ year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${p.year}-${p.month}-${p.day}`;
}

// The time now in Lagos as HH:mm
export function nowTimeLagos() {
  const p = lagosParts({ hour: '2-digit', minute: '2-digit' });
  return `${p.hour}:${p.minute}`;
}

// The hourly slots that are still ahead. For any day other than today, every slot is kept.
export function futureSlots(slots, dateString) {
  if (dateString !== todayLagos()) return slots;
  const now = nowTimeLagos();
  return slots.filter((slot) => slot > now);
}

// An error message when the chosen date has already passed, otherwise an empty string
export function pastDateMessage(dateString) {
  if (dateString && dateString < todayLagos()) {
    return "You can't pick a date that has already passed. Choose today or a later date.";
  }
  return '';
}

// For date of birth: the opposite rule. Today or earlier is fine.
export function futureDateMessage(dateString) {
  if (dateString && dateString > todayLagos()) {
    return "Date of birth can't be in the future.";
  }
  return '';
}