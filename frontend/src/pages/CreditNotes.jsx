import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import PageHeader from '../components/ui/PageHeader';
import Card from '../components/ui/Card';
import DataTable from '../components/ui/DataTable';
import Button from '../components/ui/Button';
import TableActions from '../components/ui/TableActions';
import { creditNoteApi } from '../api/creditNotes';
import { formatCurrency } from '../utils/formatCurrency';
import { formatDate } from '../utils/formatDate';
import { HiOutlinePlus, HiOutlineSearch, HiOutlineChat } from 'react-icons/hi';
import './SalesInvoice.css';

export default function CreditNotes() {
  const navigate = useNavigate();
  const [creditNotes, setCreditNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalPages: 1, hasNext: false, hasPrev: false });

  const fetchCreditNotes = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: 15 };
      if (searchQuery) params.search = searchQuery;
      const res = await creditNoteApi.getAll(params);
      setCreditNotes(res.data?.items || []);
      setPagination(res.data?.pagination || { totalPages: 1, hasNext: false, hasPrev: false });
    } catch (err) {
      toast.error('Failed to load credit notes');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, page]);

  useEffect(() => {
    fetchCreditNotes();
  }, [fetchCreditNotes]);

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this credit note? Stock and ledger will be reverted.')) return;
    try {
      await creditNoteApi.delete(id);
      toast.success('Credit note deleted');
      fetchCreditNotes();
    } catch (err) {
      toast.error(err.message || 'Failed to delete credit note');
    }
  };

  const handlePaymentStatusChange = async (id, newStatus) => {
    try {
      await creditNoteApi.updatePaymentStatus(id, newStatus);
      toast.success('Status updated');
      setCreditNotes(prev => prev.map(cn => cn.id === id ? { ...cn, paymentStatus: newStatus } : cn));
    } catch (err) {
      toast.error('Failed to update status');
    }
  };

  const handleWhatsApp = (note) => {
    const phone = note.customerPhone || '';
    if (!phone) return toast.error('No customer phone number available');
    const message = `Hi ${note.customerName || 'Customer'}, Credit Note ${note.creditNoteNo} of amount ₹${note.totalAmount} has been issued by Power Volt. Reason: ${note.reason || 'Goods Return'}. Thank you!`;
    window.open(`https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`, '_blank');
  };

  const columns = [
    { key: 'creditNoteNo', label: 'Credit Note #', render: (val) => <span className="font-semibold">{val}</span> },
    { key: 'date', label: 'Date', render: (val) => formatDate(val) },
    { key: 'customerName', label: 'Customer', render: (val, row) => val || row.customerPhone || 'Walk-in' },
    { key: 'reason', label: 'Reason', render: (val) => <span className="text-sm text-gray-600">{val || 'Goods Return'}</span> },
    { key: 'salesInvoice', label: 'Ref Invoice', render: (val) => val?.invoiceNo ? <span className="text-xs bg-gray-100 px-2 py-0.5 rounded">{val.invoiceNo}</span> : '—' },
    { key: 'totalAmount', label: 'Total', align: 'right', render: (val) => formatCurrency(val) },
    { key: 'paymentStatus', label: 'Status', render: (val, row) => (
      <select 
        value={val || 'REFUNDED'} 
        onChange={(e) => handlePaymentStatusChange(row.id, e.target.value)}
        className={`px-2 py-1 text-sm border rounded ${val === 'REFUNDED' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <option value="REFUNDED">Refunded</option>
        <option value="PENDING">Pending</option>
        <option value="ADJUSTED">Adjusted</option>
      </select>
    )},
    { key: 'id', label: 'Actions', align: 'right', render: (_, row) => (
      <TableActions
        onView={() => navigate(`/admin/credit-notes/${row.id}`)}
        onEdit={() => navigate(`/admin/credit-notes/edit/${row.id}`)}
        onDelete={() => handleDelete(row.id)}
      >
        <button
          type="button"
          className="table-actions__btn"
          title="WhatsApp Share"
          onClick={() => handleWhatsApp(row)}
        >
          <HiOutlineChat size={18} />
        </button>
      </TableActions>
    )}
  ];

  return (
    <div className="page-wrapper sales-invoices">
      <PageHeader
        title="Credit Notes"
        subtitle="Manage customer sales returns, credit notes, and product restock"
        actionLabel="Create Credit Note"
        actionIcon={HiOutlinePlus}
        onAction={() => navigate('/admin/credit-notes/create')}
      />

      <Card className="sales-invoices__card">
        <div className="sales-invoices__toolbar">
          <div className="search-box">
            <HiOutlineSearch className="search-icon" />
            <input
              type="text"
              placeholder="Search by Credit Note #, Customer, Phone, or Reason..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="search-input"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={creditNotes}
          loading={loading}
          pagination={pagination}
          onPageChange={setPage}
          emptyMessage="No credit notes found. Click 'Create Credit Note' to record a sales return."
        />
      </Card>
    </div>
  );
}
