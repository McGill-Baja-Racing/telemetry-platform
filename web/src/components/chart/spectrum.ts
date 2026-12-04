/** Samples beyond this are left out of a spectrum: 2^16, over 10 minutes at 100 Hz. */
const MOST = 65_536;

/** Fast Fourier transform of `re` and `im` in place; their length is a power of two. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const [cos, sin] = [Math.cos(angle * k), Math.sin(angle * k)];
        const [a, b] = [start + k, start + k + size / 2];
        const tre = re[b] * cos - im[b] * sin;
        const tim = re[b] * sin + im[b] * cos;
        [re[b], im[b]] = [re[a] - tre, im[a] - tim];
        [re[a], im[a]] = [re[a] + tre, im[a] + tim];
      }
    }
  }
}

/** The times and values of a line where it has samples. */
function samplesOf(time: number[], values: (number | null)[]) {
  const at = time.filter((_, i) => values[i] !== null);
  return { at, known: values.filter((value) => value !== null) };
}

/** A line's samples `step` seconds apart from `from`, drawn straight between the samples it has. */
function evenly(
  { at, known }: ReturnType<typeof samplesOf>,
  from: number,
  step: number,
  count: number,
) {
  const even = new Float64Array(count);
  let next = 0;
  for (let i = 0; i < count; i++) {
    const t = from + i * step;
    while (next < at.length && at[next] < t) next++;
    if (next === 0 || next === at.length) {
      even[i] = known[Math.min(next, at.length - 1)] ?? 0;
      continue;
    }
    const share = (t - at[next - 1]) / (at[next] - at[next - 1]);
    even[i] = known[next - 1] + share * (known[next] - known[next - 1]);
  }
  return even;
}

/**
 * How strongly each frequency shows in each line, up to half the fastest line's sample rate,
 * as the amplitude of a sine at that frequency. Lines are resampled evenly at that rate, their mean
 * removed and a Hann window applied, so the edges of the range add no frequencies of their own.
 */
export function spectrum(time: number[], lines: (number | null)[][]) {
  const samples = lines.map((values) => samplesOf(time, values));
  const steps = samples.map(({ at }) => {
    const gaps = at
      .slice(1)
      .map((t, i) => t - at[i])
      .filter((gap) => gap > 0)
      .sort((a, b) => a - b);
    return gaps[Math.floor(gaps.length / 2)] ?? Number.POSITIVE_INFINITY;
  });
  const step = Math.min(...steps);
  const from = time[0];
  const count = Math.min(Math.floor(((time.at(-1) ?? from) - from) / step) + 1, MOST);
  if (!Number.isFinite(step) || count < 16) return null;

  const size = 2 ** Math.ceil(Math.log2(count));
  const window = Array.from(
    { length: count },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (count - 1)),
  );
  const gain = window.reduce((sum, w) => sum + w, 0) / 2;
  // From the first frequency above 0 Hz: the mean is removed, and a log scale has no 0.
  const hz = Array.from({ length: size / 2 }, (_, k) => (k + 1) / (size * step));
  const amplitudes = samples.map((line) => {
    const even = evenly(line, from, step, count);
    const mean = even.reduce((sum, value) => sum + value, 0) / count;
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < count; i++) re[i] = (even[i] - mean) * window[i];
    fft(re, im);
    return hz.map((_, k) => Math.hypot(re[k + 1], im[k + 1]) / gain);
  });
  return { hz, amplitudes };
}
