import { appService } from '../appService';
import { accountService } from '../account';
import { DepixService } from './DepixClient';

function productionAuthorizer<T>(run: (token: string) => Promise<T>): Promise<T> {
  const walletId = appService.getCurrentWallet()?.id;
  if (!walletId) throw new Error('No active wallet');
  return accountService.withAuth(walletId, run);
}

export const depixService = new DepixService(productionAuthorizer);
