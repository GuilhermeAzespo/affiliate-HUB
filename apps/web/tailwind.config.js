/**
 * As paletas `zinc`, `brand`, `emerald`, `rose`, `amber` e `sky` são mapeadas para
 * variáveis CSS (ver src/index.css). Isso permite que o conteúdo use tema claro
 * (estilo "painel claro + moldura navy") sem reescrever cada classe utilitária.
 * `brand` é a cor da logo (verde vivo → verde-azulado).
 */
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

function varPalette(name) {
  return Object.fromEntries(
    SHADES.map((s) => [s, `rgb(var(--c-${name}-${s}) / <alpha-value>)`]),
  );
}

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        zinc: varPalette('zinc'),
        brand: varPalette('brand'),
        emerald: varPalette('emerald'),
        rose: varPalette('rose'),
        amber: varPalette('amber'),
        sky: varPalette('sky'),
        // Navy da logo (#111C38) como base da moldura escura.
        navy: {
          50: '#e9edf6',
          100: '#cbd3e6',
          200: '#a0adcb',
          300: '#7383a8',
          400: '#4e5f87',
          500: '#34446b',
          600: '#243256',
          700: '#1a2747',
          800: '#152140',
          900: '#111c38',
          950: '#0a1226',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgb(15 23 42 / 0.04), 0 4px 16px -4px rgb(15 23 42 / 0.08)',
        'card-hover': '0 2px 4px rgb(15 23 42 / 0.05), 0 12px 28px -8px rgb(15 23 42 / 0.16)',
      },
    },
  },
  plugins: [],
};
