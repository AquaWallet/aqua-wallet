[**aquaneo**](README.md)

***

[aquaneo](README.md) / PluginContext

# PluginContext

## Interfaces

### AquaPlugin

The main interface every plugin must implement.

A plugin persists its own state in namespaced SQLite tables it declares via
`database`; it receives a scoped [PluginDatabaseAPI](#plugindatabaseapi) on the context.

#### Properties

| Property | Modifier | Type | Description |
| ------ | ------ | ------ | ------ |
| <a id="database"></a> `database?` | `public` | [`AquaPluginDatabase`](#aquaplugindatabase-1) | Declare persistent storage: namespaced SQLite tables owned by this plugin. |
| <a id="id"></a> `id` | `readonly` | `string` | Unique identifier for this plugin. Used as the key in route conventions (`/plugin/{id}Screen`). Must be lowercase alphanumeric (`[a-z0-9]+`). |
| <a id="name"></a> `name` | `readonly` | `string` | Human-readable plugin name. |
| <a id="screen"></a> `screen?` | `public` | [`AquaPluginScreen`](#aquapluginscreen-1) | Declare a navigation screen. Required if `tile` is set. |
| <a id="tile"></a> `tile?` | `public` | [`AquaPluginTile`](#aquaplugintile-1) | Declare a Marketplace tile. Requires `screen` to be set as well. |
| <a id="version"></a> `version` | `readonly` | `string` | Semver string (e.g. `'1.0.0'`). |

#### Methods

##### onInitialize()?

```ts
onInitialize?(context): void | Promise<void>;
```

Called once when the app finishes initialising (after GDK connects and the
wallet loads). The `context` parameter is the plugin's entry point to all
AQUA APIs — store a reference to it; do not import core services directly.

`onInitialize` may be `async`. Errors are caught and logged; they will not
crash the app, but the plugin will be in an uninitialised state.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `context` | [`AquaPluginContext`](#aquaplugincontext) |

###### Returns

`void` \| `Promise`\<`void`\>

##### onWalletChange()?

```ts
onWalletChange?(walletId, context): void | Promise<void>;
```

Called whenever the active wallet changes (e.g. the user switches wallets).

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `walletId` | `string` \| `null` | BIP32 fingerprint of the new wallet, or `null` if no wallet is active (e.g. all wallets deleted). |
| `context` | [`AquaPluginContext`](#aquaplugincontext) | Current plugin context, scoped to the new wallet. |

###### Returns

`void` \| `Promise`\<`void`\>

##### onWalletDelete()?

```ts
onWalletDelete?(walletId, context): void | Promise<void>;
```

Stop and await wallet work before core purges its records; failure leaves deletion retryable.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `walletId` | `string` |
| `context` | [`AquaPluginContext`](#aquaplugincontext) |

###### Returns

`void` \| `Promise`\<`void`\>

***

### AquaPluginContext

The full API surface available to a plugin.

Injected as the argument to [AquaPlugin.onInitialize](#oninitialize). Store a reference
in your plugin's internal service; do not import AQUA core services directly.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="balances"></a> `balances` | [`PluginBalancesAPI`](#pluginbalancesapi) | Read wallet balances. |
| <a id="database-1"></a> `database` | [`PluginDatabaseAPI`](#plugindatabaseapi) | Scoped SQLite access to the plugin's own declared tables. |
| <a id="events"></a> `events` | [`PluginEventsAPI`](#plugineventsapi) | Subscribe to app lifecycle events. |
| <a id="format"></a> `format` | [`PluginFormatAPI`](#pluginformatapi) | Format amounts for display using the user's locale and preferences. |
| <a id="payments"></a> `payments` | [`PluginPaymentsAPI`](#pluginpaymentsapi) | Decode, quote, and pay Lightning invoices via L-BTC → Lightning swap. |
| <a id="securestorage"></a> `secureStorage` | [`PluginSecureStorageAPI`](#pluginsecurestorageapi) | - |
| <a id="wallet"></a> `wallet` | [`PluginWalletAPI`](#pluginwalletapi) | Read the active wallet and subscribe to wallet changes. |

***

### AquaPluginDatabase

Persistent storage a plugin declares: one or more namespaced SQLite tables.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="tables"></a> `tables` | [`PluginTableSpec`](#plugintablespec)[] | Tables owned by this plugin. Each name must be `plugin_{id}_`-prefixed. |

***

### AquaPluginScreen

The screen the plugin contributes to the app's navigation stack.
A plugin must declare both a `tile` and a `screen` to appear in the Marketplace.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="component"></a> `component` | `ComponentType` | React component rendered when the user navigates to this screen. |
| <a id="routekey"></a> `routeKey` | `string` | Navigation route key for this screen. Must match an entry in `PluginRouteParams` in `src/navigation/types.ts`. Convention: `/plugin/{pluginId}Screen`. Use `as const satisfies keyof PluginRouteParams` to get a compile error if the key is missing from the type block. |

***

### AquaPluginTile

UI tile shown in the AQUA Marketplace tab.
A plugin must declare both a `tile` and a `screen` to appear in the Marketplace.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="color"></a> `color?` | [`MarketplaceTileColor`](#marketplacetilecolor) | The tile's brand color (or DS tile); tiles without one get a neutral gray. |
| <a id="enabled"></a> `enabled?` | `boolean` \| (() => `boolean`) | Controls whether the tile is tappable and navigates to the plugin screen. A function is evaluated at render time so you can gate on a feature flag. Defaults to `true` when omitted. |
| <a id="icon"></a> `icon` | `ComponentType`\<\{ `color?`: `string`; `size`: `number`; \}\> | Glyph drawn at 24×24 on a featured tile and 18×18 in the list, in the `color` it receives. |
| <a id="subtitlekey"></a> `subtitleKey` | \| `"done"` \| `"details"` \| `"and"` \| `"you"` \| `"region"` \| `"status"` \| `"min"` \| `"yes"` \| `"no"` \| `"error"` \| `"unknown"` \| `"swap"` \| `"network"` \| `"lightning"` \| `"bitcoin"` \| `"liquid"` \| `"l2Bitcoin"` \| `"assetSubtitleToFromLUsdt"` \| `"assetSubtitleBitcoinNetwork"` \| `"assetSubtitleLightningNetwork"` \| `"assetSubtitleLiquidAndLightning"` \| `"send"` \| `"receive"` \| `"assetTransactionsTypeSwapFrom"` \| `"assetTransactionsTypeSwapTo"` \| `"somethingWentWrongPeriod"` \| `"insufficientBalanceFeeMessage"` \| `"errorInsufficientFunds"` \| `"errorInvalidRecipientAddress"` \| `"errorInvalidAmount"` \| `"errorFeeRateTooLow"` \| `"errorChangeBelowDustThreshold"` \| `"errorSendAllWithChange"` \| `"errorNoUtxosForFeeBump"` \| `"errorWalletConnectionLost"` \| `"errorNetworkBusy"` \| `"restoreReviewWalletAlreadyAddedMessage"` \| `"walletLimitReached"` \| `"networkFee"` \| `"swapId"` \| `"amount"` \| `"fee"` \| `"accountSettingsLnAddressDisabledMessage"` \| `"accountSettingsLnAddressDisabledTitle"` \| `"accountSettingsSubtitle"` \| `"addNewWallet"` \| `"addNote"` \| `"addNoteModalEditTitle"` \| `"addNoteModalPlaceholder"` \| `"addNoteModalTitle"` \| `"addressCopied"` \| `"addressInputHint"` \| `"addressListCopiedToast"` \| `"addressListCopyAddress"` \| `"addressListEmptySubtitle"` \| `"addressListTxCount"` \| `"addresses"` \| `"advancedSettingsExportLogsError"` \| `"amountInputBalance"` \| `"appSettingsTitle"` \| `"aquaToAquaDetected"` \| `"areYouSure"` \| `"assetFeeReceiveTxTooltipText"` \| `"assetFeeTxTooltipText"` \| `"assetNotInList"` \| `"assetSelectorTapForOptions"` \| `"assetTransactionsEmptySubtitle"` \| `"assetTransactionsEmptyTitle"` \| `"assetTransactionsTypeToppingUp"` \| `"assetTransactionsTypeTopup"` \| `"assetTxFeeLabel"` \| `"assetsReceiveLightningQRSubtitle"` \| `"assetsReceiveUsdtQRSubtitle"` \| `"authScreenUnlockWithBiometricsButton"` \| `"authenticationMessage"` \| `"autoLockDurationHours_one"` \| `"autoLockDurationHours_other"` \| `"autoLockDurationImmediately"` \| `"autoLockDurationMinutes_one"` \| `"autoLockDurationMinutes_other"` \| `"autoLockDurationSeconds_one"` \| `"autoLockDurationSeconds_other"` \| `"autoLockSettingsTitle"` \| `"backupConfirmationSelect"` \| `"backupConfirmationTitle"` \| `"backupIncorrectWordsDescription"` \| `"backupIncorrectWordsTitle"` \| `"backupInviteButtonLater"` \| `"backupInviteButtonNext"` \| `"backupInviteDescription"` \| `"backupInviteTitle"` \| `"backupLater"` \| `"backupQuizUnableToLoadSeedPhrase"` \| `"backupRecoveryPhraseSubtitle"` \| `"backupSeedPhrase"` \| `"balance"` \| `"balanceHiddenAccessibilityLabel"` \| `"biometricAuthenticationDescription"` \| `"bitcoinChip"` \| `"bitcoinChipBroadcastRejected"` \| `"bitcoinChipChangeFee"` \| `"bitcoinChipConfidentialAmount"` \| `"bitcoinChipConfirmSweep"` \| `"bitcoinChipEncryptedKey"` \| `"bitcoinChipEnterKeyManually"` \| `"bitcoinChipExplorerUnavailable"` \| `"bitcoinChipFeeLeavesDust"` \| `"bitcoinChipInvalidKey"` \| `"bitcoinChipKeyEntryHint"` \| `"bitcoinChipKeyEntryPlaceholder"` \| `"bitcoinChipKeyEntryTitle"` \| `"bitcoinChipKeyMismatch"` \| `"bitcoinChipNoAffordableFee"` \| `"bitcoinChipNoAffordableFeeHint"` \| `"bitcoinChipNoDestination"` \| `"bitcoinChipPeelWarningMessage"` \| `"bitcoinChipPeelWarningTitle"` \| `"bitcoinChipScanBitcoinChipSubtitle"` \| `"bitcoinChipSlideToSweep"` \| `"bitcoinChipSweepBelowDust"` \| `"bitcoinChipSweepComplete"` \| `"bitcoinChipSweepFailed"` \| `"bitcoinChipSweepFeeFromWallet"` \| `"bitcoinChipSweepFeeFundsShort"` \| `"bitcoinChipSweepFeeRaised"` \| `"bitcoinChipSweepLeavesFunds"` \| `"bitcoinChipSweepLiquidUnavailable"` \| `"bitcoinChipSweepNeedsFeeFunds"` \| `"bitcoinChipSweepSuccessful"` \| `"bitcoinChipSweepSyncing"` \| `"bitcoinChipSweepToWallet"` \| `"bitcoinChipSweepUnsupportedAddress"` \| `"bitcoinChipUnknownAsset"` \| `"bitcoinChipUnsupportedAddress"` \| `"bitcoinChipUnsupportedScriptType"` \| `"bitcoinPrice"` \| `"blockExplorerSettingsTitle"` \| `"boltzInvoiceAmount"` \| `"btcEmptyCtaAboutDescription"` \| `"btcEmptyCtaAskDescription"` \| `"btcEmptyCtaAskTitle"` \| `"btcEmptyCtaBuyButton"` \| `"btcEmptyCtaSaylorDescription"` \| `"btcEmptyCtaShareButton"` \| `"btcEmptyCtaTitleBtc"` \| `"btcMapBack"` \| `"btcMapBoost"` \| `"btcMapBoostDays"` \| `"btcMapBoostInfo"` \| `"btcMapBoosted"` \| `"btcMapComments"` \| `"btcMapDirections"` \| `"btcMapDistanceKilometers"` \| `"btcMapDistanceMeters"` \| `"btcMapEditOsm"` \| `"btcMapEmail"` \| `"btcMapEventWebsite"` \| `"btcMapInvoiceMismatch"` \| `"btcMapLoadFailed"` \| `"btcMapLoadingPrice"` \| `"btcMapNoComments"` \| `"btcMapNotVerified"` \| `"btcMapOpenPlace"` \| `"btcMapOpeningHours"` \| `"btcMapPayAmount"` \| `"btcMapPaymentContactless"` \| `"btcMapPaymentLightning"` \| `"btcMapPaymentOnchain"` \| `"btcMapPhone"` \| `"btcMapRequestFailed"` \| `"btcMapRequiredApp"` \| `"btcMapSearchArea"` \| `"btcMapSearchFailed"` \| `"btcMapSearchHint"` \| `"btcMapSearchNoResults"` \| `"btcMapUnnamedPlace"` \| `"btcMapVerifiedOn"` \| `"btcMapVerifiedOutdated"` \| `"btcMapWebsite"` \| `"btcPayServer"` \| `"btcPayServerNotSetupCode"` \| `"btcPayServerScanDescription"` \| `"btcPayServerScanTitle"` \| `"cancel"` \| `"cardTabSpendWithCard"` \| `"cardTabTitle"` \| `"choosePriceSource"` \| `"close"` \| `"commonContactSupport"` \| `"commonFeeratePriority"` \| `"commonGotIt"` \| `"commonSendFailed"` \| `"commonSingleUseAddress"` \| `"commonSuccessfullySent"` \| `"commonSwapViewReceipt"` \| `"commonYouReceived"` \| `"completed"` \| `"confirm"` \| `"confirmSend"` \| `"connectionStatusOffline"` \| `"continueLabel"` \| `"conversionRate99"` \| `"copiedToClipboard"` \| `"country"` \| `"createWallet"` \| `"created"` \| `"crossChainSendNetworkFee"` \| `"crossChainSendNetworkFeeInfo"` \| `"crossChainSendProviderFee"` \| `"crossChainSendProviderFeeInfo"` \| `"crossChainSendProviderFeeRate"` \| `"currencyListLoadErrorSubtitle"` \| `"currencyListLoadErrorTitle"` \| `"currencyPriceSource"` \| `"currencySearchEmptySubtitle"` \| `"currencySearchEmptyTitle"` \| `"currentLiquidRate"` \| `"custom"` \| `"customElectrumServer"` \| `"dateDaysAgo"` \| `"dateHoursAgo"` \| `"dateJustNow"` \| `"dateMinutesAgo"` \| `"dateTime"` \| `"dateYesterday"` \| `"defaultElectrumServer"` \| `"deleteWallet"` \| `"deleteWalletWarning"` \| `"depixContinuePendingDeposit"` \| `"depixCouldNotCreateDeposit"` \| `"depixDepositStatusCanceled"` \| `"depixDepositStatusDelayed"` \| `"depixDepositStatusPendingPix2fa"` \| `"depixDepositStatusUnderReview"` \| `"depixDepositUnderReview"` \| `"depixEmptyCtaAboutDescription"` \| `"depixEmptyCtaAboutTitle"` \| `"depixEmptyCtaAskFriendDescription"` \| `"depixEmptyCtaAskFriendTitle"` \| `"depixEmptyCtaReceiveButton"` \| `"depixEmptyCtaShareButton"` \| `"depixEmptyCtaSwapButton"` \| `"depixEmptyCtaSwapDescription"` \| `"depixEmptyCtaSwapTitle"` \| `"depixEulenProcessingFee"` \| `"depixFailedToLoadDeposits"` \| `"depixGetDepixTitle"` \| `"depixListSubtitle"` \| `"depixNoDepositsYet"` \| `"depixPixCodeCopied"` \| `"depixPullDownToTryAgain"` \| `"depixScanOrPasteInstruction"` \| `"depixSwapInputDirection"` \| `"depixSwapServiceFee"` \| `"depixUnableToCalculateFee"` \| `"depositAddress"` \| `"depositAmount"` \| `"destinationAddress"` \| `"devtoolsTileSubtitle"` \| `"directPegIn"` \| `"directPegInDesc1"` \| `"displayUnits"` \| `"durationDaysHoursMinutes"` \| `"durationHoursMinutes"` \| `"durationMinutes"` \| `"durationSeconds"` \| `"editWallet"` \| `"editWalletMaxChars"` \| `"editWalletMinChars"` \| `"editWalletNameTaken"` \| `"editWalletNameYourWallet"` \| `"editWalletUpdateFailed"` \| `"electrumServer"` \| `"electrumServerAtLeastOneUrl"` \| `"electrumServerAutoRevertedNotice"` \| `"electrumServerBitcoinUrlOptional"` \| `"electrumServerBlockstreamSubtitle"` \| `"electrumServerConnectFailed"` \| `"electrumServerConnectingNetworks"` \| `"electrumServerCustomServerSubtitle"` \| `"electrumServerCustomSheetWarning"` \| `"electrumServerDisconnecting"` \| `"electrumServerFinalizing"` \| `"electrumServerLiquidUrlOptional"` \| `"electrumServerPersonalLabel"` \| `"electrumServerRestoringConnection"` \| `"electrumServerRollingBackSettings"` \| `"electrumServerSavingSettings"` \| `"electrumServerSyncingWallet"` \| `"electrumServerVerifying"` \| `"enterSeedWords"` \| `"errorBoltzPairInfo"` \| `"errorFeeEstimationTimedOut"` \| `"errorNoInternetConnection"` \| `"errorNoLightningInvoiceData"` \| `"errorRequestTimedOut"` \| `"errorSwapAmountTooHigh"` \| `"errorSwapAmountTooLow"` \| `"errorSwapFailed"` \| `"errorSwapInvalidAddress"` \| `"errorSwapOrderFailed"` \| `"errorSwapPairNotSupported"` \| `"errorSwapQuoteExpired"` \| `"errorSwapQuoteFailed"` \| `"experimental"` \| `"experimentalActive"` \| `"experimentalAnkaraEnvironment"` \| `"experimentalAnkaraEnvironmentLocal"` \| `"experimentalAnkaraEnvironmentProd"` \| `"experimentalAnkaraEnvironmentStaging"` \| `"experimentalBitcoinChipSweep"` \| `"experimentalCustomElectrumUrlEnabled"` \| `"experimentalCustomHeader"` \| `"experimentalCustomHeaderHint"` \| `"experimentalCustomHeaderValue"` \| `"experimentalDebugDatabase"` \| `"experimentalDebugSection"` \| `"experimentalDeveloperTools"` \| `"experimentalFeatureToggles"` \| `"experimentalFlutterMigration"` \| `"experimentalForceLnAddress"` \| `"experimentalGdkCacheAutoRecovery"` \| `"experimentalInactive"` \| `"experimentalLiquidTestChip"` \| `"experimentalLnAddressGift"` \| `"experimentalLnurlWithdraw"` \| `"experimentalMockMarketplaceTiles"` \| `"experimentalNotSet"` \| `"experimentalRecreateDatabase"` \| `"experimentalRecreateDatabaseConfirmButton"` \| `"experimentalRecreateDatabaseConfirmMessage"` \| `"experimentalRecreateDatabaseConfirmTitle"` \| `"experimentalRecreateDatabaseSuccessMessage"` \| `"experimentalRecreateDatabaseSuccessTitle"` \| `"experimentalRegionOverride"` \| `"experimentalRemoteSetupOverrides"` \| `"experimentalSkipCooperativeRefund"` \| `"expired"` \| `"exportAndShareLogs"` \| `"failed"` \| `"failedLightningTransactionNotice"` \| `"faqSubtitle"` \| `"faqTitle"` \| `"feeConfirmationTimeOneHour"` \| `"feeConfirmationTimeTenMinutes"` \| `"feeConfirmationTimeThirtyMinutes"` \| `"feeEstimationFailed"` \| `"feeIncreased"` \| `"feeOptionEconomy"` \| `"feeOptionStandard"` \| `"fieldRequired"` \| `"from"` \| `"giftCardAmountStep"` \| `"giftCardBuyButton"` \| `"giftCardCategoryAll"` \| `"giftCardCategoryAutomotive"` \| `"giftCardCategoryBitcoin"` \| `"giftCardCategoryCharity"` \| `"giftCardCategoryChildren"` \| `"giftCardCategoryClothing"` \| `"giftCardCategoryElectronicsGaming"` \| `"giftCardCategoryEntertainment"` \| `"giftCardCategoryFoodAndDrink"` \| `"giftCardCategoryGifts"` \| `"giftCardCategoryHealthBeauty"` \| `"giftCardCategoryHomeOffice"` \| `"giftCardCategoryOthers"` \| `"giftCardCategoryPets"` \| `"giftCardCategoryPopular"` \| `"giftCardCategoryPrepaidCard"` \| `"giftCardCategorySportsOutdoors"` \| `"giftCardCategoryTravel"` \| `"giftCardCheckoutEmail"` \| `"giftCardCheckoutEmailDescription"` \| `"giftCardCheckoutEmailTitle"` \| `"giftCardCheckoutErrorTitle"` \| `"giftCardChooseAmount"` \| `"giftCardConfirmPurchaseTitle"` \| `"giftCardContactTitle"` \| `"giftCardDeleteCard"` \| `"giftCardDeleteCardMessage"` \| `"giftCardDeleteCardTitle"` \| `"giftCardDeleteFailedOrderMessage"` \| `"giftCardDiscount"` \| `"giftCardDiscountFiatPercent"` \| `"giftCardEnterAmount"` \| `"giftCardFavoritesSectionTitle"` \| `"giftCardInvoiceAlreadyPaid"` \| `"giftCardInvoiceExpired"` \| `"giftCardNotFoundMessage"` \| `"giftCardNotFoundTitle"` \| `"giftCardOrderCodePendingMessage"` \| `"giftCardOrderCodePendingTitle"` \| `"giftCardOrderDetailsTitle"` \| `"giftCardOrderFailedMessage"` \| `"giftCardOrderFailedTitle"` \| `"giftCardOrderRedeem"` \| `"giftCardOrderReward"` \| `"giftCardOrderStatusDelivered"` \| `"giftCardOrderStatusFailed"` \| `"giftCardOrderStatusProcessing"` \| `"giftCardOrderStatusUnpaid"` \| `"giftCardOrdersEmptyMessage"` \| `"giftCardOrdersEmptyTitle"` \| `"giftCardOtherAmount"` \| `"giftCardPreparingOrder"` \| `"giftCardPriceChanged"` \| `"giftCardQuantity_one"` \| `"giftCardQuantity_other"` \| `"giftCardRecipientEmailLabel"` \| `"giftCardRecipientMessageLabel"` \| `"giftCardRecipientNameLabel"` \| `"giftCardRecipientSenderNameLabel"` \| `"giftCardRecipientTitle"` \| `"giftCardRemoveFromSaved"` \| `"giftCardRewardLabel"` \| `"giftCardRewardPercent"` \| `"giftCardSaveToFavorites"` \| `"giftCardSavedEmptyMessage"` \| `"giftCardSavedEmptyTitle"` \| `"giftCardSendAsGiftButton"` \| `"giftCardTabBuyCards"` \| `"giftCardTabYourCards"` \| `"giftCardViewDetails"` \| `"giftCardWorksIn"` \| `"giftCardsBuyTitle"` \| `"giftCardsChangeRegion"` \| `"giftCardsHomeTitle"` \| `"giftCardsLoadError"` \| `"giftCardsNoResultsMessage"` \| `"giftCardsNoResultsTitle"` \| `"giftCardsRegionEmptyMessage"` \| `"giftCardsRegionEmptyTitle"` \| `"giftCardsSetRegionMessage"` \| `"giftCardsSetRegionTitle"` \| `"giftCardsUseBitcoinPastOrdersButton"` \| `"giftCardsUseBitcoinShopButton"` \| `"goBack"` \| `"gotIt"` \| `"healthCheckerOnline"` \| `"healthCheckerReconnecting"` \| `"hideSeedPhrase"` \| `"homeBackupVerifiedMessage"` \| `"homeBackupVerifiedTitle"` \| `"homeJan3AccountMessage"` \| `"homeJan3AccountTitle"` \| `"homeSwapCompleteMessage"` \| `"homeSwapCompleteTitle"` \| `"homeSwapFailedTitle"` \| `"homeSwapInitiatedMessage"` \| `"homeSwapInitiatedTitle"` \| `"homeTabWalletTitle"` \| `"homeWalletCreatedMessage"` \| `"homeWalletCreatedTitle"` \| `"homeWalletRestoredMessage"` \| `"homeWalletRestoredTitle"` \| `"increaseFee"` \| `"insufficientBalance"` \| `"insufficientBalanceFeeMessageWithAmounts"` \| `"insufficientBalanceToCoverFees"` \| `"insufficientFundsTitle"` \| `"internalSendReviewSideswapServiceFee"` \| `"invalidEmail"` \| `"invoiceExpired"` \| `"invoiceExpiresIn"` \| `"invoicesWithoutAmountNotSupported"` \| `"jan3AccountTitle"` \| `"jan3InviteFriends"` \| `"jan3LogOut"` \| `"jan3LoginDescription"` \| `"jan3LoginEmailPlaceholder"` \| `"jan3LoginGetCode"` \| `"jan3LoginInvalidEmail"` \| `"jan3LoginTermsAnd"` \| `"jan3LoginTermsPeriod"` \| `"jan3LoginTermsPrefix"` \| `"jan3OtpDescription"` \| `"jan3OtpResendCode"` \| `"jan3OtpVerificationFailed"` \| `"jan3TermsCheckboxTerms"` \| `"language"` \| `"languageSettingsAlbanian"` \| `"languageSettingsArabic"` \| `"languageSettingsBulgarian"` \| `"languageSettingsCatalan"` \| `"languageSettingsChineseSimplified"` \| `"languageSettingsEnglish"` \| `"languageSettingsFrench"` \| `"languageSettingsGerman"` \| `"languageSettingsItalian"` \| `"languageSettingsJapanese"` \| `"languageSettingsPolish"` \| `"languageSettingsPortugal"` \| `"languageSettingsSerbian"` \| `"languageSettingsSpanish"` \| `"layer2Bitcoin"` \| `"lbtcEmptyCtaAboutDescription"` \| `"lbtcEmptyCtaAboutTitle"` \| `"lbtcEmptyCtaAskFriendButton"` \| `"lbtcEmptyCtaAskFriendDescription"` \| `"lbtcEmptyCtaAskFriendTitle"` \| `"lbtcEmptyCtaLightningButton"` \| `"lbtcEmptyCtaLightningDescription"` \| `"lbtcEmptyCtaLightningTitle"` \| `"lbtcEmptyCtaReceiveButton"` \| `"lbtcEmptyCtaSwapButton"` \| `"lbtcEmptyCtaSwapDescription"` \| `"lbtcEmptyCtaSwapTitle"` \| `"learnMore"` \| `"lightningAddressChangeWarning"` \| `"lightningAddressCopied"` \| `"lightningAddressTitle"` \| `"lightningAddressWelcomeSubtitle"` \| `"lightningAddressWelcomeViewButton"` \| `"lightningAutoSwapToLUsdtDescription"` \| `"lightningInvoice"` \| `"lightningInvoiceCopied"` \| `"lightningSwapDetails"` \| `"lightningWillBeSwapped"` \| `"liquidNetworkFee"` \| `"lnAddressChangeFailed"` \| `"lnAddressChangeFailedMessage"` \| `"lnAddressEditAvailable"` \| `"lnAddressEditBottomSheetSubtitle"` \| `"lnAddressEditCheckFailed"` \| `"lnAddressEditConfirmPurchase"` \| `"lnAddressEditPayWith"` \| `"lnAddressEditPaymentApproved"` \| `"lnAddressEditPaymentApprovedMessage"` \| `"lnAddressEditSlideToChange"` \| `"lnAddressEditTitle"` \| `"lnAddressEditUnavailableBrand"` \| `"lnAddressEditUnavailableFormat"` \| `"lnAddressEditUnavailableTaken"` \| `"lnAddressEditYourAddress"` \| `"lnurlCallbackRejected"` \| `"lnurlInsecureCallback"` \| `"lnurlInvalidResponse"` \| `"lnurlInvoiceMismatch"` \| `"lnurlServiceUnreachable"` \| `"lnurlUnsupportedType"` \| `"lnurlWithdrawFailedMessage"` \| `"lnurlWithdrawFailedTitle"` \| `"lnurlWithdrawFixedButton"` \| `"lnurlWithdrawFixedSubtitle"` \| `"lnurlWithdrawFixedTitle"` \| `"lnurlWithdrawNotSupported"` \| `"lnurlWithdrawPendingMessage"` \| `"lnurlWithdrawPendingTitle"` \| `"lnurlWithdrawRange"` \| `"lnurlWithdrawRedeemButton"` \| `"lnurlWithdrawRedeemSubtitle"` \| `"lnurlWithdrawRedeemTitle"` \| `"lnurlWithdrawSuccessMessage"` \| `"lnurlWithdrawSuccessTitle"` \| `"lnurlWithdrawUnusableVoucher"` \| `"lnurlpInvoiceRetrievalError"` \| `"lnurlwGeneralError"` \| `"loading"` \| `"loadingTitleLoading"` \| `"loadingTitleMigrating"` \| `"loadingTitleProcessing"` \| `"loadingTitleSwapping"` \| `"loadingTitleVerifying"` \| `"loginScreenTitle"` \| `"manageAssets"` \| `"marketplaceLoadErrorMessage"` \| `"marketplaceScreenBtcMapButton"` \| `"marketplaceTileBuySellSubtitle"` \| `"marketplaceTileBuySellTitle"` \| `"marketplaceTileChapSmartSubtitle"` \| `"marketplaceTileChapSmartTitle"` \| `"marketplaceTileComingSoon"` \| `"marketplaceTileCommunicationsSubtitle"` \| `"marketplaceTileCommunicationsTitle"` \| `"marketplaceTileDolphinCardSubtitle"` \| `"marketplaceTileDolphinCardTitle"` \| `"marketplaceTileGiftCardsBitgiftedSubtitle"` \| `"marketplaceTileGiftCardsBitgiftedTitle"` \| `"marketplaceTileGiftCardsUseBitcoinSubtitle"` \| `"marketplaceTileGiftCardsUseBitcoinTitle"` \| `"marketplaceTileHavenAiSubtitle"` \| `"marketplaceTileHavenAiTitle"` \| `"marketplaceTileLendSubtitle"` \| `"marketplaceTileLendTitle"` \| `"marketplaceTileMoneyBadgerSubtitle"` \| `"marketplaceTileMoneyBadgerTitle"` \| `"marketplaceTileStocksSubtitle"` \| `"marketplaceTileStocksTitle"` \| `"marketplaceTileSwapsSubtitle"` \| `"marketplaceTileSwapsTitle"` \| `"marketplaceTileTopUpDepixSubtitle"` \| `"marketplaceTileTopUpDepixTitle"` \| `"marketplaceTitle"` \| `"maxAmount"` \| `"migrationBiometricDisabledMessage"` \| `"migrationBiometricDisabledTitle"` \| `"migrationFailedMessage"` \| `"migrationFailedRestoreButton"` \| `"migrationFailedTitle"` \| `"migrationNotMovedMessage"` \| `"migrationNotMovedTitle"` \| `"minimumAmount"` \| `"moreOptions"` \| `"nativeBuysAmountToPay"` \| `"nativeBuysAmountToReceive"` \| `"nativeBuysBestOffer"` \| `"nativeBuysBuyTitle"` \| `"nativeBuysConfirmPurchaseTitle"` \| `"nativeBuysDebugModalApiDetail"` \| `"nativeBuysDebugModalApiStatus"` \| `"nativeBuysDebugModalTitle"` \| `"nativeBuysDebugModalUseRealStatus"` \| `"nativeBuysLoginToSeePriceLabel"` \| `"nativeBuysNewQuotePrefix"` \| `"nativeBuysOpenCheckout"` \| `"nativeBuysOrderDetailTitle"` \| `"nativeBuysOrderError"` \| `"nativeBuysOrderPlacedTitle"` \| `"nativeBuysOrderReference"` \| `"nativeBuysOrdersAllFilter"` \| `"nativeBuysOrdersEmpty"` \| `"nativeBuysOrdersError"` \| `"nativeBuysOrdersPullToRefresh"` \| `"nativeBuysOrdersTitle"` \| `"nativeBuysPaymentMethod"` \| `"nativeBuysPaymentMethodCard"` \| `"nativeBuysPaymentMethodCash"` \| `"nativeBuysProviderOrderId"` \| `"nativeBuysRateError"` \| `"nativeBuysSelectPaymentMethod"` \| `"nativeBuysSlideToBuy"` \| `"nativeBuysStatusCheckoutPending"` \| `"nativeBuysStatusPendingPayment"` \| `"nativeBuysSubmitError"` \| `"nativeBuysVerificationBlockedMessage"` \| `"nativeBuysVerificationBlockedTitle"` \| `"nativeBuysVerificationPendingProviderActionMessage"` \| `"nativeBuysVerificationPendingProviderActionTitle"` \| `"nativeBuysVerificationPendingUserActionMessage"` \| `"nativeBuysVerificationPendingUserActionTitle"` \| `"nativeBuysVerificationRequiredLabel"` \| `"nativeBuysVerificationUnavailableMessage"` \| `"nativeBuysVerificationUnavailableTitle"` \| `"nativeBuysVerificationUnverifiedMessage"` \| `"nativeBuysVerificationUnverifiedTitle"` \| `"nativeBuysViewOrders"` \| `"nativeBuysYouGet"` \| `"nativeBuysYouPay"` \| `"networkFees"` \| `"newLightningAddress"` \| `"next"` \| `"noAddressesFound"` \| `"noFee"` \| `"notAvailable"` \| `"notAvailableRightNow"` \| `"notNow"` \| `"notesSettingsScreenExportButton"` \| `"notesSettingsScreenExportTip"` \| `"notesSettingsScreenExportTitle"` \| `"notesSettingsScreenImportButton"` \| `"notesSettingsScreenImportNoMatches"` \| `"notesSettingsScreenImportPartialWarning_one"` \| `"notesSettingsScreenImportPartialWarning_other"` \| `"notesSettingsScreenImportSuccessMessage"` \| `"notesSettingsScreenImportTip"` \| `"notesSettingsScreenImportTitle"` \| `"notesSettingsScreenSaveButton"` \| `"notesSettingsScreenTitle"` \| `"notificationsSettingsScreenTitle"` \| `"ok"` \| `"okay"` \| `"openSettings"` \| `"orderCreationFailed"` \| `"orderId"` \| `"otpScreenTitle"` \| `"paste"` \| `"pastedFromClipboard"` \| `"pegErrorFeeExceedAmount"` \| `"pegErrorTransaction"` \| `"pegFeeRate"` \| `"pegInFeeRateAppliedAfterFixedFee"` \| `"pending"` \| `"pinScreenEnterTitle"` \| `"pinScreenIncorrectAttemptsRemaining_one"` \| `"pinScreenIncorrectAttemptsRemaining_other"` \| `"pinScreenIncorrectTitle"` \| `"pinScreenLockedCountdownMessage"` \| `"pinScreenPasscodeRemoved"` \| `"pinScreenReEnterTitle"` \| `"pinScreenReadError"` \| `"pinScreenSavedSeed"` \| `"pinScreenSuccessTitle"` \| `"pinScreenWarningSubtitle"` \| `"pinUnlockWithSeedButton"` \| `"pinUnlockWithSeedMismatch"` \| `"pinUnlockWithSeedTitle"` \| `"pleaseEnterAValidUrl"` \| `"pokerChipBalanceError"` \| `"priceChartAutoFollow"` \| `"priceChartRatesNotUpdated"` \| `"priceChartResetZoomHint"` \| `"priceChartSelectTimeframeHint"` \| `"priceChartTimeframeLabel"` \| `"priceWidgetUpdated"` \| `"privacyPolicy"` \| `"proceed"` \| `"processing"` \| `"proofOfPayment"` \| `"provider"` \| `"qrCardGeneratingAddress"` \| `"qrCardShowFullAddress"` \| `"qrScannerCameraPermissionMessage"` \| `"qrScannerCameraPermissionTitle"` \| `"qrScannerEmptyClipboardTitle"` \| `"qrScannerGalleryOpenFailed"` \| `"qrScannerIncompatibleAsset"` \| `"qrScannerInvalidSeedQrMessage"` \| `"qrScannerNoAddressInClipboard"` \| `"qrScannerNoQrFoundTitle"` \| `"qrScannerNoQrInImage"` \| `"qrScannerNoSeedInClipboard"` \| `"qrScannerNoSeedInImage"` \| `"qrScannerPhotoPermissionMessage"` \| `"qrScannerPhotoPermissionTitle"` \| `"qrScannerProcessClipboardFailed"` \| `"qrScannerProcessFailed"` \| `"qrScannerProcessImageFailed"` \| `"range"` \| `"rbfFeeIncreaseFailed"` \| `"rbfFeeIncreasedMessage"` \| `"rbfInsufficientFundsMessage"` \| `"rbfTransactionNotEligible"` \| `"receiveAltUsdtSwapWarning"` \| `"receiveAmountMaximumIs"` \| `"receiveAmountMinimumIs"` \| `"receiveAmountRange"` \| `"receiveAssetScreenCopyAddressButton"` \| `"receiveAssetScreenCopyAddressOptionImage"` \| `"receiveAssetScreenCopyAddressOptionImageError"` \| `"receiveAssetScreenGenerateNewAddress"` \| `"receiveAssetScreenSwapServiceFee"` \| `"receiveClaimingLbtc"` \| `"receiveCrossChainExpires"` \| `"receiveCrossChainNoAutoRefund"` \| `"receiveCrossChainOnlyFor"` \| `"receiveCrossChainOnlyForAsset"` \| `"receiveFailedToGenerateInvoice"` \| `"receiveGenerateInvoice"` \| `"receiveGeneratingInvoice"` \| `"receiveGeneratingInvoiceSubtitle"` \| `"receiveLightningAddressSubtitle"` \| `"receiveLightningInvoiceExpired"` \| `"receiveLightningSwitchToAddress"` \| `"receiveLightningSwitchToInvoice"` \| `"receiveLightningTitle"` \| `"receiveLightningUnavailable"` \| `"receiveLightningUnavailableTitle"` \| `"receiveMenuNoAssets"` \| `"receiveMenuNoNetworks"` \| `"receiveNoInvoiceFromProvider"` \| `"receivePaymentReceived"` \| `"receiveProcessingFee"` \| `"receiveUnexpectedError"` \| `"received"` \| `"receiving"` \| `"recipient"` \| `"recipientAddress"` \| `"recipientGets"` \| `"redeposited"` \| `"redepositing"` \| `"referenceCurrency"` \| `"referenceRate"` \| `"refund"` \| `"refunded"` \| `"refunding"` \| `"regionOnboardingSubtitle"` \| `"regionSearchEmptySubtitle"` \| `"regionSearchEmptyTitle"` \| `"regionSettingsSelectTitle"` \| `"restoreInputScanSeedQrLabel"` \| `"restorePromptButton"` \| `"restorePromptSubtitle"` \| `"restoreReviewInvalidMnemonicMessage"` \| `"restoreReviewInvalidMnemonicTitle"` \| `"restoreReviewWalletAlreadyAddedTitle"` \| `"restoreWallet"` \| `"retry"` \| `"samRockChooserMessage"` \| `"samRockChooserMessageLimit"` \| `"samRockChooserMessagePending"` \| `"samRockConfirmAppBarTitle"` \| `"samRockConfirmMessageBitcoin"` \| `"samRockConfirmMessageLiquid"` \| `"samRockConfirmSendButton"` \| `"samRockConfirmTitle"` \| `"samRockDeleteWalletWarning"` \| `"samRockErrorAmbiguous"` \| `"samRockErrorMissingWalletData"` \| `"samRockErrorOtpExpired"` \| `"samRockErrorRateLimited"` \| `"samRockErrorServerRejected"` \| `"samRockErrorSetupRejected"` \| `"samRockInsecureLink"` \| `"samRockInvalidLink"` \| `"samRockLinkRowTitle"` \| `"samRockMessageFromHost"` \| `"samRockRailBitcoin"` \| `"samRockRailLightning"` \| `"samRockRailLiquid"` \| `"samRockScanAgain"` \| `"samRockScreenCreateWalletTitle"` \| `"samRockScreenUseExistingWalletButton"` \| `"samRockSetupCompleteMessage"` \| `"samRockSetupCompleteTitle"` \| `"samRockSetupFailedTitle"` \| `"samRockSetupMaybeCompleteMessage"` \| `"samRockSetupMaybeCompleteTitle"` \| `"samRockSetupPartialMessage"` \| `"samRockSetupPartialTitle"` \| `"samRockWalletDefaultName"` \| `"save"` \| `"scan"` \| `"scanBitcoinChip"` \| `"scanQrCodeValidationAlertTitle"` \| `"searchTitle"` \| `"securitySettingsAddPasscodeWarningMessage"` \| `"securitySettingsBiometricRequiresPasscode"` \| `"securitySettingsTitle"` \| `"seedPhraseTitle"` \| `"seedQrScreenHeading"` \| `"seedQrScreenSubtitle"` \| `"seedQrScreenTitle"` \| `"selectAsset"` \| `"selectNetwork"` \| `"sendAddressAssetNotFound"` \| `"sendAddressBoltzInvoiceError"` \| `"sendAddressEmptyAddress"` \| `"sendAddressInvalidAddress"` \| `"sendAddressInvalidLightningInvoice"` \| `"sendAddressInvoiceExpired"` \| `"sendAddressInvoiceExpiresIn"` \| `"sendAddressLightningAmount"` \| `"sendAddressLnurlAmountRange"` \| `"sendAddressLnurlFixedAmount"` \| `"sendAddressLnurlWithdrawNotPayable"` \| `"sendAddressResolveLightningFailed"` \| `"sendAddressResolveLightningFailedWithReason"` \| `"sendAddressValidationFailed"` \| `"sendAssetCompleteScreenFeeLabel"` \| `"sendAssetReviewScreenConfirmCustomFeeButton"` \| `"sendAssetScreenClipboardTitle"` \| `"sendBelowMinimumAmount"` \| `"sendBoltzFeePercent"` \| `"sendExceedsMaxAmount"` \| `"sendFailedToLoadProviders"` \| `"sendFeeEditCustomFee"` \| `"sendFeeSetCustomFee"` \| `"sendFeeUsdtUnavailableMessage"` \| `"sendFeeUsdtUnavailableTitle"` \| `"sendInvoiceExpiredMessage"` \| `"sendLightningAboveMaxAmountError"` \| `"sendLightningBelowMinAmountError"` \| `"sendMaxLabel"` \| `"sendMenuNoAssets"` \| `"sendMinLabel"` \| `"sendTaxiBalanceOutOfSync"` \| `"sendTaxiVerificationFailed"` \| `"sendTaxiVerificationFeeDetail"` \| `"sendTransactionDetailsLockupAddress"` \| `"sendTransactionDetailsUnknownAddress"` \| `"sendTransactionDetailsViewMpesaReceipt"` \| `"sending"` \| `"sent"` \| `"service"` \| `"serviceCurrentlyDown"` \| `"serviceFee"` \| `"serviceSwapDetails"` \| `"setAmount"` \| `"settings"` \| `"settingsAppVersion"` \| `"settingsFooterDevelopedBy"` \| `"settingsInviteFriendsMessage"` \| `"settingsJan3LogoutMessage"` \| `"settingsJan3LogoutTitle"` \| `"settingsJan3UnlockMoreFeatures"` \| `"settingsScreenCurrencyLabelAUD"` \| `"settingsScreenCurrencyLabelBRL"` \| `"settingsScreenCurrencyLabelCAD"` \| `"settingsScreenCurrencyLabelCHF"` \| `"settingsScreenCurrencyLabelCNY"` \| `"settingsScreenCurrencyLabelCZK"` \| `"settingsScreenCurrencyLabelDKK"` \| `"settingsScreenCurrencyLabelEUR"` \| `"settingsScreenCurrencyLabelGBP"` \| `"settingsScreenCurrencyLabelHKD"` \| `"settingsScreenCurrencyLabelILS"` \| `"settingsScreenCurrencyLabelINR"` \| `"settingsScreenCurrencyLabelJPY"` \| `"settingsScreenCurrencyLabelMXN"` \| `"settingsScreenCurrencyLabelMYR"` \| `"settingsScreenCurrencyLabelNGN"` \| `"settingsScreenCurrencyLabelNOK"` \| `"settingsScreenCurrencyLabelNZD"` \| `"settingsScreenCurrencyLabelPLN"` \| `"settingsScreenCurrencyLabelRUB"` \| `"settingsScreenCurrencyLabelSEK"` \| `"settingsScreenCurrencyLabelSGD"` \| `"settingsScreenCurrencyLabelTHB"` \| `"settingsScreenCurrencyLabelTRY"` \| `"settingsScreenCurrencyLabelUSD"` \| `"settingsScreenCurrencyLabelVND"` \| `"settingsScreenCurrencyLabelZAR"` \| `"settingsScreenItemBiometricAuth"` \| `"settingsScreenItemExperimentalFeatures"` \| `"settingsScreenItemLogs"` \| `"settingsScreenItemPhrase"` \| `"settingsScreenItemPin"` \| `"settingsScreenItemTheme"` \| `"settingsScreenSectionAdvanced"` \| `"settingsSecurityAddPasscode"` \| `"share"` \| `"shareAddress"` \| `"shareFailedToCaptureQr"` \| `"shareQrCode"` \| `"showSeedPhrase"` \| `"skip"` \| `"slideToIncreaseFee"` \| `"slideToSendCta"` \| `"slideToSwap"` \| `"sms4satsArchiveOrder"` \| `"sms4satsArchiveOrderMessage"` \| `"sms4satsAutoSelect"` \| `"sms4satsBalanceRequired"` \| `"sms4satsCancelCountdown"` \| `"sms4satsChangeSelection"` \| `"sms4satsCheckingOrderStatus"` \| `"sms4satsCheckoutPending"` \| `"sms4satsCodeReceived"` \| `"sms4satsCommunications"` \| `"sms4satsCommunicationsSubtitle"` \| `"sms4satsCreateOrder"` \| `"sms4satsDeleteArchivedOrderMessage"` \| `"sms4satsDeleteOrderDescription"` \| `"sms4satsDiscardCheckout"` \| `"sms4satsDiscardCheckoutMessage"` \| `"sms4satsEstimatingFee"` \| `"sms4satsFeeTemporarilyUnavailable"` \| `"sms4satsFeeUnavailable"` \| `"sms4satsFeesExtra"` \| `"sms4satsFetchingPrice"` \| `"sms4satsForgetUnreadableOrders"` \| `"sms4satsForgetUnreadableOrdersMessage"` \| `"sms4satsGettingNumber"` \| `"sms4satsHoldNotice"` \| `"sms4satsHoldReleased"` \| `"sms4satsInvalidInvoice"` \| `"sms4satsInvalidResponse"` \| `"sms4satsMarketplaceTitle"` \| `"sms4satsMyOrders"` \| `"sms4satsNewInvoiceRequired"` \| `"sms4satsNoCodeReceived"` \| `"sms4satsNoOrders"` \| `"sms4satsNotEnoughFunds"` \| `"sms4satsNotEnoughFundsRequired"` \| `"sms4satsNumberOnce"` \| `"sms4satsOrderAccessFailed"` \| `"sms4satsOrderCancelled"` \| `"sms4satsOrderDetailsChanged"` \| `"sms4satsOrderEnded"` \| `"sms4satsOrderFailed"` \| `"sms4satsOrderUnpaidEnded"` \| `"sms4satsPaymentRefused"` \| `"sms4satsPaymentReleased"` \| `"sms4satsPhoneNumber"` \| `"sms4satsPrice"` \| `"sms4satsPriceChanged"` \| `"sms4satsPriceUnavailable"` \| `"sms4satsQuoteNetworkUnavailable"` \| `"sms4satsQuoteRateLimited"` \| `"sms4satsQuoteTimedOut"` \| `"sms4satsQuoteUnavailable"` \| `"sms4satsRateLimited"` \| `"sms4satsReconciliationPending"` \| `"sms4satsRequestFailed"` \| `"sms4satsRequestTimedOut"` \| `"sms4satsRetryRecovery"` \| `"sms4satsSearchCountry"` \| `"sms4satsSearchEmptySubtitle"` \| `"sms4satsSearchEmptyTitle"` \| `"sms4satsSearchService"` \| `"sms4satsSelectCountry"` \| `"sms4satsSelectService"` \| `"sms4satsSelectServicePlaceholder"` \| `"sms4satsServiceUnavailable"` \| `"sms4satsStorageUnavailable"` \| `"sms4satsTileSubtitle"` \| `"sms4satsTrackingStopped"` \| `"sms4satsUnableToCancel"` \| `"sms4satsUnableToOpenTelegram"` \| `"sms4satsUseCode"` \| `"sms4satsVerificationCode"` \| `"sms4satsViewOrder"` \| `"sms4satsWaitingCode"` \| `"sms4satsYourOrder"` \| `"somethingWentWrong"` \| `"somethingWentWrongTitle"` \| `"somethingWentWrongTryAgain"` \| `"storedWalletsSwitchFailed"` \| `"storedWalletsTitle"` \| `"swapFailed"` \| `"swapFee"` \| `"swapFeeRate"` \| `"swapFeeRatePercent"` \| `"swapLiquidityWarningToast"` \| `"swapOrder"` \| `"swapOrderDetailClaimNow"` \| `"swapOrderDetailClaimPendingBody"` \| `"swapOrderDetailClaimPendingBodyRetriesEnded"` \| `"swapOrderDetailClaimPendingTitle"` \| `"swapOrderDetailClaimTransactionLabel"` \| `"swapOrderDetailClaimTx"` \| `"swapOrderDetailCopied"` \| `"swapOrderDetailDepositAddressLabel"` \| `"swapOrderDetailDepositTx"` \| `"swapOrderDetailExpires"` \| `"swapOrderDetailLoading"` \| `"swapOrderDetailNotFound"` \| `"swapOrderDetailPayoutTransactionLabel"` \| `"swapOrderDetailPayoutTx"` \| `"swapOrderDetailReceiveAddress"` \| `"swapOrderDetailReceiveAddressLabel"` \| `"swapOrderDetailReceiveAmount"` \| `"swapOrderDetailRefundNow"` \| `"swapOrderDetailRefundPendingBody"` \| `"swapOrderDetailRefundPendingTitle"` \| `"swapOrderDetailRefundTransactionLabel"` \| `"swapOrderDetailRefundTx"` \| `"swapOrderDetailSettled"` \| `"swapOrderDetailSettlementFailed"` \| `"swapOrderDetailSettlementPending"` \| `"swapOrderDetailSettlementPendingRetriesEnded"` \| `"swapOrderDetailTransactionHashLabel"` \| `"swapOrderErrorIdRejected"` \| `"swapOrderErrorNotFoundByProvider"` \| `"swapOrderErrorSwapIdNotFound"` \| `"swapOrderStatusInvalid"` \| `"swapOrderStatusWaitingForDeposit"` \| `"swapOrders"` \| `"swapOrdersEmptyActiveSubtitle"` \| `"swapOrdersEmptyActiveTitle"` \| `"swapOrdersEmptyHistorySubtitle"` \| `"swapOrdersEmptyHistoryTitle"` \| `"swapOrdersSearchHint"` \| `"swapOrdersTabActive"` \| `"swapOrdersTabHistory"` \| `"swapPegInInfoBody"` \| `"swapPegInInfoTitle"` \| `"swapProvider"` \| `"swapProviderFeePercent"` \| `"swapProviderHelperText"` \| `"swapProviderRangeLabel"` \| `"swapReviewAmountSwapped"` \| `"swapReviewBitcoinNetworkFee"` \| `"swapReviewCurrentBitcoinRate"` \| `"swapReviewFeeDeductedFromPayout"` \| `"swapReviewFeePaidByYou"` \| `"swapReviewPayoutRate"` \| `"swapReviewTimingInfo"` \| `"swapReviewTitle"` \| `"swapStatusExchanging"` \| `"swapTabFailedToStartMessage"` \| `"swapTabPairNotSupported"` \| `"swapTabRateLine"` \| `"swapTabReconnectedToast"` \| `"swapTabReconnectingToast"` \| `"swapTransactionDetailsContactProviderSupport"` \| `"swapTransactionDetailsSwapAmount"` \| `"swapTypeLabelCrossChain"` \| `"swapTypeLabelPegIn"` \| `"swapTypeLabelPegOut"` \| `"swapped"` \| `"swapping"` \| `"testSettingsScreenSectionTitle"` \| `"themeSettingsModeAccessibilityLabel"` \| `"themeSettingsModeOptionAccessibilityLabel"` \| `"themeSettingsSkinAccessibilityLabel"` \| `"themeSettingsSkins"` \| `"themesSettingsScreenItemAquaBlue"` \| `"themesSettingsScreenItemDark"` \| `"themesSettingsScreenItemDefault"` \| `"themesSettingsScreenItemLight"` \| `"themesSettingsScreenItemSystem"` \| `"themesSettingsScreenTitle"` \| `"thisActionIsPermanent"` \| `"to"` \| `"totalFees"` \| `"transactionAddFunds"` \| `"transactionConfirmationsCapped"` \| `"transactionConfirmations_one"` \| `"transactionConfirmations_other"` \| `"transactionDetailsFeeDeductedFromAmountReceived"` \| `"transactionDetailsFeeDeductedFromWhatYouReceived"` \| `"transactionDetailsFeePaidFromBalance"` \| `"transactionDetailsMoreDetails"` \| `"transactionDetailsSideSwapFeeTotal"` \| `"transactionDetailsValueAtTime"` \| `"transactionDetailsViewAssetTransaction"` \| `"transactionID"` \| `"transactionTitleChipSweep"` \| `"transactionTitleDefault"` \| `"transactionTitleToppingUp"` \| `"transactionType"` \| `"transactionTypeRedeposit"` \| `"transactionsHeading"` \| `"tryAgain"` \| `"unitAndCurrencySettingsTitle"` \| `"unknownErrorOccurred"` \| `"unused"` \| `"usdtEmptyCtaAboutDescription"` \| `"usdtEmptyCtaAboutTitle"` \| `"usdtEmptyCtaAskFriendDescription"` \| `"usdtEmptyCtaAskFriendTitle"` \| `"usdtEmptyCtaReceiveButton"` \| `"usdtEmptyCtaShareButton"` \| `"usdtEmptyCtaSwapButton"` \| `"usdtEmptyCtaSwapDescription"` \| `"usdtEmptyCtaSwapTitle"` \| `"usdtWillBeSwapped"` \| `"used"` \| `"verify"` \| `"viewInExplorer"` \| `"viewUnblindedTxInExplorer"` \| `"walletDefaultName"` \| `"walletDefaultNameRestored"` \| `"walletDeletedModalBody"` \| `"walletDeletedModalTitle"` \| `"walletDetails"` \| `"walletDetailsThisWallet"` \| `"walletDetailsWalletIdLabel"` \| `"walletName"` \| `"walletProcessingRestoring"` \| `"walletProcessingSwitching"` \| `"walletRebindMessage"` \| `"walletRebindPrimaryButton"` \| `"walletRebindTitle"` \| `"walletSettingsScreenItemWatchOnlyExport"` \| `"walletTabAccounts"` \| `"warningPhraseScreenFirstCardText"` \| `"warningPhraseScreenFirstCardTitle"` \| `"warningPhraseScreenSecondCardText"` \| `"warningPhraseScreenSecondCardTitle"` \| `"warningPhraseScreenThirdCardText"` \| `"watchOnlyExportBitcoinChipLabel"` \| `"watchOnlyExportBitcoinUnavailable"` \| `"watchOnlyExportDataUnavailable"` \| `"watchOnlyExportFailedToLoad"` \| `"watchOnlyExportLiquidChipLabel"` \| `"watchOnlyExportLiquidUnavailable"` \| `"watchOnlyExportScreenTitle"` \| `"welcomeScreenToSDescription"` \| `"welcomeScreenToSDescriptionBold"` \| `"youAreSending"` \| `"zendesk"` \| `"zendeskSubtitle"` \| `"zendeskTitle"` | Translation key for the secondary label shown below the title. |
| <a id="title"></a> `title` | `string` | Primary label shown on the tile — a plugin's own name, so it is not translated. |

***

### PluginBalancesAPI

Read-only access to wallet balances.

#### Methods

##### getLbtcBalance()

```ts
getLbtcBalance(): number;
```

Returns the current L-BTC balance in satoshis.
Returns `0` if the wallet is not loaded or the balance is unavailable.

###### Returns

`number`

***

### PluginDatabaseAPI

Scoped SQLite access for a plugin. Each method takes the target `table` as its
first argument; the registry scopes every call to the plugin's declared tables
(throws on any other name), and each statement BAKES its `FROM`/`INTO`/`DELETE
FROM` from that scoped name. There is no raw-SQL surface — reads/deletes are
built from structured [PluginQueryOptions](#pluginqueryoptions) — so a plugin can only ever
touch its own tables.

#### Methods

##### observe()

```ts
observe<T>(
   table, 
   transform, 
   options?
): Subscribable<T>;
```

Reactive read over `table` (re-runs on every write to it). `transform` maps
the rows to the emitted value.

###### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t"></a> `T` |

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `table` | `string` |
| `transform` | (`rows`) => `T` |
| `options?` | [`PluginQueryOptions`](#pluginqueryoptions) |

###### Returns

[`Subscribable`](#subscribable)\<`T`\>

##### remove()

```ts
remove(table, where): Promise<void>;
```

Delete rows from one of the plugin's tables matching the equality filters (must be non-empty).

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `table` | `string` |
| `where` | `Record`\<`string`, [`SqlParam`](#sqlparam)\> |

###### Returns

`Promise`\<`void`\>

##### select()

```ts
select(table, options?): Promise<QueryResultRow[]>;
```

Read rows from one of the plugin's tables (equality filters, sort, limit).

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `table` | `string` |
| `options?` | [`PluginQueryOptions`](#pluginqueryoptions) |

###### Returns

`Promise`\<`QueryResultRow`[]\>

##### upsert()

```ts
upsert(
   table, 
   cols, 
   keyColumns
): Promise<void>;
```

Insert-or-update one row in `table`, keyed by `keyColumns`. Preserves
`created_at` and any column not provided (atomic `INSERT … ON CONFLICT DO UPDATE`).

Every key column must be present in `cols`, and the table must have a
UNIQUE constraint/index over `keyColumns` (see `PluginTableSpec`).

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `table` | `string` |
| `cols` | `Record`\<`string`, [`SqlParam`](#sqlparam)\> |
| `keyColumns` | readonly `string`[] |

###### Returns

`Promise`\<`void`\>

***

### PluginEventsAPI

App lifecycle events available to plugins.

#### Methods

##### onAppForeground()

```ts
onAppForeground(handler): () => void;
```

Fires whenever the app returns to the foreground (from background or lock screen).
Useful for refreshing stale data.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `handler` | () => `void` | Called with no arguments on each foreground transition. |

###### Returns

An unsubscribe function.

() => `void`

***

### PluginFormatAPI

Locale-aware formatting utilities.

All methods respect the user's current display preferences (BTC/sats/bits unit,
reference currency, locale).

#### Methods

##### cryptoSats()

```ts
cryptoSats(satoshis): string;
```

Formats a satoshi amount according to the user's display unit (BTC / sats / bits).

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `satoshis` | `number` | Amount in satoshis. |

###### Returns

`string`

Formatted string, e.g. `"0.001 BTC"` or `"100,000 sats"`.

##### fiat()

```ts
fiat(amount): string;
```

Formats a fiat amount according to the user's reference currency.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `amount` | `number` | Fiat amount (e.g. USD cents or full dollars depending on currency). |

###### Returns

`string`

Formatted string, e.g. `"$1,234.56"`.

##### satoshisToFiat()

```ts
satoshisToFiat(satoshis): number | null;
```

Converts satoshis to fiat using the current exchange rate.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `satoshis` | `number` |

###### Returns

`number` \| `null`

Fiat amount, or `null` if the exchange rate is unavailable.
  Always handle the `null` case — the rate may be stale or not yet loaded.

***

### PluginLightningInvoice

A decoded BOLT-11 Lightning invoice.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="amount"></a> `amount` | `number` \| `null` | Invoice amount in satoshis, or `null` for zero-amount invoices. Zero-amount invoices cannot be paid via `payLightningInvoice`. |
| <a id="description"></a> `description` | `string` \| `null` | Optional memo attached to the invoice, or `null` if absent. |
| <a id="expiresat"></a> `expiresAt` | `number` \| `null` | Unix timestamp (seconds) when the invoice expires, or `null` if unknown. |
| <a id="payreq"></a> `payreq` | `string` | Raw payment request string passed to the decode call. |

***

### PluginPaymentResult

Result returned by [PluginPaymentsAPI.payLightningInvoice](#paylightninginvoice).

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="dispatched"></a> `dispatched?` | `boolean` | False only when no broadcast was attempted; omitted means dispatch is uncertain. |
| <a id="errormessage"></a> `errorMessage?` | `string` | Human-readable error message, present only when `status === 'failed'`. |
| <a id="failurereason"></a> `failureReason?` | `"priceChanged"` \| `"newInvoiceRequired"` | - |
| <a id="retryswapid"></a> `retrySwapId?` | `string` | Reuse only after a result explicitly reports dispatched: false. |
| <a id="status"></a> `status` | [`PluginPaymentStatus`](#pluginpaymentstatus) | - |

***

### PluginPaymentsAPI

Lightning payment APIs.

The intended flow is:
1. `decodeLightningInvoice(payreq)` — show decoded details to the user.
2. `getSwapQuote(payreq)` — show fee estimate for confirmation.
3. `payLightningInvoice(payreq, confirmedAmount, confirmedTotal)` — execute after user confirms.

`confirmedAmount` is a required safety parameter — the registry will abort the
payment if it does not exactly match the decoded invoice amount. This prevents
a plugin from silently paying a different amount than it showed to the user.

#### Methods

##### decodeLightningInvoice()

```ts
decodeLightningInvoice(payreq): PluginLightningInvoice | null;
```

Decodes a BOLT-11 Lightning invoice without moving any funds.
Safe to call without user confirmation.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `payreq` | `string` |

###### Returns

[`PluginLightningInvoice`](#pluginlightninginvoice) \| `null`

Parsed invoice, or `null` if the string is invalid.

##### getSwapQuote()

```ts
getSwapQuote(payreq, retrySwapId?): Promise<PluginSwapQuote>;
```

Fetches a real-time fee estimate for paying the invoice via L-BTC → Lightning swap.
Does not move funds. Pass a saved `retrySwapId` to estimate the existing lockup.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `payreq` | `string` |
| `retrySwapId?` | `string` |

###### Returns

`Promise`\<[`PluginSwapQuote`](#pluginswapquote)\>

###### Throws

PluginPaymentQuoteError with a typed reason and optional localized cause.

##### payLightningInvoice()

```ts
payLightningInvoice(
   payreq, 
   confirmedAmount, 
   confirmedTotal, 
   retrySwapId?
): Promise<PluginPaymentResult>;
```

Executes the L-BTC → Lightning submarine swap to pay the invoice.

**`confirmedAmount` must equal the decoded invoice amount.** If the values
differ the call returns `{ status: 'failed' }` immediately without touching
funds. Always derive `confirmedAmount` from `decodeLightningInvoice` and
confirm it with the user before calling this method.

###### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `payreq` | `string` | The BOLT-11 payment request. |
| `confirmedAmount` | `number` | Satoshi invoice amount the user has confirmed paying. |
| `confirmedTotal` | `number` | Maximum total debit, including swap and network fees. Execution refuses to sign or broadcast a lockup exceeding this total. |
| `retrySwapId?` | `string` | A durable reference from a prior `dispatched: false` result. Persist it with the order and pass it to both estimation and execution. Never retry an uncertain dispatch. `newInvoiceRequired` requires cancelling the unpaid provider order and obtaining a fresh invoice instead. |

###### Returns

`Promise`\<[`PluginPaymentResult`](#pluginpaymentresult)\>

***

### PluginQueryOptions

Options for a plugin read/delete. Structured (not raw SQL) so a plugin cannot
express cross-table access: equality filters combined with AND, an optional sort,
and an optional row limit. Column names must be identifiers; values are always
parameterized.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="limit"></a> `limit?` | `number` | Maximum number of rows to return. |
| <a id="orderby"></a> `orderBy?` | `object` | Sort by a single column. |
| `orderBy.column` | `string` | - |
| `orderBy.direction` | `"ASC"` \| `"DESC"` | - |
| <a id="where"></a> `where?` | `Record`\<`string`, [`SqlParam`](#sqlparam)\> | `col = ?` filters, combined with AND. |

***

### PluginSecureStorageAPI

Keys are isolated by plugin and wallet; AQUA removes them when the wallet is deleted.

#### Methods

##### delete()

```ts
delete(walletId, key): Promise<void>;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `walletId` | `string` |
| `key` | `string` |

###### Returns

`Promise`\<`void`\>

##### get()

```ts
get(walletId, key): Promise<string | null>;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `walletId` | `string` |
| `key` | `string` |

###### Returns

`Promise`\<`string` \| `null`\>

##### save()

```ts
save(
   walletId, 
   key, 
   value
): Promise<void>;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `walletId` | `string` |
| `key` | `string` |
| `value` | `string` |

###### Returns

`Promise`\<`void`\>

***

### PluginSwapQuote

Fee estimate for paying a Lightning invoice via L-BTC → Lightning swap.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="fees"></a> `fees` | `number` | Combined network and service fees in satoshis. |
| <a id="totalcost"></a> `totalCost` | `number` | Total satoshis the user must have in their L-BTC wallet to complete the payment (invoice amount + all fees). |

***

### PluginTableSpec

A SQLite table owned by a plugin. Declared in the plugin manifest; the
registry validates the name (`plugin_{id}_…` prefix, no cross-plugin/core
collisions) and `DatabaseService.applyPluginSchema()` runs `createStatements`
on every init (idempotent).

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="createstatements"></a> `createStatements` | readonly `string`[] | Ordered, idempotent DDL for this table (`CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS …`). Applied on every DatabaseService init. Contract for `upsert()`: the table must declare `created_at` and `updated_at` INTEGER columns, and a UNIQUE constraint/index over every key set passed as `keyColumns` (the `ON CONFLICT` target must match one). |
| <a id="name-1"></a> `name` | `string` | Table name. MUST be `plugin_{pluginId}_…` (registry-enforced). |

***

### PluginWalletAPI

Read-only access to the active wallet.

Use `getCurrent()` for a one-time snapshot and `subscribe()` for reactive
updates when the user switches wallets.

#### Methods

##### getCurrent()

```ts
getCurrent(): PluginWalletInfo | null;
```

Returns the active wallet, or `null` if no wallet is loaded.

###### Returns

[`PluginWalletInfo`](#pluginwalletinfo) \| `null`

##### subscribe()

```ts
subscribe(listener): () => void;
```

Subscribes to wallet changes.
The listener fires immediately with the current value and again on every
subsequent wallet switch.

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `listener` | (`wallet`) => `void` |

###### Returns

An unsubscribe function — call it in your cleanup logic.

() => `void`

***

### PluginWalletInfo

Identifying information for the currently active AQUA wallet.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="id-1"></a> `id` | `string` | BIP32 fingerprint — 8-character lowercase hex string. |

***

### Subscribable

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t-1"></a> `T` |

#### Methods

##### subscribe()

```ts
subscribe(listener): object;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `listener` | [`SubscribableListener`](#subscribablelistener)\<`T`\> |

###### Returns

`object`

###### unsubscribe()

```ts
unsubscribe(): void;
```

###### Returns

`void`

## Type Aliases

### MarketplaceTileColor

```ts
type MarketplaceTileColor = 
  | keyof typeof DS_TILES
  | {
  accent?: string;
  brand: string;
};
```

***

### PluginHostContext

```ts
type PluginHostContext = Omit<AquaPluginContext, "secureStorage">;
```

***

### PluginPaymentStatus

```ts
type PluginPaymentStatus = "success" | "failed" | "cancelled";
```

Outcome of a `payLightningInvoice` call.

***

### SqlParam

```ts
type SqlParam = string | number | null;
```

SQL parameter type accepted by `query`/`mutate` queries. A safe subset of
nitro-sqlite's `SQLiteValue` — our schema only stores TEXT/INTEGER, so values
are always string | number | null.

***

### SubscribableListener

```ts
type SubscribableListener<T> = 
  | ((value) => void)
  | {
  next?: (value) => void;
};
```

#### Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-t-2"></a> `T` |
