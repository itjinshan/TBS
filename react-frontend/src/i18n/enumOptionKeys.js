// Stored value -> translation key, for the fields with a fixed set of values.
// The same keys label the <option>s in TripIntakePanel's edit dropdowns.
export const ENUM_OPTION_KEYS = {
  budget: {
    budget: 'intake.budgetOptions.budget',
    'mid-range': 'intake.budgetOptions.midRange',
    luxury: 'intake.budgetOptions.luxury'
  },
  pace: {
    relaxed: 'intake.paceOptions.relaxed',
    standard: 'intake.paceOptions.standard',
    packed: 'intake.paceOptions.packed'
  },
  transportMode: {
    walking: 'intake.transportModeOptions.walking',
    public_transit: 'intake.transportModeOptions.publicTransit',
    taxi: 'intake.transportModeOptions.taxi',
    driving: 'intake.transportModeOptions.driving'
  }
};
