import Bottleneck from 'bottleneck';

const limiters = {
  mercadolivre: new Bottleneck({
    minTime: 4000,
    maxConcurrent: 1,
  }),
  // API oficial do ML: limite bem mais folgado que o site, mas mantemos ritmo educado.
  mercadolivreApi: new Bottleneck({
    minTime: 350,
    maxConcurrent: 2,
  }),
  shopee: new Bottleneck({
    minTime: 1200,
    maxConcurrent: 1,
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
  amazon: new Bottleneck({
    minTime: 2000,
    maxConcurrent: 1,
  }),
  magalu: new Bottleneck({
    minTime: 1500,
    maxConcurrent: 1,
  }),
  aliexpress: new Bottleneck({
    minTime: 1000,
    maxConcurrent: 2,
  }),
};

export type LimiterKey = keyof typeof limiters;

export function getLimiter(key: LimiterKey): Bottleneck {
  return limiters[key];
}
