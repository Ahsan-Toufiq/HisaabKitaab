import './session';

// All amounts and readings belong to this fictional three-unit demonstration.
const floors = [
  { name: 'Second floor apartment', rent: 42000, payment: 42000, units: 25 },
  { name: 'First floor apartment', rent: 35000, payment: 30000, units: 20 },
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
const meter = exhibit.querySelector<HTMLElement>('.meter-control')!,
  range = get<HTMLInputElement>('usage');
const nf = new Intl.NumberFormat('en-PK', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});
let floor = 1,
  step = 0;
function render() {
  const unit = floors[floor],
    total = floors.reduce((a, b) => a + b.units, 0);
  // Allocate the fixed demo bill in paisa. Assign rounding residue by largest remainder.
  const quotas = floors.map((f) => (360000 * f.units) / total);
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
    'Balance carried forward',
  ][step];
  get('record-value').textContent = nf.format(
    [unit.rent, share, unit.rent + share - unit.payment][step],
  );
  get('record-math').textContent = [
    'Base rent for March',
    unit.units + ' of ' + total + ' metered units',
    nf.format(unit.rent) +
      ' rent + ' +
      nf.format(share) +
      ' water − ' +
      nf.format(unit.payment) +
      ' paid',
  ][step];
  meter.hidden = step !== 1;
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
