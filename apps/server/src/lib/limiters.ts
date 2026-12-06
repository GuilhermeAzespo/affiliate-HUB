import Bottleneck from 'bottleneck';

const limiters = {
  mercadolivre: new Bottleneck({
    minTime: 4000,
    maxConcurrent: 1,
  }),
  shopee: new Bottleneck({
    minTime: 500,
    maxConcurrent: 2,
  }),
  kabum: new Bottleneck({
    minTime: 1000,
    maxConcurrent: 2,
  }),
  awin: new Bottleneck({
    minTime: 1000,
    maxConcurrent: 2,
  }),
  gemini: new Bottleneck({
    minTime: 1000,
    maxConcurrent: 2,
  }),
  telegram: new Bottleneck({
    minTime: 1000,
    maxConcurrent: 1,
  }),
};

export type LimiterKey = keyof typeof limiters;

export function getLimiter(key: LimiterKey): Bottleneck {
  return limiters[key];
}
