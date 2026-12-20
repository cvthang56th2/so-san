/**
 * Tax parameters. Sources (secondary, verify against primary law when it changes):
 * - Threshold 1bn VND/year: NĐ 141/2026/NĐ-CP amending NĐ 68/2026/NĐ-CP, effective 1/1/2026.
 * - Marketplace withholding on goods: 1% VAT + 0.5% PIT (NĐ 117/2025/NĐ-CP, from 1/7/2025).
 * - Annual notice (Mẫu 01/TKN-CNKD) for tax year 2026 due 01/02/2027 (31/01/2027 is a Sunday).
 */
export const TAX_CONFIG = {
  taxYear: 2026,
  exemptionThresholdVnd: 1_000_000_000,
  withholdingVatRate: 0.01,
  withholdingPitRate: 0.005,
  annualNoticeDeadline: '2027-02-01',
} as const

export type TaxConfig = typeof TAX_CONFIG
