const router = require('express').Router();
const controller = require('../controllers/creditNote.controller');

router.get('/', controller.getAll);
router.get('/next-number', controller.getNextCreditNoteNo);
router.get('/:id', controller.getById);
router.post('/', controller.create);
router.put('/:id', controller.update);
router.delete('/:id', controller.remove);
router.patch('/:id/payment-status', controller.updatePaymentStatus);

module.exports = router;
