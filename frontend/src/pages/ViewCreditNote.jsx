import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import DocumentViewPage from '../components/ui/DocumentViewPage';
import InvoicePrint from '../components/sales/InvoicePrint';
import { creditNoteApi } from '../api/creditNotes';
import { formatDate } from '../utils/formatDate';
import { printDocument } from '../utils/printDocument';

export default function ViewCreditNote() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [creditNote, setCreditNote] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchCreditNote = async () => {
      try {
        const res = await creditNoteApi.getById(id);
        setCreditNote(res.data);
      } catch (err) {
        toast.error('Failed to load credit note details');
        navigate('/admin/credit-notes');
      } finally {
        setLoading(false);
      }
    };
    fetchCreditNote();
  }, [id, navigate]);

  const handlePrint = () => {
    printDocument();
  };

  const handleDelete = async () => {
    if (!window.confirm('Are you sure you want to delete this credit note? Returned stock will be deducted back.')) return;
    try {
      await creditNoteApi.delete(id);
      toast.success('Credit note deleted');
      navigate('/admin/credit-notes');
    } catch (err) {
      toast.error(err.message || 'Failed to delete credit note');
    }
  };

  if (!loading && !creditNote) return null;

  return (
    <DocumentViewPage
      loading={loading}
      loadingTitle="View Credit Note"
      title={`Credit Note ${creditNote?.creditNoteNo || ''}`}
      subtitle={creditNote ? `Issued on ${formatDate(creditNote.date)}` : undefined}
      onBack={() => navigate('/admin/credit-notes')}
      onPrint={handlePrint}
      printLabel="Print Credit Note"
      onEdit={() => navigate(`/admin/credit-notes/edit/${id}`)}
      editLabel="Edit Credit Note"
      onDelete={handleDelete}
      deleteLabel="Delete Credit Note"
    >
      {creditNote && <InvoicePrint invoice={creditNote} variant="creditNote" />}
    </DocumentViewPage>
  );
}
