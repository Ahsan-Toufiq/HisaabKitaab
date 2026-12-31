import './session';
const form = document.querySelector<HTMLFormElement>('#request-form')!;
form.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled = false;
const phone = form.elements.namedItem('phone') as HTMLInputElement;
phone.addEventListener('input', () => phone.setCustomValidity(''));
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submit = form.querySelector('button')!;
  if (submit.disabled) return;
  const values = Object.fromEntries(new FormData(form)) as Record<
    string,
    string
  >;
  for (const field of Object.keys(values)) values[field] = values[field].trim();
  const number = values.phone.replace(/[\s()-]/g, '');
  if (number && number !== '+92' && !/^\+[1-9]\d{6,14}$/.test(number)) {
    phone.setCustomValidity(
      'Enter the full number, starting with + and your country code.',
    );
    phone.reportValidity();
    return;
  }
  values.phone = number === '+92' ? '' : number;
  const error = document.querySelector<HTMLElement>('#form-error')!;
  error.textContent = '';
  submit.disabled = true;
  submit.textContent = 'Sending…';
  try {
    const response = await fetch('/api/hk/signup-requests', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        Object.fromEntries(Object.entries(values).filter(([, v]) => v)),
      ),
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 202)
      throw new Error(
        response.status === 429
          ? 'Please wait 15 minutes before sending another request.'
          : response.status === 422
            ? 'Please check your contact details and try again.'
            : 'Your request could not be confirmed. Please try again.',
      );
    form.reset();
    form.hidden = true;
    const done = document.querySelector<HTMLElement>('#confirmation')!;
    done.hidden = false;
    done.focus();
  } catch (e) {
    error.textContent =
      e instanceof Error && e.name === 'Error'
        ? e.message
        : 'Your request could not be confirmed. Please try again.';
  } finally {
    submit.disabled = false;
    submit.textContent = 'Send access request ↗';
  }
});
