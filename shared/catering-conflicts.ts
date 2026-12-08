type Appointment = {
  id?: string; date: string; time: string; store: string;
  fulfillmentType?: string;
  deliveries?: { store?: string; time: string }[];
};

export function cateringSlots(event: Appointment): { store: string; time: string }[] {
  return [
    { store: event.store, time: event.time },
    ...(event.fulfillmentType === "pickup" ? [] : (event.deliveries ?? []).map(delivery => ({
      store: delivery.store || event.store, time: delivery.time,
    }))),
  ];
}

export const cateringStores = (event: Appointment) => Array.from(new Set(cateringSlots(event).map(slot => slot.store)));

const minutes = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

/** Same-day, same-store start times within an inclusive 60-minute window. */
export function cateringConflicts<T extends Appointment>(candidate: Appointment, events: T[]): T[] {
  return events.filter(event =>
    (!candidate.id || event.id !== candidate.id) &&
    event.date === candidate.date &&
    cateringSlots(candidate).some(left => cateringSlots(event).some(right =>
      left.store === right.store && Math.abs(minutes(right.time) - minutes(left.time)) <= 60
    ))
  ).sort((a, b) => a.time.localeCompare(b.time));
}

/** Shift a catering time belongs to: before 17:00 → Frühschicht, from 17:00 → Spätschicht. */
export const CATERING_LATE_SHIFT_FROM = "17:00";
export function cateringShiftFor(time: string): "frühschicht" | "spätschicht" {
  return time < CATERING_LATE_SHIFT_FROM ? "frühschicht" : "spätschicht";
}

/** Slots of an event that the given store has to handle during the given shift. */
export function cateringSlotsForShift(event: Appointment, store: string, shift: "frühschicht" | "spätschicht") {
  return cateringSlots(event).filter(slot => slot.store === store && cateringShiftFor(slot.time) === shift);
}
