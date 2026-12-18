package io.aquawallet.boltz

import com.facebook.react.bridge.*
import uniffi.boltz_uniffi.*

/**
 * React Native module for Boltz submarine swaps using UniFFI bindings
 *
 * Provides high-level API for:
 * - Creating submarine swaps (L-BTC → Lightning)
 * - Creating reverse swaps (Lightning → L-BTC)
 * - Claiming/refunding with cooperative (MuSig2) or non-cooperative signing
 * - Keypair and preimage generation
 * - Restoring/serializing swap state (persist across app restarts)
 * - Transaction size estimation and broadcasting (via local Electrum or Boltz)
 */
class AquaBoltzUniffiModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "AquaBoltzUniffi"
        private var isInitialized = false

        // Store active swap instances keyed by swap ID
        private val activeSwaps = mutableMapOf<String, LbtcLnSwap>()
    }

    override fun getName(): String = "AquaBoltzUniffi"

    /**
     * Initialize the Boltz library
     */
    @ReactMethod
    fun initialize(promise: Promise) {
        try {
            // The generated bindings compare the lib's contract version and API checksums with their
            // own only in this call; without it a mismatched lib fails at its first use instead.
            uniffiEnsureInitialized()
            initLibrary()
            isInitialized = true
            promise.resolve(true)
        } catch (e: Throwable) {
            promise.reject("BOLTZ_INIT_ERROR", "Failed to initialize Boltz library: ${e.cause?.message ?: e.message}", e)
        }
    }

    /**
     * Generate a keypair for swap operations
     *
     * @param mnemonic Wallet mnemonic
     * @param passphrase Optional passphrase
     * @param network "Liquid" or "LiquidTestnet"
     * @param index Key derivation index
     * @param swapType "Submarine" or "Reverse"
     * @return Object with secretKey and publicKey (both hex strings)
     */
    @ReactMethod
    fun generateKeypair(
        mnemonic: String,
        passphrase: String?,
        network: String,
        index: Double,
        swapType: String,
        promise: Promise
    ) {
        try {
            val chain = when (network) {
                "Liquid" -> Chain.LIQUID
                "LiquidTestnet" -> Chain.LIQUID_TESTNET
                else -> throw IllegalArgumentException("Invalid network: $network")
            }

            val type = when (swapType) {
                "Submarine" -> SwapType.SUBMARINE
                "Reverse" -> SwapType.REVERSE
                else -> throw IllegalArgumentException("Invalid swap type: $swapType")
            }

            val keyPair = generateKeypair(mnemonic, passphrase, chain, index.toULong(), type)

            val result = WritableNativeMap().apply {
                putString("secretKey", keyPair.secretKey)
                putString("publicKey", keyPair.publicKey)
            }
            promise.resolve(result)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_KEYPAIR_ERROR", "Failed to generate keypair: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_KEYPAIR_ERROR", "Failed to generate keypair: ${e.message}", e)
        }
    }

    /**
     * Generate a random preimage for reverse swaps
     *
     * @return Object with value, sha256, and hash160 (all hex strings)
     */
    @ReactMethod
    fun generatePreimage(promise: Promise) {
        try {
            val preimage = generatePreimage()

            val result = WritableNativeMap().apply {
                putString("value", preimage.value)
                putString("sha256", preimage.sha256)
                putString("hash160", preimage.hash160)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("BOLTZ_PREIMAGE_ERROR", "Failed to generate preimage: ${e.message}", e)
        }
    }

    /**
     * Create a new submarine swap (L-BTC → Lightning)
     *
     * @return Object with id, invoice, outAmount, scriptAddress, blindingKey, and json
     *   (full serialized swap state, usable with restoreSwap)
     */
    @ReactMethod
    fun createSubmarineSwap(
        mnemonic: String,
        passphrase: String?,
        index: Double,
        invoice: String,
        network: String,
        electrumUrl: String,
        boltzUrl: String,
        referralId: String?,
        promise: Promise
    ) {
        try {
            val chain = when (network) {
                "Liquid" -> Chain.LIQUID
                "LiquidTestnet" -> Chain.LIQUID_TESTNET
                else -> throw IllegalArgumentException("Invalid network: $network")
            }

            val swap = LbtcLnSwap.newSubmarine(
                mnemonic,
                passphrase,
                index.toULong(),
                invoice,
                chain,
                electrumUrl,
                boltzUrl,
                referralId
            )

            val swapId = swap.getId()
            activeSwaps[swapId] = swap

            val result = WritableNativeMap().apply {
                putString("id", swapId)
                putString("invoice", swap.getInvoice())
                putDouble("outAmount", swap.getOutAmount().toDouble())
                putString("scriptAddress", swap.getScriptAddress())
                putString("blindingKey", swap.getBlindingKey())
                putString("json", swap.toJson())
            }
            promise.resolve(result)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_SUBMARINE_ERROR", "Failed to create submarine swap: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_SUBMARINE_ERROR", "Failed to create submarine swap: ${e.message}", e)
        }
    }

    /**
     * Create a new reverse swap (Lightning → L-BTC)
     *
     * @param outAddress Liquid address to receive funds, or null to supply it later via
     *   claim's outAddress
     * @return Object with id, invoice, outAmount, scriptAddress, blindingKey, json (full
     *   serialized swap state), and preimage (value, sha256, hash160)
     */
    @ReactMethod
    fun createReverseSwap(
        mnemonic: String,
        passphrase: String?,
        index: Double,
        outAmount: Double,
        outAddress: String?,
        network: String,
        electrumUrl: String,
        boltzUrl: String,
        description: String?,
        referralId: String?,
        promise: Promise
    ) {
        try {
            val chain = when (network) {
                "Liquid" -> Chain.LIQUID
                "LiquidTestnet" -> Chain.LIQUID_TESTNET
                else -> throw IllegalArgumentException("Invalid network: $network")
            }

            val swap = LbtcLnSwap.newReverse(
                mnemonic,
                passphrase,
                index.toULong(),
                outAmount.toULong(),
                outAddress,
                chain,
                electrumUrl,
                boltzUrl,
                description,
                referralId
            )

            val swapId = swap.getId()
            activeSwaps[swapId] = swap

            val result = WritableNativeMap().apply {
                putString("id", swapId)
                putString("invoice", swap.getInvoice())
                putDouble("outAmount", swap.getOutAmount().toDouble())
                putString("scriptAddress", swap.getScriptAddress())
                putString("blindingKey", swap.getBlindingKey())
                putString("json", swap.toJson())

                // Include preimage for reverse swaps
                val preimage = swap.getPreimage()
                putMap("preimage", WritableNativeMap().apply {
                    putString("value", preimage.value)
                    putString("sha256", preimage.sha256)
                    putString("hash160", preimage.hash160)
                })
            }
            promise.resolve(result)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_REVERSE_ERROR", "Failed to create reverse swap: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_REVERSE_ERROR", "Failed to create reverse swap: ${e.message}", e)
        }
    }

    /**
     * Restore a swap from JSON
     */
    @ReactMethod
    fun restoreSwap(jsonStr: String, promise: Promise) {
        try {
            val swap = LbtcLnSwap.fromJson(jsonStr)
            val swapId = swap.getId()
            activeSwaps[swapId] = swap

            val result = WritableNativeMap().apply {
                putString("id", swapId)
                putString("kind", if (swap.getKind() == SwapType.SUBMARINE) "Submarine" else "Reverse")
                putString("invoice", swap.getInvoice())
                putDouble("outAmount", swap.getOutAmount().toDouble())
                putString("scriptAddress", swap.getScriptAddress())
            }
            promise.resolve(result)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_RESTORE_ERROR", "Failed to restore swap: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_RESTORE_ERROR", "Failed to restore swap: ${e.message}", e)
        }
    }

    /**
     * Get swap info
     */
    @ReactMethod
    fun getSwapInfo(swapId: String, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val result = WritableNativeMap().apply {
                putString("id", swap.getId())
                putString("kind", if (swap.getKind() == SwapType.SUBMARINE) "Submarine" else "Reverse")
                putString("network", if (swap.getNetwork() == Chain.LIQUID) "Liquid" else "LiquidTestnet")
                putString("invoice", swap.getInvoice())
                putDouble("outAmount", swap.getOutAmount().toDouble())
                putString("scriptAddress", swap.getScriptAddress())
                putString("blindingKey", swap.getBlindingKey())
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("BOLTZ_INFO_ERROR", "Failed to get swap info: ${e.message}", e)
        }
    }

    /**
     * Serialize swap to JSON
     */
    @ReactMethod
    fun serializeSwap(swapId: String, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            promise.resolve(swap.toJson())
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_SERIALIZE_ERROR", "Failed to serialize swap: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_SERIALIZE_ERROR", "Failed to serialize swap: ${e.message}", e)
        }
    }

    /**
     * Claim a reverse swap (receive L-BTC)
     *
     * @param swapId ID of the swap to claim
     * @param outAddress Liquid address to receive funds
     * @param minerFeeSats Miner fee in satoshis
     * @param tryCooperate Whether to try cooperative (MuSig2) claim first
     * @return Signed transaction hex
     */
    @ReactMethod
    fun claim(
        swapId: String,
        outAddress: String,
        minerFeeSats: Double,
        tryCooperate: Boolean,
        promise: Promise
    ) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val txFee = TxFee.Absolute(minerFeeSats.toULong())
            val signedTx = swap.claim(outAddress, txFee, tryCooperate)

            promise.resolve(signedTx)
        } catch (e: BoltzException) {
            promise.reject(claimErrorCode(e), "Failed to claim swap: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_CLAIM_ERROR", "Failed to claim swap: ${e.message}", e)
        }
    }

    private fun claimErrorCode(e: BoltzException): String = when ((e as? BoltzException.General)?.kind) {
        "LockupNotFound" -> "BOLTZ_LOCKUP_NOT_FOUND"
        "LockupRejected" -> "BOLTZ_LOCKUP_REJECTED"
        else -> "BOLTZ_CLAIM_ERROR"
    }

    /**
     * Refund a submarine swap
     *
     * @param swapId ID of the swap to refund
     * @param outAddress Liquid address to receive refund
     * @param minerFeeSats Miner fee in satoshis
     * @param tryCooperate Whether to try cooperative (MuSig2) refund first
     * @return Signed transaction hex
     */
    @ReactMethod
    fun refund(
        swapId: String,
        outAddress: String,
        minerFeeSats: Double,
        tryCooperate: Boolean,
        promise: Promise
    ) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val txFee = TxFee.Absolute(minerFeeSats.toULong())
            val signedTx = swap.refund(outAddress, txFee, tryCooperate)

            promise.resolve(signedTx)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_REFUND_ERROR", "Failed to refund swap: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_REFUND_ERROR", "Failed to refund swap: ${e.message}", e)
        }
    }

    /**
     * Cooperative close for submarine swap
     * Call this after Boltz pays the Lightning invoice
     */
    @ReactMethod
    fun coopCloseSubmarine(swapId: String, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            swap.coopCloseSubmarine()
            promise.resolve(true)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_COOP_CLOSE_ERROR", "Failed to cooperative close: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_COOP_CLOSE_ERROR", "Failed to cooperative close: ${e.message}", e)
        }
    }

    /**
     * Get preimage after submarine swap completes
     */
    @ReactMethod
    fun getCompletedSubmarinePreimage(swapId: String, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val preimage = swap.getCompletedSubmarinePreimage()
            promise.resolve(preimage)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_PREIMAGE_ERROR", "Failed to get preimage: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_PREIMAGE_ERROR", "Failed to get preimage: ${e.message}", e)
        }
    }

    /**
     * Broadcast transaction via local electrum
     */
    @ReactMethod
    fun broadcastLocal(swapId: String, signedHex: String, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val txid = swap.broadcastLocal(signedHex)
            promise.resolve(txid)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: ${e.message}", e)
        }
    }

    /**
     * Broadcast transaction via Boltz
     */
    @ReactMethod
    fun broadcastBoltz(swapId: String, signedHex: String, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val txid = swap.broadcastBoltz(signedHex)
            promise.resolve(txid)
        } catch (e: BoltzException) {
            promise.reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: ${e.message}", e)
        } catch (e: Exception) {
            promise.reject("BOLTZ_BROADCAST_ERROR", "Failed to broadcast: ${e.message}", e)
        }
    }

    /**
     * Remove swap from memory
     */
    @ReactMethod
    fun disposeSwap(swapId: String, promise: Promise) {
        try {
            val swap = activeSwaps.remove(swapId)
            swap?.destroy()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BOLTZ_DISPOSE_ERROR", "Failed to dispose swap: ${e.message}", e)
        }
    }

    /**
     * Get claim transaction size estimate
     *
     * @param isCooperative Whether to estimate the cooperative (MuSig2) path vs
     *   non-cooperative — mirrors the tryCooperate boolean on claim/refund above
     */
    @ReactMethod
    fun claimTxSize(swapId: String, isCooperative: Boolean, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val size = swap.claimTxSize(isCooperative)
            promise.resolve(size.toDouble())
        } catch (e: Exception) {
            promise.reject("BOLTZ_SIZE_ERROR", "Failed to get tx size: ${e.message}", e)
        }
    }

    /**
     * Get refund transaction size estimate
     *
     * @param isCooperative Whether to estimate the cooperative (MuSig2) path vs
     *   non-cooperative — same rationale as claimTxSize
     */
    @ReactMethod
    fun refundTxSize(swapId: String, isCooperative: Boolean, promise: Promise) {
        try {
            val swap = activeSwaps[swapId]
                ?: throw IllegalArgumentException("Swap not found: $swapId")

            val size = swap.refundTxSize(isCooperative)
            promise.resolve(size.toDouble())
        } catch (e: Exception) {
            promise.reject("BOLTZ_SIZE_ERROR", "Failed to get tx size: ${e.message}", e)
        }
    }
}
