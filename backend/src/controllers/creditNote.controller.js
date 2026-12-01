const creditNoteService = require('../services/creditNote.service');
const ApiResponse = require('../utils/ApiResponse');

const getAll = async (req, res, next) => {
  try {
    const data = await creditNoteService.getAll(req.query);
    res.json(ApiResponse.success(data));
  } catch (error) {
    next(error);
  }
};

const getById = async (req, res, next) => {
  try {
    const data = await creditNoteService.getById(req.params.id);
    res.json(ApiResponse.success(data));
  } catch (error) {
    next(error);
  }
};

const create = async (req, res, next) => {
  try {
    const data = await creditNoteService.create(req.body);
    res.status(201).json(ApiResponse.created(data, 'Credit Note created successfully'));
  } catch (error) {
    next(error);
  }
};

const remove = async (req, res, next) => {
  try {
    await creditNoteService.remove(req.params.id);
    res.json(ApiResponse.success(null, 'Credit Note deleted successfully'));
  } catch (error) {
    next(error);
  }
};

const update = async (req, res, next) => {
  try {
    const data = await creditNoteService.update(req.params.id, req.body);
    res.json(ApiResponse.success(data, 'Credit Note updated successfully'));
  } catch (error) {
    next(error);
  }
};

const updatePaymentStatus = async (req, res, next) => {
  try {
    const data = await creditNoteService.updatePaymentStatus(req.params.id, req.body.paymentStatus);
    res.json(ApiResponse.success(data, 'Payment status updated successfully'));
  } catch (error) {
    next(error);
  }
};

const getNextCreditNoteNo = async (req, res, next) => {
  try {
    const nextNumber = await creditNoteService.getNextCreditNoteNo(req.query.date);
    res.json(ApiResponse.success({ nextCreditNoteNo: nextNumber }));
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAll,
  getById,
  create,
  update,
  remove,
  updatePaymentStatus,
  getNextCreditNoteNo
};
