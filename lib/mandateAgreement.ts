/** The three Mandate & Fiduciary Agreement acknowledgements clients must accept. */
export const MANDATE_AGREEMENT_POINTS = [
  {
    key: "capitalProtection",
    title: "Capital Protection",
    summary:
      "All capital deployment carries risk; Lynchpin seeks to protect mandate capital through due diligence, a focus on sectors with strong cash flows and transaction-specific security measures, without guaranteeing capital protection.",
    checkboxLabel:
      "I understand Capital Protection: mandate capital is managed with due diligence and does not guarantee absolute capital protection.",
  },
  {
    key: "quarterlyCompounding",
    title: "Quarterly Compounding",
    summary:
      "Contractual earnings accrue daily and disburse according to designated quarterly mandate schedules (Q1, Q2, Q3, Q4).",
    checkboxLabel:
      "I understand Quarterly Compounding: contractual earnings accrue daily and follow the quarterly mandate schedule.",
  },
  {
    key: "disbursements",
    title: "Disbursements",
    summary:
      "Principal adjustments and profit liquidations are processed upon formal request subject to contractual notice.",
    checkboxLabel:
      "I understand Disbursements: principal and profit payouts require a formal request and are subject to contractual notice.",
  },
] as const;

export type MandateAgreementPointKey =
  (typeof MANDATE_AGREEMENT_POINTS)[number]["key"];

export type MandateAgreementPoints = Record<MandateAgreementPointKey, boolean>;

export const emptyMandateAgreementPoints = (): MandateAgreementPoints => ({
  capitalProtection: false,
  quarterlyCompounding: false,
  disbursements: false,
});

export const allMandatePointsAccepted = (
  points?: Partial<MandateAgreementPoints> | null,
) =>
  MANDATE_AGREEMENT_POINTS.every((point) => Boolean(points?.[point.key]));
