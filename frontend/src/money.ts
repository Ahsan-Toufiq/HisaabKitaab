const currencyAmount = new Intl.NumberFormat('en-PK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function money(paisa: number | string) {
  return currencyAmount.format((Number(paisa) || 0) / 100);
}
