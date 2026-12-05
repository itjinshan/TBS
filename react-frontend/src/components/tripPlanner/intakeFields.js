// Trip-intake rules shared by the intake panel and the trip actions. They
// match Node/APIs/trip.js's INTAKE_REQUIRED_FIELDS and INTAKE_DEFAULTS.

// Generate turns on once these are filled, whether from the chat or a chip.
export const REQUIRED_INTAKE_FIELDS = ['destination', 'duration', 'startDate', 'numOfTravelers'];

// Optional details the traveler didn't give, filled in when they generate.
export const INTAKE_DEFAULTS = { budget: 'mid-range', pace: 'standard', transportMode: 'public_transit' };

const isFilled = (value) => value !== undefined && value !== null && value !== '';

export const isBriefReady = (tripBrief) => REQUIRED_INTAKE_FIELDS.every((field) => isFilled(tripBrief[field]));

export const missingDefaults = (tripBrief) =>
    Object.keys(INTAKE_DEFAULTS)
        .filter((field) => !isFilled(tripBrief[field]))
        .reduce((acc, field) => ({ ...acc, [field]: INTAKE_DEFAULTS[field] }), {});

// How many earlier chat messages go with each intake turn (the backend keeps
// the last 10 too).
export const INTAKE_HISTORY_LIMIT = 10;
