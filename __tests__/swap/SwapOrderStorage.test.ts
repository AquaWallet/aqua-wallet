import { databaseService, TABLES } from '../../src/services/database';
import { swapOrderStorage, type SwapOrderInput } from '../../src/services/swap/SwapOrderStorage';
import {
  SwapOrderStatus,
  ServiceType,
  ServiceFeeType,
  OrderType,
  SwapType,
} from '../../src/services/swap/types';
import { transactionMetadataStorage } from '../../src/services/transactions/TransactionMetadataStorage';
import { TransactionMetadataType } from '../../src/services/transactions/types';
import { AssetId } from '../../src/services/wallet/types';

const makeInput = (over: Partial<SwapOrderInput> = {}): SwapOrderInput => ({
  orderId: 'ord-1',
  walletId: 'wA',
  fromAsset: 'btc',
  toAsset: 'lbtc',
  depositAddress: 'dep',
  settleAddress: 'set',
  depositAmount: '1000',
  serviceFeeType: ServiceFeeType.FLAT,
  serviceFeeValue: '10',
  status: SwapOrderStatus.WAITING,
  serviceType: ServiceType.SIDESWAP,
  swapType: SwapType.ATOMIC_SWAP,
  orderType: OrderType.FIXED,
  ...over,
});

describe('SwapOrderStorage (real SQL via node:sqlite mock)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
  });

  describe('save() — upsert dedup + read-back in transaction (N7)', () => {
    it('collapses repeated saves of one order into a single row, preserving created_at, without a false persist failure', async () => {
      const first = await swapOrderStorage.save(makeInput({ status: SwapOrderStatus.WAITING }));
      const second = await swapOrderStorage.save(
        makeInput({ status: SwapOrderStatus.PROCESSING, settleAmount: '999' }),
      );

      const all = await swapOrderStorage.getAllOrders('wA');
      expect(all).toHaveLength(1); // ON CONFLICT(order_id), not a second row
      expect(second.status).toBe(SwapOrderStatus.PROCESSING);
      expect(second.settleAmount).toBe('999');
      expect(second.createdAt.getTime()).toBe(first.createdAt.getTime()); // created_at excluded from SET
      expect(second.updatedAt.getTime()).toBeGreaterThanOrEqual(first.createdAt.getTime());
      // Reaching here means neither save threw 'Failed to persist' (the read-back
      // runs inside the same transaction and sees the just-written row).
    });
  });

  describe('getExistingOrderIds()', () => {
    it('returns the ids it holds a row for, and nothing for no ids', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'held-1' }));
      await swapOrderStorage.save(makeInput({ orderId: 'held-2' }));

      expect(await swapOrderStorage.getExistingOrderIds(['held-1', 'missing', 'held-2'])).toEqual(
        new Set(['held-1', 'held-2']),
      );
      expect(await swapOrderStorage.getExistingOrderIds([])).toEqual(new Set());
    });
  });

  describe('markExpiredOrders()', () => {
    it('expires a WAITING order past its deadline and leaves a deadline-less one alone', async () => {
      await swapOrderStorage.save(
        makeInput({ orderId: 'past', expiresAt: new Date(Date.now() - 1000) }),
      );
      // Changelly float orders get no deadline from the provider — expires_at stays NULL
      await swapOrderStorage.save(makeInput({ orderId: 'none' }));

      expect(await swapOrderStorage.markExpiredOrders()).toBe(1);

      expect((await swapOrderStorage.getByOrderId('past'))?.status).toBe(SwapOrderStatus.EXPIRED);
      const deadlineLess = await swapOrderStorage.getByOrderId('none');
      expect(deadlineLess?.status).toBe(SwapOrderStatus.WAITING);
      expect(deadlineLess?.expiresAt).toBeUndefined();
    });
  });

  describe('updateStatus() — guard asymmetry', () => {
    it("clears a stale error with '' (!== undefined) but leaves truthy-guarded fields on empty input", async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'o', errorMessage: 'boltz timeout' }));

      await swapOrderStorage.updateStatus('o', SwapOrderStatus.PROCESSING, { errorMessage: '' });
      let o = await swapOrderStorage.getByOrderId('o');
      expect(o?.errorMessage).toBe(''); // empty string clears (guard is !== undefined)
      expect(o?.status).toBe(SwapOrderStatus.PROCESSING);

      // A truthy-guarded field is NOT overwritten by an empty string.
      await swapOrderStorage.updateStatus('o', SwapOrderStatus.PROCESSING, { depositAmount: '' });
      o = await swapOrderStorage.getByOrderId('o');
      expect(o?.depositAmount).toBe('1000');

      // No updates → error_message untouched.
      await swapOrderStorage.updateStatus('o', SwapOrderStatus.COMPLETED);
      o = await swapOrderStorage.getByOrderId('o');
      expect(o?.errorMessage).toBe('');
      expect(o?.status).toBe(SwapOrderStatus.COMPLETED);
    });
  });

  describe('update() — partial', () => {
    it('updates only provided fields and returns null for a missing order', async () => {
      await swapOrderStorage.save(
        makeInput({ orderId: 'ordU', settleAmount: '100', errorMessage: 'e' }),
      );
      const updated = await swapOrderStorage.update({
        orderId: 'ordU',
        status: SwapOrderStatus.COMPLETED,
      });
      expect(updated?.status).toBe(SwapOrderStatus.COMPLETED);
      expect(updated?.settleAmount).toBe('100'); // untouched
      expect(updated?.errorMessage).toBe('e');

      expect(
        await swapOrderStorage.update({ orderId: 'nope', status: SwapOrderStatus.FAILED }),
      ).toBeNull();
    });
  });

  describe('insertMissing() - rows from outside the app keep their own timestamps', () => {
    it('inserts new orders with their own dates and leaves an id aqua-neo holds untouched', async () => {
      await swapOrderStorage.save(
        makeInput({ orderId: 'mine', status: SwapOrderStatus.PROCESSING }),
      );

      const result = await swapOrderStorage.insertMissing([
        {
          ...makeInput({ orderId: 'old', status: SwapOrderStatus.COMPLETED }),
          createdAt: 1_600_000_000_000,
          updatedAt: 1_600_000_100_000,
        },
        {
          ...makeInput({ orderId: 'mine', status: SwapOrderStatus.FAILED }),
          createdAt: 1,
          updatedAt: 1,
        },
      ]);

      expect(result).toEqual({ inserted: ['old'], existing: ['mine'] });
      const old = await swapOrderStorage.getByOrderId('old');
      expect(old?.createdAt.getTime()).toBe(1_600_000_000_000);
      expect(old?.updatedAt.getTime()).toBe(1_600_000_100_000);
      expect((await swapOrderStorage.getByOrderId('mine'))?.status).toBe(
        SwapOrderStatus.PROCESSING,
      );
    });

    it('rolls the whole batch back when a row breaks a rule other than its key', async () => {
      const missingDeposit = makeInput({ orderId: 'b' }) as Partial<SwapOrderInput>;
      delete missingDeposit.depositAddress;

      await expect(
        swapOrderStorage.insertMissing([
          { ...makeInput({ orderId: 'a' }), createdAt: 1, updatedAt: 1 },
          { ...(missingDeposit as SwapOrderInput), createdAt: 1, updatedAt: 1 },
        ]),
      ).rejects.toThrow(/NOT NULL/);
      const [{ count }] = await databaseService.query(
        `SELECT COUNT(*) AS count FROM ${TABLES.swapOrders}`,
      );
      expect(count).toBe(0);
    });
  });

  describe('queries', () => {
    it('getByOrderId hit and miss', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'q1', onchainTxHash: 'tx1' }));
      expect((await swapOrderStorage.getByOrderId('q1'))?.orderId).toBe('q1');
      expect(await swapOrderStorage.getByOrderId('missing')).toBeNull();
    });

    it("getByTxHashes returns only the wallet's own orders for a shared tx hash", async () => {
      // Wallet A paid wallet B's Direct Peg-In address: one tx, only B's order.
      await swapOrderStorage.save(
        makeInput({ orderId: 'peg-b', walletId: 'wB', onchainTxHash: 'shared-tx' }),
      );

      expect((await swapOrderStorage.getByTxHashes(['shared-tx'], 'wA')).size).toBe(0);
      expect(
        (await swapOrderStorage.getByTxHashes(['shared-tx'], 'wB')).get('shared-tx')?.orderId,
      ).toBe('peg-b');
    });

    it("getByInvoice returns every swap for that invoice and no other's", async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'a1', invoice: 'lnbc-a' }));
      await swapOrderStorage.save(makeInput({ orderId: 'a2', invoice: 'lnbc-a' }));
      await swapOrderStorage.save(makeInput({ orderId: 'b1', invoice: 'lnbc-b' }));

      const orders = await swapOrderStorage.getByInvoice('lnbc-a');

      expect(orders.map(order => order.orderId).sort()).toEqual(['a1', 'a2']);
      expect(await swapOrderStorage.getByInvoice('lnbc-missing')).toEqual([]);
    });

    it('getByInvoice throws on a failed read, so a payment guard never mistakes it for "unpaid"', async () => {
      const query = jest
        .spyOn(databaseService, 'query')
        .mockRejectedValueOnce(new Error('database is locked'));

      await expect(swapOrderStorage.getByInvoice('lnbc-a')).rejects.toThrow('database is locked');
      query.mockRestore();
    });

    it('searchOrders scopes to the wallet (no cross-wallet leak on a shared substring)', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'shared-abc', walletId: 'wA' }));
      await swapOrderStorage.save(makeInput({ orderId: 'shared-xyz', walletId: 'wB' }));
      const res = await swapOrderStorage.searchOrders('shared', 'wA');
      expect(res).toHaveLength(1);
      expect(res[0].walletId).toBe('wA');
    });

    it('partitions active / history / peg orders', async () => {
      await swapOrderStorage.save(
        makeInput({
          orderId: 'a1',
          status: SwapOrderStatus.WAITING,
          swapType: SwapType.ATOMIC_SWAP,
        }),
      );
      await swapOrderStorage.save(
        makeInput({
          orderId: 'a2',
          status: SwapOrderStatus.COMPLETED,
          swapType: SwapType.ATOMIC_SWAP,
        }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'p1', status: SwapOrderStatus.WAITING, swapType: SwapType.PEG_IN }),
      );

      expect((await swapOrderStorage.getActiveOrders('wA')).map(o => o.orderId).sort()).toEqual([
        'a1',
        'p1',
      ]);
      expect((await swapOrderStorage.getHistoryOrders('wA')).map(o => o.orderId)).toEqual(['a2']);
      expect((await swapOrderStorage.getPegOrders('wA')).map(o => o.orderId)).toEqual(['p1']);
    });

    it('hides only WAITING orders whose deadline passed', async () => {
      const passed = new Date(Date.now() - 60_000);
      await swapOrderStorage.save(
        makeInput({ orderId: 'w-passed', status: SwapOrderStatus.WAITING, expiresAt: passed }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'p-passed', status: SwapOrderStatus.PROCESSING, expiresAt: passed }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'w-open', status: SwapOrderStatus.WAITING }),
      );

      expect((await swapOrderStorage.getActiveOrders('wA')).map(o => o.orderId).sort()).toEqual([
        'p-passed',
        'w-open',
      ]);
    });

    it('getActiveOrders narrows by serviceType filter in SQL', async () => {
      await swapOrderStorage.save(
        makeInput({
          orderId: 'b1',
          serviceType: ServiceType.BOLTZ,
          status: SwapOrderStatus.WAITING,
        }),
      );
      await swapOrderStorage.save(
        makeInput({
          orderId: 's1',
          serviceType: ServiceType.SIDESWAP,
          status: SwapOrderStatus.WAITING,
        }),
      );

      const boltzOnly = await swapOrderStorage.getActiveOrders(undefined, {
        serviceType: ServiceType.BOLTZ,
      });
      expect(boltzOnly.map(o => o.orderId)).toEqual(['b1']);
    });

    it('getActiveOrders narrows by swapType filter (single value and array) in SQL', async () => {
      await swapOrderStorage.save(
        makeInput({ orderId: 'pi1', swapType: SwapType.PEG_IN, status: SwapOrderStatus.WAITING }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'po1', swapType: SwapType.PEG_OUT, status: SwapOrderStatus.WAITING }),
      );
      await swapOrderStorage.save(
        makeInput({
          orderId: 'atomic1',
          swapType: SwapType.ATOMIC_SWAP,
          status: SwapOrderStatus.WAITING,
        }),
      );

      expect(
        (await swapOrderStorage.getActiveOrders(undefined, { swapType: SwapType.PEG_IN })).map(
          o => o.orderId,
        ),
      ).toEqual(['pi1']);

      expect(
        (
          await swapOrderStorage.getActiveOrders(undefined, {
            swapType: [SwapType.PEG_IN, SwapType.PEG_OUT],
          })
        )
          .map(o => o.orderId)
          .sort(),
      ).toEqual(['pi1', 'po1']);
    });

    it('getTerminalOrdersAwaitingSettlement returns FAILED/EXPIRED/INVALID orders with no refund_tx_hash', async () => {
      await swapOrderStorage.save(
        makeInput({ orderId: 'failed-no-refund', status: SwapOrderStatus.FAILED }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'expired-no-refund', status: SwapOrderStatus.EXPIRED }),
      );
      // INVALID is written when a provider does not recognise a swap, which is
      // also what a rotated host answers about one it never served. It appears
      // in neither the active query nor this sweep before now, so such a row
      // became invisible and its locked funds unreachable.
      await swapOrderStorage.save(
        makeInput({ orderId: 'invalid-no-refund', status: SwapOrderStatus.INVALID }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'refunded', status: SwapOrderStatus.REFUNDED }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'still-active', status: SwapOrderStatus.REFUNDING }),
      );
      await swapOrderStorage.save(
        makeInput({ orderId: 'abandoned-unfunded', status: SwapOrderStatus.ABANDONED }),
      );
      // Failed but already has a refund tx recorded — must be excluded.
      await swapOrderStorage.save(makeInput({ orderId: 'failed-refunded' }));
      await swapOrderStorage.updateStatus('failed-refunded', SwapOrderStatus.FAILED, {
        refundTxHash: 'txhash',
      });

      const candidates = (await swapOrderStorage.getTerminalOrdersAwaitingSettlement(0))
        .map(o => o.orderId)
        .sort();
      expect(candidates).toEqual(['expired-no-refund', 'failed-no-refund', 'invalid-no-refund']);
    });

    it('round-trips the provider provenance stamped on a swap', async () => {
      await swapOrderStorage.save(
        makeInput({
          orderId: 'with-provenance',
          serviceType: ServiceType.BOLTZ,
          lnApiUrl: 'https://indra.aquabtc.com/v2',
          lnProviderName: 'Indra',
        }),
      );

      const order = await swapOrderStorage.getByOrderId('with-provenance');
      expect(order?.lnApiUrl).toBe('https://indra.aquabtc.com/v2');
      expect(order?.lnProviderName).toBe('Indra');
    });

    it('leaves provenance undefined on a row that never had it', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'no-provenance' }));

      const order = await swapOrderStorage.getByOrderId('no-provenance');
      expect(order?.lnApiUrl).toBeUndefined();
      expect(order?.lnProviderName).toBeUndefined();
    });

    it('getTerminalOrdersAwaitingSettlement narrows by serviceType filter', async () => {
      await swapOrderStorage.save(
        makeInput({
          orderId: 'boltz-failed',
          serviceType: ServiceType.BOLTZ,
          status: SwapOrderStatus.FAILED,
        }),
      );
      await swapOrderStorage.save(
        makeInput({
          orderId: 'changelly-failed',
          serviceType: ServiceType.CHANGELLY,
          status: SwapOrderStatus.FAILED,
        }),
      );

      const boltzOnly = await swapOrderStorage.getTerminalOrdersAwaitingSettlement(0, {
        serviceType: ServiceType.BOLTZ,
      });
      expect(boltzOnly.map(o => o.orderId)).toEqual(['boltz-failed']);
    });

    describe('getTerminalOrdersAwaitingSettlement() - both directions, bounded', () => {
      const DAY_MS = 24 * 60 * 60 * 1000;
      const lightning = (over: Partial<SwapOrderInput> = {}): SwapOrderInput =>
        makeInput({
          serviceType: ServiceType.BOLTZ,
          swapType: SwapType.LIGHTNING_SWAP,
          fromAsset: AssetId.LIGHTNING,
          toAsset: AssetId.LBTC,
          status: SwapOrderStatus.EXPIRED,
          ...over,
        });
      const ageRows = (days: number, ids: string[]): Promise<void> =>
        databaseService.mutate(['swap_orders'], async tx => {
          tx.execute(
            `UPDATE swap_orders SET created_at = ? WHERE order_id IN (${ids
              .map(() => '?')
              .join(',')})`,
            [Date.now() - days * DAY_MS, ...ids],
          );
        });

      it('returns expired reverse swaps that were never claimed', async () => {
        await swapOrderStorage.save(lightning({ orderId: 'r-open' }));
        await swapOrderStorage.save(lightning({ orderId: 'r-claimed', claimTxHash: 'claim-1' }));
        await swapOrderStorage.save(
          lightning({
            orderId: 'r-refunded',
            status: SwapOrderStatus.REFUNDED,
            refundTxHash: 'refund-1',
          }),
        );

        const ids = (
          await swapOrderStorage.getTerminalOrdersAwaitingSettlement(0, {
            serviceType: ServiceType.BOLTZ,
          })
        ).map(o => o.orderId);
        expect(ids).toEqual(['r-open']);
      });

      it('ages rows out unless a lockup is recorded', async () => {
        await swapOrderStorage.save(lightning({ orderId: 'r-old' }));
        await swapOrderStorage.save(
          lightning({
            orderId: 's-old',
            fromAsset: AssetId.LBTC,
            toAsset: AssetId.LIGHTNING,
            status: SwapOrderStatus.FAILED,
            onchainTxHash: 'lockup-1',
          }),
        );
        await ageRows(30, ['r-old', 's-old']);

        const ids = (
          await swapOrderStorage.getTerminalOrdersAwaitingSettlement(Date.now() - 28 * DAY_MS, {
            serviceType: ServiceType.BOLTZ,
          })
        ).map(o => o.orderId);
        expect(ids).toEqual(['s-old']);
      });
    });
  });

  describe('updateStatus() — ghost note rekey', () => {
    it('rekeys a note from ghost_peg_<orderId> to the real payoutTxHash once it lands', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'peg-1', swapType: SwapType.PEG_OUT }));
      await transactionMetadataStorage.save({
        txHash: 'ghost_peg_peg-1',
        walletId: 'wA',
        assetId: AssetId.LBTC,
        network: 'liquid',
        txType: TransactionMetadataType.PEG_OUT,
        note: 'my peg note',
      });

      await swapOrderStorage.updateStatus('peg-1', SwapOrderStatus.COMPLETED, {
        payoutTxHash: 'real-payout-hash',
      });

      expect(await transactionMetadataStorage.getByTxHash('ghost_peg_peg-1', 'wA')).toBeNull();
      const rekeyed = await transactionMetadataStorage.getByTxHash('real-payout-hash', 'wA');
      expect(rekeyed?.note).toBe('my peg note');

      // A later status update with the same, already-known hash must not re-fire the rekey.
      await swapOrderStorage.updateStatus('peg-1', SwapOrderStatus.COMPLETED, {
        payoutTxHash: 'real-payout-hash',
      });
      expect((await transactionMetadataStorage.getByTxHash('real-payout-hash', 'wA'))?.note).toBe(
        'my peg note',
      );
    });

    it('rekeys a note from ghost_swap_<orderId> to the real onchainTxHash once it lands', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'swap-1', swapType: SwapType.ATOMIC_SWAP }));
      await transactionMetadataStorage.save({
        txHash: 'ghost_swap_swap-1',
        walletId: 'wA',
        assetId: AssetId.LBTC,
        network: 'liquid',
        txType: TransactionMetadataType.SWAP,
        note: 'my swap note',
      });

      await swapOrderStorage.updateStatus('swap-1', SwapOrderStatus.COMPLETED, {
        onchainTxHash: 'real-onchain-hash',
      });

      expect(await transactionMetadataStorage.getByTxHash('ghost_swap_swap-1', 'wA')).toBeNull();
      expect((await transactionMetadataStorage.getByTxHash('real-onchain-hash', 'wA'))?.note).toBe(
        'my swap note',
      );
    });

    it('is a no-op when there is no note saved under the ghost id', async () => {
      await swapOrderStorage.save(makeInput({ orderId: 'peg-2', swapType: SwapType.PEG_IN }));
      await expect(
        swapOrderStorage.updateStatus('peg-2', SwapOrderStatus.COMPLETED, {
          payoutTxHash: 'some-hash',
        }),
      ).resolves.toBeUndefined();
    });
  });
});

describe('markRefundBroadcastAttempt() — what a retry is allowed to re-send', () => {
  it('records the hex without touching status or the refund hash', async () => {
    await swapOrderStorage.save(
      makeInput({ orderId: 'ord-refund', status: SwapOrderStatus.FAILED }),
    );

    await swapOrderStorage.markRefundBroadcastAttempt('ord-refund', 'deadbeef');

    const order = await swapOrderStorage.getByOrderId('ord-refund');
    expect(order?.refundTxHex).toBe('deadbeef');
    // An attempt is not an outcome: neither of these may move.
    expect(order?.status).toBe(SwapOrderStatus.FAILED);
    expect(order?.refundTxHash).toBeUndefined();
  });

  it('keeps the stored hex when the refund later completes, so the two never disagree', async () => {
    await swapOrderStorage.save(makeInput({ orderId: 'ord-done', status: SwapOrderStatus.FAILED }));
    await swapOrderStorage.markRefundBroadcastAttempt('ord-done', 'cafebabe');

    await swapOrderStorage.updateStatus('ord-done', SwapOrderStatus.REFUNDED, {
      refundTxHash: 'txid-1',
    });

    const order = await swapOrderStorage.getByOrderId('ord-done');
    expect(order?.refundTxHash).toBe('txid-1');
    expect(order?.refundTxHex).toBe('cafebabe');
  });
});
