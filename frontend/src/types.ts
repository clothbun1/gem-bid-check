export type EntityType = 'Manufacturer' | 'Service Provider' | 'Trader';

export interface CompanyProfile {
  entityType: EntityType;
  averageTurnoverLakhs: number;
  pastExperienceYears: number;
  udyamMseRegistered: boolean;
  dpiitStartup: boolean;
  oemAuthorizationAvailable: boolean;
  gemVendorAssessmentCompleted: boolean;
  udyamNicOrCategory: string;
}

export type Verdict = 'GO' | 'NO-GO' | 'NEEDS_REVIEW';
export type CheckStatus = 'PASS' | 'FAIL' | 'WARNING';
export type RiskLevel = 'HIGH' | 'MEDIUM';

export interface BidSummary {
  bid_number: string;
  department_and_ministry?: string;
  item_category?: string;
  estimated_bid_value_inr?: string;
  bid_end_date_time: string;
  emd_amount_inr: string;
  epbg_percentage?: string;
  mse_exemption_allowed: boolean;
  startup_exemption_allowed: boolean;
  mii_preference_applicable?: boolean;
}

export interface EligibilityCheck {
  criterion: string;
  tender_requirement: string;
  company_status: string;
  status: CheckStatus;
  page_number: number;
  exact_clause: string;
}

export interface EmdExemptionAnalysis {
  emd_required: boolean;
  qualifies_for_exemption: boolean;
  reason: string;
  action_required: string;
}

export interface MandatoryDocument {
  document_name: string;
  notes: string;
  page_number: number;
}

export interface AtcRedFlag {
  risk_level: RiskLevel;
  clause_title: string;
  clause_summary: string;
  page_number: number;
}

export interface AnalysisResult {
  overall_verdict: Verdict;
  verdict_summary: string;
  bid_summary: BidSummary;
  emd_exemption_analysis: EmdExemptionAnalysis;
  eligibility_checks: EligibilityCheck[];
  mandatory_documents: MandatoryDocument[];
  atc_red_flags: AtcRedFlag[];
  credits_remaining?: number;
}

export interface UserCreditsInfo {
  uid: string;
  email: string;
  credits: number;
}

export type CreditPackId = 'starter_10' | 'pro_30';

export interface CreateOrderResponse {
  order_id: string;
  amount: number;
  currency: string;
  key_id: string;
  pack_label: string;
}

export interface VerifyPaymentResponse {
  success: boolean;
  credits: number;
}
