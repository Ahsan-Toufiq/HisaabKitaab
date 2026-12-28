// Reconstruct receipt applications from monthly balances. This is an explanation of the
// ledger, so reissuing a prior month's statement never pulls in a later month's receipt.
export function applyReceiptHistory(history) {
  const due = [];
  let oldest = 0;
  let advance = 0;
  function apply(amount) {
    const applications = [];
    while (amount && oldest < due.length) {
      const lot = due[oldest];
      const used = Math.min(amount, lot.remaining);
      applications.push({ month: lot.month, amount: used });
      amount -= used;
      lot.remaining -= used;
      if (!lot.remaining) oldest++;
    }
    advance += amount;
    if (amount) applications.push({month:null, amount});
    return applications;
  }
  const opening=history[0]?.opening??0;
  if(opening<0) due.push({month:history[0].month,remaining:-opening});
  else advance=opening;
  for (const row of history) {
    const debit = Math.max(0,row.charges) + Math.max(0,-row.adjustments);
    const prepaid = Math.min(debit,advance);
    advance -= prepaid;
    if (debit>prepaid) due.push({month:row.month,remaining:debit-prepaid});
    apply(Math.max(0,-row.charges)+Math.max(0,row.adjustments)+row.supplierCredits);
    const receipts = row.activity.filter(x=>['payment','deposit_payment'].includes(x.kind))
      .sort((a,b)=>(a.received_on??'').localeCompare(b.received_on??''));
    for (const receipt of receipts) receipt.applications=apply(receipt.amount);
  }
}
