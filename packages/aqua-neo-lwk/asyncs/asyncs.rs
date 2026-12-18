//! Async (off-JS-thread) wrappers for blocking LWK calls.
//!
//! Injected into `lwk_bindings` as `src/asyncs.rs` by `asyncs/apply-asyncs.sh` (called from
//! `fetch-lwk.sh` AFTER `apply-payjoin.sh` — `build_taxi_tx_async` depends on the payjoin
//! module). Same survival mechanism as `payjoin/wollet_payjoin.rs`: `rust_modules/` is wiped
//! and re-cloned on every checkout, these sources live outside it.
//!
//! Every wrapper runs the existing blocking implementation on tokio's blocking thread pool
//! (`spawn_blocking`) and is exported as a Rust `async fn`, which ubrn surfaces to JS as a
//! Promise — the JS thread only awaits, all network/disk/CPU work happens on Rust threads.
//!
//! Object-state serialization is unchanged: the upstream objects (`Wollet`, `ElectrumClient`)
//! already guard their inner state with a `Mutex`, and the app-side `LwkService` additionally
//! serializes all operations through a FIFO queue.

use std::collections::BTreeMap;
use std::str::FromStr;
use std::sync::Arc;

use crate::wollet_payjoin::{PayjoinTx, PayjoinTxOutSecrets};
use crate::{
    AddressResult, ElectrumClient, LwkError, Network, Pset, Signer, Transaction, Txid, Update,
    Wollet, WolletDescriptor,
};

/// Map a tokio `JoinError` (panic or cancellation inside the blocking task) to `LwkError`.
pub(crate) fn join_err(e: tokio::task::JoinError) -> LwkError {
    LwkError::Generic {
        msg: format!("blocking task failed: {e}"),
    }
}

#[uniffi::export(async_runtime = "tokio")]
impl ElectrumClient {
    /// Async [`ElectrumClient::full_scan`] — network-bound (tens of seconds on large wallets).
    pub async fn full_scan_async(
        self: Arc<Self>,
        wollet: Arc<Wollet>,
    ) -> Result<Option<Arc<Update>>, LwkError> {
        tokio::task::spawn_blocking(move || self.full_scan(&wollet))
            .await
            .map_err(join_err)?
    }

    /// Async [`ElectrumClient::broadcast`] — network-bound.
    pub async fn broadcast_async(self: Arc<Self>, tx: Arc<Transaction>) -> Result<Arc<Txid>, LwkError> {
        tokio::task::spawn_blocking(move || self.broadcast(&tx))
            .await
            .map_err(join_err)?
    }
}

/// Flattened unspent output: everything the app needs in one record, so listing UTXOs is a
/// single native call instead of ~10 accessor round-trips per UTXO through the JSI bridge.
///
/// String encodings match the existing per-object accessors: hex for txid/asset/blinders/
/// script, address `Display` for the address.
#[derive(uniffi::Record)]
pub struct FlatUtxo {
    /// Transaction id (hex).
    pub txid: String,
    /// Output index.
    pub vout: u32,
    /// Asset id (hex).
    pub asset: String,
    /// Unblinded value in satoshi.
    pub value: u64,
    /// Asset blinding factor (hex).
    pub asset_bf: String,
    /// Value blinding factor (hex).
    pub value_bf: String,
    /// Address (confidential, standard encoding).
    pub address: String,
    /// Script pubkey (hex).
    pub script_pubkey: String,
    /// Height of the containing block; `None` while unconfirmed.
    pub height: Option<u32>,
}

/// Result of the atomic taxi build.
#[derive(uniffi::Enum)]
pub enum TaxiBuild {
    /// Broadcast-ready tx plus the fees for the review screen.
    Signed {
        /// Hex-encoded, finalized transaction ready for broadcast.
        tx_hex: String,
        /// Network fee in L-BTC satoshi.
        network_fee: u64,
        /// Server fee in the sent asset's smallest unit (L-USDt).
        asset_fee: u64,
        /// Secrets of every blinded output and of the server's inputs: what the unblinded explorer
        /// link needs for the parts the wallet cannot unblind later.
        unblinded_outputs: Vec<PayjoinTxOutSecrets>,
    },
    /// Nothing was signed: the build takes `amount` of `asset` (hex) from the wallet, which is
    /// more than the send approved.
    UnapprovedSpend { asset: String, amount: u64 },
}

/// `add_details` gives a derivation to every input that pays a wallet script, also one the server
/// listed as its own, and the signer signs every input that has one. So the wallet's balance of
/// the PSET is checked before anything is signed.
pub(crate) fn finish_taxi_tx(
    wollet: &Wollet,
    signer: &Signer,
    payjoin: PayjoinTx,
    asset: &str,
    sats: u64,
    send_all: bool,
) -> Result<TaxiBuild, LwkError> {
    let sent_asset = elements::AssetId::from_str(asset)?;
    let pset = Pset::new(&payjoin.pset)?;
    let pset = wollet.add_details(&pset)?;
    // The guard is gone when this statement ends: `finalize` below locks the same mutex.
    let details = wollet.inner_wollet()?.get_details(&pset.inner())?;
    // A send-all takes its fee out of `sats`.
    let max_outflow = if send_all {
        sats
    } else {
        sats.saturating_add(payjoin.asset_fee)
    };
    if let Some((asset, amount)) = unapproved_spend(details.balances(), sent_asset, max_outflow) {
        return Ok(TaxiBuild::UnapprovedSpend {
            asset: asset.to_string(),
            amount,
        });
    }
    let pset = signer.sign(&pset)?;
    let pset = wollet.finalize(&pset)?;
    let tx = pset.extract_tx()?;
    Ok(TaxiBuild::Signed {
        tx_hex: tx.to_string(),
        network_fee: payjoin.network_fee,
        asset_fee: payjoin.asset_fee,
        unblinded_outputs: payjoin.unblinded_outputs,
    })
}

fn unapproved_spend(
    balances: &BTreeMap<elements::AssetId, i64>,
    sent_asset: elements::AssetId,
    max_outflow: u64,
) -> Option<(elements::AssetId, u64)> {
    balances.iter().find_map(|(&asset, &balance)| {
        let approved = if asset == sent_asset { max_outflow } else { 0 };
        let outflow = balance.min(0).unsigned_abs();
        (outflow > approved).then_some((asset, outflow))
    })
}

#[uniffi::export(async_runtime = "tokio")]
impl Wollet {
    /// Async [`Wollet::apply_update`] — disk-bound (persists to the wallet store).
    pub async fn apply_update_async(self: Arc<Self>, update: Arc<Update>) -> Result<(), LwkError> {
        tokio::task::spawn_blocking(move || self.apply_update(&update))
            .await
            .map_err(join_err)?
    }

    /// Async [`Wollet::balance`].
    pub async fn balance_async(
        self: Arc<Self>,
    ) -> Result<std::collections::HashMap<crate::types::AssetId, u64>, LwkError> {
        tokio::task::spawn_blocking(move || self.balance())
            .await
            .map_err(join_err)?
    }

    /// Async [`Wollet::address`].
    pub async fn address_async(
        self: Arc<Self>,
        index: Option<u32>,
    ) -> Result<Arc<AddressResult>, LwkError> {
        tokio::task::spawn_blocking(move || self.address(index))
            .await
            .map_err(join_err)?
    }

    /// Async [`Wollet::finalize`].
    pub async fn finalize_async(self: Arc<Self>, pset: Arc<Pset>) -> Result<Arc<Pset>, LwkError> {
        tokio::task::spawn_blocking(move || self.finalize(&pset))
            .await
            .map_err(join_err)?
    }

    /// Async, batched [`Wollet::utxos`]: unblinds and flattens every unspent output in Rust and
    /// returns plain records — one JSI crossing total.
    pub async fn utxos_flat_async(self: Arc<Self>) -> Result<Vec<FlatUtxo>, LwkError> {
        tokio::task::spawn_blocking(move || {
            let wallet = self.inner_wollet().map_err(|e| LwkError::Generic {
                msg: e.to_string(),
            })?;
            let utxos = wallet.utxos()?;
            Ok(utxos
                .into_iter()
                .map(|u| FlatUtxo {
                    txid: u.outpoint.txid.to_string(),
                    vout: u.outpoint.vout,
                    asset: u.unblinded.asset.to_string(),
                    value: u.unblinded.value,
                    asset_bf: u.unblinded.asset_bf.to_string(),
                    value_bf: u.unblinded.value_bf.to_string(),
                    address: u.address.to_string(),
                    script_pubkey: format!("{:x}", u.script_pubkey),
                    height: u.height,
                })
                .collect())
        })
        .await
        .map_err(join_err)?
    }

    /// Atomic async taxi build: `build_payjoin_tx` (SideSwap HTTP round-trip) + `add_details` +
    /// `Signer::sign` + `finalize` + `extract_tx` in ONE blocking task, so the contractual
    /// sequence can never interleave with a concurrent `apply_update`.
    pub async fn build_taxi_tx_async(
        self: Arc<Self>,
        signer: Arc<Signer>,
        sats: u64,
        out_address: String,
        asset: String,
        send_all: bool,
    ) -> Result<TaxiBuild, LwkError> {
        tokio::task::spawn_blocking(move || {
            let payjoin = self.build_payjoin_tx(sats, out_address, asset.clone(), send_all)?;
            finish_taxi_tx(&self, &signer, payjoin, &asset, sats, send_all)
        })
        .await
        .map_err(join_err)?
    }
}

#[uniffi::export(async_runtime = "tokio")]
impl Signer {
    /// Async [`Signer::sign`] — CPU-bound (ECDSA over every input).
    pub async fn sign_async(self: Arc<Self>, pset: Arc<Pset>) -> Result<Arc<Pset>, LwkError> {
        tokio::task::spawn_blocking(move || self.sign(&pset))
            .await
            .map_err(join_err)?
    }
}

/// Async [`Wollet::new`] — disk-bound: opens (or creates) the wallet's persisted store and
/// replays its state, which is slow for large wallets.
#[uniffi::export(async_runtime = "tokio")]
pub async fn create_wollet_async(
    network: Arc<Network>,
    descriptor: Arc<WolletDescriptor>,
    datadir: Option<String>,
) -> Result<Arc<Wollet>, LwkError> {
    tokio::task::spawn_blocking(move || Wollet::new(&network, &descriptor, datadir))
        .await
        .map_err(join_err)?
}

/// Async [`ElectrumClient::new`] — may establish the TCP/TLS connection.
#[uniffi::export(async_runtime = "tokio")]
pub async fn create_electrum_client_async(
    electrum_url: String,
    tls: bool,
    validate_domain: bool,
) -> Result<Arc<ElectrumClient>, LwkError> {
    tokio::task::spawn_blocking(move || ElectrumClient::new(&electrum_url, tls, validate_domain))
        .await
        .map_err(join_err)?
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::str::FromStr;

    use elements::AssetId;

    use super::unapproved_spend;
    use crate::chipsweep::tests::{DEPIX, LBTC, USDT};

    #[test]
    fn names_what_the_wallet_would_lose_beyond_the_send() {
        let [usdt, lbtc, depix] = [USDT, LBTC, DEPIX].map(|id| AssetId::from_str(id).unwrap());
        let spend = |balances: &[(AssetId, i64)], max_outflow| {
            let balances: BTreeMap<AssetId, i64> = balances.iter().copied().collect();
            unapproved_spend(&balances, usdt, max_outflow)
        };
        assert_eq!(spend(&[(usdt, -57_784_882)], 57_784_882), None);
        assert_eq!(
            spend(&[(usdt, -57_784_883)], 57_784_882),
            Some((usdt, 57_784_883))
        );
        assert_eq!(
            spend(&[(usdt, -57_784_882), (lbtc, -5_000)], 57_784_882),
            Some((lbtc, 5_000))
        );
        // a send to the wallet's own address
        assert_eq!(spend(&[(usdt, -7_784_882)], 57_784_882), None);
        assert_eq!(spend(&[(usdt, -50_000_000), (depix, 0)], 50_000_000), None);
        assert_eq!(spend(&[], 0), None);
    }
}
