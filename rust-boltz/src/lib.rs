//! UniFFI bindings for boltz-client
//!
//! This crate provides React Native bindings for Boltz submarine swaps,
//! mirroring the Flutter boltz package API.

use std::str::FromStr;
use std::sync::Arc;
use tokio::runtime::Runtime;

use boltz_client::{
    boltz::{Cooperative, SwapTxKind},
    elements::{
        encode::{deserialize, Decodable},
        hashes::hex::DisplayHex,
        AssetId, BlockHash, BlockHeader, OutPoint, Script, Transaction, TxOut, TxOutSecrets,
    },
    network::{electrum::ElectrumLiquidClient, Chain as AllChains, LiquidClient, LiquidChain, Network},
    swaps::{
        boltz::{BoltzApiClientV2, SubmarineClaimTxResponse},
        magic_routing, SwapScriptCommon,
    },
    util::secrets::{Preimage, SwapMasterKey},
    ElementsAddress, ElementsLockTime, Hash, Keypair, LBtcSwapScript, LBtcSwapTx, PublicKey,
    Secp256k1, Serialize, ZKKeyPair, ZKSecp256k1,
};
use serde_json::Value;

// Use proc-macro approach with explicit namespace
uniffi::setup_scaffolding!("boltz_uniffi");

// ============================================
// ERROR HANDLING
// ============================================

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum BoltzError {
    #[error("{kind}: {msg}")]
    General { kind: String, msg: String },
}

impl BoltzError {
    fn new(kind: impl Into<String>, msg: impl Into<String>) -> Self {
        BoltzError::General {
            kind: kind.into(),
            msg: msg.into(),
        }
    }
}

impl From<boltz_client::error::Error> for BoltzError {
    fn from(e: boltz_client::error::Error) -> Self {
        BoltzError::new("Boltz", format!("{:?}", e))
    }
}

impl From<serde_json::Error> for BoltzError {
    fn from(e: serde_json::Error) -> Self {
        BoltzError::new("JSON", format!("{:?}", e))
    }
}

// ============================================
// ENUMS
// ============================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, uniffi::Enum)]
pub enum SwapType {
    Submarine,
    Reverse,
}

impl From<SwapType> for boltz_client::swaps::boltz::SwapType {
    fn from(st: SwapType) -> Self {
        match st {
            SwapType::Submarine => boltz_client::swaps::boltz::SwapType::Submarine,
            SwapType::Reverse => boltz_client::swaps::boltz::SwapType::ReverseSubmarine,
        }
    }
}

impl From<boltz_client::swaps::boltz::SwapType> for SwapType {
    fn from(st: boltz_client::swaps::boltz::SwapType) -> Self {
        match st {
            boltz_client::swaps::boltz::SwapType::Submarine => SwapType::Submarine,
            boltz_client::swaps::boltz::SwapType::ReverseSubmarine => SwapType::Reverse,
            _ => SwapType::Submarine,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, uniffi::Enum)]
pub enum Chain {
    Liquid,
    LiquidTestnet,
}

impl From<Chain> for AllChains {
    fn from(c: Chain) -> Self {
        match c {
            Chain::Liquid => AllChains::Liquid(LiquidChain::Liquid),
            Chain::LiquidTestnet => AllChains::Liquid(LiquidChain::LiquidTestnet),
        }
    }
}

impl From<Chain> for LiquidChain {
    fn from(c: Chain) -> Self {
        match c {
            Chain::Liquid => LiquidChain::Liquid,
            Chain::LiquidTestnet => LiquidChain::LiquidTestnet,
        }
    }
}

impl From<Chain> for Network {
    fn from(c: Chain) -> Self {
        // Swap-key derivation is network-independent in key material; the network only selects
        // xprv version bytes, so mapping Liquid->Mainnet / LiquidTestnet->Testnet is safe.
        match c {
            Chain::Liquid => Network::Mainnet,
            Chain::LiquidTestnet => Network::Testnet,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, uniffi::Enum)]
pub enum Side {
    Lockup,
    Claim,
}

impl From<Side> for boltz_client::swaps::boltz::Side {
    fn from(s: Side) -> Self {
        match s {
            Side::Lockup => boltz_client::swaps::boltz::Side::Lockup,
            Side::Claim => boltz_client::swaps::boltz::Side::Claim,
        }
    }
}

impl From<boltz_client::swaps::boltz::Side> for Side {
    fn from(s: boltz_client::swaps::boltz::Side) -> Self {
        match s {
            boltz_client::swaps::boltz::Side::Lockup => Side::Lockup,
            boltz_client::swaps::boltz::Side::Claim => Side::Claim,
        }
    }
}

#[derive(Debug, Clone, uniffi::Enum)]
pub enum TxFee {
    Absolute { sats: u64 },
    Relative { factor: f64 },
}

impl From<TxFee> for boltz_client::fees::Fee {
    fn from(fee: TxFee) -> Self {
        match fee {
            TxFee::Absolute { sats } => boltz_client::fees::Fee::Absolute(sats),
            TxFee::Relative { factor } => boltz_client::fees::Fee::Relative(factor),
        }
    }
}

// ============================================
// DATA STRUCTURES
// ============================================

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, uniffi::Record)]
pub struct KeyPair {
    pub secret_key: String,
    pub public_key: String,
}

impl KeyPair {
    /// Derive a swap keypair from a mnemonic.
    ///
    /// In v0.4.x, `SwapMasterKey` derives a BIP85 swap-mnemonic from `mnemonic`, then
    /// `derive_swapkey(index)` returns the per-swap key at `m/44/0/0/0/{index}`. Derivation is
    /// deterministic in `(mnemonic, index)` and independent of the swap type.
    ///
    /// The app passes the wallet mnemonic and a per-swap index (`allocateLnSwapKeyIndex` on the
    /// TS side), so key uniqueness comes from the index: one mnemonic with one index derives the
    /// same key every time.
    fn generate(
        mnemonic: &str,
        passphrase: Option<&str>,
        network: Chain,
        index: u64,
        // v0.4.x derives swap keys purely by index (no submarine/reverse split), so the swap
        // type no longer affects derivation. Kept in the signature to preserve the call sites.
        _swap_type: SwapType,
    ) -> Result<Self, BoltzError> {
        let network: Network = network.into();

        // SwapMasterKey internally derives the BIP85 swap mnemonic from the wallet mnemonic, then
        // derives the per-swap key at the given index.
        let swap_master_key = SwapMasterKey::new(mnemonic, passphrase, network)
            .map_err(|e| BoltzError::new("Key", format!("{:?}", e)))?;
        let keypair = swap_master_key
            .derive_swapkey(index)
            .map_err(|e| BoltzError::new("Key", format!("{:?}", e)))?;

        Ok(KeyPair {
            secret_key: keypair.display_secret().to_string(),
            public_key: keypair.public_key().to_string(),
        })
    }

    fn to_keypair(&self) -> Result<Keypair, BoltzError> {
        let secp = Secp256k1::new();
        Keypair::from_seckey_str(&secp, &self.secret_key)
            .map_err(|e| BoltzError::new("Key", format!("{:?}", e)))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, uniffi::Record)]
pub struct PreImage {
    pub value: String,
    pub sha256: String,
    pub hash160: String,
}

impl PreImage {
    fn to_preimage(&self) -> Result<Preimage, BoltzError> {
        if !self.value.is_empty() {
            Preimage::from_str(&self.value).map_err(|e| BoltzError::new("Preimage", format!("{:?}", e)))
        } else {
            Preimage::from_sha256_str(&self.sha256).map_err(|e| BoltzError::new("Preimage", format!("{:?}", e)))
        }
    }
}

impl From<Preimage> for PreImage {
    fn from(p: Preimage) -> Self {
        PreImage {
            value: p.to_string().unwrap_or_default(),
            sha256: p.sha256.to_string(),
            hash160: p.hash160.to_string(),
        }
    }
}

/// Serializable swap script (string representation)
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, uniffi::Record)]
pub struct LBtcSwapScriptStr {
    pub swap_type: SwapType,
    pub funding_addrs: Option<String>,
    pub hashlock: String,
    pub receiver_pubkey: String,
    pub locktime: u32,
    pub sender_pubkey: String,
    pub blinding_key: String,
    pub side: Option<Side>,
}

impl LBtcSwapScriptStr {
    fn to_script(&self) -> Result<LBtcSwapScript, BoltzError> {
        let address: Option<ElementsAddress> = if let Some(ref addr) = self.funding_addrs {
            Some(ElementsAddress::from_str(addr)
                .map_err(|_| BoltzError::new("Input", "Could not parse elements address"))?)
        } else {
            None
        };

        let hashlock = Hash::from_str(&self.hashlock)
            .map_err(|_| BoltzError::new("Input", "Could not parse hashlock"))?;

        let receiver_pubkey = PublicKey::from_str(&self.receiver_pubkey)
            .map_err(|_| BoltzError::new("Input", "Could not parse receiver pubkey"))?;

        let sender_pubkey = PublicKey::from_str(&self.sender_pubkey)
            .map_err(|_| BoltzError::new("Input", "Could not parse sender pubkey"))?;

        let locktime = ElementsLockTime::from_height(self.locktime)
            .map_err(|_| BoltzError::new("Input", "Could not parse locktime"))?;

        let blinding_key = ZKKeyPair::from_str(&self.blinding_key)
            .map_err(|_| BoltzError::new("Input", "Could not parse blinding key"))?;

        Ok(LBtcSwapScript {
            swap_type: self.swap_type.into(),
            funding_addrs: address,
            hashlock,
            receiver_pubkey,
            locktime,
            sender_pubkey,
            blinding_key,
            side: self.side.map(|s| s.into()),
        })
    }
}

impl From<LBtcSwapScript> for LBtcSwapScriptStr {
    fn from(s: LBtcSwapScript) -> Self {
        LBtcSwapScriptStr {
            swap_type: s.swap_type.into(),
            funding_addrs: s.funding_addrs.map(|a| a.to_string()),
            hashlock: s.hashlock.to_string(),
            receiver_pubkey: s.receiver_pubkey.inner.to_string(),
            locktime: s.locktime.to_consensus_u32(),
            sender_pubkey: s.sender_pubkey.inner.to_string(),
            blinding_key: s.blinding_key.display_secret().to_string(),
            side: s.side.map(|s| s.into()),
        }
    }
}

// ============================================
// LBTC-LN SWAP
// ============================================

/// Liquid-Lightning Swap
#[derive(Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
struct LbtcLnSwapData {
    id: String,
    kind: SwapType,
    network: Chain,
    keys: KeyPair,
    key_index: u64,
    preimage: PreImage,
    swap_script: LBtcSwapScriptStr,
    invoice: String,
    out_amount: u64,
    #[serde(default)]
    onchain_amount: Option<u64>,
    script_address: String,
    blinding_key: String,
    electrum_url: String,
    boltz_url: String,
    referral_id: Option<String>,
}

#[derive(uniffi::Object)]
pub struct LbtcLnSwap {
    data: LbtcLnSwapData,
    runtime: Arc<Runtime>,
}

fn ensure_http_prefix(url: &str) -> String {
    if url.starts_with("http://") || url.starts_with("https://") {
        url.to_string()
    } else {
        format!("https://{}", url)
    }
}

fn strip_tcp_prefix(url: &str) -> String {
    url.strip_prefix("tcp://").unwrap_or(url).to_string()
}

#[uniffi::export]
impl LbtcLnSwap {
    pub fn get_id(&self) -> String {
        self.data.id.clone()
    }

    pub fn get_kind(&self) -> SwapType {
        self.data.kind
    }

    pub fn get_network(&self) -> Chain {
        self.data.network
    }

    pub fn get_invoice(&self) -> String {
        self.data.invoice.clone()
    }

    pub fn get_out_amount(&self) -> u64 {
        self.data.out_amount
    }

    pub fn get_script_address(&self) -> String {
        self.data.script_address.clone()
    }

    pub fn get_blinding_key(&self) -> String {
        self.data.blinding_key.clone()
    }

    pub fn get_preimage(&self) -> PreImage {
        self.data.preimage.clone()
    }

    pub fn get_keys(&self) -> KeyPair {
        self.data.keys.clone()
    }

    #[uniffi::constructor]
    pub fn new_submarine(
        mnemonic: String,
        passphrase: Option<String>,
        index: u64,
        invoice: String,
        network: Chain,
        electrum_url: String,
        boltz_url: String,
        referral_id: Option<String>,
    ) -> Result<Self, BoltzError> {
        let runtime = Runtime::new()
            .map_err(|e| BoltzError::new("Runtime", format!("{:?}", e)))?;

        let data = runtime.block_on(async {
            create_submarine_swap(
                mnemonic,
                passphrase,
                index,
                invoice,
                network,
                electrum_url,
                boltz_url,
                referral_id,
            ).await
        })?;

        Ok(Self {
            data,
            runtime: Arc::new(runtime),
        })
    }

    #[uniffi::constructor]
    pub fn new_reverse(
        mnemonic: String,
        passphrase: Option<String>,
        index: u64,
        out_amount: u64,
        out_address: Option<String>,
        network: Chain,
        electrum_url: String,
        boltz_url: String,
        description: Option<String>,
        referral_id: Option<String>,
    ) -> Result<Self, BoltzError> {
        let runtime = Runtime::new()
            .map_err(|e| BoltzError::new("Runtime", format!("{:?}", e)))?;

        let data = runtime.block_on(async {
            create_reverse_swap(
                mnemonic,
                passphrase,
                index,
                out_amount,
                out_address,
                network,
                electrum_url,
                boltz_url,
                description,
                referral_id,
            ).await
        })?;

        Ok(Self {
            data,
            runtime: Arc::new(runtime),
        })
    }

    #[uniffi::constructor]
    pub fn from_json(json_str: String) -> Result<Self, BoltzError> {
        let data: LbtcLnSwapData = serde_json::from_str(&json_str)?;
        let runtime = Runtime::new()
            .map_err(|e| BoltzError::new("Runtime", format!("{:?}", e)))?;

        Ok(Self {
            data,
            runtime: Arc::new(runtime),
        })
    }

    pub fn to_json(&self) -> Result<String, BoltzError> {
        Ok(serde_json::to_string(&self.data)?)
    }

    pub fn claim(
        &self,
        out_address: String,
        miner_fee: TxFee,
        try_cooperate: bool,
    ) -> Result<String, BoltzError> {
        if self.data.kind == SwapType::Submarine {
            return Err(BoltzError::new("Input", "Submarine swaps are not claimable"));
        }

        self.runtime.block_on(async {
            perform_claim(&self.data, out_address, miner_fee, try_cooperate).await
        })
    }

    pub fn refund(
        &self,
        out_address: String,
        miner_fee: TxFee,
        try_cooperate: bool,
    ) -> Result<String, BoltzError> {
        if self.data.kind == SwapType::Reverse {
            return Err(BoltzError::new("Input", "Reverse swaps are not refundable"));
        }

        self.runtime.block_on(async {
            perform_refund(&self.data, out_address, miner_fee, try_cooperate).await
        })
    }

    pub fn coop_close_submarine(&self) -> Result<(), BoltzError> {
        if self.data.kind != SwapType::Submarine {
            return Err(BoltzError::new("Input", "Only submarine swaps support coop close"));
        }

        self.runtime.block_on(async {
            perform_coop_close_submarine(&self.data).await
        })
    }

    pub fn get_completed_submarine_preimage(&self) -> Result<String, BoltzError> {
        self.runtime.block_on(async {
            get_submarine_preimage(&self.data).await
        })
    }

    pub fn broadcast_local(&self, signed_hex: String) -> Result<String, BoltzError> {
        self.runtime.block_on(async {
            broadcast_local_impl(&self.data, signed_hex).await
        })
    }

    pub fn broadcast_boltz(&self, signed_hex: String) -> Result<String, BoltzError> {
        self.runtime.block_on(async {
            broadcast_boltz_impl(&self.data, signed_hex).await
        })
    }

    pub fn claim_tx_size(&self, _is_cooperative: bool) -> u64 {
        if _is_cooperative { 150 } else { 250 }
    }

    pub fn refund_tx_size(&self, _is_cooperative: bool) -> u64 {
        if _is_cooperative { 150 } else { 250 }
    }
}

// ============================================
// ASYNC IMPLEMENTATION
// ============================================

async fn create_submarine_swap(
    mnemonic: String,
    passphrase: Option<String>,
    index: u64,
    invoice: String,
    network: Chain,
    electrum_url: String,
    boltz_url: String,
    referral_id: Option<String>,
) -> Result<LbtcLnSwapData, BoltzError> {
    let keypair = KeyPair::generate(&mnemonic, passphrase.as_deref(), network, index, SwapType::Submarine)?;
    let kp = keypair.to_keypair()?;

    let preimage = Preimage::from_invoice_str(&invoice)
        .map_err(|e| BoltzError::new("Invoice", format!("{:?}", e)))?;

    let boltz_client = BoltzApiClientV2::new(ensure_http_prefix(&boltz_url), None);

    let create_req = boltz_client::swaps::boltz::CreateSubmarineRequest {
        from: "L-BTC".to_string(),
        to: "BTC".to_string(),
        invoice: invoice.clone(),
        referral_id: referral_id.clone(),
        refund_public_key: kp.public_key().into(),
        pair_hash: None,
        webhook: None,
    };

    let refund_pubkey = PublicKey {
        compressed: true,
        inner: kp.public_key(),
    };

    let response = boltz_client.post_swap_req(&create_req).await
        .map_err(|e| BoltzError::new("API", format!("{:?}", e)))?;

    response.validate(&invoice, &refund_pubkey, network.into())
        .map_err(|e| BoltzError::new("Validate", format!("{:?}", e)))?;

    let swap_script = LBtcSwapScript::submarine_from_swap_resp(&response, kp.public_key().into())
        .map_err(|e| BoltzError::new("Script", format!("{:?}", e)))?;

    let liquid_chain: LiquidChain = network.into();
    let script_address = swap_script.to_address(liquid_chain)
        .map_err(|e| BoltzError::new("Address", format!("{:?}", e)))?
        .to_string();

    Ok(LbtcLnSwapData {
        id: response.id,
        kind: SwapType::Submarine,
        network,
        keys: keypair,
        key_index: index,
        preimage: preimage.into(),
        swap_script: swap_script.clone().into(),
        invoice,
        out_amount: response.expected_amount,
        onchain_amount: None,
        script_address,
        blinding_key: swap_script.blinding_key.display_secret().to_string(),
        electrum_url: strip_tcp_prefix(&electrum_url),
        boltz_url: ensure_http_prefix(&boltz_url),
        referral_id,
    })
}

async fn create_reverse_swap(
    mnemonic: String,
    passphrase: Option<String>,
    index: u64,
    out_amount: u64,
    out_address: Option<String>,
    network: Chain,
    electrum_url: String,
    boltz_url: String,
    description: Option<String>,
    referral_id: Option<String>,
) -> Result<LbtcLnSwapData, BoltzError> {
    let keypair = KeyPair::generate(&mnemonic, passphrase.as_deref(), network, index, SwapType::Reverse)?;
    let kp = keypair.to_keypair()?;

    let preimage = Preimage::random();

    let claim_public_key = PublicKey {
        compressed: true,
        inner: kp.public_key(),
    };

    let boltz_client = BoltzApiClientV2::new(ensure_http_prefix(&boltz_url), None);

    let create_req = if let Some(ref addr) = out_address {
        let sig = magic_routing::sign_address(addr, &kp)
            .map_err(|e| BoltzError::new("Sign", format!("{:?}", e)))?;

        boltz_client::swaps::boltz::CreateReverseRequest {
            invoice_amount: Some(out_amount),
            from: "BTC".to_string(),
            to: "L-BTC".to_string(),
            preimage_hash: Some(preimage.sha256),
            claim_public_key,
            referral_id: referral_id.clone(),
            address: Some(addr.clone()),
            address_signature: Some(sig.to_string()),
            description,
            description_hash: None,
            webhook: None,
            invoice: None,
        }
    } else {
        boltz_client::swaps::boltz::CreateReverseRequest {
            invoice_amount: Some(out_amount),
            from: "BTC".to_string(),
            to: "L-BTC".to_string(),
            preimage_hash: Some(preimage.sha256),
            claim_public_key,
            referral_id: referral_id.clone(),
            address: None,
            address_signature: None,
            description: None,
            description_hash: None,
            webhook: None,
            invoice: None,
        }
    };

    let liquid_chain: LiquidChain = network.into();

    let response = boltz_client.post_reverse_req(create_req).await
        .map_err(|e| BoltzError::new("API", format!("{:?}", e)))?;

    let invoice = response.invoice.clone().unwrap_or_default();

    response.validate(&preimage, &claim_public_key, network.into())
        .map_err(|e| BoltzError::new("Validate", format!("{:?}", e)))?;

    let swap_script = LBtcSwapScript::reverse_from_swap_resp(&response, claim_public_key)
        .map_err(|e| BoltzError::new("Script", format!("{:?}", e)))?;

    let script_address = swap_script.to_address(liquid_chain)
        .map_err(|e| BoltzError::new("Address", format!("{:?}", e)))?
        .to_string();

    Ok(LbtcLnSwapData {
        id: response.id,
        kind: SwapType::Reverse,
        network,
        keys: keypair,
        key_index: index,
        preimage: preimage.into(),
        swap_script: swap_script.clone().into(),
        invoice,
        out_amount,
        onchain_amount: Some(response.onchain_amount),
        script_address,
        blinding_key: swap_script.blinding_key.display_secret().to_string(),
        electrum_url: strip_tcp_prefix(&electrum_url),
        boltz_url: ensure_http_prefix(&boltz_url),
        referral_id,
    })
}

async fn perform_claim(
    data: &LbtcLnSwapData,
    out_address: String,
    miner_fee: TxFee,
    try_cooperate: bool,
) -> Result<String, BoltzError> {
    let expected_amount = data.onchain_amount.ok_or_else(|| {
        BoltzError::new(LOCKUP_REJECTED, "No promised on-chain amount stored for this swap")
    })?;

    let liquid_chain: LiquidChain = data.network.into();
    let boltz_client = BoltzApiClientV2::new(data.boltz_url.clone(), None);
    let swap_script = data.swap_script.to_script()?;

    // Not `LBtcSwapTx::new_claim`, nor boltz-client's `fetch_utxo`: the first falls back to a
    // lockup tx served by the provider, which could be fabricated, and the second reads only the
    // address's last transaction, so anyone who pays the address after the lockup hides it. The
    // cooperative claim hands over the preimage before broadcast, so the lockup is checked first.
    let electrum = electrum_client(&data.electrum_url)
        .map_err(|e| BoltzError::new(LOCKUP_NOT_FOUND, format!("{:?}", e)))?;
    let script_pubkey = swap_script
        .to_address(liquid_chain)
        .map_err(|e| BoltzError::new("Script", format!("{:?}", e)))?
        .script_pubkey();
    let history = address_history(&electrum, &script_pubkey)
        .map_err(|e| BoltzError::new(LOCKUP_NOT_FOUND, e))?;

    let blinding_key = swap_script.blinding_key.secret_key();
    let secp = ZKSecp256k1::new();
    let candidates = unspent_outputs(&history, &script_pubkey)
        .into_iter()
        .map(|(outpoint, txout)| {
            let secrets = txout.unblind(&secp, blinding_key).ok();
            (outpoint, txout, secrets)
        })
        .collect();
    let (funding_outpoint, funding_utxo) =
        pick_lockup(candidates, expected_amount, liquid_chain.bitcoin())?;

    let genesis_hash = genesis_hash(&electrum)
        .map_err(|e| BoltzError::new("Electrum", e))?;
    let output_address = ElementsAddress::from_str(&out_address)
        .map_err(|_| BoltzError::new("Input", "Could not parse claim address"))?;

    let tx = LBtcSwapTx {
        kind: SwapTxKind::Claim,
        swap_script,
        output_address,
        funding_outpoint,
        funding_utxo,
        genesis_hash,
    };

    let kp = data.keys.to_keypair()?;
    let preimage = data.preimage.to_preimage()?;

    let cooperative = if try_cooperate {
        Some(Cooperative {
            boltz_api: &boltz_client,
            swap_id: data.id.clone(),
            signature: None,
        })
    } else {
        None
    };

    let signed = tx.sign_claim(&kp, &preimage, miner_fee.into(), cooperative, true).await
        .map_err(|e| BoltzError::new("Sign", format!("{:?}", e)))?;

    Ok(signed.serialize().to_lower_hex_string())
}

const LOCKUP_NOT_FOUND: &str = "LockupNotFound";
const LOCKUP_REJECTED: &str = "LockupRejected";
const ELECTRUM_TIMEOUT_SECS: u64 = 10;

/// TLS with domain validation, as `ElectrumLiquidClient::new(.., true, true, 10)` builds it.
fn electrum_client(url: &str) -> Result<electrum_client::Client, electrum_client::Error> {
    let config = electrum_client::ConfigBuilder::new()
        .timeout(Some(std::time::Duration::from_secs(ELECTRUM_TIMEOUT_SECS)))
        .validate_domain(true)
        .build();
    electrum_client::Client::from_config(&format!("ssl://{url}"), config)
}

fn address_history(
    electrum: &electrum_client::Client,
    script_pubkey: &Script,
) -> Result<Vec<Transaction>, String> {
    use electrum_client::ElectrumApi;
    let script = boltz_client::bitcoin::Script::from_bytes(script_pubkey.as_bytes());
    let history = electrum.script_get_history(script).map_err(|e| format!("{:?}", e))?;
    let txids: Vec<_> = history.iter().map(|entry| entry.tx_hash).collect();
    let raw_txs = electrum.batch_transaction_get_raw(&txids).map_err(|e| format!("{:?}", e))?;
    raw_txs
        .iter()
        .map(|raw| deserialize::<Transaction>(raw).map_err(|e| format!("{:?}", e)))
        .collect()
}

fn genesis_hash(electrum: &electrum_client::Client) -> Result<BlockHash, String> {
    use electrum_client::ElectrumApi;
    let raw = electrum.block_header_raw(0).map_err(|e| format!("{:?}", e))?;
    let header = BlockHeader::consensus_decode(&raw[..]).map_err(|e| format!("{:?}", e))?;
    Ok(header.block_hash())
}

/// Outputs paying `script_pubkey` that no transaction in `history` spends. Electrum's history of
/// an address holds both the transactions paying it and the ones spending from it.
fn unspent_outputs(history: &[Transaction], script_pubkey: &Script) -> Vec<(OutPoint, TxOut)> {
    let spent: Vec<OutPoint> = history
        .iter()
        .flat_map(|tx| tx.input.iter().map(|input| input.previous_output))
        .collect();
    history
        .iter()
        .flat_map(|tx| {
            let txid = tx.txid();
            tx.output.iter().enumerate().filter_map(move |(vout, output)| {
                (output.script_pubkey == *script_pubkey)
                    .then(|| (OutPoint::new(txid, vout as u32), output.clone()))
            })
        })
        .filter(|(outpoint, _)| !spent.contains(outpoint))
        .collect()
}

/// The largest unspent output that unblinds to L-BTC worth at least `expected_amount`. Nothing at
/// the address yet is "not found" (retried); only outputs that all fail the check is a rejection.
fn pick_lockup(
    candidates: Vec<(OutPoint, TxOut, Option<TxOutSecrets>)>,
    expected_amount: u64,
    lbtc: AssetId,
) -> Result<(OutPoint, TxOut), BoltzError> {
    if candidates.is_empty() {
        return Err(BoltzError::new(LOCKUP_NOT_FOUND, "No unspent output at the swap address"));
    }
    let mut last_rejection = BoltzError::new(LOCKUP_REJECTED, "Cannot unblind any lockup output");
    let mut best: Option<(u64, OutPoint, TxOut)> = None;
    for (outpoint, txout, secrets) in candidates {
        let Some(secrets) = secrets else { continue };
        match verify_lockup(&secrets, expected_amount, lbtc) {
            Ok(()) if best.as_ref().map_or(true, |(value, ..)| secrets.value > *value) => {
                best = Some((secrets.value, outpoint, txout));
            }
            Ok(()) => {}
            Err(e) => last_rejection = e,
        }
    }
    best.map(|(_, outpoint, txout)| (outpoint, txout)).ok_or(last_rejection)
}

fn verify_lockup(
    secrets: &TxOutSecrets,
    expected_amount: u64,
    lbtc: AssetId,
) -> Result<(), BoltzError> {
    if secrets.asset != lbtc {
        return Err(BoltzError::new(
            LOCKUP_REJECTED,
            format!("Lockup asset {} is not L-BTC", secrets.asset),
        ));
    }
    if secrets.value < expected_amount {
        return Err(BoltzError::new(
            LOCKUP_REJECTED,
            format!("Lockup value {} is below the promised {}", secrets.value, expected_amount),
        ));
    }
    Ok(())
}

async fn perform_refund(
    data: &LbtcLnSwapData,
    out_address: String,
    miner_fee: TxFee,
    try_cooperate: bool,
) -> Result<String, BoltzError> {
    let liquid_chain: LiquidChain = data.network.into();
    let network_config = ElectrumLiquidClient::new(liquid_chain, &data.electrum_url, true, true, 10)
        .map_err(|e| BoltzError::new("Electrum", format!("{:?}", e)))?;

    let boltz_client = BoltzApiClientV2::new(data.boltz_url.clone(), None);
    let swap_script = data.swap_script.to_script()?;

    let tx = LBtcSwapTx::new_refund(
        swap_script,
        &out_address,
        &network_config,
        &boltz_client,
        data.id.clone(),
    ).await
        .map_err(|e| BoltzError::new("Tx", format!("{:?}", e)))?;

    let kp = data.keys.to_keypair()?;

    let cooperative = if try_cooperate {
        Some(Cooperative {
            boltz_api: &boltz_client,
            swap_id: data.id.clone(),
            signature: None,
        })
    } else {
        None
    };

    let signed = tx.sign_refund(&kp, miner_fee.into(), cooperative, true).await
        .map_err(|e| BoltzError::new("Sign", format!("{:?}", e)))?;

    Ok(signed.serialize().to_lower_hex_string())
}

/// The provider can know the preimage only by paying the invoice, so its claim details are
/// trusted only once that preimage hashes to the payment hash the swap was created with.
async fn fetch_verified_submarine_claim_details(
    boltz_client: &BoltzApiClientV2,
    data: &LbtcLnSwapData,
) -> Result<SubmarineClaimTxResponse, BoltzError> {
    let claim_tx_response = boltz_client.get_submarine_claim_tx_details(&data.id).await
        .map_err(|e| BoltzError::new("API", format!("{:?}", e)))?;

    let provider_preimage = Preimage::from_str(&claim_tx_response.preimage)
        .map_err(|e| BoltzError::new("Preimage", format!("{:?}", e)))?;
    if provider_preimage.sha256 != data.preimage.to_preimage()?.sha256 {
        return Err(BoltzError::new("Preimage", "does not match the invoice payment hash"));
    }

    Ok(claim_tx_response)
}

async fn perform_coop_close_submarine(data: &LbtcLnSwapData) -> Result<(), BoltzError> {
    let boltz_client = BoltzApiClientV2::new(data.boltz_url.clone(), None);
    let claim_tx_response = fetch_verified_submarine_claim_details(&boltz_client, data).await?;

    let swap_script = data.swap_script.to_script()?;
    let kp = data.keys.to_keypair()?;

    let (partial_sig, pub_nonce) = swap_script.partial_sign(
        &kp,
        &claim_tx_response.pub_nonce,
        &claim_tx_response.transaction_hash,
    ).map_err(|e| BoltzError::new("Sign", format!("{:?}", e)))?;

    boltz_client.post_submarine_claim_tx_details(&data.id, pub_nonce, partial_sig).await
        .map_err(|e| BoltzError::new("API", format!("{:?}", e)))?;

    Ok(())
}

async fn get_submarine_preimage(data: &LbtcLnSwapData) -> Result<String, BoltzError> {
    let boltz_client = BoltzApiClientV2::new(data.boltz_url.clone(), None);
    Ok(fetch_verified_submarine_claim_details(&boltz_client, data).await?.preimage)
}

async fn broadcast_local_impl(data: &LbtcLnSwapData, signed_hex: String) -> Result<String, BoltzError> {
    let liquid_chain: LiquidChain = data.network.into();
    let network_config = ElectrumLiquidClient::new(liquid_chain, &data.electrum_url, true, true, 10)
        .map_err(|e| BoltzError::new("Electrum", format!("{:?}", e)))?;

    let signed_bytes = hex::decode(&signed_hex)
        .map_err(|e| BoltzError::new("Hex", format!("{:?}", e)))?;

    use boltz_client::elements::encode::Decodable;
    let transaction = boltz_client::elements::Transaction::consensus_decode(&mut &signed_bytes[..])
        .map_err(|e| BoltzError::new("Decode", format!("{:?}", e)))?;

    let txid = network_config.broadcast_tx(&transaction).await
        .map_err(|e| BoltzError::new("Broadcast", format!("{:?}", e)))?;

    Ok(txid.to_string())
}

async fn broadcast_boltz_impl(data: &LbtcLnSwapData, signed_hex: String) -> Result<String, BoltzError> {
    let boltz_client = BoltzApiClientV2::new(data.boltz_url.clone(), None);

    let response = boltz_client.broadcast_tx(data.network.into(), &signed_hex).await
        .map_err(|e| BoltzError::new("Broadcast", format!("{:?}", e)))?;

    extract_id(response)
}

fn extract_id(response: Value) -> Result<String, BoltzError> {
    match response.get("id") {
        Some(id_value) if id_value.is_string() => Ok(id_value.as_str().unwrap().to_string()),
        _ => Err(BoltzError::new("API", "TxId not found in response")),
    }
}

// ============================================
// EXPORTED UTILITY FUNCTIONS
// ============================================

#[uniffi::export]
pub fn init_library() {
    // No-op
}

#[uniffi::export]
pub fn generate_keypair(
    mnemonic: String,
    passphrase: Option<String>,
    network: Chain,
    index: u64,
    swap_type: SwapType,
) -> Result<KeyPair, BoltzError> {
    KeyPair::generate(&mnemonic, passphrase.as_deref(), network, index, swap_type)
}

#[uniffi::export]
pub fn generate_preimage() -> PreImage {
    Preimage::random().into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use boltz_client::elements::confidential::{AssetBlindingFactor, ValueBlindingFactor};
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::{Arc, Mutex};
    use std::thread;

    const PROMISED: u64 = 10_000;

    fn lockup(asset: AssetId, value: u64) -> TxOutSecrets {
        TxOutSecrets::new(asset, AssetBlindingFactor::zero(), value, ValueBlindingFactor::zero())
    }

    fn lbtc() -> AssetId {
        LiquidChain::Liquid.bitcoin()
    }

    fn rejected(result: Result<(), BoltzError>) -> bool {
        matches!(result, Err(BoltzError::General { kind, .. }) if kind == LOCKUP_REJECTED)
    }

    #[test]
    fn refuses_a_lockup_below_the_promised_amount() {
        assert!(rejected(verify_lockup(&lockup(lbtc(), PROMISED - 1), PROMISED, lbtc())));
    }

    #[test]
    fn refuses_a_lockup_in_another_asset() {
        let other = LiquidChain::LiquidTestnet.bitcoin();
        assert!(rejected(verify_lockup(&lockup(other, PROMISED), PROMISED, lbtc())));
    }

    #[test]
    fn accepts_the_promised_amount_or_more() {
        assert!(verify_lockup(&lockup(lbtc(), PROMISED), PROMISED, lbtc()).is_ok());
        assert!(verify_lockup(&lockup(lbtc(), PROMISED + 1), PROMISED, lbtc()).is_ok());
    }

    fn script(byte: u8) -> Script {
        Script::from(vec![byte; 34])
    }

    fn paying(script_pubkey: &Script, outputs: usize, spends: Vec<OutPoint>) -> Transaction {
        Transaction {
            version: 2,
            lock_time: ElementsLockTime::ZERO,
            input: spends
                .into_iter()
                .map(|previous_output| boltz_client::elements::TxIn {
                    previous_output,
                    ..Default::default()
                })
                .collect(),
            output: (0..outputs)
                .map(|_| TxOut { script_pubkey: script_pubkey.clone(), ..Default::default() })
                .collect(),
        }
    }

    fn candidate(vout: u32, secrets: Option<TxOutSecrets>) -> (OutPoint, TxOut, Option<TxOutSecrets>) {
        (OutPoint::new(paying(&script(9), 0, vec![]).txid(), vout), TxOut::default(), secrets)
    }

    fn kind(result: Result<(OutPoint, TxOut), BoltzError>) -> Option<String> {
        match result {
            Err(BoltzError::General { kind, .. }) => Some(kind),
            _ => None,
        }
    }

    #[test]
    fn finds_every_output_paying_the_script_not_only_the_last_transactions() {
        let lockup = paying(&script(1), 1, vec![]);
        let dust = Transaction { version: 1, ..paying(&script(1), 1, vec![]) };
        let unrelated = paying(&script(2), 1, vec![]);
        let found = unspent_outputs(&[lockup.clone(), dust.clone(), unrelated], &script(1));
        assert_eq!(
            found.iter().map(|(outpoint, _)| *outpoint).collect::<Vec<_>>(),
            vec![OutPoint::new(lockup.txid(), 0), OutPoint::new(dust.txid(), 0)],
        );
    }

    #[test]
    fn skips_an_output_spent_in_the_history() {
        let lockup = paying(&script(1), 1, vec![]);
        let claim = paying(&script(2), 1, vec![OutPoint::new(lockup.txid(), 0)]);
        assert!(unspent_outputs(&[lockup, claim], &script(1)).is_empty());
    }

    #[test]
    fn picks_the_lockup_past_dust_sent_to_the_same_address() {
        let candidates = vec![
            candidate(0, Some(lockup(lbtc(), PROMISED))),
            candidate(1, Some(lockup(lbtc(), 1))),
            candidate(2, None),
        ];
        let (outpoint, _) = pick_lockup(candidates, PROMISED, lbtc()).ok().unwrap();
        assert_eq!(outpoint.vout, 0);
    }

    #[test]
    fn nothing_at_the_address_is_not_found_and_only_short_outputs_are_rejected() {
        assert_eq!(kind(pick_lockup(vec![], PROMISED, lbtc())).as_deref(), Some(LOCKUP_NOT_FOUND));
        let short = vec![candidate(0, Some(lockup(lbtc(), PROMISED - 1))), candidate(1, None)];
        assert_eq!(kind(pick_lockup(short, PROMISED, lbtc())).as_deref(), Some(LOCKUP_REJECTED));
    }

    #[test]
    fn swap_json_without_an_onchain_amount_still_restores() {
        let mut json: Value = serde_json::to_value(sample_reverse()).unwrap();
        json.as_object_mut().unwrap().remove("onchain_amount");
        let restored: LbtcLnSwapData = serde_json::from_value(json).unwrap();
        assert_eq!(restored.onchain_amount, None);
    }

    #[test]
    fn claim_refuses_a_swap_without_an_onchain_amount_before_any_network_call() {
        let data = LbtcLnSwapData { onchain_amount: None, ..sample_reverse() };
        let runtime = Runtime::new().unwrap();
        let fee = TxFee::Absolute { sats: 19 };
        let result = runtime.block_on(perform_claim(&data, "unused".into(), fee, true));
        assert!(rejected(result.map(|_| ())));
    }

    fn sample_reverse() -> LbtcLnSwapData {
        let script = LBtcSwapScriptStr {
            swap_type: SwapType::Reverse,
            funding_addrs: None,
            hashlock: String::new(),
            receiver_pubkey: String::new(),
            locktime: 0,
            sender_pubkey: String::new(),
            blinding_key: String::new(),
            side: None,
        };
        LbtcLnSwapData {
            id: "rev".into(),
            kind: SwapType::Reverse,
            network: Chain::Liquid,
            keys: KeyPair { secret_key: String::new(), public_key: String::new() },
            key_index: 0,
            preimage: PreImage { value: String::new(), sha256: String::new(), hash160: String::new() },
            swap_script: script,
            invoice: String::new(),
            out_amount: PROMISED,
            onchain_amount: Some(PROMISED),
            script_address: String::new(),
            blinding_key: String::new(),
            electrum_url: "127.0.0.1:1".into(),
            boltz_url: "http://127.0.0.1:1".into(),
            referral_id: None,
        }
    }

    /// Every request the fake provider answered, as (method, path, body).
    type Served = Arc<Mutex<Vec<(String, String, String)>>>;

    // The secp256k1 generator point: a valid compressed public key, and twice over a valid
    // MuSig2 public nonce, which is two such points.
    const GENERATOR: &str = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
    const SWAP_ID: &str = "swapid";

    fn answer(mut stream: TcpStream, claim_preimage: &str, served: &Served) {
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut request_line = String::new();
        reader.read_line(&mut request_line).unwrap();
        let mut parts = request_line.split_whitespace();
        let method = parts.next().unwrap_or_default().to_string();
        let path = parts.next().unwrap_or_default().to_string();
        let mut content_length = 0;
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            if line.trim().is_empty() {
                break;
            }
            if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                content_length = value.trim().parse().unwrap();
            }
        }
        let mut body = vec![0u8; content_length];
        reader.read_exact(&mut body).unwrap();
        let payload = if method == "GET" {
            format!(
                r#"{{"preimage":"{claim_preimage}","pubNonce":"{GENERATOR}{GENERATOR}","publicKey":"{GENERATOR}","transactionHash":"{}"}}"#,
                "11".repeat(32)
            )
        } else {
            "{}".to_string()
        };
        served.lock().unwrap().push((method, path, String::from_utf8(body).unwrap()));
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
            payload.len()
        );
        stream.write_all(response.as_bytes()).unwrap();
    }

    /// A provider that answers the claim-details exchange of one swap with `claim_preimage`.
    fn fake_provider(claim_preimage: &str) -> (String, Served) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let served: Served = Arc::default();
        let claim_preimage = claim_preimage.to_string();
        let recorded = Arc::clone(&served);
        thread::spawn(move || {
            for stream in listener.incoming() {
                answer(stream.unwrap(), &claim_preimage, &recorded);
            }
        });
        (url, served)
    }

    /// A restored submarine swap whose stored preimage record is the invoice payment hash alone.
    fn submarine_swap(boltz_url: String, payment_hash: &Preimage) -> LbtcLnSwap {
        let secret_key = "01".repeat(32);
        let public_key = Keypair::from_seckey_str(&Secp256k1::new(), &secret_key)
            .unwrap()
            .public_key()
            .to_string();
        let data = LbtcLnSwapData {
            id: SWAP_ID.to_string(),
            kind: SwapType::Submarine,
            network: Chain::Liquid,
            keys: KeyPair { secret_key, public_key: public_key.clone() },
            key_index: 0,
            preimage: Preimage::from_sha256_str(&payment_hash.sha256.to_string()).unwrap().into(),
            swap_script: LBtcSwapScriptStr {
                swap_type: SwapType::Submarine,
                funding_addrs: None,
                hashlock: payment_hash.hash160.to_string(),
                receiver_pubkey: GENERATOR.to_string(),
                locktime: 3_000_000,
                sender_pubkey: public_key,
                blinding_key: "02".repeat(32),
                side: None,
            },
            invoice: String::new(),
            out_amount: 10_000,
            onchain_amount: None,
            script_address: String::new(),
            blinding_key: "02".repeat(32),
            electrum_url: String::new(),
            boltz_url,
            referral_id: None,
        };
        LbtcLnSwap::from_json(serde_json::to_string(&data).unwrap()).unwrap()
    }

    fn error_kind(error: BoltzError) -> String {
        let BoltzError::General { kind, .. } = error;
        kind
    }

    #[test]
    fn coop_close_refuses_a_preimage_that_does_not_hash_to_the_invoice() {
        let paid = Preimage::random();
        let (url, served) = fake_provider(&Preimage::random().to_string().unwrap());
        let swap = submarine_swap(url, &paid);

        let error = swap.coop_close_submarine().unwrap_err();

        assert_eq!(error_kind(error), "Preimage");
        let served = served.lock().unwrap();
        assert_eq!(served.len(), 1, "nothing may be posted after a refused preimage");
        assert_eq!(served[0].0, "GET");
    }

    #[test]
    fn coop_close_co_signs_the_claim_once_the_preimage_matches() {
        let paid = Preimage::random();
        let (url, served) = fake_provider(&paid.to_string().unwrap());
        let swap = submarine_swap(url, &paid);

        swap.coop_close_submarine().unwrap();

        let served = served.lock().unwrap();
        assert_eq!(served.len(), 2);
        assert_eq!(
            (served[0].0.as_str(), served[0].1.as_str()),
            ("GET", "/swap/submarine/swapid/claim")
        );
        assert_eq!(
            (served[1].0.as_str(), served[1].1.as_str()),
            ("POST", "/swap/submarine/swapid/claim")
        );
        assert!(served[1].2.contains("\"partialSignature\""));
    }

    #[test]
    fn the_preimage_getter_applies_the_same_check() {
        let paid = Preimage::random();
        let (url, _) = fake_provider(&Preimage::random().to_string().unwrap());
        let swap = submarine_swap(url, &paid);

        assert_eq!(
            error_kind(swap.get_completed_submarine_preimage().unwrap_err()),
            "Preimage"
        );
    }
}
