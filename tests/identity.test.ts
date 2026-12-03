import {test,expect} from 'bun:test';
import {displayName,username,suggestedUsername} from '../server/identity';

test('identity fields normalize safe user-facing values',()=>{
  expect(displayName('  Ashish   Ansurkar  ')).toBe('Ashish Ansurkar');
  expect(username('Ashish.Ansurkar')).toBe('ashish.ansurkar');
  expect(()=>username('two words')).toThrow();
  expect(()=>username('ab')).toThrow();
  expect(suggestedUsername('A+test@example.com','12345678-1234-1234-1234-123456789012')).toBe('a_test_12345678');
});
