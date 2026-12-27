// Held cash is accumulated through time. A later rent charge cannot spend it.
export function depositMonth(state, month, opening, ordinaryCharges, movements, events, initial) {
  const openingHeld = state.held;
  const items = [],
    activity = [],
    transactions = [];
  let balance = opening - ordinaryCharges;
  const timeline = [
    ...(initial ? [{ kind: 'initial', amount: initial, occurred_on: month + '-01' }] : []),
    ...events,
    ...movements.map((m) => ({ ...m, occurred_on: m.received_on ?? month + '-01', ordinary: true })),
  ].sort((a, b) => a.occurred_on.localeCompare(b.occurred_on));
  function fund(day) {
    const amount = Math.max(0, Math.min(state.unfunded, balance + state.unfunded));
    if (amount) {
      state.unfunded -= amount;
      state.held += amount;
      state.fromBills = (state.fromBills ?? 0) + amount;
      transactions.push({ kind: 'funded', amount, occurred_on: day, note: 'From tenant balance' });
    }
  }
  for (const e of timeline) {
    const amount = Number(e.amount);
    if (e.ordinary) {
      balance += amount;
    } else {
      transactions.push({ ...e, amount });
      if (['initial', 'increased', 'waived'].includes(e.kind)) {
        const charge = e.kind === 'waived' ? -amount : amount;
        if (e.kind === 'waived' && amount > state.unfunded) state.invalid = true;
        state.unfunded += charge;
        balance -= charge;
        items.push({
          title: {
            initial: 'Initial security deposit',
            increased: 'Security deposit increase',
            waived: 'Unpaid deposit waived',
          }[e.kind],
          kind: 'deposit',
          amount: charge,
        });
      } else {
        if (e.kind === 'received') {
          // Earlier general payments can already have funded this demand. The later receipt
          // still credits the tenant's balance, but that same deposit cannot be held twice.
          const overlap = Math.min(state.fromBills ?? 0, Math.max(0, amount - state.unfunded));
          state.fromBills = (state.fromBills ?? 0) - overlap;
          transactions.at(-1).heldDelta = amount - overlap;
          state.held += amount - overlap;
          state.unfunded = Math.max(0, state.unfunded - amount);
        } else state.held -= amount;
        if (state.held < 0) state.invalid = true;
        if (e.kind === 'received' || e.kind === 'applied') {
          balance += amount;
          activity.push({
            kind: e.kind === 'received' ? 'deposit_payment' : 'deposit_credit',
            amount,
            received_on: e.occurred_on,
            method: '',
            note: e.kind === 'received' ? 'Deposit received' : 'Held deposit applied to bill',
          });
        }
      }
    }
    fund(e.occurred_on);
  }
  fund(month + '-01');
  return {
    items,
    activity,
    deposit: {
      openingHeld,
      held: state.held,
      unfunded: state.unfunded,
      invalid: !!state.invalid,
      transactions,
    },
  };
}
