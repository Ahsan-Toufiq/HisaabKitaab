export const percentageInput = (s: string) =>
  /^\d{0,3}(?:\.\d{0,2})?$/.test(s) && (!s || s === '.' || Number(s) <= 100);
export function PercentageTotal({ values }: { values: string[] }) {
  const total = values.reduce((sum, v) => sum + Math.round((Number(v) || 0) * 100), 0);
  const valid = values.length > 0 && values.every((v) => Number(v) > 0) && total === 10000;
  return (
    <p aria-live="polite" className={valid ? 'quiet' : 'notice'}>
      Total {total / 100}%{!valid && ' · Enter positive shares totaling 100%.'}
    </p>
  );
}
