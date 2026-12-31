export const views = [
  'Dashboard',
  'Properties',
  'Billing desk',
  'Ledgers',
] as const;
export type View = (typeof views)[number];
type Stop = {
  view: View;
  target: string;
  title: string;
  instruction: string;
  example: string;
};
const portfolio: Stop = {
  view: 'Dashboard',
  target: 'overview',
  title: 'Read the portfolio at a glance',
  instruction:
    'Filter the dashboard by property. Watch collections, balances and occupancy change together.',
  example:
    'If receipts look low, narrow the report to one building before following up with its tenants.',
};
const properties: Stop = {
  view: 'Properties',
  target: 'property',
  title: 'Give each building its own record',
  instruction:
    'Select Garden Court to inspect its floors. Try Add property to start a practice building.',
  example:
    'Separate buildings can have different rents, vacant units and utility arrangements.',
};
const units: Stop = {
  view: 'Properties',
  target: 'unit',
  title: 'Put the rooms on the books',
  instruction:
    'Choose a building, then Add unit. Enter a floor, a unit label and its monthly rent.',
  example:
    'Two apartments on the same floor can have different rents. Keep their unit labels distinct.',
};
const leases: Stop = {
  view: 'Properties',
  target: 'lease',
  title: 'Move a tenant into a vacant unit',
  instruction:
    'Find a vacant unit and choose Add lease. Save a fictional tenant to open their June ledger.',
  example:
    'Try Flat 202 in Garden Court. Its first rent charge appears as soon as you save the practice lease.',
};
const rules: Stop = {
  view: 'Billing desk',
  target: 'rules',
  title: 'Set up a recurring charge',
  instruction:
    'Open New charge rule to try a monthly fee for the occupied units in a building.',
  example:
    'A building maintenance fee can repeat. Here you can try its June posting and follow it into a tenant’s statement.',
};
const meter: Stop = {
  view: 'Billing desk',
  target: 'meter',
  title: 'Split one supplier bill',
  instruction:
    'Choose Enter readings. Enter a supplier total and closing readings, then preview each unit’s share before posting.',
  example:
    'Different meter usage produces different charges. The sum of all shares matches the supplier bill down to the paisa.',
};
const history: Stop = {
  view: 'Billing desk',
  target: 'history',
  title: 'Check the meter arithmetic',
  instruction:
    'Expand a posted bill to trace the previous reading, new reading and cost for each unit.',
  example:
    'When a tenant asks about a higher utility charge, you can point to the consumption behind it.',
};
const ledger: Stop = {
  view: 'Ledgers',
  target: 'statement',
  title: 'Trace one tenant’s statement',
  instruction:
    'Pick a tenant and a statement month. Follow the opening balance through rent, shared bills and payments.',
  example:
    'A June opening balance carries the previous month’s closing position. An overpayment appears as a negative balance.',
};
const payment: Stop = {
  view: 'Ledgers',
  target: 'payment',
  title: 'Record a receipt and see what remains',
  instruction:
    'Choose Record payment, enter an amount and save. The statement and dashboard use the same practice receipt.',
  example:
    'Try PKR 5,000 against a balance of PKR 7,500. You will see PKR 2,500 left to collect.',
};
const invoice: Stop = {
  view: 'Ledgers',
  target: 'invoice',
  title: 'Take the statement with you',
  instruction:
    'Open the invoice for the selected tenant and month. Use Print / save PDF to keep a copy.',
  example:
    'The invoice separates monthly charges from money received, so a tenant can reconcile the closing balance.',
};
export const tours = {
  overview: [portfolio, properties, meter, ledger, invoice],
  detailed: [
    portfolio,
    properties,
    units,
    leases,
    rules,
    meter,
    history,
    ledger,
    payment,
    invoice,
  ],
};
export type Tour = keyof typeof tours;
export function locationState() {
  const params = new URLSearchParams(location.search),
    name = params.get('tour');
  const tour: Tour | null =
    name === 'overview' || name === 'detailed' ? name : null;
  const step = tour
    ? Math.min(
        tours[tour].length - 1,
        Math.max(0, parseInt(params.get('step') ?? '1', 10) || 1) - 1,
      )
    : 0;
  const view =
    views.find((v) => v.toLowerCase() === params.get('view')) ?? views[0];
  return {
    tour,
    step,
    choose: name === 'choose',
    view: tour ? tours[tour][step].view : view,
  };
}
