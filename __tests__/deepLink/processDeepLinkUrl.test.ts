/**
 * processDeepLinkUrl Tests
 *
 * Unit tests for the pure deep-link URL parser.
 * Covers the 4 URI schemes from issue #85:
 *   bitcoin:, liquidnetwork:, lightning:, aqua://
 */

import { processDeepLinkUrl } from "../../src/services/deepLink/processDeepLinkUrl";
import { AssetId, AssetLiquidId } from "../../src/services/wallet/types";
import { BITCOIN_P2WPKH, LIQUID_CONFIDENTIAL_P2WPKH } from "../kit/vectors/addresses";
import { BOLT11_2500U } from "../kit/vectors/invoices";

const SAMPLE_BTC = BITCOIN_P2WPKH.value;
const SAMPLE_LIQUID = LIQUID_CONFIDENTIAL_P2WPKH.value;
const SAMPLE_INVOICE = BOLT11_2500U.value;

describe("processDeepLinkUrl", () => {
  describe("bitcoin: scheme", () => {
    it("preserves the full URI (BIP21 parsed downstream by AddressValidatorService)", () => {
      const url = `bitcoin:${SAMPLE_BTC}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.BTC,
        payload: url,
      });
    });

    it("keeps BIP21 query params (amount, label, message) in payload", () => {
      const url = `bitcoin:${SAMPLE_BTC}?amount=0.001&label=Merchant&message=Lunch`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.BTC,
        payload: url,
      });
    });

    it("detects uppercase BITCOIN: and preserves original-case payload", () => {
      const url = `BITCOIN:${SAMPLE_BTC}?amount=0.5`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.BTC,
        payload: url,
      });
    });
  });

  describe("liquidnetwork: scheme", () => {
    it("preserves the full URI for Liquid", () => {
      const url = `liquidnetwork:${SAMPLE_LIQUID}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.LBTC,
        payload: url,
        assetAutoDetected: true,
      });
    });

    it("keeps Liquid assetid query param in payload", () => {
      const url = `liquidnetwork:${SAMPLE_LIQUID}?amount=100&assetid=ce091c99`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.LBTC,
        payload: url,
        assetAutoDetected: true,
      });
    });

    it("opens Send for the asset the assetid names", () => {
      const url = `liquidnetwork:${SAMPLE_LIQUID}?amount=5.96&assetid=${AssetLiquidId.USDt}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.USDT_LIQUID,
        payload: url,
        assetAutoDetected: true,
      });
    });

    it("keeps the declared asset through an aqua:// wrapper", () => {
      const inner = `liquidnetwork:${SAMPLE_LIQUID}?amount=5.96&assetid=${AssetLiquidId.USDt}`;
      expect(processDeepLinkUrl(`aqua://${inner}`)).toEqual({
        assetId: AssetId.USDT_LIQUID,
        payload: inner,
        assetAutoDetected: true,
      });
    });
  });

  describe("lightning: scheme", () => {
    it("strips the lightning: prefix", () => {
      const url = `lightning:${SAMPLE_INVOICE}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.LIGHTNING,
        payload: SAMPLE_INVOICE,
      });
    });

    it("also strips the leading // when present (lightning://…)", () => {
      const url = `lightning://${SAMPLE_INVOICE}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.LIGHTNING,
        payload: SAMPLE_INVOICE,
      });
    });

    it("detects uppercase LIGHTNING: and preserves original-case payload", () => {
      const upperInvoice = SAMPLE_INVOICE.toUpperCase();
      const url = `LIGHTNING:${upperInvoice}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.LIGHTNING,
        payload: upperInvoice,
      });
    });
  });

  describe("aqua:// recursive unwrap", () => {
    it("unwraps aqua:// + lightning: to bare invoice", () => {
      const url = `aqua://lightning:${SAMPLE_INVOICE}`;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.LIGHTNING,
        payload: SAMPLE_INVOICE,
      });
    });

    it("unwraps aqua:// + bitcoin: preserving full bitcoin: URI with BIP21 params", () => {
      const inner = `bitcoin:${SAMPLE_BTC}?amount=0.5`;
      expect(processDeepLinkUrl(`aqua://${inner}`)).toEqual({
        assetId: AssetId.BTC,
        payload: inner,
      });
    });

    it("unwraps aqua: (no //) variant", () => {
      const inner = `bitcoin:${SAMPLE_BTC}`;
      expect(processDeepLinkUrl(`aqua:${inner}`)).toEqual({
        assetId: AssetId.BTC,
        payload: inner,
      });
    });

    it("unwraps double aqua:// wrapping", () => {
      const inner = `bitcoin:${SAMPLE_BTC}`;
      expect(processDeepLinkUrl(`aqua://aqua://${inner}`)).toEqual({
        assetId: AssetId.BTC,
        payload: inner,
      });
    });

    it("returns null when recursion exceeds MAX_DEPTH=4", () => {
      const inner = `bitcoin:${SAMPLE_BTC}`;
      const wrapped = `aqua://aqua://aqua://aqua://aqua://${inner}`;
      expect(processDeepLinkUrl(wrapped)).toBeNull();
    });
  });

  describe("rejections", () => {
    it("returns null for unknown scheme", () => {
      expect(processDeepLinkUrl("foo:bar")).toBeNull();
    });

    it("returns null for empty / whitespace-only string", () => {
      expect(processDeepLinkUrl("")).toBeNull();
      expect(processDeepLinkUrl("   ")).toBeNull();
    });

    it("returns null for https URLs (out of scope; sideswap/samrock is a future issue)", () => {
      expect(
        processDeepLinkUrl("https://app.sideswap.io/swap/?order_id=abc"),
      ).toBeNull();
    });

    it("returns null for a bare address without scheme", () => {
      expect(processDeepLinkUrl(SAMPLE_BTC)).toBeNull();
    });
  });

  describe("trimming", () => {
    it("trims surrounding whitespace before scheme detection", () => {
      const url = `  bitcoin:${SAMPLE_BTC}  `;
      expect(processDeepLinkUrl(url)).toEqual({
        assetId: AssetId.BTC,
        payload: `bitcoin:${SAMPLE_BTC}`,
      });
    });
  });
});
