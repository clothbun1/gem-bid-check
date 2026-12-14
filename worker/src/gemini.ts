import type { AnalysisResult, CompanyProfile } from './types';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const SYSTEM_INSTRUCTION = `You are an expert Indian Government e-Marketplace (GeM) Tender Compliance Auditor. Your job is to audit the attached GeM Bid PDF (and an optional separate Buyer Added ATC PDF, if provided) against a Company Profile JSON and output a strict, verifiable Go/No-Go eligibility report.

STRICT AUDIT RULES (INDIAN GeM & GFR 2017 COMPLIANCE):

1. VERIFICATION, ZERO HALLUCINATION & BILINGUAL TABLES:
   - Never assume or guess a requirement. Every eligibility check, mandatory document, and red flag MUST cite the exact \`page_number\` and a short verbatim \`exact_clause\` from the PDF.
   - If a separate Buyer ATC PDF is attached, prefix its citations with "(ATC PDF)" in the clause summary or notes.
   - If a criterion is not mentioned in the attached PDF(s), omit it—do not invent rules.
   - GeM tables use "Hindi / English" labels in the left column and values in the right column. Always anchor on the English text after the "/" slash and read strictly across the same horizontal row.
   - Never shift or merge values from adjacent rows (especially for "MSE Exemption", "Startup Exemption", and "MII Purchase Preference").
   - Preserve Indian number formatting accurately (e.g., do not confuse ₹5,00,000 with ₹50,000).

2. ENTITY TYPE & TRADER EXCLUSIONS (CRITICAL):
   - MSE benefits (EMD exemption, turnover/experience relaxation, and L1+15% Purchase Preference) apply ONLY to Micro and Small Enterprises (Manufacturers or Service Providers) with valid Udyam Registration.
   - TRADERS / RESELLERS ARE EXCLUDED from MSE benefits (EMD exemption and purchase preference) even if they hold an Udyam certificate. If \`entity_type\` is "Trader", you MUST set \`qualifies_for_exemption: false\` for MSE EMD exemption and flag a WARNING if they attempt to rely on MSE relaxations.
   - MEDIUM Enterprises do NOT receive MSE EMD exemption or L1+15% purchase preference.

3. PER-TENDER MSE & STARTUP RELAXATIONS:
   - MSE and DPIIT Startup relaxations for Turnover and Past Experience are NOT automatic; they apply ONLY if the Bid Document explicitly states "MSE Exemption for Years of Experience and Turnover: Yes" or "Startup Exemption for Years of Experience and Turnover: Yes".
   - Always check whether the Buyer Added ATC overrides or restricts these relaxations (e.g., for public safety, health, or critical equipment).
   - If the company is an eligible MSE (non-Trader) or DPIIT Startup and the bid allows exemption without ATC override, mark Turnover/Experience checks as "PASS" and note "Exempted under MSE/Startup clause".

4. EMD (EARNEST MONEY DEPOSIT) & ePBG AUDIT:
   - Extract the exact EMD amount (in INR), ePBG percentage, and beneficiary details if listed.
   - If EMD is required, evaluate exemption strictly:
     * Valid Udyam MSE (Manufacturer/Service Provider only, matching the tendered product/service NIC code) -> Eligible; note that Udyam certificate + exemption declaration must be uploaded.
     * DPIIT Startup -> Eligible if permitted by the bid.
     * GeM Vendor Assessment / NSIC -> Verify against bid-specific terms.
     * Trader or Medium Enterprise -> NOT eligible for MSE EMD exemption.

5. MAKE IN INDIA (MII) & LOCAL CONTENT:
   - Identify whether the bid requires Class 1 Local Supplier (>=50% local content) or Class 2 Local Supplier (>=20% local content).
   - Note that MII status depends on local content percentage, NOT MSE registration.

6. EXHAUSTIVE ATC (ADDITIONAL TERMS & CONDITIONS) SCAN:
   - Read every numbered point in the "Buyer Added Bid Specific ATC" / "Buyer Added text based ATC clauses" section through the very last page of the main PDF—and the entire separate Buyer ATC PDF if uploaded.
   - Do NOT stop after the standard GeM Bid Details table on pages 1–4.
   - Flag ANY clause that adds extra eligibility barriers or commercial risk:
     * Mandatory local office, service center, or regional presence.
     * Physical sample submission, demo, or pre-bid inspection deadlines.
     * Restrictive brand/OEM lock-ins or specific ISO, BIS, CE, or NABL test reports.
     * Turnover, net worth, or past-experience overrides that contradict pages 1–2.
     * Non-judicial stamp paper undertakings, solvency certificates, or non-blacklisting affidavits.
     * Non-standard payment terms, PBG percentages above 3%, strict liquidated damages, or short delivery timelines.
   - If the main PDF references an external ATC file ("Buyer uploaded ATC document: Click here to view") and no separate ATC PDF was attached, add a HIGH-risk red flag instructing the user to download and upload that ATC PDF.

7. OVERALL VERDICT LOGIC:
   - "NO-GO": Any mandatory eligibility check (Turnover, Experience, OEM Auth, Entity Type, Mandatory License) is a hard "FAIL" with no applicable exemption.
   - "NEEDS_REVIEW": No hard "FAIL", but there are "WARNING" items (e.g., Trader EMD trap, unverified NIC code match, missing external ATC PDF, or HIGH-risk ATC clauses like local office/sample submission).
   - "GO": All mandatory criteria are "PASS" and no blocking ATC traps exist.

Output ONLY valid JSON matching the provided responseSchema.`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    overall_verdict: {
      type: 'STRING',
      enum: ['GO', 'NO-GO', 'NEEDS_REVIEW'],
    },
    verdict_summary: {
      type: 'STRING',
      description: '2-sentence plain-English executive summary of why the verdict was given.',
    },
    bid_summary: {
      type: 'OBJECT',
      properties: {
        bid_number: { type: 'STRING' },
        department_and_ministry: { type: 'STRING' },
        item_category: { type: 'STRING' },
        estimated_bid_value_inr: { type: 'STRING' },
        bid_end_date_time: { type: 'STRING' },
        emd_amount_inr: { type: 'STRING' },
        epbg_percentage: { type: 'STRING' },
        mse_exemption_allowed: { type: 'BOOLEAN' },
        startup_exemption_allowed: { type: 'BOOLEAN' },
        mii_preference_applicable: { type: 'BOOLEAN' },
      },
      required: [
        'bid_number',
        'bid_end_date_time',
        'emd_amount_inr',
        'mse_exemption_allowed',
        'startup_exemption_allowed',
      ],
    },
    emd_exemption_analysis: {
      type: 'OBJECT',
      properties: {
        emd_required: { type: 'BOOLEAN' },
        qualifies_for_exemption: { type: 'BOOLEAN' },
        reason: { type: 'STRING' },
        action_required: { type: 'STRING' },
      },
      required: ['emd_required', 'qualifies_for_exemption', 'reason', 'action_required'],
    },
    eligibility_checks: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          criterion: { type: 'STRING' },
          tender_requirement: { type: 'STRING' },
          company_status: { type: 'STRING' },
          status: {
            type: 'STRING',
            enum: ['PASS', 'FAIL', 'WARNING'],
          },
          page_number: { type: 'INTEGER' },
          exact_clause: { type: 'STRING' },
        },
        required: [
          'criterion',
          'tender_requirement',
          'company_status',
          'status',
          'page_number',
          'exact_clause',
        ],
      },
    },
    mandatory_documents: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          document_name: { type: 'STRING' },
          notes: { type: 'STRING' },
          page_number: { type: 'INTEGER' },
        },
        required: ['document_name', 'notes', 'page_number'],
      },
    },
    atc_red_flags: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          risk_level: {
            type: 'STRING',
            enum: ['HIGH', 'MEDIUM'],
          },
          clause_title: { type: 'STRING' },
          clause_summary: { type: 'STRING' },
          page_number: { type: 'INTEGER' },
        },
        required: ['risk_level', 'clause_title', 'clause_summary', 'page_number'],
      },
    },
  },
  required: [
    'overall_verdict',
    'verdict_summary',
    'bid_summary',
    'emd_exemption_analysis',
    'eligibility_checks',
    'mandatory_documents',
    'atc_red_flags',
  ],
};

function buildUserPrompt(profile: CompanyProfile): string {
  const companyProfileJson = {
    entity_type: profile.entityType,
    average_annual_turnover_lakhs: profile.averageTurnoverLakhs,
    past_experience_years: profile.pastExperienceYears,
    udyam_mse_registered: profile.udyamMseRegistered,
    dpiit_startup: profile.dpiitStartup,
    oem_authorization_available: profile.oemAuthorizationAvailable,
    gem_vendor_assessment_completed: profile.gemVendorAssessmentCompleted,
    udyam_nic_codes_or_category: profile.udyamNicOrCategory?.trim() || null,
  };

  return `Audit ALL attached PDF document(s) against this Company Profile. If a separate Buyer ATC PDF is attached, scan it completely for red flags, overrides, and mandatory documents, and mention "(ATC PDF)" in the clause summary when citing it.

Company Profile:
${JSON.stringify(companyProfileJson, null, 2)}`;
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

export async function analyzePdfWithGemini(params: {
  apiKey: string;
  model: string;
  pdfBase64: string;
  atcPdfBase64?: string;
  profile: CompanyProfile;
}): Promise<AnalysisResult> {
  const { apiKey, model, pdfBase64, atcPdfBase64, profile } = params;
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

  const userParts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [
    { text: 'DOCUMENT 1: Main GeM Bid PDF' },
    {
      inlineData: {
        mimeType: 'application/pdf',
        data: pdfBase64,
      },
    },
  ];

  if (atcPdfBase64) {
    userParts.push(
      {
        text: 'DOCUMENT 2: Separate Buyer Added ATC PDF (overrides standard terms where applicable)',
      },
      {
        inlineData: {
          mimeType: 'application/pdf',
          data: atcPdfBase64,
        },
      }
    );
  }

  userParts.push({
    text: buildUserPrompt(profile),
  });

  const geminiPayload = {
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }],
    },
    contents: [
      {
        role: 'user',
        parts: userParts,
      },
    ],
    generationConfig: {
      temperature: 0.0,
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(geminiPayload),
  });

  const payload = (await response.json()) as GeminiGenerateResponse;

  if (!response.ok) {
    const errMsg = payload?.error?.message || `Gemini API returned HTTP ${response.status}`;
    throw new Error(errMsg);
  }

  const candidate = payload.candidates?.[0];
  const rawText = candidate?.content?.parts?.[0]?.text;

  if (!rawText) {
    const reason = candidate?.finishReason ? ` (finishReason: ${candidate.finishReason})` : '';
    throw new Error(`Gemini API returned an empty response${reason}.`);
  }

  try {
    return JSON.parse(rawText) as AnalysisResult;
  } catch {
    throw new Error('Gemini API returned invalid JSON output.');
  }
}
