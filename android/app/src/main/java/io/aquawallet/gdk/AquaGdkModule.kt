package io.aquawallet.gdk

import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.blockstream.green_gdk.GDK
import org.json.JSONObject
import org.json.JSONArray
import java.util.UUID

class AquaGdkModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "AquaGdkModule"
    }

    // Store sessions by ID
    private val sessions = mutableMapOf<String, Any>()

    // Reverse lookup: native session object to session ID
    private val sessionToId = mutableMapOf<Any, String>()

    // Store auth handlers by ID
    private val authHandlers = mutableMapOf<String, Any>()

    // JSON converter for GDK (reusable)
    private val jsonConverter = object : GDK.JSONConverter {
        override fun toJSONObject(jsonString: String): Any {
            return if (jsonString.trim().startsWith("[")) {
                JSONArray(jsonString)
            } else {
                JSONObject(jsonString)
            }
        }

        override fun toJSONString(jsonObject: Any): String {
            return jsonObject.toString()
        }
    }

    init {
        // Check GDK library is loaded
        if (!GDK.isEnabled()) {
            throw RuntimeException("GDK native library failed to load")
        }

        // Set up notification handler (can be set before init)
        GDK.setNotificationHandler(object : GDK.NotificationHandler {
            override fun onNewNotification(session: Any, jsonObject: Any) {
                // Look up sessionId from native session object
                val sessionId = sessionToId[session]

                if (sessionId != null) {
                    // Wrap notification with sessionId for filtering
                    val wrappedNotification = JSONObject(jsonObject.toString())
                    wrappedNotification.put("sessionId", sessionId)
                    sendEvent("GdkNotification", wrappedNotification.toString())
                }
            }
        })
    }

    override fun getName(): String {
        return "AquaGdk"
    }

    /**
     * Send events to JavaScript
     */
    private fun sendEvent(eventName: String, data: String) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, data)
    }

    /**
     * Get the app's files directory for GDK data storage
     *
     * @return String - Absolute path to app's files directory
     */
    @ReactMethod
    fun getAppFilesDirectory(promise: Promise) {
        try {
            val filesDir = reactContext.filesDir.absolutePath
            promise.resolve(filesDir)
        } catch (e: Exception) {
            promise.reject("DIRECTORY_ERROR", "Failed to get files directory: ${e.message}", e)
        }
    }

    /**
     * Initialize GDK with configuration
     *
     * @param config JSON string with GDK configuration
     *   Example: {"datadir": "/path/to/data", "log_level": "info"}
     */
    @ReactMethod
    fun initGdk(config: String, promise: Promise) {
        try {
            val configJson = JSONObject(config)
            GDK.init(jsonConverter, configJson)

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_INIT_ERROR", "Failed to initialize GDK: ${e.message}", e)
        }
    }

    /**
     * Create a new GDK session
     *
     * @return sessionId String - Unique identifier for the session
     */
    @ReactMethod
    fun createSession(promise: Promise) {
        try {
            val session = GDK.create_session()
            val sessionId = UUID.randomUUID().toString()
            sessions[sessionId] = session
            sessionToId[session] = sessionId  // Store reverse lookup

            promise.resolve(sessionId)
        } catch (e: Exception) {
            promise.reject("GDK_SESSION_ERROR", "Failed to create session: ${e.message}", e)
        }
    }

    /**
     * Connect to a network
     *
     * @param sessionId String - Session identifier from createSession
     * @param params JSON string with connection parameters
     *   Example: {"name": "electrum-mainnet", "use_tor": false}
     */
    @ReactMethod
    fun connect(sessionId: String, params: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val paramsJson = JSONObject(params)
            GDK.connect(session, paramsJson)

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_CONNECT_ERROR", "Failed to connect: ${e.message}", e)
        }
    }

    /**
     * Destroy a session
     *
     * @param sessionId String - Session identifier to destroy
     */
    @ReactMethod
    fun destroySession(sessionId: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            GDK.destroy_session(session)
            sessions.remove(sessionId)
            sessionToId.remove(session)  // Clean up reverse lookup

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_DESTROY_ERROR", "Failed to destroy session: ${e.message}", e)
        }
    }

    /**
     * Remove and delete the locally persisted cache for a singlesig session.
     * Must be called BEFORE destroySession() — per GDK docs, the actual removal
     * only takes effect after GA_destroy_session runs.
     *
     * @param sessionId String - Session identifier
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun removeAccount(sessionId: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val authHandler = GDK.remove_account(session)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_REMOVE_ACCOUNT_ERROR", "Failed to remove account: ${e.message}", e)
        }
    }

    /**
     * Login user with credentials
     *
     * @param sessionId String - Session identifier
     * @param hwDevice JSON string - Hardware device info (can be empty object {})
     * @param credentials JSON string - Login credentials
     *   Example: {"mnemonic": "word1 word2 ...", "password": ""}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun loginUser(sessionId: String, hwDevice: String, credentials: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val hwDeviceJson = JSONObject(hwDevice)
            val credentialsJson = JSONObject(credentials)

            val authHandler = GDK.login_user(session, hwDeviceJson, credentialsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_LOGIN_ERROR", "Failed to login: ${e.message}", e)
        }
    }

    /**
     * Get auth handler status (for polling async operations)
     *
     * @param authHandlerId String - Auth handler identifier
     * @return JSON string with status: {"status": "done", "result": {...}}
     */
    @ReactMethod
    fun authHandlerGetStatus(authHandlerId: String, promise: Promise) {
        try {
            val authHandler = authHandlers[authHandlerId]
                ?: throw IllegalArgumentException("Auth handler not found: $authHandlerId")

            val status = GDK.auth_handler_get_status(authHandler)
            promise.resolve(status.toString())
        } catch (e: Exception) {
            promise.reject("GDK_AUTH_STATUS_ERROR", "Failed to get auth status: ${e.message}", e)
        }
    }

    /**
     * Call auth handler (poll async operation)
     *
     * @param authHandlerId String - Auth handler identifier
     */
    @ReactMethod
    fun authHandlerCall(authHandlerId: String, promise: Promise) {
        try {
            val authHandler = authHandlers[authHandlerId]
                ?: throw IllegalArgumentException("Auth handler not found: $authHandlerId")

            GDK.auth_handler_call(authHandler)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_AUTH_CALL_ERROR", "Failed to call auth handler: ${e.message}", e)
        }
    }

    /**
     * Destroy auth handler
     *
     * @param authHandlerId String - Auth handler identifier
     */
    @ReactMethod
    fun destroyAuthHandler(authHandlerId: String, promise: Promise) {
        try {
            val authHandler = authHandlers[authHandlerId]
                ?: throw IllegalArgumentException("Auth handler not found: $authHandlerId")

            GDK.destroy_auth_handler(authHandler)
            authHandlers.remove(authHandlerId)

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_AUTH_DESTROY_ERROR", "Failed to destroy auth handler: ${e.message}", e)
        }
    }

    /**
     * Generate 12-word mnemonic
     *
     * @return mnemonic String - 12 words separated by spaces
     */
    @ReactMethod
    fun generateMnemonic12(promise: Promise) {
        try {
            val mnemonic = GDK.generate_mnemonic_12()
            promise.resolve(mnemonic)
        } catch (e: Exception) {
            promise.reject("GDK_MNEMONIC_ERROR", "Failed to generate mnemonic: ${e.message}", e)
        }
    }

    /**
     * Validate mnemonic
     *
     * @param mnemonic String - Space-separated mnemonic words
     * @return valid Boolean - True if mnemonic is valid
     */
    @ReactMethod
    fun validateMnemonic(mnemonic: String, promise: Promise) {
        try {
            val valid = GDK.validate_mnemonic(mnemonic)
            promise.resolve(valid == 1L)
        } catch (e: Exception) {
            promise.reject("GDK_VALIDATE_ERROR", "Failed to validate mnemonic: ${e.message}", e)
        }
    }

    /**
     * Get all available GDK networks as a JSON string.
     * Returns a map of network name → full network definition object.
     */
    @ReactMethod
    fun getNetworks(promise: Promise) {
        try {
            val networks = GDK.get_networks()
            promise.resolve(networks.toString())
        } catch (e: Exception) {
            promise.reject("GDK_NETWORK_ERROR", "Failed to get networks: ${e.message}", e)
        }
    }

    /**
     * Register custom network
     *
     * @param name String - Network name
     * @param networkDetails JSON string - Network configuration
     */
    @ReactMethod
    fun registerNetwork(name: String, networkDetails: String, promise: Promise) {
        try {
            val networkJson = JSONObject(networkDetails)
            GDK.register_network(name, networkJson)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_NETWORK_ERROR", "Failed to register network: ${e.message}", e)
        }
    }

    /**
     * Get balance for subaccounts
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Balance request details
     *   Example: {"subaccount": 0, "num_confs": 0}
     * @return authHandlerId String - Auth handler identifier
     */
    @ReactMethod
    fun getBalance(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_balance(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_BALANCE_ERROR", "Failed to get balance: ${e.message}", e)
        }
    }

    /**
     * Get subaccounts
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Subaccount request details
     *   Example: {"refresh": false}
     * @return authHandlerId String - Auth handler identifier
     */
    @ReactMethod
    fun getSubaccounts(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_subaccounts(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_SUBACCOUNTS_ERROR", "Failed to get subaccounts: ${e.message}", e)
        }
    }

    /**
     * Get assets (Liquid only)
     *
     * @param sessionId String - Session identifier
     * @param params JSON string - Asset request parameters
     *   Example: {"assets_id": ["asset_id_1"], "icons": true}
     * @return JSON string with assets
     */
    @ReactMethod
    fun getAssets(sessionId: String, params: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val paramsJson = JSONObject(params)
            val assets = GDK.get_assets(session, paramsJson)
            promise.resolve(assets.toString())
        } catch (e: Exception) {
            promise.reject("GDK_ASSETS_ERROR", "Failed to get assets: ${e.message}", e)
        }
    }

    /**
     * Get credentials for a session
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Credential request details
     *   Example: {"password": ""}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun getCredentials(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_credentials(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_CREDENTIALS_ERROR", "Failed to get credentials: ${e.message}", e)
        }
    }

    /**
     * Create a new subaccount
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Subaccount details
     *   Example: {"name": "My Account", "type": "p2wpkh"}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun createSubaccount(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.create_subaccount(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_CREATE_SUBACCOUNT_ERROR", "Failed to create subaccount: ${e.message}", e)
        }
    }

    /**
     * Send reconnect hint to GDK
     * Tells GDK to connect/disconnect when device connectivity changes
     *
     * @param sessionId String - Session identifier
     * @param hint String - Reconnect hint ('connect' or 'disconnect')
     * @return Boolean - True on success
     */
    @ReactMethod
    fun reconnectHint(sessionId: String, hint: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            // Create hint params JSON
            val hintsJson = JSONObject().apply {
                put("hint", hint)
            }

            GDK.reconnect_hint(session, hintsJson)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GDK_RECONNECT_HINT_ERROR", "Failed to send reconnect hint: ${e.message}", e)
        }
    }

    /**
     * Get transactions
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Transaction request details
     *   Example: {"subaccount": 0, "first": 0, "count": 30}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun getTransactions(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_transactions(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_TRANSACTIONS_ERROR", "Failed to get transactions: ${e.message}", e)
        }
    }

    /**
     * Get previously-used addresses for a subaccount (paginated via last_pointer).
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Request details
     *   Example: {"subaccount": 0, "last_pointer": 12}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun getPreviousAddresses(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_previous_addresses(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject(
                "GDK_PREVIOUS_ADDRESSES_ERROR",
                "Failed to get previous addresses: ${e.message}",
                e
            )
        }
    }

    /**
     * Convert amounts between satoshi, BTC, and fiat
     *
     * @param sessionId String - Session identifier
     * @param data JSON string - Conversion data
     *   Example: {"satoshi": 100000000}
     * @return JSON string with converted amounts
     *   Example: {"satoshi": 100000000, "btc": "1.00000000", "fiat": "45000.00", "fiat_rate": "45000.00", "fiat_currency": "USD"}
     */
    @ReactMethod
    fun convertAmount(sessionId: String, data: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val dataJson = JSONObject(data)
            val result = GDK.convert_amount(session, dataJson)
            promise.resolve(result.toString())
        } catch (e: Exception) {
            promise.reject("GDK_CONVERT_ERROR", "Failed to convert amount: ${e.message}", e)
        }
    }

    /**
     * Get available currencies and exchange sources
     *
     * @param sessionId String - Session identifier
     * @return JSON string with available currencies
     *   Example: {"all": ["USD", "EUR", ...], "per_exchange": {"BITSTAMP": ["USD"], ...}}
     */
    @ReactMethod
    fun getAvailableCurrencies(sessionId: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val currencies = GDK.get_available_currencies(session)
            promise.resolve(currencies.toString())
        } catch (e: Exception) {
            promise.reject("GDK_CURRENCIES_ERROR", "Failed to get available currencies: ${e.message}", e)
        }
    }

    /**
     * Change session settings
     *
     * @param sessionId String - Session identifier
     * @param settings JSON string - Settings to change
     *   Example: {"pricing": {"currency": "USD", "exchange": "BITSTAMP"}}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun changeSettings(sessionId: String, settings: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val settingsJson = JSONObject(settings)
            val authHandler = GDK.change_settings(session, settingsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_CHANGE_SETTINGS_ERROR", "Failed to change settings: ${e.message}", e)
        }
    }

    /**
     * Get current session settings
     *
     * @param sessionId String - Session identifier
     * @return JSON string with current settings
     *   Example: {"pricing": {"currency": "USD", "exchange": "BITSTAMP"}, ...}
     */
    @ReactMethod
    fun getSettings(sessionId: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val settings = GDK.get_settings(session)
            promise.resolve(settings.toString())
        } catch (e: Exception) {
            promise.reject("GDK_GET_SETTINGS_ERROR", "Failed to get settings: ${e.message}", e)
        }
    }

    /**
     * Get unspent outputs (UTXOs)
     *
     * Fetches available UTXOs for transaction construction.
     * Required before calling createTransaction.
     * Uses GDK's GA_get_unspent_outputs API.
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - UTXO request details
     *   Example: {"subaccount": 0, "num_confs": 0}
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun getUnspentOutputs(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_unspent_outputs(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_UTXOS_ERROR", "Failed to get unspent outputs: ${e.message}", e)
        }
    }

    /**
     * Create an unsigned transaction
     *
     * Creates a transaction with specified addressees and fee rate.
     * Returns auth handler that resolves to transaction details including vsize.
     * Uses GDK's GA_create_transaction API.
     *
     * IMPORTANT: The details must include 'utxos' field from getUnspentOutputs.
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Transaction details
     *   Example: {
     *     "addressees": [{"address": "bc1q...", "satoshi": 100000, "is_greedy": false}],
     *     "fee_rate": 5000,
     *     "subaccount": 0,
     *     "utxos": {...}  // Required - from getUnspentOutputs
     *   }
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun createTransaction(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.create_transaction(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_CREATE_TX_ERROR", "Failed to create transaction: ${e.message}", e)
        }
    }

    /**
     * Blind a Liquid transaction
     *
     * Blinds a transaction's amounts and asset types for Liquid network privacy.
     * Uses GDK's GA_blind_transaction API.
     *
     * @param sessionId String - Session identifier
     * @param transactionHex JSON string - Transaction from createTransaction
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun blindTransaction(sessionId: String, transactionHex: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val transactionJson = JSONObject(transactionHex)
            val authHandler = GDK.blind_transaction(session, transactionJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_BLIND_TX_ERROR", "Failed to blind transaction: ${e.message}", e)
        }
    }

    /**
     * Sign a transaction
     *
     * Signs a transaction with the wallet's private keys.
     * Uses GDK's GA_sign_transaction API.
     *
     * @param sessionId String - Session identifier
     * @param transactionHex JSON string - Transaction from createTransaction or blindTransaction
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun signTransaction(sessionId: String, transactionHex: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val transactionJson = JSONObject(transactionHex)
            val authHandler = GDK.sign_transaction(session, transactionJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_SIGN_TX_ERROR", "Failed to sign transaction: ${e.message}", e)
        }
    }

    /**
     * Send (broadcast) a signed transaction
     *
     * Broadcasts a signed transaction to the network.
     * Uses GDK's GA_send_transaction API.
     *
     * @param sessionId String - Session identifier
     * @param transactionHex JSON string - Signed transaction from signTransaction
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun sendTransaction(sessionId: String, transactionHex: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val transactionJson = JSONObject(transactionHex)
            val authHandler = GDK.send_transaction(session, transactionJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_SEND_TX_ERROR", "Failed to send transaction: ${e.message}", e)
        }
    }

    /**
     * Sign a PSET (Partially Signed Elements Transaction)
     *
     * Signs a PSET with the wallet's private keys.
     * Used for atomic swaps on Liquid network.
     * Uses GDK's GA_psbt_sign API.
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Contains: psbt (base64), utxos (UTXOs for signing)
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun signPsbt(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.psbt_sign(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_SIGN_PSBT_ERROR", "Failed to sign PSBT: ${e.message}", e)
        }
    }

    /**
     * Get details about a PSET
     *
     * Analyzes a PSET and returns transaction details.
     * Used to verify PSET before signing.
     * Uses GDK's GA_psbt_get_details API.
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Contains: psbt (base64), utxos (UTXOs for verification)
     * @return authHandlerId String - Auth handler identifier for polling status
     */
    @ReactMethod
    fun getPsbtDetails(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.psbt_get_details(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_GET_PSBT_DETAILS_ERROR", "Failed to get PSBT details: ${e.message}", e)
        }
    }

    /**
     * Validate an address for the current network
     *
     * @param sessionId Session identifier
     * @param address Address string to validate
     * @return String - JSON string containing the validation result object returned by GDK
     *   (not a Boolean — caller must parse the JSON and inspect its fields to determine validity)
     *
     * Uses GDK's GA_validate_address to check if an address is valid for the network
     * associated with this session (Bitcoin or Liquid)
     */
    @ReactMethod
    fun validateAddress(sessionId: String, address: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
            if (session == null) {
                promise.reject("SESSION_NOT_FOUND", "Session $sessionId not found")
                return
            }

            // Create address object for validation
            val addressObj = JSONObject()
            addressObj.put("address", address)

            // Call GDK validate method
            // This calls GA_validate_address which returns a JSON object with validation data
            val result = GDK.validate(session, addressObj)

            // Return JSON string to JavaScript for parsing
            promise.resolve(result.toString())
        } catch (e: Exception) {
            promise.reject("GDK_VALIDATE_ADDRESS_ERROR", "Failed to validate address: ${e.message}", e)
        }
    }

    /**
     * Get a receive address for a subaccount
     *
     * Generates a new receive address or returns the last unused address.
     * Uses GDK's GA_get_receive_address API.
     *
     * @param sessionId String - Session identifier
     * @param details JSON string - Address request details
     *   Example: {"subaccount": 0, "address_type": ""}
     * @return authHandlerId String - Auth handler identifier for polling status
     *   The auth handler resolves to: {"address": "...", "pointer": 123, ...}
     */
    @ReactMethod
    fun getReceiveAddress(sessionId: String, details: String, promise: Promise) {
        try {
            val session = sessions[sessionId]
                ?: throw IllegalArgumentException("Session not found: $sessionId")

            val detailsJson = JSONObject(details)
            val authHandler = GDK.get_receive_address(session, detailsJson)
            val authHandlerId = UUID.randomUUID().toString()
            authHandlers[authHandlerId] = authHandler

            promise.resolve(authHandlerId)
        } catch (e: Exception) {
            promise.reject("GDK_RECEIVE_ADDRESS_ERROR", "Failed to get receive address: ${e.message}", e)
        }
    }

    /**
     * Required for NativeEventEmitter
     * No-op implementation as events are sent directly via sendEvent()
     */
    @ReactMethod
    fun addListener(eventName: String) {
        // Keep: Required for iOS event emitter
    }

    /**
     * Required for NativeEventEmitter
     * No-op implementation as events are sent directly via sendEvent()
     */
    @ReactMethod
    fun removeListeners(count: Int) {
        // Keep: Required for iOS event emitter
    }

    /**
     * Module cleanup
     */
    override fun onCatalystInstanceDestroy() {
        // Cleanup all auth handlers
        authHandlers.values.forEach { handler ->
            try {
                GDK.destroy_auth_handler(handler)
            } catch (e: Exception) {
                // Ignore cleanup errors
            }
        }
        authHandlers.clear()

        // Cleanup all sessions
        sessions.values.forEach { session ->
            try {
                GDK.destroy_session(session)
            } catch (e: Exception) {
                // Ignore cleanup errors
            }
        }
        sessions.clear()
        sessionToId.clear()

        super.onCatalystInstanceDestroy()
    }
}
