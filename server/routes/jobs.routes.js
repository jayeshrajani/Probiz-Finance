const jobs = require('../controllers/jobs.controller');
const careers = require('../controllers/careers.controller');
const { requireAdmin } = require('../middlewares/staffAuth');
const { multipart } = require('../http');

const resume = multipart(['application/pdf'], { visibility: 'private' }).fields([{ name: 'resume', maxCount: 1 }]);

module.exports = (app) => {
    // Public, read-only; must also be listed in PUBLIC_READS (server/routes/index.js).
    app.get('/api/jobs', jobs.listPublic);
    app.get('/api/admin/jobs', requireAdmin, jobs.listAdmin);
    app.post('/api/admin/jobs', requireAdmin, jobs.create);
    app.put('/api/admin/jobs/:id', requireAdmin, jobs.update);
    app.delete('/api/admin/jobs/:id', requireAdmin, jobs.remove);

    // Public application form on /Careers, with an optional PDF resume.
    app.post('/api/careers/apply', careers.prepare, resume, careers.apply);
    app.get('/api/admin/careers/applications', requireAdmin, careers.listApplications);
    app.patch('/api/admin/careers/applications/:id', requireAdmin, careers.updateApplication);
    app.delete('/api/admin/careers/applications/:id', requireAdmin, careers.removeApplication);
};
