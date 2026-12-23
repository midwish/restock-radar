// Four simple ways to predict sales, and a fair test to choose between them.

export type Method = (product: number[], brand: number[], days: number) => number[];

export function sum(numbers: number[]): number {
  let total = 0;
  for (const number of numbers) {
    total = total + number;
  }
  return total;
}

function repeat(value: number, days: number): number[] {
  const result: number[] = [];
  for (let day = 0; day < days; day++) {
    result.push(value);
  }
  return result;
}

// 1. The next days look like the average of the last 28 days.
function lastMonth(product: number[], _brand: number[], days: number): number[] {
  return repeat(sum(product.slice(-28)) / 28, days);
}

// 2. Same, but with 56 days, so it is steadier and slower to react.
function lastEightWeeks(product: number[], _brand: number[], days: number): number[] {
  return repeat(sum(product.slice(-56)) / 56, days);
}

// 3. Exponential smoothing: newer weeks count more than older weeks.
function smoothing(product: number[], _brand: number[], days: number): number[] {
  const weight = 0.3;
  let level = -1;
  for (let start = product.length % 7; start < product.length; start = start + 7) {
    const week = sum(product.slice(start, start + 7));
    if (level < 0) {
      level = week;
    } else {
      level = weight * week + (1 - weight) * level;
    }
  }
  return repeat(level / 7, days);
}

// 4. Start from the last 28 days, then move up or down the way the whole
//    brand did at this time last year. 364 days keeps the weekdays lined up.
function lastYearPattern(product: number[], brand: number[], days: number): number[] {
  const today = brand.length;
  const rate = sum(product.slice(-28)) / 28;
  const lastYearBase = sum(brand.slice(today - 364 - 28, today - 364)) / 28;
  const result: number[] = [];
  for (let day = 0; day < days; day++) {
    const sameDay = today - 364 + day;
    const around = brand.slice(sameDay - 3, sameDay + 4); // 7-day average, less noisy
    const lastYearLevel = sum(around) / around.length;
    result.push((rate * lastYearLevel) / lastYearBase);
  }
  return result;
}

export const METHODS: Record<string, Method> = {
  "Last 28 days": lastMonth,
  "Last 56 days": lastEightWeeks,
  "Smoothing": smoothing,
  "Last year's pattern": lastYearPattern,
};

export type MethodScore = { method: string; error: number; olderError: number; newestError: number };
export type ForecastTest = {
  best: string;
  scores: MethodScore[];
  relativeErrors: Record<string, number>; // how far off the best method usually is, per product
};

// Goes back in time, hides the future, predicts it, then compares with what happened.
// The best method is chosen on every period together. An earlier version chose on
// the older, calm periods only. It picked "Smoothing", which then missed the
// holiday rush badly. The choice has to include a period like the one coming up.
export function testForecasts(units: Record<string, number[]>, brand: number[], days: number): ForecastTest {
  const cutoffs: number[] = [];
  let cutoff = brand.length - days;
  while (cutoff >= 364 + 28) {
    cutoffs.push(cutoff);
    cutoff = cutoff - days;
  }
  if (cutoffs.length < 5) {
    throw new Error("Not enough sales history. At least 20 months are needed.");
  }

  const scores: MethodScore[] = [];
  const allRelativeErrors: Record<string, Record<string, number>> = {};

  for (const name of Object.keys(METHODS)) {
    let olderMiss = 0;
    let olderSold = 0;
    let newestMiss = 0;
    let newestSold = 0;
    allRelativeErrors[name] = {};

    for (const sku of Object.keys(units)) {
      let squares = 0;
      for (let i = 0; i < cutoffs.length; i++) {
        const past = units[sku].slice(0, cutoffs[i]);
        const brandPast = brand.slice(0, cutoffs[i]);
        const predicted = sum(METHODS[name](past, brandPast, days));
        const sold = sum(units[sku].slice(cutoffs[i], cutoffs[i] + days));
        const miss = Math.abs(predicted - sold);
        if (i < 3) {
          newestMiss = newestMiss + miss;
          newestSold = newestSold + sold;
        } else {
          olderMiss = olderMiss + miss;
          olderSold = olderSold + sold;
        }
        const relative = (sold - predicted) / Math.max(predicted, 1);
        squares = squares + relative * relative;
      }
      allRelativeErrors[name][sku] = Math.sqrt(squares / cutoffs.length);
    }
    scores.push({
      method: name,
      error: (olderMiss + newestMiss) / (olderSold + newestSold),
      olderError: olderMiss / olderSold,
      newestError: newestMiss / newestSold,
    });
  }

  let best = scores[0];
  for (const score of scores) {
    if (score.error < best.error) {
      best = score;
    }
  }
  return { best: best.method, scores: scores, relativeErrors: allRelativeErrors[best.method] };
}
