import { useCallback, useState } from 'react';
import { useExchangeRate } from '../../price/hooks/useExchangeRate';
import { useUtils } from '../../utils/useUtils';
import { feeForRate } from '../sendFee';
import type { CurrencyCode } from '../../utils/types';
import type { NumpadKey } from '../../../types/numpad';

/** 9,999 Sat/vB is beyond any real rate; the cap is a fat-finger guard. */
const MAX_FEE_RATE_DIGITS = 4;

export interface FeeRateInputOptions {
  vsize: number;
  minFeeRate: number;
  /** Per-currency override; omit to use the wallet's global currency. */
  inputCurrency?: CurrencyCode;
}

export interface FeeRateInputResult {
  feeRateInput: string;
  feeRate: number;
  feeAmount: number;
  isBelowMinimum: boolean;
  isValid: boolean;
  fiatFeeDisplay: string;
  handleKeyPress: (key: NumpadKey) => void;
}

export function useFeeRateInput({
  vsize,
  minFeeRate,
  inputCurrency,
}: FeeRateInputOptions): FeeRateInputResult {
  const { satoshiToFiat, rate } = useExchangeRate(inputCurrency);
  const { format } = useUtils();

  const [feeRateInput, setFeeRateInput] = useState('');

  const feeRate = parseInt(feeRateInput, 10) || 0;
  const feeAmount = feeForRate(feeRate, vsize);
  const isBelowMinimum = feeRateInput.length > 0 && feeRate < Math.ceil(minFeeRate);
  const isValid = feeRate > 0 && !isBelowMinimum;

  const fiatFeeDisplay = rate
    ? format.fiat(satoshiToFiat(feeAmount), inputCurrency, { approx: true })
    : '';

  const handleKeyPress = useCallback((key: NumpadKey) => {
    setFeeRateInput(prev => {
      switch (key.type) {
        case 'number':
          if (prev === '0') return key.value === '0' ? prev : key.value;
          if (prev.length >= MAX_FEE_RATE_DIGITS) return prev;
          return prev + key.value;
        case 'backspace':
          return prev.slice(0, -1);
        case 'decimal':
          return prev;
      }
    });
  }, []);

  return {
    feeRateInput,
    feeRate,
    feeAmount,
    isBelowMinimum,
    isValid,
    fiatFeeDisplay,
    handleKeyPress,
  };
}
