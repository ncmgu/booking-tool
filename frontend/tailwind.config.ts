import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#171614',
        surface: '#211f1c',
        elevated: '#292621',
        line: '#3a352f',
        text: '#f2eee8',
        muted: '#aaa39a',
        accent: '#d59a55',
        accentHover: '#e1aa68',
        danger: '#be6a63'
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif'
        ]
      },
      boxShadow: {
        soft: '0 18px 60px rgba(0, 0, 0, 0.22)'
      }
    }
  },
  plugins: []
} satisfies Config;

