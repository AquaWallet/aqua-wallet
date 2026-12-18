import React from 'react';
import { View, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { AquaText } from '../../../../components/Text/AquaText';
import { AquaCard } from '../../../../components/Card';
import { AquaButton } from '../../../../components/Button/AquaButton';
import { useAquaTheme } from '../../../../theme/theme';
import type { InvoiceDecodeResult } from '../../hooks/useDevTools';
import type { PluginFormatAPI } from '../../../PluginContext';
import { viewStyles } from './viewStyles';

interface Props {
  invoiceInput: string;
  onChangeInvoice: (value: string) => void;
  onDecode: () => void;
  result: InvoiceDecodeResult;
  format: PluginFormatAPI;
}

export const InvoiceDecodeView: React.FC<Props> = ({
  invoiceInput,
  onChangeInvoice,
  onDecode,
  result,
  format,
}) => {
  const { theme } = useAquaTheme();

  const formatExpiry = (expiresAt: number | null): string => {
    if (expiresAt === null) return '—';
    return new Date(expiresAt * 1000).toLocaleString();
  };

  return (
    <AquaCard.surface>
      <View style={styles.container}>
        <AquaText.subtitle
          text="Invoice Decode"
          style={{ color: theme.colors.textSecondary, marginBottom: 8 }}
        />
        <TextInput
          style={[
            styles.input,
            {
              color: theme.colors.textPrimary,
              borderColor: theme.colors.surfaceBorderPrimary,
              backgroundColor: theme.colors.surfaceSecondary,
            },
          ]}
          placeholder="Paste Lightning invoice..."
          placeholderTextColor={theme.colors.textSecondary}
          value={invoiceInput}
          onChangeText={onChangeInvoice}
          multiline
          numberOfLines={3}
        />
        <View style={styles.buttonRow}>
          <AquaButton.secondary text="Decode Invoice" onPress={onDecode} />
        </View>

        {result.error !== null && (
          <AquaText.body2
            text={result.error}
            style={{ color: theme.colors.accentWarning, marginTop: 8 }}
          />
        )}

        {result.invoice !== null && (
          <View style={styles.resultSection}>
            <View style={styles.row}>
              <AquaText.body2 text="Amount" style={{ color: theme.colors.textSecondary }} />
              <AquaText.body2
                text={
                  result.invoice.amount !== null
                    ? format.cryptoSats(result.invoice.amount)
                    : 'zero-amount'
                }
                style={{ color: theme.colors.textPrimary }}
              />
            </View>
            <View style={styles.row}>
              <AquaText.body2 text="Description" style={{ color: theme.colors.textSecondary }} />
              <AquaText.body2
                text={result.invoice.description ?? '—'}
                style={{ color: theme.colors.textPrimary, flex: 1, textAlign: 'right' }}
              />
            </View>
            <View style={styles.row}>
              <AquaText.body2 text="Expires" style={{ color: theme.colors.textSecondary }} />
              <AquaText.body2
                text={formatExpiry(result.invoice.expiresAt)}
                style={{ color: theme.colors.textPrimary }}
              />
            </View>
          </View>
        )}

        {result.isLoadingQuote && (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={theme.colors.accentBrand} />
            <AquaText.body2
              text="Fetching quote..."
              style={{ color: theme.colors.textSecondary, marginLeft: 8 }}
            />
          </View>
        )}

        {result.quote !== null && !result.isLoadingQuote && (
          <View style={styles.resultSection}>
            <View style={styles.row}>
              <AquaText.body2 text="Est. Fees" style={{ color: theme.colors.textSecondary }} />
              <AquaText.body2
                text={format.cryptoSats(result.quote.fees)}
                style={{ color: theme.colors.textPrimary }}
              />
            </View>
            <View style={styles.row}>
              <AquaText.body2 text="Total Cost" style={{ color: theme.colors.textSecondary }} />
              <AquaText.body2
                text={format.cryptoSats(result.quote.totalCost)}
                style={{ color: theme.colors.textPrimary }}
              />
            </View>
          </View>
        )}
      </View>
    </AquaCard.surface>
  );
};

const styles = StyleSheet.create({
  container: { padding: 16 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 13,
    fontFamily: 'monospace',
    marginBottom: 12,
  },
  buttonRow: { alignItems: 'flex-start' },
  resultSection: { marginTop: 12 },
  row: viewStyles.row,
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
});
