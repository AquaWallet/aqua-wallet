import { safeUrl } from '../../src/screens/btcMap/openUrl';

it('keeps web, email, phone and map links', () => {
  expect(safeUrl('https://shop.example/menu')).toBe('https://shop.example/menu');
  expect(safeUrl('HTTP://shop.example')).toBe('HTTP://shop.example');
  expect(safeUrl('mailto:hi@shop.example')).toBe('mailto:hi@shop.example');
  expect(safeUrl('tel:+6621234567')).toBe('tel:+6621234567');
  expect(safeUrl('geo:13.75,100.5?q=13.75,100.5(Coffee)')).toBe(
    'geo:13.75,100.5?q=13.75,100.5(Coffee)',
  );
});

it('adds https to links without a scheme', () => {
  expect(safeUrl(' shop.example ')).toBe('https://shop.example');
  expect(safeUrl('shop.example:8080/menu')).toBe('https://shop.example:8080/menu');
});

it('blocks schemes that could open a wallet or app', () => {
  for (const url of [
    'lightning:lnbc10u1p0example',
    'LIGHTNING:lnbc10u1p0example',
    'bitcoin:bc1qexample?amount=1',
    'liquidnetwork:ex1qexample',
    'aqua://send',
    'intent://scan#Intent;scheme=lightning;end',
    'javascript:alert(1)',
  ]) {
    expect(safeUrl(url)).toBeNull();
  }
});

it('ignores empty values', () => {
  expect(safeUrl(undefined)).toBeNull();
  expect(safeUrl(null)).toBeNull();
  expect(safeUrl('   ')).toBeNull();
});
