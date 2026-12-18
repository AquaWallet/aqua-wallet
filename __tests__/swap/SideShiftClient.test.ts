import { installFetchStub } from '../kit/fakes/fetchStub';
import { SideShiftClient } from '../../src/services/swap/sideshift/SideShiftClient';
import { SIDESHIFT_CONFIG } from '../../src/services/swap/sideshift/SideShiftConfig';

describe('SideShiftClient.getPairInfo', () => {
  it('asks for the limits and rate of our affiliate account', async () => {
    const fetchStub = installFetchStub().on('/pair/', {
      json: { rate: '0.99074', min: '1.56', max: '60000' },
    });

    await new SideShiftClient().getPairInfo('usdt-ethereum', 'usdt-liquid');

    expect(fetchStub.calls.map(call => call.url)).toEqual([
      `${SIDESHIFT_CONFIG.apiUrl}/pair/usdt-ethereum/usdt-liquid?affiliateId=${SIDESHIFT_CONFIG.affiliateId}`,
    ]);
  });
});
