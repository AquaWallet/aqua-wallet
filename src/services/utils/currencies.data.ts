import { CurrencyCode, CurrencyInfo } from './types';

export const FIAT_CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  [CurrencyCode.USD]: {
    code: CurrencyCode.USD,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelUSD',
      countryCode: 'US',
    },
  },

  [CurrencyCode.EUR]: {
    code: CurrencyCode.EUR,
    format: {
      symbol: '€',
      isSymbolLeading: true,
      thousandsSeparator: '.',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelEUR',
      countryCode: 'EU',
    },
  },

  [CurrencyCode.CAD]: {
    code: CurrencyCode.CAD,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelCAD',
      countryCode: 'CA',
    },
  },

  [CurrencyCode.MYR]: {
    code: CurrencyCode.MYR,
    format: {
      symbol: 'RM',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelMYR',
      countryCode: 'MY',
    },
  },

  [CurrencyCode.NGN]: {
    code: CurrencyCode.NGN,
    format: {
      symbol: '₦',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelNGN',
      countryCode: 'NG',
    },
  },

  [CurrencyCode.NZD]: {
    code: CurrencyCode.NZD,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelNZD',
      countryCode: 'NZ',
    },
  },

  [CurrencyCode.ZAR]: {
    code: CurrencyCode.ZAR,
    format: {
      symbol: 'R',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelZAR',
      countryCode: 'ZA',
    },
  },

  [CurrencyCode.GBP]: {
    code: CurrencyCode.GBP,
    format: {
      symbol: '£',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelGBP',
      countryCode: 'GB',
    },
  },

  [CurrencyCode.CHF]: {
    code: CurrencyCode.CHF,
    format: {
      symbol: 'CHF',
      isSymbolLeading: true,
      thousandsSeparator: "'",
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelCHF',
      countryCode: 'CH',
    },
  },

  [CurrencyCode.AUD]: {
    code: CurrencyCode.AUD,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelAUD',
      countryCode: 'AU',
    },
  },

  [CurrencyCode.BRL]: {
    code: CurrencyCode.BRL,
    format: {
      symbol: 'R$',
      isSymbolLeading: true,
      thousandsSeparator: '.',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelBRL',
      countryCode: 'BR',
    },
  },

  [CurrencyCode.CNY]: {
    code: CurrencyCode.CNY,
    format: {
      symbol: '¥',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelCNY',
      countryCode: 'CN',
    },
  },

  [CurrencyCode.CZK]: {
    code: CurrencyCode.CZK,
    format: {
      symbol: 'Kč',
      isSymbolLeading: false,
      thousandsSeparator: '\u2009',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelCZK',
      countryCode: 'CZ',
    },
  },

  [CurrencyCode.DKK]: {
    code: CurrencyCode.DKK,
    format: {
      symbol: 'kr',
      isSymbolLeading: false,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelDKK',
      countryCode: 'DK',
    },
  },

  [CurrencyCode.HKD]: {
    code: CurrencyCode.HKD,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelHKD',
      countryCode: 'HK',
    },
  },

  [CurrencyCode.ILS]: {
    code: CurrencyCode.ILS,
    format: {
      symbol: '₪',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelILS',
      countryCode: 'IL',
    },
  },

  [CurrencyCode.INR]: {
    code: CurrencyCode.INR,
    format: {
      symbol: '₹',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelINR',
      countryCode: 'IN',
    },
  },

  [CurrencyCode.JPY]: {
    code: CurrencyCode.JPY,
    format: {
      symbol: '¥',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelJPY',
      countryCode: 'JP',
    },
  },

  [CurrencyCode.MXN]: {
    code: CurrencyCode.MXN,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelMXN',
      countryCode: 'MX',
    },
  },

  [CurrencyCode.NOK]: {
    code: CurrencyCode.NOK,
    format: {
      symbol: 'kr',
      isSymbolLeading: true,
      thousandsSeparator: '\u2009',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelNOK',
      countryCode: 'NO',
    },
  },

  [CurrencyCode.PLN]: {
    code: CurrencyCode.PLN,
    format: {
      symbol: 'zł',
      isSymbolLeading: false,
      thousandsSeparator: '\u2009',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelPLN',
      countryCode: 'PL',
    },
  },

  [CurrencyCode.RUB]: {
    code: CurrencyCode.RUB,
    format: {
      symbol: '₽',
      isSymbolLeading: false,
      thousandsSeparator: '\u2009',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelRUB',
      countryCode: 'RU',
    },
  },

  [CurrencyCode.SEK]: {
    code: CurrencyCode.SEK,
    format: {
      symbol: 'kr',
      isSymbolLeading: false,
      thousandsSeparator: '\u2009',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelSEK',
      countryCode: 'SE',
    },
  },

  [CurrencyCode.SGD]: {
    code: CurrencyCode.SGD,
    format: {
      symbol: '$',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelSGD',
      countryCode: 'SG',
    },
  },

  [CurrencyCode.THB]: {
    code: CurrencyCode.THB,
    format: {
      symbol: '฿',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelTHB',
      countryCode: 'TH',
    },
  },

  [CurrencyCode.TRY]: {
    code: CurrencyCode.TRY,
    format: {
      symbol: '₺',
      isSymbolLeading: true,
      thousandsSeparator: ',',
      decimalSeparator: '.',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelTRY',
      countryCode: 'TR',
    },
  },

  [CurrencyCode.VND]: {
    code: CurrencyCode.VND,
    format: {
      symbol: '₫',
      isSymbolLeading: true,
      thousandsSeparator: '.',
      decimalSeparator: ',',
      decimalPlaces: 2,
    },
    meta: {
      displayNameKey: 'settingsScreenCurrencyLabelVND',
      countryCode: 'VN',
    },
  },
};
