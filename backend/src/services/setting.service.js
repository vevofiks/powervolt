const prisma = require('../models/prisma');
const ApiError = require('../utils/ApiError');

const get = async () => {
  let settings = await prisma.setting.findFirst();
  if (!settings) {
    settings = await prisma.setting.create({
      data: { companyName: 'Power Volt' },
    });
  }
  return settings;
};

const update = async (data) => {
  const current = await get();
  return await prisma.setting.update({
    where: { id: current.id },
    data,
  });
};

/**
 * Exports a complete, relational JSON snapshot of every table in the active database.
 */
const exportBackup = async () => {
  const settings = await prisma.setting.findMany();
  const accounts = await prisma.account.findMany();
  const customers = await prisma.customer.findMany();
  const vendors = await prisma.vendor.findMany();
  const products = await prisma.product.findMany();
  const workers = await prisma.worker.findMany();
  const workSites = await prisma.workSite.findMany();
  const siteWorkers = await prisma.siteWorker.findMany();
  const siteWorkEntries = await prisma.siteWorkEntry.findMany();
  const workerAllowances = await prisma.workerAllowance.findMany();
  const workerDeductions = await prisma.workerDeduction.findMany();
  const salesInvoices = await prisma.salesInvoice.findMany({ include: { items: true } });
  const purchaseBills = await prisma.purchaseBill.findMany({ include: { items: true } });
  const serviceInvoices = await prisma.serviceInvoice.findMany({ include: { items: true } });
  const creditNotes = await prisma.creditNote.findMany({ include: { items: true } });
  const expenses = await prisma.expense.findMany({ include: { items: true } });
  const salaryPayments = await prisma.salaryPayment.findMany();
  const stockHistory = await prisma.stockHistory.findMany();
  const ledgerTransactions = await prisma.ledgerTransaction.findMany();

  return {
    version: '2.0',
    exportDate: new Date().toISOString(),
    data: {
      settings,
      accounts,
      customers,
      vendors,
      products,
      workers,
      workSites,
      siteWorkers,
      siteWorkEntries,
      workerAllowances,
      workerDeductions,
      salesInvoices,
      purchaseBills,
      serviceInvoices,
      creditNotes,
      expenses,
      salaryPayments,
      stockHistory,
      ledgerTransactions,
    },
  };
};

const ensureUniqueField = async (modelName, field, value, suffix = 'BK') => {
  if (!value) return value;
  const taken = await prisma[modelName].findFirst({ where: { [field]: value }, select: { id: true } });
  if (!taken) return value;

  let i = 1;
  let candidate = `${value}-${suffix}`;
  while (await prisma[modelName].findFirst({ where: { [field]: candidate }, select: { id: true } })) {
    i += 1;
    candidate = `${value}-${suffix}${i}`;
  }
  return candidate;
};

/**
 * Restores a JSON backup snapshot into the active database (and dual-writes when online).
 * Deduplicates by UUID (`id`) and auto-renames unique field collisions so existing records never clash.
 */
const restoreBackup = async (backupPayload) => {
  const data = backupPayload?.data;
  if (!data || typeof data !== 'object') {
    throw ApiError.badRequest('Invalid backup file format. Expected { version, data }.');
  }

  const stats = {
    inserted: {},
    skipped: 0,
    renamedConflicts: 0,
  };

  const count = (k) => {
    stats.inserted[k] = (stats.inserted[k] || 0) + 1;
  };

  // 1. Settings
  if (Array.isArray(data.settings) && data.settings.length > 0) {
    const existingCount = await prisma.setting.count();
    if (existingCount === 0) {
      for (const row of data.settings) {
        await prisma.setting.create({ data: row });
        count('settings');
      }
    }
  }

  // 2. Accounts
  const newlyCreatedAccounts = new Set();
  for (const row of data.accounts || []) {
    const exists = await prisma.account.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    let panCardNumber = row.panCardNumber;
    if (panCardNumber) {
      const taken = await prisma.account.findFirst({ where: { panCardNumber }, select: { id: true } });
      if (taken) { panCardNumber = null; stats.renamedConflicts += 1; }
    }
    await prisma.account.create({ data: { ...row, panCardNumber } });
    newlyCreatedAccounts.add(row.id);
    count('accounts');
  }

  // 3. Customers & Vendors
  for (const row of data.customers || []) {
    const exists = await prisma.customer.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.customer.create({ data: row });
    count('customers');
  }

  for (const row of data.vendors || []) {
    const exists = await prisma.vendor.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.vendor.create({ data: row });
    count('vendors');
  }

  // 4. Products
  const newlyCreatedProducts = new Set();
  for (const row of data.products || []) {
    const exists = await prisma.product.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    let sku = row.sku;
    if (sku) {
      const resolved = await ensureUniqueField('product', 'sku', sku);
      if (resolved !== sku) stats.renamedConflicts += 1;
      sku = resolved;
    }
    await prisma.product.create({ data: { ...row, sku } });
    newlyCreatedProducts.add(row.id);
    count('products');
  }

  // 5. Workers & WorkSites
  for (const row of data.workers || []) {
    const exists = await prisma.worker.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.worker.create({ data: row });
    count('workers');
  }

  for (const row of data.workSites || []) {
    const exists = await prisma.workSite.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.workSite.create({ data: row });
    count('workSites');
  }

  for (const row of data.siteWorkers || []) {
    const exists = await prisma.siteWorker.findFirst({
      where: { OR: [{ id: row.id }, { workSiteId: row.workSiteId, workerId: row.workerId }] },
      select: { id: true },
    });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.siteWorker.create({ data: row });
    count('siteWorkers');
  }

  for (const row of data.siteWorkEntries || []) {
    const exists = await prisma.siteWorkEntry.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.siteWorkEntry.create({ data: row });
    count('siteWorkEntries');
  }

  for (const row of data.workerAllowances || []) {
    const exists = await prisma.workerAllowance.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.workerAllowance.create({ data: row });
    count('workerAllowances');
  }

  for (const row of data.workerDeductions || []) {
    const exists = await prisma.workerDeduction.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.workerDeduction.create({ data: row });
    count('workerDeductions');
  }

  // 6. Invoices, Bills, Credit Notes, Expenses
  const stripFk = (arr = [], fk) => arr.map(({ [fk]: _removed, ...rest }) => rest);

  for (const row of data.salesInvoices || []) {
    const exists = await prisma.salesInvoice.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items = [], ...header } = row;
    const invoiceNo = await ensureUniqueField('salesInvoice', 'invoiceNo', header.invoiceNo);
    if (invoiceNo !== header.invoiceNo) stats.renamedConflicts += 1;
    await prisma.salesInvoice.create({ data: { ...header, invoiceNo, items: { create: stripFk(items, 'invoiceId') } } });
    count('salesInvoices');
  }

  for (const row of data.purchaseBills || []) {
    const exists = await prisma.purchaseBill.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items = [], ...header } = row;
    const billNo = await ensureUniqueField('purchaseBill', 'billNo', header.billNo);
    if (billNo !== header.billNo) stats.renamedConflicts += 1;
    await prisma.purchaseBill.create({ data: { ...header, billNo, items: { create: stripFk(items, 'billId') } } });
    count('purchaseBills');
  }

  for (const row of data.serviceInvoices || []) {
    const exists = await prisma.serviceInvoice.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items = [], ...header } = row;
    const invoiceNo = await ensureUniqueField('serviceInvoice', 'invoiceNo', header.invoiceNo);
    if (invoiceNo !== header.invoiceNo) stats.renamedConflicts += 1;
    await prisma.serviceInvoice.create({ data: { ...header, invoiceNo, items: { create: stripFk(items, 'serviceInvoiceId') } } });
    count('serviceInvoices');
  }

  for (const row of data.creditNotes || []) {
    const exists = await prisma.creditNote.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items = [], ...header } = row;
    const creditNoteNo = await ensureUniqueField('creditNote', 'creditNoteNo', header.creditNoteNo);
    if (creditNoteNo !== header.creditNoteNo) stats.renamedConflicts += 1;
    await prisma.creditNote.create({ data: { ...header, creditNoteNo, items: { create: stripFk(items, 'creditNoteId') } } });
    count('creditNotes');
  }

  for (const row of data.expenses || []) {
    const exists = await prisma.expense.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items = [], ...header } = row;
    await prisma.expense.create({ data: { ...header, items: { create: stripFk(items, 'expenseId') } } });
    count('expenses');
  }

  for (const row of data.salaryPayments || []) {
    const exists = await prisma.salaryPayment.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    let expenseId = row.expenseId;
    if (expenseId) {
      const taken = await prisma.salaryPayment.findFirst({ where: { expenseId }, select: { id: true } });
      if (taken) expenseId = null;
    }
    await prisma.salaryPayment.create({ data: { ...row, expenseId } });
    count('salaryPayments');
  }

  // 7. Stock History & Ledger
  const outStockTypes = new Set(['SALE_OUT', 'DAMAGE_OUT']);
  for (const row of data.stockHistory || []) {
    const exists = await prisma.stockHistory.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.stockHistory.create({ data: row });
    if (!newlyCreatedProducts.has(row.productId)) {
      const delta = outStockTypes.has(row.type) ? -Math.abs(row.quantity) : Math.abs(row.quantity);
      await prisma.product.update({
        where: { id: row.productId },
        data: { currentStock: { increment: delta } },
      }).catch(() => {});
    }
    count('stockHistory');
  }

  for (const row of data.ledgerTransactions || []) {
    const exists = await prisma.ledgerTransaction.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await prisma.ledgerTransaction.create({ data: row });
    if (!newlyCreatedAccounts.has(row.accountId)) {
      const delta = (row.credit || 0) - (row.debit || 0);
      if (delta !== 0) {
        await prisma.account.update({
          where: { id: row.accountId },
          data: { currentBalance: { increment: delta } },
        }).catch(() => {});
      }
    }
    count('ledgerTransactions');
  }

  return stats;
};

module.exports = { get, update, exportBackup, restoreBackup };
