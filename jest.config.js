module.exports = {
  projects: [
    {
      displayName: 'node',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/**/*.test.ts'],
      transform: {
        '^.+\\.ts$': 'babel-jest',
      },
    },
    {
      displayName: 'native',
      preset: 'jest-expo',
      testMatch: ['<rootDir>/App.test.tsx', '<rootDir>/src/**/*.test.tsx'],
    },
  ],
};
