import { EventEmitter } from 'events';
import type { NetworkService } from '../../../src/services/network/NetworkService';

/** A GDK network as WalletService reads it at start: balances per asset, no history, no UTXOs. */
export class FakeNetwork
  extends EventEmitter
  implements Pick<NetworkService, 'getBalance' | 'getTransactions' | 'getUnspentOutputs'>
{
  constructor(public balance: Record<string, number> | null) {
    super();
  }

  getBalance = async () => this.balance;
  getTransactions = async () => [];
  // GDK's view right after a broadcast: the spent inputs are gone and the change has not landed.
  getUnspentOutputs = async () => ({});

  asNetworkService(): NetworkService {
    return this as unknown as NetworkService;
  }
}
