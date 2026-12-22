const mongoose = require('../odm');

// Applications sent from /Careers: one of the programmes in lib/careers.js, or a job published from the admin panel.
const careerApplicationSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true },
    programme: { type: String, default: null },
    jobRef: { type: String, default: null },
    jobId: { type: String, default: null },
    appliedFor: { type: String, required: true },
    name: { type: String, required: true },
    mobile: { type: String, required: true },
    city: { type: String, default: null },
    email: { type: String, default: null },
    detail: { type: String, default: null },
    // `pf:` reference to the private PDF, served to admins through signed links.
    resume: { type: String, default: null },
    status: { type: String, default: 'new' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CareerApplication', careerApplicationSchema);
