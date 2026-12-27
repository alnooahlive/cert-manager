export default {
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  trailingComma: 'es5',
  bracketSpacing: true,
  arrowParens: 'avoid',
  endOfLine: 'lf',
  plugins: [],
  overrides: [
    {
      files: ['*.json', '*.md', '*.yaml', '*.yml'],
      options: {
        printWidth: 120,
      },
    },
    {
      files: ['*.sql'],
      options: {
        printWidth: 120,
        tabWidth: 2,
      },
    },
  ],
};