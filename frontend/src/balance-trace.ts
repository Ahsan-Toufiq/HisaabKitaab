type Month = {month:string; opening?:number; charges:number; paid:number; supplierCredits:number; adjustments:number};
type Remainder = {month:string; amount:number};

// Ledger movements are unallocated. For the trace, match each side against the oldest open month.
export function openingBalanceSources(previousNewestFirst: Month[]): Remainder[] {
  const lots:Remainder[]=[];
  let first=0;
  function apply(month:string, amount:number) {
    while (amount && first<lots.length && Math.sign(lots[first].amount)!==Math.sign(amount)) {
      const matched=Math.sign(amount)*Math.min(Math.abs(amount),Math.abs(lots[first].amount));
      lots[first].amount+=matched;
      amount-=matched;
      if(!lots[first].amount) first++;
    }
    if (amount) lots.push({month,amount});
  }
  const firstMonth=previousNewestFirst.at(-1);
  if(firstMonth?.opening) apply(firstMonth.month,firstMonth.opening);
  for (let i=previousNewestFirst.length-1;i>=0;i--) {
    const {month,charges,paid,supplierCredits,adjustments}=previousNewestFirst[i];
    apply(month,-Math.max(0,charges)+Math.min(0,adjustments));
    apply(month,paid+supplierCredits+Math.max(0,adjustments)-Math.min(0,charges));
  }
  return lots.slice(first);
}
