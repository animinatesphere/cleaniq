// Start times offered in the app. Used by the booking screen and by the home screen's
// "Next available slot today", so the two always agree.
export const TIME_SLOTS = [
  "08:00","08:30","09:00","09:30","10:00","10:30",
  "11:00","11:30","12:00","12:30","13:00","13:30",
  "14:00","14:30","15:00","15:30","16:00","16:30",
  "17:00","17:30","18:00","18:30","19:00","19:30","20:00",
];

// Today's times that have passed, or start within 3 hours, can't be booked (cleaners need time
// to get there).
export const isPastSlot = (slot, now = new Date()) => {
  const [h, m] = slot.split(":").map(Number);
  return h * 60 + m < now.getHours() * 60 + now.getMinutes() + 180;
};

// First bookable time today ("10:30 AM"), or null when there are none left.
export const nextSlotToday = (bookedSlots, now = new Date()) => {
  const slot = TIME_SLOTS.find((t) => !isPastSlot(t, now) && !bookedSlots.includes(t));
  if (!slot) return null;
  const [h, m] = slot.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
