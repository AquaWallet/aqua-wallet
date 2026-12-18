import { markdownToDescription } from '../../src/services/giftCards/description';
import { toCodes } from '../../src/services/giftCards/providers/usebitcoin/mappers';

describe('provider links open only over https', () => {
  it('keeps an https link tappable and leaves any other target as its label', () => {
    const [paragraph] = markdownToDescription(
      'See [terms](https://shop.example/terms), [old](http://shop.example) or [pay](lightning:lnbc1). Also http://bare.example',
    );

    expect(paragraph.parts.filter(part => part.url)).toEqual([
      { text: 'terms', url: 'https://shop.example/terms' },
    ]);
    expect(paragraph.parts.map(part => part.text).join('')).toBe(
      'See terms, old or pay. Also http://bare.example',
    );
  });

  it('drops a redeem link that is not https', () => {
    const fields = [{ label: 'Code', value: 'ABCD-1234' }];
    const codes = toCodes([
      { redeemUrl: 'https://redeem.example/x', fields },
      { redeemUrl: 'http://redeem.example/x', fields },
      { redeemUrl: 'javascript:alert(1)', fields },
      { redeemUrl: null, fields },
    ]);

    expect(codes.map(code => code.redeemUrl)).toEqual([
      'https://redeem.example/x',
      undefined,
      undefined,
      undefined,
    ]);
    expect(codes.every(code => code.fields[0].value === 'ABCD-1234')).toBe(true);
  });
});
