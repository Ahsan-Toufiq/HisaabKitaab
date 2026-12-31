import './session';

// All amounts and readings belong to this fictional three-unit demonstration.
const floors = [
  { name: 'Second floor apartment', rent: 42000, payment: 42000, units: 25 },
  { name: 'First floor apartment', rent: 35000, payment: 30000, units: 19 },
  { name: 'Ground floor shop', rent: 27000, payment: 27000, units: 15 },
];
const get = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const exhibit = get('property'),
  model = exhibit.querySelector<HTMLElement>('.model')!,
  key = exhibit.querySelector<HTMLButtonElement>('.key')!;
const floorButtons = [
  ...exhibit.querySelectorAll<HTMLButtonElement>('[data-floor]'),
];
const stepButtons = [
  ...exhibit.querySelectorAll<HTMLButtonElement>('[data-step]'),
];
const lens = model.querySelector<HTMLElement>('.reading-lens')!;
const drawing = model.querySelector<HTMLImageElement>('img')!;
function inspectRoom(x: number, y: number) {
  const bounds = model.getBoundingClientRect(),
    scale = Math.min(
      bounds.width / drawing.naturalWidth,
      bounds.height / drawing.naturalHeight,
    );
  if (!Number.isFinite(scale)) return;
  const w = drawing.naturalWidth * scale,
    h = drawing.naturalHeight * scale;
  const localX = Math.min(bounds.width, Math.max(0, x - bounds.left)),
    localY = Math.min(bounds.height, Math.max(0, y - bounds.top));
  const radius = lens.offsetWidth / 2,
    zoom = 1.85;
  lens.style.left =
    Math.min(bounds.width - radius, Math.max(radius, localX)) + 'px';
  lens.style.top =
    Math.min(bounds.height - radius, Math.max(radius, localY)) + 'px';
  lens.style.backgroundImage = 'url("' + drawing.currentSrc + '")';
  lens.style.backgroundSize = w * zoom + 'px ' + h * zoom + 'px';
  lens.style.backgroundPosition =
    radius -
    (localX - (bounds.width - w) / 2) * zoom +
    'px ' +
    (radius - (localY - (bounds.height - h) / 2) * zoom) +
    'px';
  lens.querySelector('span')!.textContent = floors[floor].name;
}
const range = get<HTMLInputElement>('usage');
const nf = new Intl.NumberFormat('en-PK', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});
const originalRents = floors.map((unit) => unit.rent);
const receipts: number[][] = floors.map(() => []);
let equalSplit = false;
let floor = 1,
  step = 0;
function render() {
  const unit = floors[floor],
    total = floors.reduce((a, b) => a + b.units, 0);
  // Allocate the fixed demo bill in paisa. Assign rounding residue by largest remainder.
  const quotas = floors.map((f) =>
    equalSplit ? 120000 : (360000 * f.units) / total,
  );
  const shares = quotas.map(Math.floor);
  quotas
    .map((v, i) => ({ i, rest: v - shares[i] }))
    .sort((a, b) => b.rest - a.rest)
    .slice(0, 360000 - shares.reduce((a, b) => a + b, 0))
    .forEach(({ i }) => shares[i]++);
  const share = shares[floor] / 100;
  exhibit.style.setProperty('--floor-position', 26 + floor * 25 + '%');
  exhibit.dataset.step = String(step);
  floorButtons.forEach((b, i) =>
    b.setAttribute('aria-pressed', String(floor === i)),
  );
  stepButtons.forEach((b, i) =>
    b.setAttribute('aria-pressed', String(step === i)),
  );
  get('unit-name').textContent = unit.name;
  get('record-title').textContent = [
    'Monthly rent',
    'Share of water bill',
    unit.rent + share < unit.payment
      ? 'Balance after overpayment'
      : 'Balance after receipts',
  ][step];
  get('record-value').textContent = nf.format(
    [unit.rent, share, unit.rent + share - unit.payment][step],
  );
  get('record-math').textContent = [
    'March rent · PKR',
    equalSplit
      ? 'PKR 3,600 ÷ 3 equal shares'
      : unit.units + ' of ' + total + ' metered units',
    nf.format(unit.rent) +
      ' rent + ' +
      nf.format(share) +
      ' water − ' +
      nf.format(unit.payment) +
      ' paid',
  ][step];
  get('rent-control').hidden = step !== 0;
  get('split-control').hidden = step !== 1;
  get('payment-control').hidden = step !== 2;
  get('usage-control').hidden = equalSplit;
  get('split-equal').setAttribute('aria-pressed', String(equalSplit));
  get('split-meter').setAttribute('aria-pressed', String(!equalSplit));
  get<HTMLButtonElement>('rent-down').disabled = unit.rent < 1000;
  get<HTMLButtonElement>('rent-reset').disabled =
    unit.rent === originalRents[floor];
  get<HTMLButtonElement>('undo-receipt').disabled =
    receipts[floor].length === 0;
  get('allocation-strip').replaceChildren(
    ...shares.map((amount, i) => {
      const line = document.createElement('span');
      line.textContent =
        ['2F', '1F', 'Shop'][i] + ' · ' + nf.format(amount / 100);
      line.classList.toggle('selected-share', i === floor);
      return line;
    }),
  );
  range.value = String(unit.units);
  get('usage-value').textContent = unit.units + ' units';
}
for (const [i, b] of floorButtons.entries())
  b.onclick = () => {
    floor = i;
    render();
  };
for (const [i, b] of stepButtons.entries())
  b.onclick = () => {
    step = i;
    render();
  };
get('rent-up').onclick = () => {
  floors[floor].rent += 1000;
  render();
};
get('rent-down').onclick = () => {
  floors[floor].rent = Math.max(0, floors[floor].rent - 1000);
  render();
};
get('rent-reset').onclick = () => {
  floors[floor].rent = originalRents[floor];
  render();
};
get('split-equal').onclick = () => {
  equalSplit = true;
  render();
};
get('split-meter').onclick = () => {
  equalSplit = false;
  render();
};
get('study-receipt').onsubmit = (event) => {
  event.preventDefault();
  const paid = get<HTMLInputElement>('receipt-amount').valueAsNumber;
  if (!Number.isFinite(paid) || paid <= 0) return;
  receipts[floor].push(paid);
  floors[floor].payment =
    Math.round((floors[floor].payment + paid) * 100) / 100;
  render();
};
get('undo-receipt').onclick = () => {
  floors[floor].payment =
    Math.round((floors[floor].payment - (receipts[floor].pop() ?? 0)) * 100) /
    100;
  render();
};
range.oninput = () => {
  floors[floor].units = Number(range.value);
  render();
};
function floorAt(clientY: number) {
  const rect = model.getBoundingClientRect();
  return Math.max(
    0,
    Math.min(2, Math.round(((clientY - rect.top) / rect.height - 0.26) / 0.25)),
  );
}
model.addEventListener('click', (e) => {
  if (e.target instanceof Element && !e.target.closest('button')) {
    floor = floorAt(e.clientY);
    render();
  }
});
let drag: { id: number; y: number; moved: boolean } | undefined;
key.onpointerdown = (e) => {
  if (e.button !== 0) return;
  key.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, y: e.clientY, moved: false };
  model.classList.add('dragging');
};
key.onpointermove = (e) => {
  if (drag?.id !== e.pointerId || !drag) return;
  if (Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
  if (drag.moved) {
    if (floorAt(e.clientY) !== floor) {
      floor = floorAt(e.clientY);
      render();
    }
    model.classList.add('inspecting');
    inspectRoom(e.clientX, e.clientY);
  }
};
key.onpointerup = (e) => {
  if (drag?.id !== e.pointerId) return;
  if (!drag.moved) step = (step + 1) % 3;
  drag = undefined;
  model.classList.remove('dragging', 'inspecting');
  render();
};
key.onlostpointercapture = () => {
  drag = undefined;
  model.classList.remove('dragging', 'inspecting');
};
key.onclick = (e) => {
  if (e.detail === 0) {
    step = (step + 1) % 3;
    render();
  }
};
function inspectSelected() {
  const rect = model.getBoundingClientRect();
  model.classList.add('inspecting');
  inspectRoom(
    rect.left + rect.width * 0.54,
    rect.top + rect.height * (0.26 + floor * 0.25),
  );
}
key.addEventListener('blur', () => model.classList.remove('inspecting'));
key.onkeydown = (e) => {
  if (
    ![
      'ArrowUp',
      'ArrowDown',
      'ArrowRight',
      'ArrowLeft',
      'Home',
      'End',
    ].includes(e.key)
  )
    return;
  e.preventDefault();
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
    step = (step + (e.key === 'ArrowRight' ? 1 : 2)) % 3;
  else
    floor =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? 2
          : Math.max(0, Math.min(2, floor + (e.key === 'ArrowUp' ? -1 : 1)));
  render();
  inspectSelected();
};
render();
