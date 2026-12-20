// The words and photos from the website's homepage (src/content/pages/home.json), shown on the
// app's home screen. When the website's homepage text changes, change it here too.
/* global require */
export const HERO_PHOTOS = [
  require("../../assets/photos/site/hero-1.jpg"),
  require("../../assets/photos/site/hero-2.jpg"),
  require("../../assets/photos/site/hero-3.jpg"),
];

export const CARD_PHOTOS = {
  standard: require("../../assets/photos/site/card-standard.jpg"),
  oneOff: require("../../assets/photos/site/card-oneoff.jpg"),
};

export const FREE_TIME = {
  title: "Say hello to your new free time!",
  text: "Spend more time on the things you love: school runs and bedtime stories, walks with your four-legged friends, brunch with loved ones, or just a good series and a takeaway.",
  photo: require("../../assets/photos/site/cleaner.jpg"),
};

export const STEPS = [
  ["Book online", "Choose your service, day and time. You see the price before you pay."],
  ["Your cleaner arrives", "A vetted local cleaner comes to your door. You'll get updates when they're on the way."],
  ["Enjoy your clean home", "Not happy with something? Tell us within 48 hours and we'll re-clean it for free."],
];

export const TRUST = [
  ["Your free time back", "Win back your free time with a trusted house cleaner in Manchester who keeps your home fresh and tidy, so you don't have to."],
  ["Supplies your way", "Use your faves, or we'll bring ours for a small fee. Please have a vacuum and mop at the ready."],
  ["Book in a few clicks", "Book a weekly, fortnightly, monthly or one-off clean in a few clicks, any time of day."],
];

export const WORK = [
  { label: "Bedroom", image: require("../../assets/photos/site/hero-2.jpg") },
  { label: "Bathroom", image: require("../../assets/photos/site/card-standard.jpg") },
  { label: "Kitchen", image: require("../../assets/photos/site/work-kitchen.jpg") },
  { label: "Living room", image: require("../../assets/photos/site/hero-1.jpg") },
  { label: "Oven", image: require("../../assets/photos/site/work-oven.jpg") },
];

export const AREAS = ["Manchester City Centre", "Salford", "Trafford", "Stockport", "Didsbury", "Chorlton", "Bolton", "Bury", "Oldham", "Rochdale", "Tameside", "Wigan"];

export const FAQS = [
  ["Do you have cleaners near me?", "Yes. Our cleaners cover Manchester and Greater Manchester, including Manchester City Centre, Salford, Trafford, Stockport, Didsbury, Chorlton, Bolton, Bury, Oldham, Rochdale, Tameside and Wigan."],
  ["How do you vet your cleaners?", "Our cleaners go through a multi-stage vetting process, including a face-to-face interview, background checks and a practical skills assessment."],
  ["What if I'm not happy with the clean?", "Tell us within 48 hours of your clean by email or WhatsApp, with photos if you can. We'll arrange a free re-clean of the areas that weren't right, covering only tasks included in the service you booked, normally within three working days."],
  ["Do I need to provide cleaning supplies?", "You can choose to use your own cleaning supplies, or our cleaners can bring them for £2.50 per hour. We don't provide cleaning equipment, so please have a vacuum cleaner and mop ready at the property."],
];

// Real Google reviews, word for word (same as the website). Shown until the latest ones load.
export const GOOGLE_REVIEWS = [
  {
    name: "Precious W.",
    rating: 5,
    text: "I am very pleased with Cleaniq Services. The team was punctual, thorough, and professional throughout. Every corner was cleaned to a high standard and the results spoke for themselves. Great value and easy to work with. Will definitely be booking again soon.",
  },
  {
    name: "Aneela A.",
    rating: 5,
    text: "Excellent cleaning - on time and efficient. Managed to remove paint stain from the bathroom that previous cleaners have been unable to do. Would use again.",
  },
  {
    name: "Ud W.",
    rating: 5,
    text: "Good service I had today I must say. Kelvin was especially very thorough.He went beyond just cleaning to helping to arrange my new kitchen cabinets after having them fixed by my council.so kind.",
  },
];

/** The short line and colour for a service card (text from the website's "Popular cleaning services"). */
export function cardFor(s) {
  const n = String(s?.name || "");
  if (s?.oneOff || /one.?off/i.test(n)) return { text: "A single clean whenever you need it. No contract, no set-up fee.", colour: "#0E7490" };
  if (/deep/i.test(n)) return { text: "Top to bottom, for the places a normal clean doesn't reach.", colour: "#4D7C0F" };
  if (/standard|regular/i.test(n)) return { text: "Weekly, every 2 weeks or monthly. Book 10 hours or more to keep the same cleaner.", colour: "#047857" };
  return { text: "Vetted local cleaners, at a time that suits you.", colour: "#115E59" };
}
