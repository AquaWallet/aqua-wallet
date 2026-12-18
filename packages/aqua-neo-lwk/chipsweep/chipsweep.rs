//! Injected into `lwk_bindings` as `src/chipsweep.rs` by `chipsweep/apply-chipsweep.sh`.

use std::collections::HashSet;
use std::str::FromStr;
use std::sync::Arc;

use elements::bitcoin::bip32::{DerivationPath, Fingerprint};
use elements::bitcoin::hashes::Hash;
use elements::bitcoin::{self, secp256k1};
use elements::confidential::{AssetBlindingFactor, ValueBlindingFactor};
use elements::pset::PartiallySignedTransaction;
use lwk_wollet::elements_miniscript::descriptor::Wpkh;
use lwk_wollet::EC;

use crate::asyncs::join_err;
use crate::{LwkError, Pset, Signer, Wollet};

#[derive(uniffi::Record)]
pub struct ChipSweepInput {
    pub txid: String,
    pub tx_hex: String,
    pub vout: u32,
}

#[derive(uniffi::Enum)]
pub enum ChipSweepBuild {
    Signed {
        tx_hex: String,
        txid: String,
        fee: u64,
    },
    InsufficientFee,
}

#[uniffi::export(async_runtime = "tokio")]
impl Wollet {
    /// Sends every chip output in `inputs` to `recipient` in one transaction whose fee this
    /// wallet's L-BTC pays. Returns it signed and finalized; nothing is broadcast.
    pub async fn build_chip_sweep_tx_async(
        self: Arc<Self>,
        signer: Arc<Signer>,
        chip_key: Vec<u8>,
        inputs: Vec<ChipSweepInput>,
        recipient: String,
        fee_rate_sat_vb: f32,
    ) -> Result<ChipSweepBuild, LwkError> {
        tokio::task::spawn_blocking(move || {
            // The whole build runs on this one guard: the bindings' own Wollet methods lock the
            // same mutex, so calling any of them from here would deadlock.
            let wallet = self
                .inner_wollet()
                .map_err(|e| LwkError::Generic { msg: e.to_string() })?;
            build_chip_sweep(
                &wallet,
                &signer,
                &chip_key,
                &inputs,
                &recipient,
                fee_rate_sat_vb,
            )
        })
        .await
        .map_err(join_err)?
    }
}

pub(crate) fn build_chip_sweep(
    wallet: &lwk_wollet::Wollet,
    signer: &Signer,
    chip_key: &[u8],
    inputs: &[ChipSweepInput],
    recipient: &str,
    fee_rate_sat_vb: f32,
) -> Result<ChipSweepBuild, LwkError> {
    let key = secp256k1::SecretKey::from_slice(chip_key)?;
    if inputs.is_empty() {
        return Err(refusal("no chip outputs to spend"));
    }
    // TxBuilder takes sat/kvB
    let fee_rate =
        lwk_common::FeeRate::from_sat_kvb(fee_rate_sat_vb * 1000.0).ok_or_else(|| {
            refusal(format!(
                "fee rate {fee_rate_sat_vb} sat/vB is not a positive number"
            ))
        })?;
    let chip_pubkey = bitcoin::PublicKey::new(key.public_key(&EC));
    let utxos = inputs
        .iter()
        .map(|input| chip_external_utxo(input, &chip_pubkey))
        .collect::<Result<Vec<_>, _>>()?;

    let mut outpoints = HashSet::new();
    for (input, utxo) in inputs.iter().zip(&utxos) {
        if !outpoints.insert(utxo.outpoint) {
            return Err(refusal(format!(
                "{}:{} is listed twice",
                input.txid, input.vout
            )));
        }
    }
    let asset = utxos[0].unblinded.asset;
    if utxos.iter().any(|utxo| utxo.unblinded.asset != asset) {
        return Err(refusal("the chip outputs hold more than one asset"));
    }
    let total = utxos
        .iter()
        .try_fold(0u64, |total, utxo| total.checked_add(utxo.unblinded.value))
        .ok_or_else(|| refusal("the chip outputs' total overflows"))?;
    let recipient = elements::Address::from_str(recipient)?;

    let built = lwk_wollet::TxBuilder::new(wallet.network())
        .add_external_utxos(utxos)?
        .add_recipient(&recipient, total, asset)?
        .fee_rate(Some(fee_rate))
        .finish(wallet);
    let pset = match built {
        Ok(pset) => pset,
        Err(lwk_wollet::Error::InsufficientFunds { asset_id, .. })
            if asset_id == wallet.policy_asset() =>
        {
            return Ok(ChipSweepBuild::InsufficientFee);
        }
        Err(e) => return Err(e.into()),
    };

    let mut pset = signer.sign(&Pset::from(pset))?.inner();
    let signed = sign_chip_inputs(&mut pset, key)?;
    if signed as usize != inputs.len() {
        return Err(refusal(format!(
            "signed {signed} of {} chip inputs",
            inputs.len()
        )));
    }
    let tx = wallet.finalize(&mut pset)?;
    // LWK's finalize still returns the transaction when it could not finalize some inputs.
    if let Some(index) = tx
        .input
        .iter()
        .position(|txin| txin.witness.script_witness.is_empty())
    {
        return Err(refusal(format!("input {index} is not signed")));
    }
    Ok(ChipSweepBuild::Signed {
        tx_hex: elements::encode::serialize_hex(&tx),
        txid: tx.txid().to_string(),
        fee: tx.fee_in(wallet.policy_asset()),
    })
}

fn chip_external_utxo(
    input: &ChipSweepInput,
    chip_pubkey: &bitcoin::PublicKey,
) -> Result<lwk_wollet::ExternalUtxo, LwkError> {
    let ChipSweepInput { txid, tx_hex, vout } = input;
    let tx: elements::Transaction =
        elements::encode::deserialize(&elements::hex::decode_to_vec(tx_hex)?)?;
    if tx.txid() != elements::Txid::from_str(txid)? {
        return Err(refusal(format!(
            "transaction hex does not match txid {txid}"
        )));
    }
    let txout = tx
        .output
        .get(*vout as usize)
        .ok_or_else(|| refusal(format!("{txid} has no output {vout}")))?;
    if txout.script_pubkey != p2wpkh_script(chip_pubkey) {
        return Err(refusal(format!(
            "{txid}:{vout} is not paid to the chip key"
        )));
    }
    let unblinded = explicit_tx_out_secrets(txout)
        .ok_or_else(|| refusal(format!("{txid}:{vout} is confidential")))?;
    let max_weight_to_satisfy = Wpkh::new(*chip_pubkey)
        .map_err(|e| LwkError::Generic { msg: e.to_string() })?
        .max_weight_to_satisfy();
    Ok(lwk_wollet::ExternalUtxo {
        outpoint: elements::OutPoint::new(tx.txid(), *vout),
        txout: txout.clone(),
        tx: None,
        unblinded,
        max_weight_to_satisfy,
    })
}

fn explicit_tx_out_secrets(txout: &elements::TxOut) -> Option<elements::TxOutSecrets> {
    Some(elements::TxOutSecrets::new(
        txout.asset.explicit()?,
        AssetBlindingFactor::zero(),
        txout.value.explicit()?,
        ValueBlindingFactor::zero(),
    ))
}

pub(crate) fn sign_chip_inputs(
    pset: &mut PartiallySignedTransaction,
    key: secp256k1::SecretKey,
) -> Result<u32, LwkError> {
    let chip_pubkey = bitcoin::PublicKey::new(key.public_key(&EC));
    let chip_script = p2wpkh_script(&chip_pubkey);
    let hash = chip_pubkey.pubkey_hash().to_byte_array();
    let key_source = (
        Fingerprint::from([hash[0], hash[1], hash[2], hash[3]]),
        DerivationPath::master(),
    );
    let mut controls_an_input = false;
    for input in pset.inputs_mut() {
        let pays_the_chip = input
            .witness_utxo
            .as_ref()
            .is_some_and(|utxo| utxo.script_pubkey == chip_script);
        if pays_the_chip {
            // sign_with_seckey signs exactly the inputs whose bip32_derivation lists the key,
            // whatever the fingerprint and path say.
            input
                .bip32_derivation
                .insert(chip_pubkey, key_source.clone());
            controls_an_input = true;
        }
    }
    if !controls_an_input {
        return Err(refusal("the chip key controls no input"));
    }
    Ok(lwk_signer::sign_with_seckey(key, pset)?)
}

pub(crate) fn p2wpkh_script(pubkey: &bitcoin::PublicKey) -> elements::Script {
    elements::Address::p2wpkh(pubkey, None, &elements::AddressParams::LIQUID).script_pubkey()
}

fn refusal(reason: impl std::fmt::Display) -> LwkError {
    LwkError::Generic {
        msg: format!("chip sweep: {reason}"),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use elements::bitcoin::bip32::ChildNumber;
    use elements::confidential::{Asset, Nonce, Value};
    use elements::pset::{Input, Output};
    use elements::secp256k1_zkp::{Generator, PedersenCommitment, Tag};
    use elements::{
        Address, AssetId, BlockHash, LockTime, OutPoint, Script, Transaction, TxIn, TxOut,
        TxOutSecrets, TxOutWitness,
    };
    use lwk_wollet::clients::LastUnused;
    use lwk_wollet::elements_miniscript::psbt::PsbtExt;
    use lwk_wollet::{AddressResult, Chain, DownloadTxResult, Update};

    use super::*;
    use crate::{Mnemonic, Network};

    // The canonical Casascius mini key S6c56bnXQiBjk9mqSYE7ykVQ7NzrRy (also in __tests__/pokerchip/chipKey.test.ts).
    const CHIP_SCALAR: &str = "4c7a9640c72dc2099f23715d0c8a0d8a35f8906e3cab61dd3f78b67bf887c9ab";
    // Its compressed P2WPKH on Liquid; script 0014f78c1591f3f34fd1fe339dc371069b7b492bf370.
    const CHIP_ADDRESS: &str = "ex1q77xpty0n7d8arl3nnhphzp5m0dyjhumsxhpg3c";
    pub(crate) const USDT: &str =
        "ce091c998b83c78bb71a632313ba3760f1763d9cfcffae02258ffa9865a37bd2";
    pub(crate) const LBTC: &str =
        "6f0279e9ed041c3d710a9f57d0c02928416460c4b722ae3457a11eec381c526d";
    pub(crate) const DEPIX: &str =
        "02f22f8d9c76ab41661a2729e4752e2c5d1a263012141b86ea98af5472df5189";

    fn chip_key() -> secp256k1::SecretKey {
        secp256k1::SecretKey::from_str(CHIP_SCALAR).unwrap()
    }

    fn chip_pubkey() -> bitcoin::PublicKey {
        bitcoin::PublicKey::new(chip_key().public_key(&EC))
    }

    fn chip_script() -> Script {
        Address::from_str(CHIP_ADDRESS).unwrap().script_pubkey()
    }

    fn other_script() -> Script {
        let key = secp256k1::SecretKey::from_slice(&[0x11; 32]).unwrap();
        p2wpkh_script(&bitcoin::PublicKey::new(key.public_key(&EC)))
    }

    pub(crate) fn explicit(asset: &str, value: u64, script: Script) -> TxOut {
        TxOut {
            asset: Asset::Explicit(AssetId::from_str(asset).unwrap()),
            value: Value::Explicit(value),
            nonce: Nonce::Null,
            script_pubkey: script,
            witness: TxOutWitness::default(),
        }
    }

    fn confidential(script: Script) -> TxOut {
        blinded(AssetId::from_str(USDT).unwrap(), 100_000_000, script).0
    }

    pub(crate) fn blinded(asset: AssetId, value: u64, script: Script) -> (TxOut, TxOutSecrets) {
        let abf = AssetBlindingFactor::from_slice(&[1; 32]).unwrap();
        let vbf = ValueBlindingFactor::from_slice(&[2; 32]).unwrap();
        let tag = Tag::from(asset.to_byte_array());
        let generator = Generator::new_blinded(&EC, tag, abf.into_inner());
        let commitment = PedersenCommitment::new(&EC, value, vbf.into_inner(), generator);
        let txout = TxOut {
            asset: Asset::Confidential(generator),
            value: Value::Confidential(commitment),
            nonce: Nonce::Null,
            script_pubkey: script,
            witness: TxOutWitness::default(),
        };
        (txout, TxOutSecrets::new(asset, abf, value, vbf))
    }

    pub(crate) fn parent(outputs: Vec<TxOut>) -> Transaction {
        Transaction {
            version: 2,
            lock_time: LockTime::ZERO,
            input: vec![TxIn::default()],
            output: outputs,
        }
    }

    fn input(tx: &Transaction, vout: u32) -> ChipSweepInput {
        ChipSweepInput {
            txid: tx.txid().to_string(),
            tx_hex: elements::encode::serialize_hex(tx),
            vout,
        }
    }

    fn offline_wallet() -> (Arc<Wollet>, Arc<Signer>) {
        offline_wallet_in(lwk_test_util::TEST_MNEMONIC, "wpkh")
    }

    /// The app opens LWK on GDK's nested segwit account; LWK's own default is native.
    pub(crate) const ACCOUNT_TYPES: [&str; 2] = ["wpkh", "shwpkh"];

    pub(crate) fn offline_wallet_in(
        mnemonic: &str,
        account_type: &str,
    ) -> (Arc<Wollet>, Arc<Signer>) {
        let network = Network::mainnet();
        let mnemonic = Mnemonic::new(mnemonic).unwrap();
        let signer = Signer::new(&mnemonic, &network).unwrap();
        let descriptor = signer.ss_desc(account_type, 0).unwrap();
        let wollet = Wollet::new(&network, &descriptor, None).unwrap();
        (wollet, signer)
    }

    fn funded_wallet() -> (Arc<Wollet>, Arc<Signer>) {
        wallet_holding("wpkh", &[(LBTC, 100_000)])
    }

    pub(crate) fn wallet_holding(
        account_type: &str,
        coins: &[(&str, u64)],
    ) -> (Arc<Wollet>, Arc<Signer>) {
        let (wollet, signer) = offline_wallet_in(lwk_test_util::TEST_MNEMONIC, account_type);
        let mut wallet = wollet.inner_wollet().unwrap();
        let receive = wallet.address(Some(0)).unwrap();
        let (funding, secrets): (Vec<_>, Vec<_>) = coins
            .iter()
            .map(|&(asset, value)| {
                blinded(
                    AssetId::from_str(asset).unwrap(),
                    value,
                    receive.address().script_pubkey(),
                )
            })
            .unzip();
        let funding_tx = parent(funding);
        let txid = funding_tx.txid();
        let path = |chain, index, address: AddressResult| {
            let address = address.address();
            let index = ChildNumber::from_normal_idx(index).unwrap();
            (
                chain,
                index,
                address.script_pubkey(),
                address.blinding_pubkey,
            )
        };
        let update = Update {
            version: 4,
            wollet_status: wallet.status(),
            new_txs: DownloadTxResult {
                txs: vec![(txid, funding_tx)],
                unblinds: secrets
                    .into_iter()
                    .enumerate()
                    .map(|(vout, secrets)| (OutPoint::new(txid, vout as u32), secrets))
                    .collect(),
            },
            txid_height_new: vec![(txid, None)],
            txid_height_delete: vec![],
            timestamps: vec![],
            // Address 1 and change 0 receive a sweep, so the wallet needs them to see its result.
            scripts_with_blinding_pubkey: vec![
                path(Chain::External, 0, receive),
                path(Chain::External, 1, wallet.address(Some(1)).unwrap()),
                path(Chain::Internal, 0, wallet.change(Some(0)).unwrap()),
            ],
            tip: lwk_test_util::liquid_block_header_2_963_520(),
            unspent: vec![],
            last_unused: LastUnused::default(),
        };
        wallet.apply_update(update).unwrap();
        drop(wallet);
        (wollet, signer)
    }

    fn sweep_usdt_chip(
        wallet: &lwk_wollet::Wollet,
        signer: &Signer,
        recipient_index: u32,
    ) -> (Transaction, Result<ChipSweepBuild, LwkError>) {
        let chip_tx = parent(vec![explicit(USDT, 100_000_000, chip_script())]);
        let recipient = wallet.address(Some(recipient_index)).unwrap();
        let result = build_chip_sweep(
            wallet,
            signer,
            &chip_key().secret_bytes(),
            &[input(&chip_tx, 0)],
            &recipient.address().to_string(),
            0.1,
        );
        (chip_tx, result)
    }

    fn pset_spending(spent: &[(&Transaction, u32)]) -> PartiallySignedTransaction {
        let mut pset = PartiallySignedTransaction::new_v2();
        for &(tx, vout) in spent {
            let mut input = Input::from_prevout(OutPoint::new(tx.txid(), vout));
            input.witness_utxo = Some(tx.output[vout as usize].clone());
            pset.add_input(input);
        }
        let usdt = AssetId::from_str(USDT).unwrap();
        let lbtc = AssetId::from_str(LBTC).unwrap();
        pset.add_output(Output::new_explicit(
            other_script(),
            100_000_000,
            usdt,
            None,
        ));
        pset.add_output(Output::new_explicit(Script::new(), 100, lbtc, None));
        pset
    }

    #[test]
    fn turns_an_explicit_chip_output_into_an_external_utxo() {
        let tx = parent(vec![explicit(USDT, 100_000_000, chip_script())]);
        let utxo = chip_external_utxo(&input(&tx, 0), &chip_pubkey()).unwrap();
        assert_eq!(utxo.outpoint, OutPoint::new(tx.txid(), 0));
        assert!(utxo.tx.is_none());
        assert_eq!(utxo.unblinded.asset.to_string(), USDT);
        assert_eq!(utxo.unblinded.value, 100_000_000);
        assert_eq!(utxo.unblinded.asset_bf, AssetBlindingFactor::zero());
        assert_eq!(utxo.unblinded.value_bf, ValueBlindingFactor::zero());
        assert_eq!(utxo.max_weight_to_satisfy, 107);
    }

    #[test]
    fn refuses_chip_inputs_it_cannot_spend() {
        let (wollet, signer) = offline_wallet();
        let wallet = wollet.inner_wollet().unwrap();
        let address = wallet.address(Some(0)).unwrap().address().to_string();
        let recipient = address.as_str();
        let chip = chip_key().secret_bytes();
        let usdt = parent(vec![explicit(USDT, 100_000_000, chip_script())]);
        let other = parent(vec![explicit(USDT, 100_000_000, other_script())]);
        let two_assets = parent(vec![
            explicit(USDT, 100_000_000, chip_script()),
            explicit(LBTC, 1_000, chip_script()),
        ]);
        let past_u64 = parent(vec![
            explicit(USDT, u64::MAX, chip_script()),
            explicit(USDT, 1, chip_script()),
        ]);
        let foreign_hex = ChipSweepInput {
            txid: other.txid().to_string(),
            ..input(&usdt, 0)
        };
        let confidential_parent = parent(vec![confidential(chip_script())]);

        let cases = vec![
            (
                "no outputs",
                chip,
                vec![],
                recipient,
                0.1,
                "no chip outputs",
            ),
            (
                "invalid key",
                [0u8; 32],
                vec![input(&usdt, 0)],
                recipient,
                0.1,
                "InvalidSecretKey",
            ),
            (
                "zero fee rate",
                chip,
                vec![input(&usdt, 0)],
                recipient,
                0.0,
                "is not a positive number",
            ),
            (
                "fee rate not a number",
                chip,
                vec![input(&usdt, 0)],
                recipient,
                f32::NAN,
                "is not a positive number",
            ),
            (
                "foreign parent hex",
                chip,
                vec![foreign_hex],
                recipient,
                0.1,
                "does not match txid",
            ),
            (
                "index past the end",
                chip,
                vec![input(&usdt, 1)],
                recipient,
                0.1,
                "has no output 1",
            ),
            (
                "another key's output",
                chip,
                vec![input(&other, 0)],
                recipient,
                0.1,
                "is not paid to the chip key",
            ),
            (
                "confidential output",
                chip,
                vec![input(&confidential_parent, 0)],
                recipient,
                0.1,
                "is confidential",
            ),
            (
                "listed twice",
                chip,
                vec![input(&usdt, 0), input(&usdt, 0)],
                recipient,
                0.1,
                "is listed twice",
            ),
            (
                "two assets",
                chip,
                vec![input(&two_assets, 0), input(&two_assets, 1)],
                recipient,
                0.1,
                "more than one asset",
            ),
            (
                "total past u64",
                chip,
                vec![input(&past_u64, 0), input(&past_u64, 1)],
                recipient,
                0.1,
                "total overflows",
            ),
            (
                "unconfidential recipient",
                chip,
                vec![input(&usdt, 0)],
                CHIP_ADDRESS,
                0.1,
                "NotConfidentialAddress",
            ),
        ];
        for (case, key, inputs, recipient, fee_rate, fragment) in cases {
            match build_chip_sweep(&wallet, &signer, &key, &inputs, recipient, fee_rate) {
                Err(e) => assert!(e.to_string().contains(fragment), "{case}: {e}"),
                Ok(_) => panic!("{case}: not refused"),
            }
        }
    }

    #[test]
    fn a_wallet_without_lbtc_cannot_pay_the_fee() {
        let (wollet, signer) = offline_wallet();
        let wallet = wollet.inner_wollet().unwrap();
        let (_, result) = sweep_usdt_chip(&wallet, &signer, 0);
        assert!(
            matches!(result, Ok(ChipSweepBuild::InsufficientFee)),
            "{:?}",
            result.err()
        );
    }

    #[test]
    fn signs_every_input_the_chip_key_controls_and_no_other() {
        let chip_tx = parent(vec![
            explicit(USDT, 60_000_000, chip_script()),
            explicit(USDT, 40_000_000, chip_script()),
        ]);
        let other_tx = parent(vec![explicit(LBTC, 1_000, other_script())]);
        let mut pset = pset_spending(&[(&chip_tx, 0), (&chip_tx, 1), (&other_tx, 0)]);
        assert_eq!(sign_chip_inputs(&mut pset, chip_key()).unwrap(), 2);
        assert!(pset.inputs()[0].partial_sigs.contains_key(&chip_pubkey()));
        assert!(pset.inputs()[1].partial_sigs.contains_key(&chip_pubkey()));
        assert!(pset.inputs()[2].partial_sigs.is_empty());
    }

    #[test]
    fn the_chip_signature_satisfies_its_input() {
        let chip_tx = parent(vec![explicit(USDT, 100_000_000, chip_script())]);
        let mut pset = pset_spending(&[(&chip_tx, 0)]);
        sign_chip_inputs(&mut pset, chip_key()).unwrap();
        // elements-miniscript's finalize ends with an interpreter check that verifies the signature
        lwk_wollet::elements_miniscript::psbt::finalize(
            &mut pset,
            &EC,
            BlockHash::from_byte_array([0; 32]),
        )
        .unwrap();
        let witness = pset.inputs()[0].final_script_witness.clone().unwrap();
        assert_eq!(witness.len(), 2);
        assert_eq!(witness[1], chip_pubkey().to_bytes());
    }

    #[test]
    fn refuses_a_key_that_controls_no_input() {
        let other_tx = parent(vec![explicit(USDT, 100_000_000, other_script())]);
        let mut pset = pset_spending(&[(&other_tx, 0)]);
        let err = sign_chip_inputs(&mut pset, chip_key()).unwrap_err();
        assert!(err.to_string().contains("controls no input"));
        assert!(pset.inputs()[0].partial_sigs.is_empty());
        assert!(pset.inputs()[0].bip32_derivation.is_empty());
    }

    #[test]
    fn sweeps_an_explicit_chip_output_into_a_funded_wallet() {
        let (wollet, signer) = funded_wallet();
        let mut wallet = wollet.inner_wollet().unwrap();
        let lbtc = wallet.policy_asset();
        let (chip_tx, result) = sweep_usdt_chip(&wallet, &signer, 1);
        let (tx_hex, txid, fee) = match result {
            Ok(ChipSweepBuild::Signed { tx_hex, txid, fee }) => (tx_hex, txid, fee),
            Ok(ChipSweepBuild::InsufficientFee) => panic!("insufficient fee"),
            Err(e) => panic!("{e}"),
        };
        let tx: Transaction =
            elements::encode::deserialize(&elements::hex::decode_to_vec(&tx_hex).unwrap()).unwrap();
        assert_eq!(tx.input.len(), 2);
        assert_eq!(txid, tx.txid().to_string());
        assert_eq!(fee, tx.fee_in(lbtc));
        // LWK charges the rate on the CT-discounted size, estimated with worst-case signatures and
        // rounded up: at 0.1 sat/vB the fee is a tenth of that size plus less than 2 sats.
        let charged_vsize = tx.discount_vsize() as u64;
        assert!(
            (charged_vsize..charged_vsize + 20).contains(&(fee * 10)),
            "fee {fee} for a discounted vsize of {charged_vsize}"
        );

        let spent_utxos: Vec<TxOut> = tx
            .input
            .iter()
            .map(|txin| {
                let prevout = txin.previous_output;
                let parent_tx = if prevout.txid == chip_tx.txid() {
                    chip_tx.clone()
                } else {
                    wallet.transaction(&prevout.txid).unwrap().unwrap().tx
                };
                parent_tx.output[prevout.vout as usize].clone()
            })
            .collect();
        tx.verify_tx_amt_proofs(&EC, &spent_utxos).unwrap(); // range, surjection, balance
        let mut signed = PartiallySignedTransaction::from_tx(tx.clone());
        for (input, utxo) in signed.inputs_mut().iter_mut().zip(&spent_utxos) {
            input.witness_utxo = Some(utxo.clone());
        }
        // extract() runs the miniscript interpreter on every input, signatures included
        signed
            .extract(&EC, BlockHash::from_byte_array([0; 32]))
            .unwrap();

        wallet.apply_transaction(tx).unwrap();
        let balance = wallet.balance().unwrap();
        let usdt = AssetId::from_str(USDT).unwrap();
        assert_eq!(balance.get(&usdt), Some(&100_000_000));
        assert_eq!(balance.get(&lbtc), Some(&(100_000 - fee)));
    }

    #[test]
    fn refuses_a_signer_that_does_not_own_the_wallet() {
        let (wollet, _) = funded_wallet();
        let wallet = wollet.inner_wollet().unwrap();
        let mnemonic = Mnemonic::new(lwk_test_util::DEFAULT_SPECULOS_MNEMONIC).unwrap();
        let stranger = Signer::new(&mnemonic, &Network::mainnet()).unwrap();
        let (_, result) = sweep_usdt_chip(&wallet, &stranger, 1);
        let err = result.err().expect("a refusal");
        assert!(err.to_string().contains("No signature added"));
    }
}
