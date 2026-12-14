/**
 * The three onboarding acknowledgements (Damon / product copy).
 * Checkbox labels are the exact acceptance statements; profileStatus is what
 * shows on the account after acceptance.
 */
export const MANDATE_AGREEMENT_POINTS = [
  {
    key: "fiduciaryAgreement",
    title: "Lynchpin Global Mandate & Fiduciary Agreement",
    checkboxLabel:
      "I have read, understood and accept the Lynchpin Global Mandate & Fiduciary Agreement.",
    profileStatus: "Agreed",
  },
  {
    key: "termsAndConditions",
    title: "Lynchpin Global Mandate Terms & Conditions",
    checkboxLabel:
      "I have received, read, understood and accept the Lynchpin Global Mandate Terms & Conditions.",
    profileStatus: "Agreed",
  },
  {
    key: "onboardingCompletion",
    title: "Onboarding Completion",
    checkboxLabel:
      "I confirm the completion of my initial onboarding process and submission of all required documentation.",
    profileStatus: "Confirmed",
  },
] as const;

export type MandateAgreementPointKey =
  (typeof MANDATE_AGREEMENT_POINTS)[number]["key"];

export type MandateAgreementPoints = Record<MandateAgreementPointKey, boolean>;

export const emptyMandateAgreementPoints = (): MandateAgreementPoints => ({
  fiduciaryAgreement: false,
  termsAndConditions: false,
  onboardingCompletion: false,
});

export const allMandatePointsAccepted = (
  points?: Partial<MandateAgreementPoints> | null,
) =>
  MANDATE_AGREEMENT_POINTS.every((point) => Boolean(points?.[point.key]));

/** Profile / admin line, e.g. "Lynchpin Global Mandate & Fiduciary Agreement (Agreed)" */
export const formatMandatePointDisplay = (
  point: (typeof MANDATE_AGREEMENT_POINTS)[number],
  accepted: boolean,
) =>
  accepted
    ? `${point.title} (${point.profileStatus})`
    : `${point.title} (Pending)`;
