import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';
import * as axeMatchers from 'vitest-axe/matchers';
declare module 'vitest' {
  interface Assertion<R, T> {
    toHaveNoViolations(this: Assertion<R, T>): R;
  }
}

expect.extend(axeMatchers);
afterEach(cleanup);
