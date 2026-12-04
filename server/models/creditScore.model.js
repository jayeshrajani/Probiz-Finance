const mongoose = require('../odm')
const Schema = mongoose.Schema
const ObjectId = Schema.ObjectId

const CreditScoreSchema = new Schema({
  name: {
    type: String,
    required: [true, "please enter user name"]
  },
  // Optional for instant checks (mobile-only accounts); the enquiry form still requires it.
  email: {
    type: String,
    required: false
  },
  mobile_no: {
    type: String,
    required: [true, "please enter mobile_no"]
  },
  message: {
    type: String,
    required: false
  },

  // Surepass credit report pull
  status: {
    type: String,
    enum: ["initiated", "success", "failed", "expired"],
    default: "initiated"
  },
  provider: {
    type: String,
    default: "surepass"
  },
  providerRefId: {
    type: String,
    required: false
  },
  bureau: {
    type: String,
    required: false
  },
  score: {
    type: Number,
    required: false
  },
  band: { type: String, required: false },
  // Summary shown to the customer and staff (flat, so the admin lead page lists it).
  totalAccounts: { type: Number, required: false },
  activeAccounts: { type: Number, required: false },
  overdueAccounts: { type: Number, required: false },
  enquiriesLast6Months: { type: Number, required: false },
  oldestAccountYears: { type: Number, required: false },
  // The PAN is never stored in full: a keyed hash for the 90-day reuse check and a masked form for people.
  panMasked: { type: String, required: false },
  panHash: { type: String, required: false },
  userId: { type: String, required: false },
  leadId: { type: String, required: false },
  consent: { type: Schema.Types.Mixed, required: false },
  fetchedAt: { type: Date, required: false },
  // Score, summary and paid report are kept 90 days, then cleared by the daily cleanup.
  expiresAt: { type: Date, required: false },
  // Paid full report (flat so the admin lead page shows it; reportFile is a private `pf:` PDF).
  reportStatus: { type: String, enum: ["pending", "paid", "ready", "failed"], required: false },
  reportOrderId: { type: String, required: false },
  reportAmount: { type: Number, required: false },
  reportPaidAt: { type: Date, required: false },
  reportFile: { type: String, required: false },
  reportFetchStartedAt: { type: Date, required: false },
  // Name, PAN and date of birth, encrypted, kept only until the paid report is delivered (or 90 days).
  pendingInput: { type: String, required: false },
  reportRaw: {
    type: Schema.Types.Mixed,
    required: false
  },
  reportPdfRaw: {
    type: Schema.Types.Mixed,
    required: false
  },
  errorMessage: {
    type: String,
    required: false
  }
}, {
  timestamps: true
})

module.exports = mongoose.model("CreditScore", CreditScoreSchema)

