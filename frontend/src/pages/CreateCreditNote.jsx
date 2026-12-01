import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import PageHeader from '../components/ui/PageHeader';
import Card from '../components/ui/Card';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import Modal from '../components/ui/Modal';
import CustomerForm from '../components/customers/CustomerForm';
import CustomerSearchInput from '../components/customers/CustomerSearchInput';
import ProductForm from '../components/products/ProductForm';
import ProductSearchInput from '../components/products/ProductSearchInput';
import { productApi } from '../api/products';
import { accountApi } from '../api/accounts';
import { salesInvoiceApi } from '../api/salesInvoices';
import { creditNoteApi } from '../api/creditNotes';
import {
  HiOutlinePlus,
  HiOutlineTrash,
  HiOutlineSave,
  HiOutlineArrowLeft,
  HiOutlineUserAdd,
  HiOutlineCube,
  HiOutlineInformationCircle
} from 'react-icons/hi';
import './CreateSalesInvoice.css';

export default function CreateCreditNote() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEditMode = !!id;

  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [recentInvoices, setRecentInvoices] = useState([]);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productModalIndex, setProductModalIndex] = useState(null);
  const [productSubmitting, setProductSubmitting] = useState(false);
  const [nextCreditNoteNo, setNextCreditNoteNo] = useState('');

  const [creditNote, setCreditNote] = useState({
    invoiceType: 'GST',
    salesInvoiceId: '',
    customerId: '',
    customerName: '',
    customerPhone: '',
    customerGstNumber: '',
    customerAddress1: '',
    customerAddress2: '',
    customerCity: '',
    customerState: '',
    customerPincode: '',
    reason: 'Goods Returned',
    items: [{ itemType: 'PRODUCT', productId: '', productName: '', hsnCode: '', qty: 1, rate: 0, amount: 0, currentStock: null }],
    discount: 0,
    accountId: '',
    notes: '',
    date: new Date().toISOString().split('T')[0],
    paymentStatus: 'REFUNDED'
  });

  // Fetch next continuous credit note number
  useEffect(() => {
    if (isEditMode) return;
    creditNoteApi.getNextCreditNoteNo(creditNote.date)
      .then(res => setNextCreditNoteNo(res.data?.nextCreditNoteNo || ''))
      .catch(() => {});
  }, [creditNote.date, isEditMode]);

  // Load recent sales invoices for linking
  useEffect(() => {
    salesInvoiceApi.getAll({ limit: 50 })
      .then(res => setRecentInvoices(res.data?.items || []))
      .catch(() => {});
  }, []);

  const initData = useCallback(async () => {
    setLoading(true);
    try {
      const accountsRes = await accountApi.getAll();
      const accountsList = accountsRes.data?.items || [];
      setAccounts(accountsList);

      if (isEditMode) {
        const res = await creditNoteApi.getById(id);
        const data = res.data;
        setNextCreditNoteNo(data.creditNoteNo || '');
        setCreditNote({
          invoiceType: data.invoiceType || 'GST',
          salesInvoiceId: data.salesInvoiceId || '',
          customerId: data.customerId || '',
          customerName: data.customerName || '',
          customerPhone: data.customerPhone || '',
          customerGstNumber: data.customerGstNumber || '',
          customerAddress1: data.customerAddress1 || '',
          customerAddress2: data.customerAddress2 || '',
          customerCity: data.customerCity || '',
          customerState: data.customerState || '',
          customerPincode: data.customerPincode || '',
          reason: data.reason || 'Goods Returned',
          items: data.items.map(item => ({
            id: item.id,
            itemType: item.itemType || 'PRODUCT',
            productId: item.productId || '',
            productName: item.productName || '',
            hsnCode: item.hsnCode || '',
            qty: item.qty || 1,
            rate: item.rate || 0,
            amount: item.amount || 0,
            currentStock: item.product?.currentStock ?? null
          })),
          discount: data.discount || 0,
          accountId: data.accountId || '',
          notes: data.notes || '',
          date: new Date(data.date).toISOString().split('T')[0],
          paymentStatus: data.paymentStatus || 'REFUNDED'
        });
      } else {
        if (accountsList.length > 0) {
          setCreditNote(prev => ({ ...prev, accountId: accountsList[0].id }));
        }
      }
    } catch (err) {
      toast.error('Failed to load credit note details');
      navigate('/admin/credit-notes');
    } finally {
      setLoading(false);
    }
  }, [id, isEditMode, navigate]);

  useEffect(() => {
    initData();
  }, [initData]);

  // ─── Link to an Existing Sales Invoice ─────────────────────────
  const handleSelectSalesInvoice = (invId) => {
    setCreditNote(prev => ({ ...prev, salesInvoiceId: invId }));
    if (!invId) return;

    const matched = recentInvoices.find(inv => inv.id === invId);
    if (!matched) return;

    // Auto-populate customer details from the invoice
    setCreditNote(prev => ({
      ...prev,
      customerId: matched.customerId || prev.customerId,
      customerName: matched.customerName || prev.customerName,
      customerPhone: matched.customerPhone || prev.customerPhone,
      customerGstNumber: matched.customerGstNumber || prev.customerGstNumber,
      customerAddress1: matched.customerAddress1 || prev.customerAddress1,
      customerAddress2: matched.customerAddress2 || prev.customerAddress2,
      customerCity: matched.customerCity || prev.customerCity,
      customerState: matched.customerState || prev.customerState,
      customerPincode: matched.customerPincode || prev.customerPincode,
      invoiceType: matched.invoiceType || prev.invoiceType,
    }));

    // If no items have been added or only default empty item, load invoice items
    if (matched.items && matched.items.length > 0) {
      const isCurrentlyEmpty = creditNote.items.length === 1 && !creditNote.items[0].productName;
      if (isCurrentlyEmpty || window.confirm('Import items from this sales invoice?')) {
        setCreditNote(prev => ({
          ...prev,
          items: matched.items.map(item => ({
            itemType: item.itemType || 'PRODUCT',
            productId: item.productId || '',
            productName: item.productName || '',
            hsnCode: item.hsnCode || '',
            qty: item.qty || 1,
            rate: item.rate || 0,
            amount: (item.qty || 1) * (item.rate || 0),
            currentStock: null
          }))
        }));
      }
    }
  };

  // ─── Customer Selection ───────────────────────────────────────
  const handleCustomerInputChange = (val) => {
    setCreditNote(prev => ({ ...prev, customerName: val, customerId: '' }));
  };

  const selectCustomer = (cust) => {
    setCreditNote(prev => ({
      ...prev,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone || '',
      customerGstNumber: cust.gstNumber || '',
      customerAddress1: cust.address1 || '',
      customerAddress2: cust.address2 || '',
      customerCity: cust.city || '',
      customerState: cust.state || '',
      customerPincode: cust.pincode || '',
    }));
  };

  const handleAddNewCustomer = (custData) => {
    setCreditNote(prev => ({
      ...prev,
      customerId: '',
      customerName: custData.name,
      customerPhone: custData.phone,
      customerGstNumber: custData.gstNumber,
      customerAddress1: custData.address1,
      customerAddress2: custData.address2,
      customerCity: custData.city,
      customerState: custData.state,
      customerPincode: custData.pincode,
    }));
    setIsCustomerModalOpen(false);
    toast.success('Customer details filled');
  };

  // ─── Product Selection ────────────────────────────────────────
  const handleProductInputChange = (index, value) => {
    const newItems = [...creditNote.items];
    newItems[index].productName = value;
    if (newItems[index].productId) {
      newItems[index].productId = '';
      newItems[index].currentStock = null;
    }
    setCreditNote(prev => ({ ...prev, items: newItems }));
  };

  const selectProduct = (index, product) => {
    const newItems = [...creditNote.items];
    newItems[index] = {
      ...newItems[index],
      productId: product.id,
      productName: product.productName,
      hsnCode: product.hsnCode || '',
      rate: product.salePrice,
      amount: product.salePrice * newItems[index].qty,
      currentStock: product.currentStock
    };
    setCreditNote(prev => ({ ...prev, items: newItems }));
  };

  const toggleItemType = (index, newType) => {
    const newItems = [...creditNote.items];
    newItems[index] = {
      ...newItems[index],
      itemType: newType,
      productId: '',
      productName: '',
      hsnCode: '',
      rate: 0,
      qty: newItems[index].qty || 1,
      amount: 0,
      currentStock: null
    };
    setCreditNote(prev => ({ ...prev, items: newItems }));
  };

  // ─── Quick Add Product ────────────────────────────────────────
  const openProductModal = (index) => {
    setProductModalIndex(index);
    setIsProductModalOpen(true);
  };

  const handleQuickAddProduct = async (productData) => {
    setProductSubmitting(true);
    try {
      const res = await productApi.create(productData);
      const newProduct = res.data;

      if (productModalIndex !== null) {
        const newItems = [...creditNote.items];
        newItems[productModalIndex] = {
          ...newItems[productModalIndex],
          productId: newProduct.id,
          productName: newProduct.productName,
          hsnCode: newProduct.hsnCode || '',
          rate: newProduct.salePrice,
          amount: newProduct.salePrice * newItems[productModalIndex].qty,
          currentStock: newProduct.currentStock
        };
        setCreditNote(prev => ({ ...prev, items: newItems }));
      }
      setIsProductModalOpen(false);
      toast.success(`Product "${newProduct.productName}" created and selected`);
    } catch (err) {
      toast.error(err.message || 'Failed to create product');
    } finally {
      setProductSubmitting(false);
    }
  };

  // ─── Line Items Management ────────────────────────────────────
  const addItem = () => {
    setCreditNote(prev => ({
      ...prev,
      items: [
        ...prev.items,
        { itemType: 'PRODUCT', productId: '', productName: '', hsnCode: '', qty: 1, rate: 0, amount: 0, currentStock: null }
      ]
    }));
  };

  const removeItem = (index) => {
    if (creditNote.items.length === 1) {
      return toast.error('Credit note must have at least one line item');
    }
    const newItems = creditNote.items.filter((_, i) => i !== index);
    setCreditNote(prev => ({ ...prev, items: newItems }));
  };

  const handleItemChange = (index, field, value) => {
    const newItems = [...creditNote.items];
    newItems[index][field] = value;
    if (field === 'qty' || field === 'rate') {
      const q = parseFloat(newItems[index].qty) || 0;
      const r = parseFloat(newItems[index].rate) || 0;
      newItems[index].amount = q * r;
    }
    setCreditNote(prev => ({ ...prev, items: newItems }));
  };

  // Calculations
  const subtotal = creditNote.items.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
  const taxAmount = subtotal * 0.18;
  const totalAmount = subtotal + taxAmount - (parseFloat(creditNote.discount) || 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!creditNote.customerName) return toast.error('Customer Name is required');
    if (!creditNote.accountId) return toast.error('Please select a payment/refund account');

    for (let i = 0; i < creditNote.items.length; i++) {
      const item = creditNote.items[i];
      if (item.itemType === 'PRODUCT' && !item.productId) {
        return toast.error(`Row ${i + 1}: Please select a product from the dropdown`);
      }
      if (item.itemType === 'SERVICE' && !item.productName?.trim()) {
        return toast.error(`Row ${i + 1}: Please enter a description`);
      }
      if (!item.qty || item.qty <= 0) {
        return toast.error(`Row ${i + 1}: Quantity must be greater than 0`);
      }
    }

    setLoading(true);
    try {
      if (isEditMode) {
        await creditNoteApi.update(id, creditNote);
        toast.success('Credit Note updated successfully. Stock adjusted.');
      } else {
        await creditNoteApi.create(creditNote);
        toast.success('Credit Note created successfully! Product quantities returned to stock.');
      }
      navigate('/admin/credit-notes');
    } catch (err) {
      toast.error(err.message || 'Failed to save credit note');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-wrapper create-invoice">
      <PageHeader
        title={isEditMode ? 'Edit Credit Note' : 'Create Credit Note'}
        subtitle={isEditMode ? 'Modify credit note details, stock return will be synchronized' : 'Issue a credit note to customer — products will be automatically added back to stock'}
        actionLabel="Back to Credit Notes"
        actionIcon={HiOutlineArrowLeft}
        onAction={() => navigate('/admin/credit-notes')}
      />

      {/* Stock Notice Banner */}
      <div style={{
        background: '#ecfdf5',
        border: '1px solid #a7f3d0',
        borderRadius: '8px',
        padding: '12px 16px',
        marginBottom: '20px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        color: '#065f46'
      }}>
        <HiOutlineInformationCircle size={22} style={{ flexShrink: 0 }} />
        <span style={{ fontSize: '14px', fontWeight: 500 }}>
          <strong>Automatic Inventory Restock:</strong> When this Credit Note is created, each product line item will immediately increase the product's current stock quantity (recorded as <code>RETURN_IN</code>).
        </span>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="invoice-grid">
          {/* Customer & Credit Note Header */}
          <Card className="invoice-section-card">
            <h3 className="section-title">Credit Note & Customer Information</h3>
            <div className="form-grid-3">
              <Input
                label="Credit Note Number"
                value={nextCreditNoteNo || 'Auto-generated (PV-CN-...)'}
                disabled
              />
              <Input
                type="date"
                label="Date"
                value={creditNote.date}
                onChange={(e) => setCreditNote(prev => ({ ...prev, date: e.target.value }))}
                required
              />
              <Select
                label="Reason for Credit Note"
                value={creditNote.reason}
                onChange={(e) => setCreditNote(prev => ({ ...prev, reason: e.target.value }))}
                options={[
                  { value: 'Goods Returned', label: 'Goods Returned by Customer' },
                  { value: 'Defective / Damaged', label: 'Defective or Damaged Product' },
                  { value: 'Price Correction', label: 'Price Correction / Overbilling' },
                  { value: 'Discount After Sale', label: 'Post-Sale Discount / Rebate' },
                  { value: 'Order Cancelled', label: 'Order Cancelled' },
                  { value: 'Other', label: 'Other Reason' },
                ]}
              />
            </div>

            <div className="form-grid-2" style={{ marginTop: '12px' }}>
              <Select
                label="Reference Sales Invoice (Optional)"
                value={creditNote.salesInvoiceId}
                onChange={(e) => handleSelectSalesInvoice(e.target.value)}
                options={[
                  { value: '', label: '-- Direct Credit Note (No Sales Invoice) --' },
                  ...recentInvoices.map(inv => ({
                    value: inv.id,
                    label: `${inv.invoiceNo} - ${inv.customerName || 'Walk-in'} (₹${inv.totalAmount})`
                  }))
                ]}
              />
              <Select
                label="Invoice Type"
                value={creditNote.invoiceType}
                onChange={(e) => setCreditNote(prev => ({ ...prev, invoiceType: e.target.value }))}
                options={[
                  { value: 'GST', label: 'GST (18% CGST/SGST)' },
                  { value: 'NON_GST', label: 'Non-GST' },
                ]}
              />
            </div>

            {/* Customer Search & Quick Add */}
            <div style={{ marginTop: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label className="input-label" style={{ margin: 0 }}>Customer Search / Walk-in</label>
                <button
                  type="button"
                  onClick={() => setIsCustomerModalOpen(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    color: '#2563eb',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                >
                  <HiOutlineUserAdd size={16} /> Quick Add Customer
                </button>
              </div>

              <CustomerSearchInput
                value={creditNote.customerName}
                onChange={handleCustomerInputChange}
                onSelect={selectCustomer}
                placeholder="Type customer name or phone to search..."
              />
            </div>

            <div className="form-grid-3" style={{ marginTop: '12px' }}>
              <Input
                label="Phone Number"
                value={creditNote.customerPhone}
                onChange={(e) => setCreditNote(prev => ({ ...prev, customerPhone: e.target.value }))}
                placeholder="Phone number"
              />
              <Input
                label="GSTIN"
                value={creditNote.customerGstNumber}
                onChange={(e) => setCreditNote(prev => ({ ...prev, customerGstNumber: e.target.value }))}
                placeholder="GSTIN"
              />
              <Input
                label="City / State"
                value={creditNote.customerCity ? `${creditNote.customerCity}, ${creditNote.customerState || 'Kerala'}` : ''}
                onChange={(e) => setCreditNote(prev => ({ ...prev, customerCity: e.target.value }))}
                placeholder="City"
              />
            </div>
          </Card>

          {/* Line Items Table */}
          <Card className="invoice-section-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 className="section-title" style={{ margin: 0 }}>Returned Items & Products</h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#6b7280' }}>
                  Product lines will be restocked automatically.
                </p>
              </div>
              <Button type="button" variant="secondary" onClick={addItem} icon={HiOutlinePlus}>
                Add Line Item
              </Button>
            </div>

            <div className="table-responsive">
              <table className="items-edit-table">
                <thead>
                  <tr>
                    <th style={{ width: '10%' }}>Type</th>
                    <th style={{ width: '38%' }}>Product / Description</th>
                    <th style={{ width: '12%' }}>HSN</th>
                    <th style={{ width: '12%' }}>Return Qty</th>
                    <th style={{ width: '13%' }}>Rate (₹)</th>
                    <th style={{ width: '13%' }}>Amount (₹)</th>
                    <th style={{ width: '2%' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {creditNote.items.map((item, index) => (
                    <tr key={index}>
                      <td>
                        <select
                          value={item.itemType}
                          onChange={(e) => toggleItemType(index, e.target.value)}
                          className="item-type-select"
                        >
                          <option value="PRODUCT">Product</option>
                          <option value="SERVICE">Service</option>
                        </select>
                      </td>
                      <td>
                        {item.itemType === 'PRODUCT' ? (
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <div style={{ flex: 1 }}>
                                <ProductSearchInput
                                  value={item.productName}
                                  onChange={(val) => handleProductInputChange(index, val)}
                                  onSelect={(prod) => selectProduct(index, prod)}
                                  placeholder="Search product..."
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => openProductModal(index)}
                                title="Add new product"
                                style={{
                                  padding: '6px 8px',
                                  background: '#f3f4f6',
                                  border: '1px solid #d1d5db',
                                  borderRadius: '6px',
                                  cursor: 'pointer'
                                }}
                              >
                                <HiOutlineCube size={16} />
                              </button>
                            </div>
                            {item.currentStock !== null && (
                              <div style={{ fontSize: '11px', color: '#059669', marginTop: '3px' }}>
                                Current Stock: <strong>{item.currentStock}</strong> &rarr; Stock after return: <strong>{item.currentStock + (parseFloat(item.qty) || 0)}</strong>
                              </div>
                            )}
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={item.productName}
                            onChange={(e) => handleProductInputChange(index, e.target.value)}
                            placeholder="Service/Correction description"
                            className="input-field"
                          />
                        )}
                      </td>
                      <td>
                        <input
                          type="text"
                          value={item.hsnCode}
                          onChange={(e) => handleItemChange(index, 'hsnCode', e.target.value)}
                          placeholder="HSN"
                          className="input-field"
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={item.qty}
                          onChange={(e) => handleItemChange(index, 'qty', e.target.value)}
                          className="input-field text-right"
                          required
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.rate}
                          onChange={(e) => handleItemChange(index, 'rate', e.target.value)}
                          className="input-field text-right"
                          required
                        />
                      </td>
                      <td className="text-right" style={{ fontWeight: 600 }}>
                        ₹{item.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="text-center">
                        <button
                          type="button"
                          onClick={() => removeItem(index)}
                          className="trash-btn"
                          title="Remove item"
                        >
                          <HiOutlineTrash size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Account, Totals & Payment */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1.2fr 1fr',
              gap: '24px',
              marginTop: '24px',
              paddingTop: '20px',
              borderTop: '1px solid #e5e7eb'
            }}>
              <div>
                <div className="form-grid-2">
                  <Select
                    label="Refund / Account"
                    value={creditNote.accountId}
                    onChange={(e) => setCreditNote(prev => ({ ...prev, accountId: e.target.value }))}
                    options={accounts.map(acc => ({
                      value: acc.id,
                      label: `${acc.accountName} (Balance: ₹${acc.currentBalance.toLocaleString('en-IN')})`
                    }))}
                    required
                  />
                  <Select
                    label="Status"
                    value={creditNote.paymentStatus}
                    onChange={(e) => setCreditNote(prev => ({ ...prev, paymentStatus: e.target.value }))}
                    options={[
                      { value: 'REFUNDED', label: 'Refunded (Debit from Account)' },
                      { value: 'PENDING', label: 'Pending Refund' },
                      { value: 'ADJUSTED', label: 'Adjusted in Balance' },
                    ]}
                  />
                </div>
                <div style={{ marginTop: '12px' }}>
                  <Input
                    label="Notes / Remarks"
                    value={creditNote.notes}
                    onChange={(e) => setCreditNote(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Optional notes or return details..."
                  />
                </div>
              </div>

              {/* Summary calculations */}
              <div style={{ background: '#f9fafb', padding: '16px', borderRadius: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <span style={{ color: '#4b5563' }}>Subtotal:</span>
                  <span style={{ fontWeight: 600 }}>₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
                {creditNote.invoiceType === 'GST' && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span style={{ color: '#4b5563' }}>GST (18% CGST + SGST):</span>
                    <span style={{ fontWeight: 600 }}>₹{taxAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <span style={{ color: '#4b5563' }}>Discount / Adjustment:</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={creditNote.discount}
                    onChange={(e) => setCreditNote(prev => ({ ...prev, discount: e.target.value }))}
                    style={{ width: '100px', textAlign: 'right', padding: '4px 8px', border: '1px solid #d1d5db', borderRadius: '4px' }}
                  />
                </div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  paddingTop: '12px',
                  borderTop: '2px solid #e5e7eb',
                  fontSize: '18px',
                  fontWeight: 700,
                  color: '#111827'
                }}>
                  <span>Total Refund:</span>
                  <span style={{ color: '#dc2626' }}>₹{totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              </div>
            </div>

            {/* Form Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate('/admin/credit-notes')}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={loading}
                icon={HiOutlineSave}
              >
                {isEditMode ? 'Update Credit Note' : 'Create Credit Note & Restock'}
              </Button>
            </div>
          </Card>
        </div>
      </form>

      {/* Customer Quick Add Modal */}
      <Modal
        isOpen={isCustomerModalOpen}
        onClose={() => setIsCustomerModalOpen(false)}
        title="Quick Add Customer"
      >
        <CustomerForm
          onSuccess={handleAddNewCustomer}
          onCancel={() => setIsCustomerModalOpen(false)}
        />
      </Modal>

      {/* Product Quick Add Modal */}
      <Modal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        title="Quick Add Product"
      >
        <ProductForm
          onSuccess={handleQuickAddProduct}
          onCancel={() => setIsProductModalOpen(false)}
          loading={productSubmitting}
        />
      </Modal>
    </div>
  );
}
