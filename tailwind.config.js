/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: {
          DEFAULT: '#0B2F24',
          light: '#124234',
          dark: '#071F17',
        },
        deep: {
          DEFAULT: '#155E3B',
          hover: '#114D30',
        },
        teal: {
          brand: '#00A676',
          hover: '#008E64',
          soft: '#E6F7F1',
        },
        mint: {
          DEFAULT: '#A7F3D0',
          soft: '#ECFDF5',
        },
        gold: {
          DEFAULT: '#D4AF37',
          soft: '#FEF9E7',
          dark: '#A6861E',
        },
        cream: '#F8FAF7',
        beige: '#FFF7E6',
        slate: {
          dark: '#1F2937',
          steel: '#475569',
        },
        border: {
          light: '#D1D5DB',
          subtle: '#E5E7EB',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(11, 47, 36, 0.04), 0 1px 3px 0 rgba(11, 47, 36, 0.06)',
        'card-hover': '0 4px 12px -2px rgba(11, 47, 36, 0.08), 0 2px 4px -2px rgba(11, 47, 36, 0.04)',
        elevated: '0 12px 32px -8px rgba(11, 47, 36, 0.14)',
      },
    },
  },
  plugins: [],
};
