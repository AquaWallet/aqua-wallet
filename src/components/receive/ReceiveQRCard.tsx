import React, { forwardRef, useMemo } from 'react';
import { AquaQrCard, AquaQrCardRef } from '../QrCode';
import { useAddressValidator, Asset } from '../../services';

const RECEIVE_CAPTION_COLLAPSED_LINES = 3;

export interface ReceiveQRCardProps {
  address: string;
  asset: Asset;
  amount?: number;
  onPress?: () => void;
  isLoading?: boolean;
}

export type ReceiveQRCardRef = AquaQrCardRef;

export const ReceiveQRCard = forwardRef<ReceiveQRCardRef, ReceiveQRCardProps>(
  ({ address, asset, amount, onPress, isLoading = false }, ref) => {
    const { createReceiveUri } = useAddressValidator();

    const qrValue = useMemo(() => {
      if (!address) return '';
      return createReceiveUri(address, asset, amount);
    }, [address, asset, amount, createReceiveUri]);

    return (
      <AquaQrCard
        ref={ref}
        value={qrValue}
        displayText={address}
        assetId={asset.id}
        onPress={onPress}
        isLoading={isLoading}
        collapsedLines={RECEIVE_CAPTION_COLLAPSED_LINES}
      />
    );
  },
);

ReceiveQRCard.displayName = 'ReceiveQRCard';
