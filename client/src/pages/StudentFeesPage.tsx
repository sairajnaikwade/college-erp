import { useState, useEffect } from 'react';
import api from '../services/api';
import {
  CreditCard,
  AlertCircle,
  Clock,
  RefreshCw,
  Receipt,
  Building,
  HelpCircle,
  FileText,
  X,
} from 'lucide-react';

interface FeeItem {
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
}

export default function StudentFeesPage() {
  const [fees, setFees] = useState<FeeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [selectedFee, setSelectedFee] = useState<FeeItem | null>(null);

  const fetchFees = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/fees/my');
      if (res.data && res.data.data) {
        setFees(res.data.data);
      }
    } catch (err: any) {
      console.error('Student Fee API Error:', err);
      setError(err?.response?.data?.message || 'Unable to retrieve fee records at this time.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFees();
  }, []);

  // Aggregate Summary Metrics
  const totalFeesAmount = fees.reduce((sum, f) => sum + Number(f.total_amount || 0), 0);
  const totalPaidAmount = fees.reduce((sum, f) => sum + Number(f.paid_amount || 0), 0);
  const totalOutstanding = Math.max(0, totalFeesAmount - totalPaidAmount);
  const overallStatus = fees.length === 0 ? 'CLEARED' : totalOutstanding === 0 ? 'PAID' : 'PENDING';

  const handleOpenPayment = (fee: FeeItem) => {
    setSelectedFee(fee);
    setPaymentModalOpen(true);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-2 border-b border-gray-100">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <CreditCard className="w-6 h-6 text-indigo-700" />
            My Academic Fees & Payments
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            View your fee details, outstanding balance and payment history.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchFees}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 transition shadow-sm"
          >
            <RefreshCw className={`w-4 h-4 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <span className="text-sm font-medium">{error}</span>
          </div>
          <button
            onClick={fetchFees}
            className="text-xs font-semibold text-rose-700 underline hover:text-rose-900"
          >
            Retry
          </button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Fees */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Total Fees</span>
            <Building className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            ₹{totalFeesAmount.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Academic Year 2026–2027</div>
        </div>

        {/* Amount Paid */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Amount Paid</span>
            <Receipt className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-600">
            ₹{totalPaidAmount.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Verified institutional receipts</div>
        </div>

        {/* Outstanding Balance */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Outstanding Balance</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            ₹{totalOutstanding.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-amber-700 font-medium">
            {totalOutstanding > 0 ? 'Pending payment clearance' : 'No dues outstanding'}
          </div>
        </div>

        {/* Payment Status */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium uppercase tracking-wider">
            <span>Payment Status</span>
            <HelpCircle className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                overallStatus === 'PAID'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${overallStatus === 'PAID' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {overallStatus}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">Term 1 Semester Dues</div>
        </div>
      </div>

      {/* Fee Breakdown Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Fee Schedule & Payment History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified records issued by the University Bursar & Finance Office.
            </p>
          </div>
          <span className="text-xs bg-slate-100 text-slate-700 font-medium px-2.5 py-1 rounded-md">
            {fees.length} {fees.length === 1 ? 'Record' : 'Records'}
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-500">
            <RefreshCw className="w-7 h-7 animate-spin mx-auto text-indigo-600 mb-3" />
            <span className="text-sm font-medium">Loading official fee ledger...</span>
          </div>
        ) : fees.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-sm">
            No fee dues or records found for the selected academic term.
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
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fees.map((fee) => {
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
                        {!isPaid ? (
                          <button
                            onClick={() => handleOpenPayment(fee)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 transition shadow-sm"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Pay Fee
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-500 font-medium">
                            <FileText className="w-3.5 h-3.5 text-slate-400" />
                            Receipt
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Professional Payment Gateway Modal */}
      {paymentModalOpen && selectedFee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-indigo-700" />
                Fee Payment Gateway
              </h3>
              <button
                onClick={() => setPaymentModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-100 space-y-2">
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Student Name:</span>
                  <span className="font-semibold text-slate-800">{selectedFee.student_name || 'Student One'}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Enrollment Number:</span>
                  <span className="font-semibold text-slate-800">{selectedFee.enrollment_number || 'DEMO-STU-101'}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Fee Type:</span>
                  <span className="font-semibold text-slate-800">{selectedFee.fee_type}</span>
                </div>
                <div className="border-t border-slate-200 pt-2 flex justify-between text-sm font-bold text-slate-900">
                  <span>Payable Amount:</span>
                  <span className="text-indigo-700 font-bold">
                    ₹{Number(selectedFee.total_amount).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Online payment notice */}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-800 space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  Online Payment Gateway Notice
                </div>
                <p>
                  Electronic payment gateway integration (UPI / NetBanking / Debit Card) is currently in maintenance or awaiting university bank gateway credentials.
                </p>
                <p className="text-[11px] text-amber-700 pt-1">
                  Please deposit fee payments via National Electronic Funds Transfer (NEFT) or visit the University Accounts Section with a crossed demand draft.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                onClick={() => setPaymentModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition"
              >
                Close
              </button>
              <button
                disabled
                className="px-4 py-2 text-xs font-medium text-slate-400 bg-slate-200 rounded-lg cursor-not-allowed"
                title="Online gateway unavailable"
              >
                Proceed to Pay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
