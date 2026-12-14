const mongoose = require('../odm');
const Schema = mongoose.Schema;

// One record (_id "lead_alerts"): who receives new-lead alert emails. Admin-only, never sent to the website.
const alertSettingsSchema = new Schema({
  emails: [String],
  updatedBy: { type: String, default: null },
  updatedByName: { type: String, default: null },
}, {
  timestamps: true,
});

module.exports = mongoose.model('AlertSettings', alertSettingsSchema);
