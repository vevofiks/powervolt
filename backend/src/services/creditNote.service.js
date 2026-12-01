// ─── Credit Note Service ─────────────────────────────────────────
// Handles credit note creation, restocking product quantities, and ledger tracking.
// Uses sequential direct Prisma queries — no interactive transactions.

const prisma = require('../models/prisma');
const ApiError = require('../utils/ApiError');
const { buildPagination } = require('../utils/helpers');
const stockService = require('./stock.service');
const ledgerService = require('./ledger.service');

const isStockLineItem = (item) =>
  item.itemType !== 'SERVICE' && Boolean(item.productId);

const parseItemQuantity = (item, context) => {
  const quantity = Number(item.qty);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw ApiError.badRequest(`Invalid quantity for stock update (${context})`);
  }
  return quantity;
};

/**
 * Increase product stock for returned items when a credit note is created or updated.
 * Uses type: 'RETURN_IN' which increments Product.currentStock.
 */
const restockCreditNoteItems = async (items, creditNoteNo, remark, date) => {
  for (const item of items) {
    if (!isStockLineItem(item)) continue;
    await stockService.recordMovement({
      productId: item.productId,
      type: 'RETURN_IN',
      quantity: parseItemQuantity(item, creditNoteNo),
      reference: creditNoteNo,
      remark: remark || `Credit Note ${creditNoteNo} - Goods Return`,
      date: date ? new Date(date) : new Date(),
    });
  }
};

/**
 * Deduct previously returned product stock if a credit note is deleted or changed.
 */
const revertRestockedItems = async (items, creditNoteNo, remark) => {
  for (const item of items) {
    if (!isStockLineItem(item)) continue;
    await stockService.recordMovement({
      productId: item.productId,
      type: 'SALE_OUT',
      quantity: parseItemQuantity(item, creditNoteNo),
      reference: creditNoteNo,
      remark: remark || `Reverted stock for Credit Note ${creditNoteNo}`,
      date: new Date(),
    });
  }
};

/**
 * Safely resolves or creates a Customer profile and returns a valid customerId or null.
 */
const resolveCustomer = async (customerId, customerName, customerPhone, customerPayload) => {
  let finalCustomerId = (customerId && typeof customerId === 'string' && customerId.trim() !== '') ? customerId.trim() : null;

  if (finalCustomerId) {
    const existing = await prisma.customer.findUnique({ where: { id: finalCustomerId } });
    if (existing) {
      if (customerPayload.name) {
        await prisma.customer.update({ where: { id: finalCustomerId }, data: customerPayload });
      }
      return finalCustomerId;
    }
    finalCustomerId = null;
  }

  if (customerPhone && customerPhone.trim() !== '') {
    const existingByPhone = await prisma.customer.findFirst({ where: { phone: customerPhone.trim() } });
    if (existingByPhone) {
      if (customerPayload.name) {
        await prisma.customer.update({ where: { id: existingByPhone.id }, data: customerPayload });
      }
      return existingByPhone.id;
    }
  }

  if (customerName && customerName.trim() !== '') {
    const newCustomer = await prisma.customer.create({ data: customerPayload });
    return newCustomer.id;
  }

  return null;
};

/**
 * Helper to generate next continuous credit note number globally.
 */
const getNextCreditNoteNo = async (date) => {
  const targetDate = date ? new Date(date) : new Date();
  const year = targetDate.getFullYear();
  const prefix = `PV-CN-${year}/`;

  const existingNotes = await prisma.creditNote.findMany({
    select: { creditNoteNo: true }
  });

  let maxSeq = 0;
  for (const cn of existingNotes) {
    if (!cn.creditNoteNo) continue;
    const match = cn.creditNoteNo.match(/(\d+)$/);
    if (match) {
      const seqNum = parseInt(match[1], 10);
      if (!isNaN(seqNum) && seqNum > maxSeq) {
        maxSeq = seqNum;
      }
    }
  }

  let nextSeq = maxSeq > 0 ? maxSeq + 1 : 1;
  let creditNoteNo = `${prefix}${String(nextSeq).padStart(3, '0')}`;

  let exists = await prisma.creditNote.findUnique({ where: { creditNoteNo } });
  while (exists) {
    nextSeq++;
    creditNoteNo = `${prefix}${String(nextSeq).padStart(3, '0')}`;
    exists = await prisma.creditNote.findUnique({ where: { creditNoteNo } });
  }

  return creditNoteNo;
};

/**
 * Get all credit notes with search and filters.
 */
const getAll = async (query = {}) => {
  const page = parseInt(query.page) || 1;
  const limit = parseInt(query.limit) || 20;
  const skip = (page - 1) * limit;

  const where = {};
  if (query.search) {
    where.OR = [
      { creditNoteNo: { contains: query.search, mode: 'insensitive' } },
      { customerName: { contains: query.search, mode: 'insensitive' } },
      { customerPhone: { contains: query.search, mode: 'insensitive' } },
      { reason: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  if (query.invoiceType) where.invoiceType = query.invoiceType;
  if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
  if (query.salesInvoiceId) where.salesInvoiceId = query.salesInvoiceId;
  if (query.startDate || query.endDate) {
    where.date = {};
    if (query.startDate) where.date.gte = new Date(query.startDate);
    if (query.endDate) where.date.lte = new Date(query.endDate);
  }

  const items = await prisma.creditNote.findMany({
    where,
    include: {
      items: true,
      account: true,
      salesInvoice: { select: { id: true, invoiceNo: true, date: true } }
    },
    orderBy: { date: 'desc' },
    skip,
    take: limit,
  });

  const total = await prisma.creditNote.count({ where });

  return { items, pagination: buildPagination(total, page, limit) };
};

/**
 * Get a single credit note by ID.
 */
const getById = async (id) => {
  const creditNote = await prisma.creditNote.findUnique({
    where: { id },
    include: {
      items: { include: { product: true } },
      account: true,
      customer: true,
      salesInvoice: true
    }
  });
  if (!creditNote) throw ApiError.notFound('Credit Note not found');
  return creditNote;
};

/**
 * Create a new Credit Note.
 * Automatically INCREASES stock quantity for product items (type: RETURN_IN).
 */
const create = async (data) => {
  const {
    invoiceType,
    salesInvoiceId,
    customerId,
    customerName,
    customerPhone,
    customerGstNumber,
    customerAddress1,
    customerAddress2,
    customerCity,
    customerState,
    customerPincode,
    items,
    discount,
    accountId,
    notes,
    reason,
    date,
    paymentStatus
  } = data;

  if (!items || items.length === 0) throw ApiError.badRequest('Credit Note must have at least one item');
  if (!accountId) throw ApiError.badRequest('Payment / Refund account is required');

  const targetDate = date ? new Date(date) : new Date();

  // 1. Generate Credit Note Number
  let creditNoteNo = data.creditNoteNo ? data.creditNoteNo.trim() : null;
  if (!creditNoteNo) {
    creditNoteNo = await getNextCreditNoteNo(targetDate);
  } else {
    const existing = await prisma.creditNote.findUnique({ where: { creditNoteNo } });
    if (existing) {
      throw ApiError.badRequest(`Credit note number "${creditNoteNo}" already exists`);
    }
  }

  // 2. Validate Sales Invoice reference if provided
  let validSalesInvoiceId = null;
  if (salesInvoiceId && typeof salesInvoiceId === 'string' && salesInvoiceId.trim() !== '') {
    const invoiceExists = await prisma.salesInvoice.findUnique({ where: { id: salesInvoiceId.trim() } });
    if (invoiceExists) {
      validSalesInvoiceId = invoiceExists.id;
    }
  }

  // 3. Process Items & Calculate Totals
  let subtotal = 0;
  let taxAmount = 0;
  const noteItems = [];

  for (const item of items) {
    const isService = item.itemType === 'SERVICE';
    let productName = item.productName;
    let hsnCode = item.hsnCode || '';
    let purchasePrice = 0;

    if (!isService && item.productId) {
      const product = await prisma.product.findUnique({ where: { id: item.productId } });
      if (!product) throw ApiError.notFound(`Product not found: ${item.productId}`);
      productName = product.productName;
      hsnCode = product.hsnCode;
      purchasePrice = product.purchasePrice;
    }

    const itemAmount = item.qty * item.rate;
    // 18% GST calculation (matching Sales Invoice)
    const itemTax = itemAmount * 0.18;

    subtotal += itemAmount;
    taxAmount += itemTax;

    noteItems.push({
      productId: isService ? null : item.productId,
      productName,
      hsnCode,
      qty: item.qty,
      rate: item.rate,
      purchasePrice,
      amount: itemAmount,
      itemType: isService ? 'SERVICE' : 'PRODUCT'
    });
  }

  const totalAmount = subtotal + taxAmount - (parseFloat(discount) || 0);
  const finalPaymentStatus = paymentStatus || 'REFUNDED';

  // 4. Create/Update Customer Profile
  const customerPayload = {
    name: customerName,
    phone: customerPhone,
    gstNumber: customerGstNumber,
    address1: customerAddress1,
    address2: customerAddress2,
    city: customerCity,
    state: customerState,
    pincode: customerPincode
  };
  const finalCustomerId = await resolveCustomer(customerId, customerName, customerPhone, customerPayload);

  // 5. Save Credit Note
  const creditNote = await prisma.creditNote.create({
    data: {
      creditNoteNo,
      date: targetDate,
      invoiceType: invoiceType || 'NON_GST',
      salesInvoiceId: validSalesInvoiceId,
      customerId: finalCustomerId,
      customerName,
      customerPhone,
      customerGstNumber,
      customerAddress1,
      customerAddress2,
      customerCity,
      customerState,
      customerPincode,
      subtotal,
      discount: parseFloat(discount) || 0,
      taxAmount,
      totalAmount,
      accountId,
      notes,
      reason: reason || 'Goods Return',
      paymentStatus: finalPaymentStatus,
      items: { create: noteItems }
    },
    include: { items: true }
  });

  // 6. Increase Product Stock (RETURN_IN)
  await restockCreditNoteItems(
    creditNote.items,
    creditNoteNo,
    `Credit Note ${creditNoteNo} return to stock`,
    date
  );

  // 7. Record Ledger Transaction (Debit account for refund)
  if (finalPaymentStatus === 'REFUNDED') {
    await ledgerService.recordTransaction({
      accountId,
      date: date || new Date(),
      referenceNo: creditNoteNo,
      moduleType: 'CREDIT_NOTE',
      description: `Credit Note ${creditNoteNo} refund to ${customerName || 'Customer'}`,
      debit: totalAmount,
      linkedId: creditNote.id
    });
  }

  return creditNote;
};

/**
 * Update an existing Credit Note.
 * Reverts original stock changes, processes updated items, restocks new quantities.
 */
const update = async (id, data) => {
  const originalNote = await prisma.creditNote.findUnique({
    where: { id },
    include: { items: true }
  });
  if (!originalNote) throw ApiError.notFound('Credit Note not found');

  const {
    invoiceType,
    salesInvoiceId,
    customerId,
    customerName,
    customerPhone,
    customerGstNumber,
    customerAddress1,
    customerAddress2,
    customerCity,
    customerState,
    customerPincode,
    items,
    discount,
    accountId,
    notes,
    reason,
    date,
    paymentStatus
  } = data;

  if (!items || items.length === 0) throw ApiError.badRequest('Credit Note must have at least one item');
  if (!accountId) throw ApiError.badRequest('Payment / Refund account is required');

  const targetDate = date ? new Date(date) : originalNote.date;
  const creditNoteNo = originalNote.creditNoteNo;

  // 1. Revert Stock: Remove the previously credited quantities
  await revertRestockedItems(
    originalNote.items,
    creditNoteNo,
    `Reverted stock for edited Credit Note ${creditNoteNo}`
  );

  // 2. Revert Ledger Transaction if original was REFUNDED
  if (originalNote.paymentStatus === 'REFUNDED') {
    await ledgerService.recordTransaction({
      accountId: originalNote.accountId,
      date: new Date(),
      referenceNo: `REV-${creditNoteNo}`,
      moduleType: 'ADJUSTMENT',
      description: `Reverted ledger debit for edited Credit Note ${creditNoteNo}`,
      credit: originalNote.totalAmount, // Credit back into account
      linkedId: originalNote.id
    });
  }

  // 3. Delete original items
  await prisma.creditNoteItem.deleteMany({
    where: { creditNoteId: id }
  });

  // 4. Process new items
  let subtotal = 0;
  let taxAmount = 0;
  const noteItems = [];

  for (const item of items) {
    const isService = item.itemType === 'SERVICE';
    let productName = item.productName;
    let hsnCode = item.hsnCode || '';
    let purchasePrice = 0;

    if (!isService && item.productId) {
      const product = await prisma.product.findUnique({ where: { id: item.productId } });
      if (!product) throw ApiError.notFound(`Product not found: ${item.productId}`);
      productName = product.productName;
      hsnCode = product.hsnCode;
      purchasePrice = product.purchasePrice;
    }

    const itemAmount = item.qty * item.rate;
    const itemTax = itemAmount * 0.18;

    subtotal += itemAmount;
    taxAmount += itemTax;

    noteItems.push({
      productId: isService ? null : item.productId,
      productName,
      hsnCode,
      qty: item.qty,
      rate: item.rate,
      purchasePrice,
      amount: itemAmount,
      itemType: isService ? 'SERVICE' : 'PRODUCT'
    });
  }

  const totalAmount = subtotal + taxAmount - (parseFloat(discount) || 0);
  const finalPaymentStatus = paymentStatus || 'REFUNDED';

  // 5. Record new Ledger Transaction if new status is REFUNDED
  if (finalPaymentStatus === 'REFUNDED') {
    await ledgerService.recordTransaction({
      accountId,
      date: date || new Date(),
      referenceNo: creditNoteNo,
      moduleType: 'CREDIT_NOTE',
      description: `Credit Note ${creditNoteNo} (Edited) refund to ${customerName || 'Customer'}`,
      debit: totalAmount,
      linkedId: id
    });
  }

  // 6. Update Customer Profile
  const customerPayload = {
    name: customerName,
    phone: customerPhone,
    gstNumber: customerGstNumber,
    address1: customerAddress1,
    address2: customerAddress2,
    city: customerCity,
    state: customerState,
    pincode: customerPincode
  };
  const finalCustomerId = await resolveCustomer(customerId, customerName, customerPhone, customerPayload);

  // 7. Save updated Credit Note
  const updatedNote = await prisma.creditNote.update({
    where: { id },
    data: {
      date: targetDate,
      invoiceType: invoiceType || 'NON_GST',
      salesInvoiceId: salesInvoiceId || originalNote.salesInvoiceId,
      customerId: finalCustomerId,
      customerName,
      customerPhone,
      customerGstNumber,
      customerAddress1,
      customerAddress2,
      customerCity,
      customerState,
      customerPincode,
      subtotal,
      discount: parseFloat(discount) || 0,
      taxAmount,
      totalAmount,
      accountId,
      notes,
      reason: reason || originalNote.reason,
      paymentStatus: finalPaymentStatus,
      items: { create: noteItems }
    },
    include: { items: true }
  });

  // 8. Re-apply stock increase with new items
  await restockCreditNoteItems(
    updatedNote.items,
    creditNoteNo,
    `Credit Note ${creditNoteNo} (Edited) return to stock`,
    date
  );

  return updatedNote;
};

/**
 * Remove a credit note — reverts stock increase and ledger.
 */
const remove = async (id) => {
  const creditNote = await prisma.creditNote.findUnique({
    where: { id },
    include: { items: true }
  });
  if (!creditNote) throw ApiError.notFound('Credit Note not found');

  // 1. Revert product quantities (deduct what was returned)
  await revertRestockedItems(
    creditNote.items,
    creditNote.creditNoteNo,
    `Reverted stock for deleted Credit Note ${creditNote.creditNoteNo}`
  );

  // 2. Revert Ledger if refunded (Credit money back into account)
  if (creditNote.paymentStatus === 'REFUNDED') {
    await ledgerService.recordTransaction({
      accountId: creditNote.accountId,
      date: new Date(),
      referenceNo: `REV-${creditNote.creditNoteNo}`,
      moduleType: 'ADJUSTMENT',
      description: `Reverted refund for deleted Credit Note ${creditNote.creditNoteNo}`,
      credit: creditNote.totalAmount,
      linkedId: creditNote.id
    });
  }

  // 3. Delete Credit Note (cascade deletes items)
  await prisma.creditNote.delete({ where: { id } });
  return true;
};

const updatePaymentStatus = async (id, status) => {
  const note = await prisma.creditNote.findUnique({ where: { id } });
  if (!note) throw ApiError.notFound('Credit Note not found');

  if (note.paymentStatus === status) return note;

  const updated = await prisma.creditNote.update({
    where: { id },
    data: { paymentStatus: status }
  });

  if (status === 'REFUNDED' && note.paymentStatus !== 'REFUNDED') {
    await ledgerService.recordTransaction({
      accountId: note.accountId,
      date: new Date(),
      referenceNo: note.creditNoteNo,
      moduleType: 'CREDIT_NOTE',
      description: `Credit Note ${note.creditNoteNo} (Marked Refunded)`,
      debit: note.totalAmount,
      linkedId: note.id
    });
  } else if (status !== 'REFUNDED' && note.paymentStatus === 'REFUNDED') {
    await ledgerService.recordTransaction({
      accountId: note.accountId,
      date: new Date(),
      referenceNo: `REV-${note.creditNoteNo}`,
      moduleType: 'ADJUSTMENT',
      description: `Reverted refund for Credit Note ${note.creditNoteNo}`,
      credit: note.totalAmount,
      linkedId: note.id
    });
  }

  return updated;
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
