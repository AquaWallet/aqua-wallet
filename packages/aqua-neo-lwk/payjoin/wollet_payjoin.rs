//! SideSwap Taxi (payjoin) support for the `lwk` build (issue #56, prereq #89).
//!
//! This file is injected into the fetched `lwk_bindings` crate by `apply-payjoin.sh` (called from
//! `fetch-lwk.sh`) as `lwk_bindings/src/wollet_payjoin.rs`, and declared with `mod wollet_payjoin;`
//! in `lwk_bindings/src/lib.rs`. It lives OUTSIDE `rust_modules/` (which `fetch-lwk.sh` wipes and
//! re-clones every run), so it survives future LWK re-checkouts.
//!
//! It adds one method — `Wollet::build_payjoin_tx` — plus the `PayjoinTx` / `PayjoinTxOutSecrets`
//! records. The fund-critical work (coin selection, the SideSwap `/payjoin` Start/Sign round-trip,
//! the blinded coin-join PSET, and the server-signature merge) stays in the audited
//! `sideswap_payjoin` crate. uniffi generates the camelCase TS
//! `buildPayjoinTx(sats, outAddress, asset, sendAll): PayjoinTx`.
//!
//! Near-verbatim port of `build_payjoin_tx` + `move_payjoin_signatures` from the Flutter `lwk`
//! package (`SatoshiPortal/lwk-dart@c010b2b9`, `rust/src/api/wallet.rs`). Adaptations for
//! `lwk_bindings`:
//!   - reach the inner wallet via `self.inner_wollet()` (crate-private accessor in `wollet.rs`)
//!     instead of the fork's `get_wallet()`;
//!   - drop the explicit `network` param — derive it from `wallet.network()`;
//!   - expose via uniffi PROC-MACROS (`#[uniffi::export]` / `#[derive(uniffi::Record)]`); there is
//!     NO `lwk.udl` (`lib.rs` uses `uniffi::setup_scaffolding!()`).
//!
//! Interface exposure is proc-macro only. `PayjoinTxOutSecrets` deliberately is NOT named
//! `TxOutSecrets`: upstream `lwk_bindings` already exports a `TxOutSecrets` uniffi::Object
//! (`blockdata/tx_out_secrets.rs`), so reusing the name would clash. The flat field shape
//! (`value`, `value_bf`, `asset`, `asset_bf`) mirrors the Flutter `lwk` package's `TxOutSecrets`.

use std::str::FromStr;

use lwk_wollet::elements::pset::PartiallySignedTransaction;
use lwk_wollet::elements::{Address as LwkAddress, AssetId as LwkAssetId};

use crate::{LwkError, Wollet};

/// Result of a SideSwap Taxi (payjoin) build. uniffi exposes this as the TS `PayjoinTx` record.
#[derive(uniffi::Record)]
pub struct PayjoinTx {
    /// Blinded, server-signed PSET (base64). Completed by `finish_taxi_tx` in `asyncs.rs`, which
    /// checks what the wallet would lose before it signs.
    pub pset: String,
    /// L-BTC network fee in sats (paid by the SideSwap server's input).
    pub network_fee: u64,
    /// USDt fee paid to SideSwap, in the asset's smallest unit.
    pub asset_fee: u64,
    /// Unblinded secrets for the transaction outputs — used by the caller to build GDK blinding
    /// data so the resulting tx can be tracked/broadcast.
    pub unblinded_outputs: Vec<PayjoinTxOutSecrets>,
}

/// Flat unblinded output secrets (hex-encoded blinding factors), mirroring the Flutter `lwk`
/// package's `TxOutSecrets`. Named `PayjoinTxOutSecrets` to avoid clashing with upstream's
/// `TxOutSecrets` uniffi::Object.
#[derive(uniffi::Record)]
pub struct PayjoinTxOutSecrets {
    /// Output amount in the asset's smallest unit.
    pub value: u64,
    /// Value blinding factor (hex).
    pub value_bf: String,
    /// Asset id (hex).
    pub asset: String,
    /// Asset blinding factor (hex).
    pub asset_bf: String,
}

/// Map any `Display` error into `LwkError::Generic` (the crate's `LwkError` is an enum, not a
/// struct).
fn to_lwk_err<E: std::fmt::Display>(e: E) -> LwkError {
    LwkError::Generic { msg: e.to_string() }
}

/// Move the SideSwap server's signatures from `final_script_witness` into `partial_sigs` so the
/// standard signer/finalizer flow can complete the PSET.
fn move_payjoin_signatures(pset: &mut PartiallySignedTransaction) -> Result<(), anyhow::Error> {
    for (index, input) in pset.inputs_mut().iter_mut().enumerate() {
        if let Some(final_script) = input.final_script_witness.take() {
            match final_script.to_vec().as_slice() {
                [signature, public_key] => {
                    let public_key =
                        lwk_wollet::elements::bitcoin::PublicKey::from_slice(public_key)?;
                    input.partial_sigs.insert(public_key, signature.clone());
                }
                _ => anyhow::bail!("unexpected final_script_witness for input {index}"),
            }
        }
    }
    Ok(())
}

fn sideswap_utxo(utxo: lwk_wollet::WalletTxOut) -> sideswap_payjoin::Utxo {
    let wallet_type = if utxo.script_pubkey.is_v0_p2wpkh() {
        sideswap_common::utxo_select::WalletType::Native
    } else {
        sideswap_common::utxo_select::WalletType::Nested
    };
    sideswap_payjoin::Utxo {
        txid: utxo.outpoint.txid,
        vout: utxo.outpoint.vout,
        asset_id: utxo.unblinded.asset,
        value: utxo.unblinded.value,
        asset_bf: utxo.unblinded.asset_bf,
        value_bf: utxo.unblinded.value_bf,
        script_pub_key: utxo.script_pubkey,
        wallet_type,
    }
}

fn payjoin_secrets(secrets: Vec<lwk_wollet::elements::TxOutSecrets>) -> Vec<PayjoinTxOutSecrets> {
    secrets
        .into_iter()
        .map(|s| PayjoinTxOutSecrets {
            value: s.value,
            value_bf: s.value_bf.to_string(),
            asset: s.asset.to_string(),
            asset_bf: s.asset_bf.to_string(),
        })
        .collect()
}

/// A send-all only takes the SideSwap fee out of the recipient output (`deduct_fee`).
/// `use_all_utxos` stays off: the crate reads it as every coin of every asset the wallet holds bar
/// L-BTC, spent in this transaction and returned as change.
fn payjoin_request(
    network: sideswap_types::network::Network,
    base_url: String,
    utxos: Vec<sideswap_payjoin::Utxo>,
    recipient: sideswap_common::recipient::Recipient,
    send_all: bool,
) -> sideswap_payjoin::CreatePayjoin {
    let fee_asset = recipient.asset_id;
    sideswap_payjoin::CreatePayjoin {
        network,
        base_url,
        user_agent: "aqua-neo".to_owned(),
        utxos,
        use_all_utxos: false,
        recipients: vec![recipient],
        deduct_fee: if send_all { Some(0) } else { None },
        fee_asset,
    }
}

#[uniffi::export]
impl Wollet {
    /// Build a SideSwap Taxi (payjoin) transaction: send `sats` of `asset` to `out_address`,
    /// paying the network fee in `asset` (L-USDt) instead of L-BTC. The returned PSET is blinded
    /// and has the server's signatures merged into `partial_sigs`. Complete it through
    /// `finish_taxi_tx` (`asyncs.rs`), not by signing it directly: that is where the wallet checks
    /// what it would lose.
    ///
    /// `send_all` takes the SideSwap fee out of the (only) recipient. Coins are selected for
    /// `sats`: passing the wallet's whole balance of `asset` spends every coin of it, with no
    /// change.
    pub fn build_payjoin_tx(
        &self,
        sats: u64,
        out_address: String,
        asset: String,
        send_all: bool,
    ) -> Result<PayjoinTx, LwkError> {
        // Reach the inner `lwk_wollet::Wollet` via the crate-private accessor (returns a
        // MutexGuard; a PoisonError maps into LwkError::Generic).
        let wallet = self.inner_wollet().map_err(to_lwk_err)?;

        // Change-address provider backed by the wallet's own derivation.
        let mut next_index: Option<u32> = None;
        let mut change_cb = || -> Result<LwkAddress, anyhow::Error> {
            let address = wallet.change(next_index)?;
            next_index = Some(address.index() + 1);
            Ok(address.address().clone())
        };

        // Network → sideswap network + default payjoin base URL. The wallet carries its own
        // network, so (unlike the Flutter fork) we don't take it as a parameter. Regtest maps to
        // testnet, matching the fork's mainnet/testnet-only handling.
        let (network, base_url) = match wallet.network() {
            lwk_wollet::Network::Liquid => (
                sideswap_types::network::Network::Liquid,
                sideswap_payjoin::BASE_URL_PROD.to_owned(),
            ),
            // TestnetLiquid / CustomElements → testnet, matching the fork's mainnet/testnet-only handling.
            _ => (
                sideswap_types::network::Network::LiquidTestnet,
                sideswap_payjoin::BASE_URL_TESTNET.to_owned(),
            ),
        };

        let asset = LwkAssetId::from_str(&asset).map_err(to_lwk_err)?;
        let out_address = LwkAddress::from_str(&out_address).map_err(to_lwk_err)?;

        let utxos = wallet
            .utxos()
            .map_err(to_lwk_err)?
            .into_iter()
            .map(sideswap_utxo)
            .collect::<Vec<_>>();

        let recipient = sideswap_common::recipient::Recipient {
            address: out_address,
            asset_id: asset,
            amount: sats,
        };
        let mut payjoin = sideswap_payjoin::create_payjoin(
            &mut change_cb,
            payjoin_request(network, base_url, utxos, recipient, send_all),
        )
        .map_err(to_lwk_err)?;

        let network_fee = payjoin.network_fee;
        let asset_fee = payjoin.asset_fee;

        move_payjoin_signatures(&mut payjoin.pset).map_err(to_lwk_err)?;

        let unblinded_outputs = payjoin_secrets(payjoin.tx_secrets);

        Ok(PayjoinTx {
            pset: payjoin.pset.to_string(),
            network_fee,
            asset_fee,
            unblinded_outputs,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, HashMap};
    use std::sync::Arc;

    use elements::bitcoin::{self, secp256k1};
    use elements::confidential::{Asset, AssetBlindingFactor, Value, ValueBlindingFactor};
    use elements::secp256k1_zkp::{Generator, PedersenCommitment, Tag, Tweak};
    use elements::{AssetId, BlockHash, OutPoint, Transaction, TxOut, TxOutSecrets, Txid};
    use lwk_wollet::elements_miniscript::psbt::PsbtExt;
    use lwk_wollet::EC;
    use sideswap_common::send_tx::pset::{
        construct_pset, ConstructPsetArgs, ConstructedPset, PsetInput, PsetOutput,
    };
    use sideswap_common::utxo_select::{self, WalletType};
    use sideswap_payjoin::{CreatePayjoin, BASE_URL_PROD};
    use sideswap_types::network::Network;

    use super::*;
    use crate::asyncs::{finish_taxi_tx, TaxiBuild};
    use crate::chipsweep::tests::{
        blinded, explicit, offline_wallet_in, parent, wallet_holding, ACCOUNT_TYPES, DEPIX, LBTC,
        USDT,
    };
    use crate::chipsweep::{p2wpkh_script, sign_chip_inputs};
    use crate::Signer;

    const NETWORK_FEE: u64 = 49;
    const ASSET_FEE: u64 = 7_784_882;
    const SERVER_LBTC: u64 = 5_000;
    const HELD: u64 = 10_000_000_000;
    const SATS: u64 = 50_000_000;

    struct Taxi {
        wollet: Arc<Wollet>,
        signer: Arc<Signer>,
        payjoin: PayjoinTx,
        spent: HashMap<OutPoint, TxOut>,
    }

    /// The L-BTC output the server lists as its own input.
    #[derive(Clone, Copy, PartialEq)]
    enum ServerInput {
        ItsOwn,
        WalletOutput,
        ExplicitWalletOutput,
    }

    // sideswap_payjoin::take_utxos
    fn pset_input(utxo: sideswap_payjoin::Utxo) -> PsetInput {
        let is_explicit = utxo.asset_bf == AssetBlindingFactor::zero()
            || utxo.value_bf == ValueBlindingFactor::zero();
        let (asset_commitment, value_commitment) = if is_explicit {
            (Asset::Explicit(utxo.asset_id), Value::Explicit(utxo.value))
        } else {
            let generator = elements::secp256k1_zkp::Generator::new_blinded(
                &EC,
                utxo.asset_id.into_tag(),
                utxo.asset_bf.into_inner(),
            );
            (
                Asset::Confidential(generator),
                Value::new_confidential(&EC, utxo.value, generator, utxo.value_bf),
            )
        };
        PsetInput {
            txid: utxo.txid,
            vout: utxo.vout,
            script_pub_key: utxo.script_pub_key,
            asset_commitment,
            value_commitment,
            tx_out_sec: TxOutSecrets::new(utxo.asset_id, utxo.asset_bf, utxo.value, utxo.value_bf),
        }
    }

    /// What `build_payjoin_tx` returns when the wallet holds `coins`, spends the USDt ones, pays
    /// `recipient` USDt and gets `change` back, next to the L-BTC input the server lists as its
    /// own.
    fn offline_taxi(
        account_type: &str,
        coins: &[(&str, u64)],
        recipient: u64,
        change: Option<(&str, u64)>,
        server_input: ServerInput,
    ) -> Taxi {
        let asset = |id: &str| AssetId::from_str(id).unwrap();
        let (wollet, signer) = wallet_holding(account_type, coins);
        let (server_wollet, _) =
            offline_wallet_in(lwk_test_util::DEFAULT_SPECULOS_MNEMONIC, "wpkh");
        let server_address = |index| {
            let wallet = server_wollet.inner_wollet().unwrap();
            let address = wallet.address(Some(index)).unwrap();
            address.address().clone()
        };
        let server_key = secp256k1::SecretKey::from_slice(&[0x22; 32]).unwrap();
        let server_pubkey = bitcoin::PublicKey::new(server_key.public_key(&EC));

        let wallet = wollet.inner_wollet().unwrap();
        let server_script = if server_input == ServerInput::ItsOwn {
            p2wpkh_script(&server_pubkey)
        } else {
            wallet.address(Some(1)).unwrap().address().script_pubkey()
        };
        let (server_txout, server_secrets) = if server_input == ServerInput::ExplicitWalletOutput {
            (
                explicit(LBTC, SERVER_LBTC, server_script.clone()),
                TxOutSecrets::new(
                    asset(LBTC),
                    AssetBlindingFactor::zero(),
                    SERVER_LBTC,
                    ValueBlindingFactor::zero(),
                ),
            )
        } else {
            blinded(asset(LBTC), SERVER_LBTC, server_script.clone())
        };
        let server_tx = parent(vec![server_txout]);
        let server_outpoint = OutPoint::new(server_tx.txid(), 0);
        let server_utxo = sideswap_payjoin::Utxo {
            wallet_type: WalletType::Native,
            txid: server_outpoint.txid,
            vout: server_outpoint.vout,
            asset_id: asset(LBTC),
            value: SERVER_LBTC,
            asset_bf: server_secrets.asset_bf,
            value_bf: server_secrets.value_bf,
            script_pub_key: server_script,
        };

        let utxos = wallet.utxos().unwrap();
        let mut spent: HashMap<OutPoint, TxOut> = utxos
            .iter()
            .map(|utxo| {
                let tx = wallet.transaction(&utxo.outpoint.txid).unwrap().unwrap().tx;
                (
                    utxo.outpoint,
                    tx.output[utxo.outpoint.vout as usize].clone(),
                )
            })
            .collect();
        spent.insert(server_outpoint, server_tx.output[0].clone());

        let mut inputs: Vec<PsetInput> = utxos
            .into_iter()
            .filter(|utxo| utxo.unblinded.asset == asset(USDT))
            .map(sideswap_utxo)
            .map(pset_input)
            .collect();
        inputs.push(pset_input(server_utxo));
        let mut outputs = vec![
            PsetOutput {
                address: server_address(1),
                asset_id: asset(USDT),
                amount: recipient,
            },
            PsetOutput {
                address: server_address(2),
                asset_id: asset(USDT),
                amount: ASSET_FEE,
            },
            PsetOutput {
                address: server_address(3),
                asset_id: asset(LBTC),
                amount: SERVER_LBTC - NETWORK_FEE,
            },
        ];
        if let Some((change_asset, amount)) = change {
            let change = PsetOutput {
                address: wallet.change(None).unwrap().address().clone(),
                asset_id: asset(change_asset),
                amount,
            };
            outputs.insert(1, change);
        }
        drop(wallet);
        let ConstructedPset {
            blinded_pset: mut pset,
            blinded_outputs,
        } = construct_pset(ConstructPsetArgs {
            policy_asset: asset(LBTC),
            offlines: Vec::new(),
            inputs,
            outputs,
            network_fee: NETWORK_FEE,
        })
        .unwrap();
        // sideswap_payjoin::create_payjoin: every blinded output, then the server's input
        let tx_secrets = blinded_outputs
            .iter()
            .flatten()
            .map(|out| TxOutSecrets::new(out.asset_id, out.abf, out.value, out.vbf))
            .chain([server_secrets])
            .collect();

        if server_input == ServerInput::ItsOwn {
            // SideSwap's Sign reply carries its input finalized.
            let mut server_view = pset.clone();
            assert_eq!(sign_chip_inputs(&mut server_view, server_key).unwrap(), 1);
            let index = server_view
                .inputs()
                .iter()
                .position(|input| !input.partial_sigs.is_empty())
                .unwrap();
            let signature = server_view.inputs()[index].partial_sigs[&server_pubkey].clone();
            pset.inputs_mut()[index].final_script_witness =
                Some(vec![signature, server_pubkey.to_bytes()].into());
        }
        move_payjoin_signatures(&mut pset).unwrap();

        Taxi {
            wollet,
            signer,
            payjoin: PayjoinTx {
                pset: pset.to_string(),
                network_fee: NETWORK_FEE,
                asset_fee: ASSET_FEE,
                unblinded_outputs: payjoin_secrets(tx_secrets),
            },
            spent,
        }
    }

    /// Blockstream/esplora reads each `#blinded=` field as lowercase hex with the bytes reversed
    /// (client/src/lib/libwally.js) and derives the commitments from them.
    fn explorer_commitments(secret: &PayjoinTxOutSecrets) -> (Asset, Value) {
        let field = |hex: &str| -> [u8; 32] {
            assert!(hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
            let mut bytes = elements::hex::decode_to_vec(hex).unwrap();
            bytes.reverse();
            bytes.try_into().unwrap()
        };
        let generator = Generator::new_blinded(
            &EC,
            Tag::from(field(&secret.asset)),
            Tweak::from_slice(&field(&secret.asset_bf)).unwrap(),
        );
        let commitment = PedersenCommitment::new(
            &EC,
            secret.value,
            Tweak::from_slice(&field(&secret.value_bf)).unwrap(),
            generator,
        );
        (
            Asset::Confidential(generator),
            Value::Confidential(commitment),
        )
    }

    impl Taxi {
        fn finish(self, sats: u64, send_all: bool) -> Result<TaxiBuild, LwkError> {
            let (wollet, signer) = (&self.wollet, &self.signer);
            finish_taxi_tx(wollet, signer, self.payjoin, USDT, sats, send_all)
        }
    }

    /// The build's transaction, once its amount proofs, every input's script and the returned
    /// secrets have passed.
    fn signed_tx(taxi: Taxi, sats: u64, send_all: bool, case: &str) -> Transaction {
        let spent = taxi.spent.clone();
        let (tx_hex, secrets) = match taxi.finish(sats, send_all) {
            Ok(TaxiBuild::Signed {
                tx_hex,
                network_fee,
                asset_fee,
                unblinded_outputs,
            }) => {
                assert_eq!((network_fee, asset_fee), (NETWORK_FEE, ASSET_FEE), "{case}");
                (tx_hex, unblinded_outputs)
            }
            Ok(TaxiBuild::UnapprovedSpend { asset, amount }) => {
                panic!("{case}: refused over {amount} of {asset}")
            }
            Err(e) => panic!("{case}: {e}"),
        };
        let tx: Transaction =
            elements::encode::deserialize(&elements::hex::decode_to_vec(&tx_hex).unwrap()).unwrap();
        let spent_utxos: Vec<TxOut> = tx
            .input
            .iter()
            .map(|txin| spent[&txin.previous_output].clone())
            .collect();
        tx.verify_tx_amt_proofs(&EC, &spent_utxos).unwrap();
        let opened: Vec<(Asset, Value)> = secrets.iter().map(explorer_commitments).collect();
        let opens = |txout: &TxOut| opened.contains(&(txout.asset, txout.value));
        let blinded_outputs: Vec<&TxOut> = tx
            .output
            .iter()
            .filter(|txout| txout.asset.is_confidential())
            .collect();
        assert!(
            blinded_outputs.iter().all(|txout| opens(txout)),
            "{case}: an output stays blinded"
        );
        assert_eq!(
            spent_utxos.iter().filter(|utxo| opens(utxo)).count(),
            1,
            "{case}: the server's input"
        );
        assert_eq!(
            opened.len(),
            blinded_outputs.len() + 1,
            "{case}: a secret opens nothing"
        );
        let mut signed = PartiallySignedTransaction::from_tx(tx.clone());
        for (input, utxo) in signed.inputs_mut().iter_mut().zip(&spent_utxos) {
            input.witness_utxo = Some(utxo.clone());
        }
        // extract() runs the miniscript interpreter on every input, signatures included
        signed
            .extract(&EC, BlockHash::from_byte_array([0; 32]))
            .unwrap();
        tx
    }

    fn assert_refused(build: Result<TaxiBuild, LwkError>, asset: &str, amount: u64, case: &str) {
        match build {
            Ok(TaxiBuild::UnapprovedSpend {
                asset: refused,
                amount: lost,
            }) => assert_eq!((refused.as_str(), lost), (asset, amount), "{case}"),
            Ok(TaxiBuild::Signed { .. }) => panic!("{case}: signed"),
            Err(e) => panic!("{case}: {e}"),
        }
    }

    /// `SATS` of the `HELD` USDt, the rest less the fee back as change.
    fn send(account_type: &str, server_input: ServerInput) -> Taxi {
        let change = Some((USDT, HELD - SATS - ASSET_FEE));
        offline_taxi(account_type, &[(USDT, HELD)], SATS, change, server_input)
    }

    /// All `SATS` of USDt the wallet holds, in two coins, the fee taken out of them; its DePix is
    /// not touched.
    fn send_all(account_type: &str) -> Taxi {
        let coins = [(USDT, SATS - 20_000_000), (USDT, 20_000_000), (DEPIX, 500)];
        let sent = SATS - ASSET_FEE;
        offline_taxi(account_type, &coins, sent, None, ServerInput::ItsOwn)
    }

    /// The coin selection `sideswap_payjoin::create_payjoin` runs on a request, with a Start reply
    /// of one server coin at the price and fixed fee behind `ASSET_FEE`.
    fn select_coins(
        request: &CreatePayjoin,
    ) -> Result<utxo_select::payjoin::Res, utxo_select::Error> {
        let asset = |id: &str| AssetId::from_str(id).unwrap();
        utxo_select::payjoin::select(utxo_select::payjoin::Args {
            policy_asset: asset(LBTC),
            fee_asset: request.fee_asset,
            price: 77_242.5,
            fixed_fee: 4_000_000,
            use_all_utxos: request.use_all_utxos,
            utxos: request
                .utxos
                .iter()
                .map(|utxo| utxo_select::Utxo {
                    wallet: utxo.wallet_type,
                    asset_id: utxo.asset_id,
                    value: utxo.value,
                    txid: utxo.txid,
                    vout: utxo.vout,
                })
                .collect(),
            server_utxos: vec![utxo_select::Utxo {
                wallet: WalletType::Native,
                asset_id: asset(LBTC),
                value: SERVER_LBTC,
                txid: Txid::from_byte_array([0; 32]),
                vout: 0,
            }],
            recipients: request
                .recipients
                .iter()
                .map(|recipient| utxo_select::Recipient {
                    address: utxo_select::RecipientAddress::Known(recipient.address.clone()),
                    asset_id: recipient.asset_id,
                    amount: recipient.amount,
                })
                .collect(),
            deduct_fee: request.deduct_fee,
            force_change_wallets: BTreeMap::new(),
        })
    }

    #[test]
    fn a_send_all_spends_the_sent_asset_only() {
        let asset = |id: &str| AssetId::from_str(id).unwrap();
        for account_type in ACCOUNT_TYPES {
            let (wollet, _) = wallet_holding(
                account_type,
                &[(USDT, 3_000_000_000), (USDT, 2_000_000_000), (DEPIX, 500)],
            );
            let wallet = wollet.inner_wollet().unwrap();
            let utxos = wallet
                .utxos()
                .unwrap()
                .into_iter()
                .map(sideswap_utxo)
                .collect();
            let recipient = sideswap_common::recipient::Recipient {
                address: wallet.address(Some(7)).unwrap().address().clone(),
                asset_id: asset(USDT),
                amount: 5_000_000_000,
            };

            let request = payjoin_request(
                Network::Liquid,
                BASE_URL_PROD.to_owned(),
                utxos,
                recipient,
                true,
            );
            assert!(!request.use_all_utxos, "{account_type}");
            assert_eq!(request.deduct_fee, Some(0), "{account_type}");

            let coins = select_coins(&request).unwrap();
            assert_eq!(coins.inputs.len(), 2, "{account_type}");
            assert!(
                coins.inputs.iter().all(|coin| coin.asset_id == asset(USDT)),
                "{account_type}"
            );
            assert!(coins.change.is_empty(), "{account_type}");
            assert_eq!(
                coins.updated_recipients[0].amount,
                5_000_000_000 - coins.server_fee,
                "{account_type}"
            );
        }
    }

    #[test]
    fn signs_a_build_that_takes_what_the_send_approved() {
        for account_type in ACCOUNT_TYPES {
            let taxi = send(account_type, ServerInput::ItsOwn);
            let tx = signed_tx(taxi, SATS, false, account_type);
            assert_eq!(tx.input.len(), 2, "{account_type}");
        }
    }

    #[test]
    fn refuses_a_wallet_output_listed_as_the_server_input() {
        for account_type in ACCOUNT_TYPES {
            let build = send(account_type, ServerInput::WalletOutput).finish(SATS, false);
            assert_refused(build, LBTC, SERVER_LBTC, account_type);
        }
    }

    #[test]
    fn signs_nothing_when_the_listed_wallet_output_is_explicit() {
        for account_type in ACCOUNT_TYPES {
            match send(account_type, ServerInput::ExplicitWalletOutput).finish(SATS, false) {
                Ok(TaxiBuild::Signed { .. }) => panic!("{account_type}: signed"),
                Ok(TaxiBuild::UnapprovedSpend { .. }) => {}
                // get_details cannot value an explicit wallet input, so the build stops there
                Err(e) => assert!(
                    e.to_string().contains("InputNotBlinded"),
                    "{account_type}: {e}"
                ),
            }
        }
    }

    #[test]
    fn refuses_a_build_that_takes_more_of_the_sent_asset_than_approved() {
        for account_type in ACCOUNT_TYPES {
            let build = send(account_type, ServerInput::ItsOwn).finish(SATS - 1, false);
            assert_refused(build, USDT, SATS + ASSET_FEE, account_type);

            let build = send_all(account_type).finish(SATS - 1, true);
            assert_refused(build, USDT, SATS, account_type);
        }
    }

    #[test]
    fn signs_a_send_all_that_leaves_the_other_asset_alone() {
        for account_type in ACCOUNT_TYPES {
            let taxi = send_all(account_type);
            let depix: Vec<OutPoint> = {
                let wallet = taxi.wollet.inner_wollet().unwrap();
                let depix = AssetId::from_str(DEPIX).unwrap();
                wallet
                    .utxos()
                    .unwrap()
                    .into_iter()
                    .filter(|utxo| utxo.unblinded.asset == depix)
                    .map(|utxo| utxo.outpoint)
                    .collect()
            };
            assert_eq!(depix.len(), 1, "{account_type}");

            let tx = signed_tx(taxi, SATS, true, account_type);
            assert_eq!(tx.input.len(), 3, "{account_type}");
            assert!(
                tx.input
                    .iter()
                    .all(|txin| !depix.contains(&txin.previous_output)),
                "{account_type}"
            );
        }
    }
}
