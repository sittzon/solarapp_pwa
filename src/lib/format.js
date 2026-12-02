// SI style: no-break space between thousands, point as decimal mark ("2 979", "26.61"),
// so a comma never appears and can't be read as a decimal separator.
const fmt = (v, digits) =>
  v
    .toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    .replace(/,/g, '\u00A0');

/** Watts → { value, unit }, switching to kW from 1000 W. */
export function power(watts) {
  if (watts >= 1000) return { value: fmt(watts / 1000, watts >= 10000 ? 1 : 2), unit: 'kW' };
  return { value: fmt(Math.round(watts), 0), unit: 'W' };
}

/** kWh → { value, unit }; one decimal below 100 kWh, MWh from 10 000 kWh. */
export function energy(kwh) {
  if (kwh >= 10000) return { value: fmt(kwh / 1000, 2), unit: 'MWh' };
  return { value: fmt(kwh, kwh < 100 ? 1 : 0), unit: 'kWh' };
}

export const clock = minutes =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;
