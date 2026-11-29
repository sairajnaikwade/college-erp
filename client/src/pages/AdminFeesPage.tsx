import { useState, useEffect } from 'react';
import api from '../services/api';
import {
  CreditCard,
  AlertCircle,
  RefreshCw,
  Building,
  CheckCircle2,
  Users,
  Search,
  X,
  Clock,
  Filter,
} from 'lucide-react';

interface FeeRecord {
  id: string;
  student_id: string;
  student_name?: string;
  enrollment_number?: string;
  student_roll_number?: string;
  fee_type: string;
  academic_year: string;
  semester: number;
  total_amount: string | number;
  paid_amount: string | number;
  payment_status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';
  due_date: string | null;
  paid_date: string | null;
  transaction_ref: string | null;
  tampered: boolean;
  notes: string | null;
  created_at: string;
}

export default function AdminFeesPage() {
  const [fees, setFees] = useState<FeeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Change Status Dialog State
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [selectedFee, setSelectedFee] = useState<FeeRecord | null>(null);
  const [formData, setFormData] = useState({
    paymentStatus: 'PAID' as 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE',
    paidAmount: 65000,
    transactionRef: '',
    paidDate: new Date().toISOString().split('T')[0],
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const fetchFees = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/fees');
      if (res.data && res.data.data) {
        setFees(res.data.data);
      }
    } catch (err: any) {
      console.error('Admin Fee Fetch Error:', err);
      setError(err?.response?.data?.message || 'Unable to retrieve institutional fee ledger.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFees();
  }, []);

  const handleOpenStatusModal = (fee: FeeRecord) => {
    setSelectedFee(fee);
    const isCurrentlyPaid = fee.payment_status === 'PAID';
    setFormData({
      paymentStatus: isCurrentlyPaid ? 'PENDING' : 'PAID',
      paidAmount: isCurrentlyPaid ? 0 : Number(fee.total_amount),
      transactionRef: isCurrentlyPaid ? '' : `BURSAR-REC-${Date.now().toString().slice(-6)}`,
      paidDate: new Date().toISOString().split('T')[0],
      notes: isCurrentlyPaid ? 'Status corrected by Administrator' : 'Fee payment verified and reconciled by Academic Finance Section',
    });
    setStatusModalOpen(true);
  };

  const handleSubmitStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFee) return;

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await api.put(`/fees/${selectedFee.id}`, {
        paymentStatus: formData.paymentStatus,
        paidAmount: Number(formData.paidAmount),
        transactionRef: formData.transactionRef,
        paidDate: formData.paidDate ? new Date(formData.paidDate).toISOString() : null,
        notes: formData.notes,
      });

      setSuccessMsg(res.data.message || `Successfully updated payment status to ${formData.paymentStatus}.`);
      
      // Optimistically update local state immediately so user sees the change without lag
      setFees((prev) =>
        prev.map((f) =>
          f.id === selectedFee.id
            ? {
                ...f,
                payment_status: formData.paymentStatus,
                paid_amount: formData.paidAmount,
                transaction_ref: formData.transactionRef || f.transaction_ref,
              }
            : f
        )
      );

      setStatusModalOpen(false);
      // Also refetch fresh data from the server
      await fetchFees();
    } catch (err: any) {
      console.error('Submit error:', err);
      setError(err?.response?.data?.message || 'Failed to update payment status.');
    } finally {
      setSubmitting(false);
    }
  };

  // Metrics
  const totalLedger = fees.reduce((sum, f) => sum + Number(f.total_amount || 0), 0);
  const totalCollected = fees.reduce((sum, f) => sum + Number(f.paid_amount || 0), 0);
  const totalOutstanding = Math.max(0, totalLedger - totalCollected);
  const totalStudents = fees.length;

  const filteredFees = fees.filter((fee) => {
    const matchesSearch =
      (fee.student_name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (fee.enrollment_number || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (fee.student_roll_number || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || fee.payment_status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-2 border-b border-gray-100">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <CreditCard className="w-6 h-6 text-indigo-700" />
            Institutional Fee Management & Accounts
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Authoritative institutional ledger, student fee reconciliation, and verified payment authorization.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchFees}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 transition shadow-sm"
          >
            <RefreshCw className={`w-4 h-4 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            Refresh Ledger
          </button>
        </div>
      </div>

      {/* Notifications */}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <span className="text-sm font-medium">{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-slate-400 hover:text-slate-600 text-xs">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span className="text-sm font-medium">{error}</span>
          </div>
          <button onClick={fetchFees} className="text-xs font-semibold text-rose-700 underline hover:text-rose-900">
            Retry
          </button>
        </div>
      )}

      {/* Institutional Financial KPI Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Total Fees Assessed</span>
            <Building className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">₹{totalLedger.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-slate-500">Academic Year 2026–2027</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Total Fees Collected</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-600">₹{totalCollected.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-slate-500">Reconciled institutional collections</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Outstanding Dues</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-600">₹{totalOutstanding.toLocaleString('en-IN')}</div>
          <div className="mt-1 text-xs text-slate-500">Pending student payments</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Student Accounts</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{totalStudents}</div>
          <div className="mt-1 text-xs text-slate-500">Active fee schedules</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by student, roll number, or reg no..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full text-xs pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-xs text-slate-500 font-medium">Status:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="PAID">PAID</option>
            <option value="PARTIAL">PARTIAL</option>
            <option value="OVERDUE">OVERDUE</option>
          </select>
        </div>
      </div>

      {/* Admin Fee Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Institutional Student Fee Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Authorized administrators can update status, verify collections, and reconcile outstanding amounts.
            </p>
          </div>
          <span className="text-xs bg-slate-100 text-slate-700 font-medium px-2.5 py-1 rounded-md">
            Showing {filteredFees.length} of {fees.length} Records
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <RefreshCw className="w-7 h-7 animate-spin mx-auto text-indigo-600 mb-3" />
            <span className="text-sm font-medium">Loading institutional fee records...</span>
          </div>
        ) : filteredFees.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">
            No fee records match the specified search or filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-slate-700 font-medium border-b border-slate-200 text-xs tracking-wide uppercase">
                <tr>
                  <th className="px-6 py-3.5">Student Details</th>
                  <th className="px-6 py-3.5">Fee Type</th>
                  <th className="px-6 py-3.5">Academic Session</th>
                  <th className="px-6 py-3.5">Total Amount</th>
                  <th className="px-6 py-3.5">Paid Amount</th>
                  <th className="px-6 py-3.5">Outstanding</th>
                  <th className="px-6 py-3.5">Payment Status</th>
                  <th className="px-6 py-3.5 text-right">Administrative Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFees.map((fee) => {
                  const isPaid = fee.payment_status === 'PAID';
                  const total = Number(fee.total_amount || 0);
                  const paid = Number(fee.paid_amount || 0);
                  const outstanding = Math.max(0, total - paid);

                  return (
                    <tr key={fee.id} className="hover:bg-slate-50/75 transition">
                      <td className="px-6 py-4 font-medium text-slate-900">
                        <div className="font-semibold">{fee.student_name || 'Student One'}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          Roll: {fee.student_roll_number || 'DEMO-2026-101'} • Reg: {fee.enrollment_number || 'DEMO-STU-101'}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-medium text-slate-800">{fee.fee_type === 'TUITION' ? 'Tuition' : fee.fee_type}</div>
                        <div className="text-xs text-slate-500">{fee.notes || 'Institutional Academic Term'}</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-slate-800 font-medium">{fee.academic_year}</div>
                        <div className="text-xs text-slate-500">Semester {fee.semester}</div>
                      </td>
                      <td className="px-6 py-4 font-semibold text-slate-900">
                        ₹{total.toLocaleString('en-IN')}
                      </td>
                      <td className="px-6 py-4 font-semibold text-emerald-600">
                        ₹{paid.toLocaleString('en-IN')}
                      </td>
                      <td className="px-6 py-4 font-semibold text-rose-600">
                        ₹{outstanding.toLocaleString('en-IN')}
                      </td>
                      <td className="px-6 py-4">
                        {isPaid ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            PAID
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            PENDING
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <button
                          onClick={() => handleOpenStatusModal(fee)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition shadow-sm"
                        >
                          Change Status
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Change Status & Fee Management Dialog */}
      {statusModalOpen && selectedFee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-hidden">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Sticky Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 flex-shrink-0">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-indigo-700" />
                Change Payment Status — Fee Management
              </h3>
              <button
                onClick={() => setStatusModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition p-1 rounded-lg hover:bg-slate-200/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Content Body */}
            <form onSubmit={handleSubmitStatusChange} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 space-y-4 overflow-y-auto flex-1">
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Student:</span>
                    <span className="font-semibold text-slate-900">{selectedFee.student_name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Roll / Reg Number:</span>
                    <span className="font-semibold text-slate-900">
                      {selectedFee.student_roll_number} ({selectedFee.enrollment_number})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total Fee:</span>
                    <span className="font-bold text-slate-900">₹{Number(selectedFee.total_amount).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-1.5">
                    <span className="text-slate-500">Current Status:</span>
                    <span className="font-semibold text-indigo-700">{selectedFee.payment_status}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                    Target Payment Status
                  </label>
                  <select
                    value={formData.paymentStatus}
                    onChange={(e) => {
                      const st = e.target.value as any;
                      setFormData({
                        ...formData,
                        paymentStatus: st,
                        paidAmount: st === 'PAID' ? Number(selectedFee.total_amount) : st === 'PENDING' ? 0 : formData.paidAmount,
                      });
                    }}
                    className="w-full text-sm px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  >
                    <option value="PAID">PAID (Mark fee dues as cleared)</option>
                    <option value="PENDING">PENDING (Revert to pending balance)</option>
                    <option value="PARTIAL">PARTIAL (Partial payment received)</option>
                    <option value="OVERDUE">OVERDUE (Payment overdue)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                    Paid Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={Number(selectedFee.total_amount)}
                    value={formData.paidAmount}
                    onChange={(e) => setFormData({ ...formData, paidAmount: Number(e.target.value) })}
                    className="w-full text-sm px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    value={formData.paidDate}
                    onChange={(e) => setFormData({ ...formData, paidDate: e.target.value })}
                    className="w-full text-sm px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                    Transaction / Reference Number
                  </label>
                  <input
                    type="text"
                    value={formData.transactionRef}
                    onChange={(e) => setFormData({ ...formData, transactionRef: e.target.value })}
                    placeholder="e.g. UTR-2026-887766 or DD-10492"
                    className="w-full text-sm px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                    Audit Notes / Reason for Change
                  </label>
                  <textarea
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    rows={2}
                    className="w-full text-sm px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                </div>

                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-800">
                  <strong>Audit Record:</strong> This administrative change will be logged under Admin 1 credentials with transaction details and timestamp.
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setStatusModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition shadow-sm disabled:opacity-50"
                >
                  {submitting ? 'Updating...' : 'Confirm & Save Change'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
