export function indexMonth(value) {
  const [year, month] = value.split('-').map(Number);
  return year * 12 + month - 1;
}

export function labelMonth(index) {
  return String(Math.floor(index / 12)) + '-' + String(index % 12 + 1).padStart(2, '0');
}

export function isScheduled(rule, month) {
  const elapsed = indexMonth(month) - indexMonth(rule.start_month);
  return elapsed >= 0 && (!rule.end_month || month <= rule.end_month.slice(0, 7))
    && elapsed % rule.interval_months === 0;
}

export function allocate(amount, targets) {
  const totalWeight = targets.reduce((total, target) => total + BigInt(target.weight), 0n);
  const shares = targets.map(target => {
    const numerator = BigInt(amount) * BigInt(target.weight);
    return { ...target, amount: numerator / totalWeight, rest: numerator % totalWeight };
  });
  shares.sort((a, b) => {
    if (a.rest !== b.rest) return a.rest > b.rest ? -1 : 1;
    return a.unit_id.localeCompare(b.unit_id);
  });
  const remainder = Number(BigInt(amount) - shares.reduce((sum, share) => sum + share.amount, 0n));
  return new Map(shares.map((share, index) => [share.unit_id, Number(share.amount) + Number(index < remainder)]));
}

function forMonth(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const month = row.month.slice(0, 7);
    if (!grouped.has(month)) grouped.set(month, []);
    grouped.get(month).push(row);
  }
  return grouped;
}

export function calculateLedger({ lease, terms, rules, entries, expenses, movements,pending=[] }, through) {
  const entriesByPeriod = new Map(entries.map(row => [row.rule_id + row.month.slice(0, 7), row]));
  const pendingMonths=forMonth(pending);
  const expenseMonths = forMonth(expenses);
  const movementMonths = forMonth(movements);
  const start = indexMonth(lease.start_month);
  const end = indexMonth(through);
  let termIndex = -1;
  let balance = 0;
  let earlierMissing = 0;
  const history = [];

  for (let index = start; index <= end; index++) {
    const month = labelMonth(index);
    const opening = balance;
    const items = [];
    const missing = (pendingMonths.get(month)??[]).map(row=>row.title);
    const active = !lease.end_month || month <= lease.end_month.slice(0, 7);
    while (terms[termIndex + 1]?.effective_month.slice(0, 7) <= month) termIndex++;

    if (active) {
      items.push({ title: 'Base rent', kind: 'rent', amount: Number(terms[termIndex]?.amount ?? 0) });
      for (const rule of rules) {
        if (!isScheduled(rule, month)) continue;
        const entry = entriesByPeriod.get(rule.id + month);
        if (rule.kind === 'variable' && !entry) {
          missing.push(rule.title);
          continue;
        }
        const total = Number(entry?.amount ?? rule.amount);
        const amount = allocate(total, rule.targets).get(lease.unit_id);
        items.push({ title: rule.title, kind: rule.credit ? 'refund' : rule.targets.length > 1 ? 'shared' : rule.kind, amount: rule.credit ? -amount : amount });
      }
    }
    for (const expense of expenseMonths.get(month) ?? []) {
        items.push({ title: expense.title, kind: expense.kind ?? 'expense', amount: Number(expense.amount) });
    }

    const activity = (movementMonths.get(month) ?? []).map(row => ({ ...row, amount: Number(row.amount) }));
    const charges = items.reduce((sum, item) => sum + item.amount, 0);
    const paid = activity.reduce((sum, row) => sum + (row.kind === 'payment' ? row.amount : 0), 0);
    const adjustments = activity.reduce((sum, row) => sum + (row.kind === 'adjustment' ? row.amount : 0), 0);
    const supplierCredits = activity.reduce((sum, row) => sum + (row.kind === 'supplier_credit' ? row.amount : 0), 0);
    balance = opening + paid + supplierCredits + adjustments - charges;
    if (!Number.isSafeInteger(balance)) throw new Error('Ledger exceeds supported balance range.');
    const status = missing.length || earlierMissing ? 'draft'
      : balance > 0 ? 'credit' : balance === 0 ? 'settled'
        : (paid || supplierCredits) ? 'partial' : opening < 0 ? 'carried' : 'due';
    history.push({ month, opening, charges, paid, supplierCredits, adjustments, balance, status, items, missing, earlierMissing, activity });
    earlierMissing += missing.length;
  }
  return { current: history.at(-1) ?? null, history: history.reverse() };
}


const ledgerDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const billingToday = () => ledgerDate.format(new Date());

export function isOverdue(balance, dueDate, today) {
  return balance < 0 && Boolean(dueDate && dueDate < today);
}
