import React, { useState, useMemo } from 'react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import { PeriodFilter } from '../Dashboard/PeriodFilter';
import { Sale } from '../../types';
import { exportReportToPDF, printReport, downloadReportPDF, viewReportPDF, exportSalesToCSV } from '../../lib/exportUtils';
import { 
  ReceiptIndianRupee, 
  Search, 
  Printer, 
  FileText,
  FileSpreadsheet,
  Download,
  Banknote, 
  Smartphone, 
  BookOpen, 
  ChevronDown, 
  ChevronUp, 
  Eye, 
  X,
  RotateCcw,
  Edit2,
  Trash2,
  Save,
  Plus,
  Minus,
  CheckCircle2,
  Calendar,
  Clock
} from 'lucide-react';
import { formatSaleDateTime, formatSaleDate, formatSaleTime } from '../../lib/dateUtils';
import { ReturnProductModal } from '../Returns/ReturnProductModal';
import { CompactPageHeader, CompactStatStrip } from '../Common/CompactPageHeader';
import { LoadOlderHistoryButton } from '../Common/LoadOlderHistoryButton';
import { useAuth } from '../../context/AuthContext';
import { useActiveStoreProfile, hasCustomStoreLogo } from '../../services/storeProfileService';
import { getEffectiveUserAccess } from '../../lib/permissions';
import { CustomerGender, CustomerAgeGroup, PaymentMode, SaleItem } from '../../types';

export const DailySalesTracker: React.FC = () => {
  const { filteredSales, metrics, setActiveView, returns, deleteSale, updateSale } = useStore();
  const { t, language, tr } = useLanguage();
  const { role, workerProfile, ownerAvatarUrl } = useAuth();
  const activeStore = useActiveStoreProfile();
  const isOwnerAccount = getEffectiveUserAccess(role, workerProfile).isOwnerAccount;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPaymentMode, setSelectedPaymentMode] = useState<string>('All');
  const [selectedAdminSlot, setSelectedAdminSlot] = useState<string>('All'); // 'All' | '1' | '2' | 'Owner'
  const [selectedGender, setSelectedGender] = useState<string>('All');
  const [selectedAgeGroup, setSelectedAgeGroup] = useState<string>('All');
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [returnTarget, setReturnTarget] = useState<{ productId?: string; invoiceNo?: string; customerName?: string; customerPhone?: string } | null>(null);
  const [selectedSaleForView, setSelectedSaleForView] = useState<Sale | null>(null);

  // Edit Sale Modal State
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editCustomerGender, setEditCustomerGender] = useState<CustomerGender>('Male');
  const [editCustomerAgeGroup, setEditCustomerAgeGroup] = useState<CustomerAgeGroup>('Adults (26-45)');
  const [editPaymentMode, setEditPaymentMode] = useState<PaymentMode>('Cash');
  const [editDiscount, setEditDiscount] = useState<number>(0);
  const [editItems, setEditItems] = useState<SaleItem[]>([]);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete Confirmation Modal State
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const openEditModal = (sale: Sale) => {
    setEditingSale(sale);
    setEditCustomerName(sale.customer_name || '');
    setEditCustomerPhone(sale.customer_phone || '');
    setEditCustomerGender(sale.customer_gender || 'Male');
    setEditCustomerAgeGroup(sale.customer_age_group || 'Adults (26-45)');
    setEditPaymentMode(sale.payment_mode || 'Cash');
    setEditDiscount(sale.discount || 0);
    setEditItems(sale.items ? JSON.parse(JSON.stringify(sale.items)) : []);
  };

  const handleSaveEdit = async () => {
    if (!editingSale) return;
    setIsSavingEdit(true);
    try {
      await updateSale(editingSale.id, {
        customer_name: editCustomerName,
        customer_phone: editCustomerPhone,
        customer_gender: editCustomerGender,
        customer_age_group: editCustomerAgeGroup,
        payment_mode: editPaymentMode,
        discount: Number(editDiscount) || 0,
        items: editItems
      });
      setEditingSale(null);
    } catch (err) {
      console.error('Failed to update sale:', err);
      alert('Error updating bill!');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!saleToDelete) return;
    setIsDeleting(true);
    try {
      await deleteSale(saleToDelete.id);
      setSaleToDelete(null);
    } catch (err) {
      console.error('Failed to delete sale:', err);
      alert('Error deleting bill!');
    } finally {
      setIsDeleting(false);
    }
  };

  const paymentModes = [
    { id: 'All', label: 'All Modes' },
    { id: 'Cash', label: t('cash') },
    { id: 'Online_UPI', label: t('onlineUpi') },
    { id: 'Split', label: t('splitPay') },
    { id: 'Udhar', label: t('udharPay') }
  ];

  const genderOptions = [
    { id: 'All', label: 'All Genders' },
    { id: 'Male', label: '👨 Male' },
    { id: 'Female', label: '👩 Female' },
    { id: 'Other', label: '🧑 Other' }
  ];

  const ageGroupOptions = [
    { id: 'All', label: 'All Ages' },
    { id: 'Kids (<18)', label: '<18' },
    { id: 'Youth (18-25)', label: '18-25' },
    { id: 'Adults (26-45)', label: '26-45' },
    { id: 'Senior (45+)', label: '45+' }
  ];

  const filtered = filteredSales.filter(sale => {
    const matchesSearch = sale.invoice_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      sale.customer_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (sale.customer_phone && sale.customer_phone.includes(searchQuery));

    const matchesMode = selectedPaymentMode === 'All' || sale.payment_mode === selectedPaymentMode;
    const matchesGender = selectedGender === 'All' || sale.customer_gender === selectedGender;
    const matchesAgeGroup = selectedAgeGroup === 'All' || sale.customer_age_group === selectedAgeGroup;
    const matchesAdmin = selectedAdminSlot === 'All' ||
      (selectedAdminSlot === '1' && (sale.admin_slot === 1 || (!sale.admin_slot && sale.created_by_role !== 'Owner'))) ||
      (selectedAdminSlot === 'Owner' && (sale.created_by_role === 'Owner' || sale.admin_slot === null));

    return matchesSearch && matchesMode && matchesGender && matchesAgeGroup && matchesAdmin;
  });

  // Compute filter-aware KPIs from the locally filtered list
  const filteredKpis = useMemo(() => {
    const totalRevenue = filtered.reduce((sum, s) => sum + s.net_amount, 0);
    const cashInflow = filtered
      .filter(s => s.payment_mode === 'Cash' || s.payment_mode === 'Split')
      .reduce((sum, s) => sum + (s.payment_mode === 'Cash' ? s.net_amount : (s.cash_amount || 0)), 0);
    const onlineInflow = filtered
      .filter(s => s.payment_mode === 'Online_UPI' || s.payment_mode === 'Split')
      .reduce((sum, s) => sum + (s.payment_mode === 'Online_UPI' ? s.net_amount : (s.online_amount || 0)), 0);
    const udharGiven = filtered
      .filter(s => s.payment_mode === 'Udhar')
      .reduce((sum, s) => sum + s.net_amount, 0);
    return { totalRevenue, cashInflow, onlineInflow, udharGiven, billCount: filtered.length };
  }, [filtered]);

  const toggleExpand = (id: string) => {
    setExpandedSaleId(prev => prev === id ? null : id);
  };

  const getSalesPDFPayload = () => {
    const storeSubtitle = [
      activeStore.tagline || 'Inventory, POS & Retail Billing',
      activeStore.phone ? `Mo: ${activeStore.phone}` : '',
      activeStore.gst_number ? `GSTIN: ${activeStore.gst_number}` : ''
    ]
      .filter(Boolean)
      .join(' | ');

    return {
      title: 'Daily Sales & Cash/Online Ledger Report',
      subtitle: storeSubtitle,
      periodText: 'Selected Period Sales & Collections',
      language,
      kpis: [
        { label: 'Total Sales', value: `₹${(filteredKpis.totalRevenue || 0).toLocaleString('en-IN')}`, color: 'emerald' },
        { label: 'Cash Inflow', value: `₹${(filteredKpis.cashInflow || 0).toLocaleString('en-IN')}`, color: 'blue' },
        { label: 'Online UPI', value: `₹${(filteredKpis.onlineInflow || 0).toLocaleString('en-IN')}`, color: 'purple' },
        { label: 'Credit Given', value: `₹${(filteredKpis.udharGiven || 0).toLocaleString('en-IN')}`, color: 'amber' }
      ],
      table: {
        headers: ['Invoice No.', 'Date & Time', 'Counter & Operator', 'Customer Name', 'Payment', 'Items Sold', 'Discount (₹)', 'Net (₹)'],
        alignments: ['left', 'center', 'left', 'left', 'center', 'left', 'right', 'right'] as ('left' | 'center' | 'left' | 'left' | 'center' | 'left' | 'right' | 'right')[],
        rows: filtered.length > 0 ? filtered.map(s => {
          const sRets = (returns || []).filter(r => (r.sale_id && r.sale_id === s.id) || (r.invoice_no && r.invoice_no.trim().toLowerCase() === s.invoice_no.trim().toLowerCase()));
          const sRefund = sRets.reduce((acc, r) => acc + r.refund_amount, 0);
          const { dateTimeFormatted } = formatSaleDateTime(s.created_at, s.sale_date);
          return [
            s.invoice_no + (sRefund > 0 ? ` (Return -₹${sRefund})` : ''),
            dateTimeFormatted,
            s.counter_name ? `${s.counter_name} (${s.created_by_name || 'Admin'})` : (s.created_by_role === 'Owner' ? 'Owner Master Counter' : 'Counter 1'),
            s.customer_name + (s.customer_phone ? ` (${s.customer_phone})` : ''),
            s.payment_mode === 'Cash' ? ('Cash') :
            s.payment_mode === 'Online_UPI' ? ('Online UPI') :
            s.payment_mode === 'Udhar' ? ('Credit') :
            s.payment_mode === 'Split' ? ('Split') : s.payment_mode,
            s.items ? s.items.map(i => `${i.product_name} x ${i.quantity}`).join(', ') : '—',
            s.discount > 0 ? `₹${s.discount}` : '₹0',
            `₹${s.net_amount.toLocaleString('en-IN')}`
          ];
        }) : [
          ['—', '—', '—', 'No sales records found for this period', '—', '—', '—', '₹0']
        ],
        summaryRow: [
          'Total',
          `${filtered.length} ${'Bills'}`,
          '',
          '',
          '',
          '',
          '',
          `₹${filtered.reduce((acc, s) => acc + s.net_amount, 0).toLocaleString('en-IN')}`
        ]
      },
      notes: 'Computer generated official sales audit report. Please verify cash and online receipts.'
    };
  };

  const handleViewSalesPDF = () => {
    viewReportPDF(getSalesPDFPayload());
  };

  const handlePrintSalesPDF = () => {
    printReport(getSalesPDFPayload());
  };

  const handleDownloadSalesPDF = () => {
    downloadReportPDF(getSalesPDFPayload());
  };

  const getSaleInvoicePayload = (sale: Sale) => {
    const { dateFormatted, timeFormatted, dateTimeFormatted } = formatSaleDateTime(sale.created_at, sale.sale_date);
    const invoiceSubtitle = [
      activeStore.tagline || 'Tax / Retail Invoice',
      activeStore.address ? [activeStore.address, activeStore.city].filter(Boolean).join(', ') : '',
      activeStore.phone ? `Mo: ${activeStore.phone}` : '',
      activeStore.gst_number ? `GSTIN: ${activeStore.gst_number}` : '',
      activeStore.fssai_number ? `FSSAI: ${activeStore.fssai_number}` : ''
    ]
      .filter(Boolean)
      .join(' | ');

    return {
      title: `${activeStore.name || t('shopName')} - Sales Invoice (${sale.invoice_no})`,
      subtitle: invoiceSubtitle,
      periodText: `Invoice No.: ${sale.invoice_no} | Bill Date & Time: ${dateTimeFormatted}`,
      createdAt: sale.created_at,
      language,
      kpis: [
        { label: 'Net Amount', value: `₹${sale.net_amount.toLocaleString('en-IN')}`, color: 'emerald' },
        { label: 'Bill Date', value: dateFormatted, color: 'teal' },
        { label: 'Bill Time', value: timeFormatted || '—', color: 'purple' },
        { label: 'Payment Mode', value: sale.payment_mode, color: 'blue' },
        { label: 'Counter', value: sale.counter_name || (sale.admin_slot === 2 ? 'Counter 2' : 'Counter 1'), color: 'teal' },
        { label: 'Customer Name', value: sale.customer_name, color: 'blue' }
      ],
      table: {
        headers: ['Sr.', 'Item Description', 'Qty', 'Rate (₹)', 'Disc (₹)', 'Total (₹)'],
        alignments: ['center', 'left', 'right', 'right', 'right', 'right'] as ('center' | 'left' | 'right' | 'right' | 'right' | 'right')[],
        rows: sale.items?.map((i, idx) => {
          const gross = Number(((Number(i.quantity) || 0) * (Number(i.unit_price) || 0)).toFixed(2));
          const itemDisc = typeof i.discount === 'number'
            ? i.discount
            : Math.max(0, Number((gross - (Number(i.total_price) || 0)).toFixed(2)));
          return [
            idx + 1, 
            i.product_name, 
            `${i.quantity} ${i.unit}`, 
            `₹${i.unit_price}`, 
            itemDisc > 0 ? `-₹${itemDisc.toLocaleString('en-IN')}` : '—',
            `₹${i.total_price.toLocaleString('en-IN')}`
          ];
        }) || [],
        summaryRow: [
          'Net Total', 
          `${sale.items?.length || 0} Items`, 
          '', 
          '',
          sale.discount > 0 ? `-₹${sale.discount.toLocaleString('en-IN')}` : '—', 
          `₹${sale.net_amount.toLocaleString('en-IN')}`
        ]
      },
      notes: [
        activeStore.bill_footer_note || 'Thank you! Visit again',
        activeStore.upi_id ? `UPI ID: ${activeStore.upi_id}` : ''
      ]
        .filter(Boolean)
        .join(' | ')
    };
  };

  return (
    <div className="space-y-2.5 sm:space-y-3 max-w-7xl mx-auto pb-28 lg:pb-8">
      {/* 1. Compact Header + More (⋮) Exports Sheet + Round New Bill CTA */}
      <CompactPageHeader
        title={'Daily Sales'}
        icon={<ReceiptIndianRupee className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />}
        primaryAction={{
          label: 'New Bill',
          icon: <Plus className="w-4 h-4 stroke-[2.5]" />,
          onClick: () => setActiveView('pos'),
          ariaLabel: 'New Bill in POS'
        }}
        moreTitle={'Sales Reports & Export'}
        moreActions={
          isOwnerAccount
            ? [
                {
                  id: 'view-pdf',
                  label: 'View Sales PDF',
                  icon: <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
                  onClick: handleViewSalesPDF
                },
                {
                  id: 'print',
                  label: 'Print Report',
                  icon: <Printer className="w-4 h-4 text-slate-500 dark:text-[#8FA69C]" />,
                  onClick: handlePrintSalesPDF
                },
                {
                  id: 'csv',
                  label: 'Export CSV / Excel',
                  icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
                  onClick: () => exportSalesToCSV(filteredSales, language)
                },
                {
                  id: 'download-pdf',
                  label: 'Download PDF',
                  icon: <Download className="w-4 h-4" />,
                  onClick: handleDownloadSalesPDF,
                  tone: 'primary'
                }
              ]
            : undefined
        }
      />

      {/* 2. Slim 4-Stat Summary Strip */}
      <CompactStatStrip
        columns={4}
        items={[
          {
            label: t('totalSales'),
            value: `₹${filteredKpis.totalRevenue.toLocaleString('en-IN')}`,
            sublabel: `${filteredKpis.billCount} ${'bills'}`
          },
          {
            label: t('cashCollected'),
            value: `₹${filteredKpis.cashInflow.toLocaleString('en-IN')}`,
            valueClassName: 'text-emerald-700 dark:text-emerald-400'
          },
          {
            label: t('onlineCollected'),
            value: `₹${filteredKpis.onlineInflow.toLocaleString('en-IN')}`,
            valueClassName: 'text-sky-700 dark:text-sky-400'
          },
          {
            label: t('udharPay'),
            value: `₹${filteredKpis.udharGiven.toLocaleString('en-IN')}`,
            valueClassName: 'text-amber-700 dark:text-amber-400'
          }
        ]}
      />

      {/* 3. Sticky Time Period Filter */}
      <PeriodFilter />

      {/* 4. Search & Mode + Demographic Filters */}
      <div className="bg-white dark:bg-[#131F1B] p-3 sm:p-4 rounded-2xl border border-slate-200/90 dark:border-[#24352F] shadow-xs space-y-3 transition-colors">
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-[#8FA69C]" />
            <input
              type="text"
              placeholder={'Search invoice, customer or phone...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-[#E7F0EC] text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-[#1A2A25] p-1 rounded-xl shrink-0 overflow-x-auto no-scrollbar">
            {paymentModes.map((mode) => (
              <button
                key={mode.id}
                onClick={() => setSelectedPaymentMode(mode.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap min-h-[36px] flex items-center justify-center ${
                  selectedPaymentMode === mode.id
                    ? 'bg-white dark:bg-[#131F1B] text-emerald-800 dark:text-emerald-400 shadow-xs font-bold border border-slate-200 dark:border-[#24352F]'
                    : 'text-slate-600 dark:text-[#8FA69C] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {/* Demographic Filter Chips (Gender & Age Group) */}
        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#24352F] overflow-x-auto no-scrollbar">
          <span className="text-[10px] font-bold text-slate-400 dark:text-[#8FA69C] uppercase tracking-wider shrink-0">
            {t('customerGender')}:
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {genderOptions.map((g) => (
              <button
                key={g.id}
                onClick={() => setSelectedGender(g.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap min-h-[30px] ${
                  selectedGender === g.id
                    ? 'bg-emerald-600 text-white font-bold shadow-xs'
                    : 'bg-slate-100 dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] hover:bg-slate-200 dark:hover:bg-[#223630]'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          <span className="text-[10px] font-bold text-slate-400 dark:text-[#8FA69C] uppercase tracking-wider ml-2 shrink-0">
            {t('customerAgeGroup')}:
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {ageGroupOptions.map((ag) => (
              <button
                key={ag.id}
                onClick={() => setSelectedAgeGroup(ag.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap min-h-[30px] ${
                  selectedAgeGroup === ag.id
                    ? 'bg-teal-600 text-white font-bold shadow-xs'
                    : 'bg-slate-100 dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] hover:bg-slate-200 dark:hover:bg-[#223630]'
                }`}
              >
                {ag.label}
              </button>
            ))}
          </div>
        </div>

        {/* Admin & Counter Filter (Dedicated for Shop Owner) */}
        {role === 'Owner' && (
          <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#24352F] overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-extrabold text-amber-700 dark:text-amber-400 uppercase tracking-wider shrink-0 flex items-center gap-1">
              👑 {'Counter:'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {[
                { id: 'All', label: 'All' },
                { id: '1', label: '🛡️ Counter 1' },
                { id: 'Owner', label: '👑 Owner' },
              ].map((adm) => (
                <button
                  key={adm.id}
                  onClick={() => setSelectedAdminSlot(adm.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all whitespace-nowrap min-h-[32px] ${
                    selectedAdminSlot === adm.id
                      ? 'bg-amber-500 text-amber-950 font-black shadow-xs'
                      : 'bg-slate-100 dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C] hover:bg-slate-200 dark:hover:bg-[#223630]'
                  }`}
                >
                  {adm.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sales Invoices List */}
      <div className="bg-white dark:bg-[#131F1B] rounded-2xl border border-slate-200/90 dark:border-[#24352F] shadow-xs overflow-hidden transition-colors">
        <div className="p-4 border-b border-slate-100 dark:border-[#24352F] flex items-center justify-between">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm">
            {'Invoices Ledger'}
          </h3>
          <span className="text-xs text-slate-500 dark:text-[#8FA69C] font-medium">
            {filtered.length} {'invoices displayed'}
          </span>
        </div>

        {filtered.length > 0 ? (
          <div className="divide-y divide-slate-100 dark:divide-[#24352F]">
            {filtered.map((sale) => {
              const isExpanded = expandedSaleId === sale.id;
              const saleReturns = (returns || []).filter(r => 
                (r.sale_id && r.sale_id === sale.id) || 
                (r.invoice_no && r.invoice_no.trim().toLowerCase() === sale.invoice_no.trim().toLowerCase())
              );
              const hasReturn = saleReturns.length > 0;
              const totalRefundedOnSale = Number(saleReturns.reduce((sum, r) => sum + r.refund_amount, 0).toFixed(2));
              const originalGross = Number((sale.net_amount + totalRefundedOnSale).toFixed(2));

              return (
                <div key={sale.id} className="p-4 hover:bg-slate-50/60 dark:hover:bg-[#1A2A25]/60 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    
                    {/* Invoice ID & Date */}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-slate-900 dark:text-white text-sm">
                          {sale.invoice_no}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          sale.payment_mode === 'Cash' ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300' :
                          sale.payment_mode === 'Online_UPI' ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300' :
                          sale.payment_mode === 'Split' ? 'bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300' : 'bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300'
                        }`}>
                          {sale.payment_mode}
                        </span>

                        {/* Return Cut Badge */}
                        {hasReturn && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-900 dark:bg-purple-950/80 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shadow-2xs">
                            <RotateCcw className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                            <span>{`Return Cut: -₹${totalRefundedOnSale}`}</span>
                          </span>
                        )}

                        {/* Admin Slot & Counter Badge */}
                        {(() => {
                          const isOwnerSale = sale.created_by_role === 'Owner' || sale.admin_slot === null;
                          const counterText =
                            !isOwnerAccount && isOwnerSale
                              ? 'Store Owner Counter'
                              : `${sale.counter_name || (isOwnerSale ? 'Owner Master Counter' : 'Counter 1')} • ${
                                  sale.created_by_name || (isOwnerSale ? 'Shop Owner' : 'Counter Staff')
                                }`;
                          return (
                            <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              isOwnerSale
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/40'
                                : 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800/40'
                            }`}>
                              {isOwnerSale ? (
                                ownerAvatarUrl ? (
                                  <img src={ownerAvatarUrl} alt="" className="w-3.5 h-3.5 rounded-full object-cover border border-amber-400 shrink-0" />
                                ) : (
                                  <span>👑</span>
                                )
                              ) : (
                                <span>👤</span>
                              )}
                              <span>📍 {counterText}</span>
                              {isOwnerAccount && sale.created_by_email && (
                                <span className="text-[10px] font-normal opacity-75 hidden sm:inline">({sale.created_by_email})</span>
                              )}
                            </span>
                          );
                        })()}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-[#8FA69C] font-medium">
                        {/* Creation Date & Time Badge */}
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-slate-100 dark:bg-[#1A2A25] text-slate-800 dark:text-[#E7F0EC] border border-slate-200 dark:border-[#24352F]">
                          <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>{formatSaleDate(sale.created_at, sale.sale_date)}</span>
                          <span className="text-slate-300 dark:text-slate-600">|</span>
                          <Clock className="w-3 h-3 text-amber-500" />
                          <span>{formatSaleTime(sale.created_at) || '—'}</span>
                        </span>
                        <span>&bull;</span>
                        <span className="font-semibold text-slate-700 dark:text-[#E7F0EC]">{sale.customer_name}</span>
                        {sale.customer_phone && <span>({sale.customer_phone})</span>}
                        {sale.customer_gender && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-[#1A2A25] text-slate-700 dark:text-[#8FA69C] border border-slate-200 dark:border-[#24352F]">
                            {sale.customer_gender === 'Male' ? '👨' : sale.customer_gender === 'Female' ? '👩' : '🧑'}
                            {sale.customer_gender === 'Male' 
                              ? ('Male') 
                              : sale.customer_gender === 'Female' 
                              ? ('Female') 
                              : ('Other')}
                            {sale.customer_age_group && ` • ${sale.customer_age_group}`}
                            {sale.customer_age && ` (${sale.customer_age}y)`}
                          </span>
                        )}
                      </div>

                      {/* Purchased Products Preview on Row */}
                      {sale.items && sale.items.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {sale.items.map((it, idx) => (
                            <span 
                              key={idx} 
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/40"
                            >
                              <span>📦</span>
                              <span>{it.product_name}</span>
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold">({it.quantity} {it.unit})</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Financial details & Action Buttons */}
                    <div className="flex items-center justify-between sm:justify-end gap-4">
                      <div className="text-right">
                        <div className="text-lg font-black text-slate-900 dark:text-white">
                          ₹{sale.net_amount.toLocaleString('en-IN')}
                        </div>
                        {hasReturn && (
                          <div className="text-[10px] text-slate-400 line-through">
                            {'Orig'}: ₹{originalGross.toLocaleString('en-IN')}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500 dark:text-[#8FA69C]">
                          {sale.payment_mode === 'Split' && (
                            <span>{'Cash'}: ₹{sale.cash_amount} | UPI: ₹{sale.online_amount}</span>
                          )}
                          {sale.discount > 0 && <span>{t('discount')}: ₹{sale.discount}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setReturnTarget({
                            invoiceNo: sale.invoice_no,
                            customerName: sale.customer_name,
                            customerPhone: sale.customer_phone,
                            productId: sale.items?.[0]?.product_id
                          })}
                          className="px-2 py-1 rounded-lg text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-950/50 flex items-center gap-1 text-[11px] font-bold transition"
                          title={'Record Customer Return'}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{'Return'}</span>
                        </button>

                        <button
                          onClick={() => setSelectedSaleForView(sale)}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-[#8FA69C] hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-[#1A2A25]"
                          title={'View Bill Details'}
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {isOwnerAccount && (
                          <>
                            {/* Edit Bill Button (Owner only) */}
                            <button
                              onClick={() => openEditModal(sale)}
                              className="p-1.5 rounded-lg text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                              title={'Edit Bill'}
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>

                            {/* Delete Bill Button (Owner only) */}
                            <button
                              onClick={() => setSaleToDelete(sale)}
                              className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              title={'Delete Bill'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => toggleExpand(sale.id)}
                          className="p-1.5 rounded-lg text-slate-500 dark:text-[#8FA69C] hover:bg-slate-200 dark:hover:bg-[#1A2A25]"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                  </div>

                  {/* Expanded Items Drawer */}
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-[#24352F] bg-slate-50 dark:bg-[#1A2A25] p-3 rounded-xl space-y-2 text-xs">
                      <div className="font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between pb-1 border-b border-slate-200/60 dark:border-[#24352F]">
                        <span>{'Items in this Bill:'}</span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-black">₹{sale.net_amount}</span>
                      </div>
                      
                      {sale.items?.map((it, idx) => {
                        const gross = Number(((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)).toFixed(2));
                        const itemDisc = typeof it.discount === 'number'
                          ? it.discount
                          : Math.max(0, Number((gross - (Number(it.total_price) || 0)).toFixed(2)));
                        return (
                          <div key={idx} className="flex justify-between items-center gap-2 text-slate-700 dark:text-[#8FA69C]">
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-slate-800 dark:text-[#E7F0EC]">{it.product_name}</span>
                              {itemDisc > 0 && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                                  Disc -₹{itemDisc}
                                </span>
                              )}
                            </div>
                            <span className="font-semibold text-slate-900 dark:text-white shrink-0">
                              {it.quantity} {it.unit} &times; ₹{it.unit_price} = <b className="text-emerald-700 dark:text-emerald-400">₹{it.total_price}</b>
                            </span>
                          </div>
                        );
                      })}

                      {/* Returned Items Box */}
                      {saleReturns.length > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-purple-200/60 dark:border-purple-800/50 space-y-1 bg-purple-50/50 dark:bg-purple-950/20 p-2.5 rounded-xl">
                          <div className="font-bold text-[11px] text-purple-900 dark:text-purple-300 flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <RotateCcw className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                              <span>{'Returned Items:'}</span>
                            </span>
                            <span className="font-black text-rose-600 dark:text-rose-400">-₹{totalRefundedOnSale}</span>
                          </div>
                          {saleReturns.map(sr => (
                            <div key={sr.id} className="flex justify-between items-center text-[10px] text-slate-600 dark:text-slate-300 py-0.5">
                              <span>&bull; {sr.product_name} ({sr.quantity} {sr.unit} &times; ₹{sr.unit_price}) &bull; <span className="font-mono text-purple-600 dark:text-purple-400 font-bold">#{sr.return_no}</span></span>
                              <span className="font-bold text-rose-600 dark:text-rose-400">-₹{sr.refund_amount} ({sr.refund_mode})</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-12 text-center text-slate-400 dark:text-[#8FA69C] text-xs">
            {'No sales bills found for this period.'}
          </div>
        )}
        <LoadOlderHistoryButton entity="sales" className="pb-4" />
      </div>

      {/* BILL VIEW & REPRINT MODAL */}
      {selectedSaleForView && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#131F1B] rounded-3xl max-w-sm w-full p-6 shadow-2xl space-y-4 border border-slate-200/80 dark:border-[#24352F]">
            
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#24352F] pb-2">
              <span className="text-xs font-bold text-slate-500 dark:text-[#8FA69C]">
                {'Receipt Details:'} {selectedSaleForView.invoice_no}
              </span>
              <button 
                onClick={() => setSelectedSaleForView(null)}
                className="text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div id="printable-receipt" className="bg-slate-50 dark:bg-[#1A2A25] p-4 rounded-xl border border-dashed border-slate-300 dark:border-[#24352F] font-mono text-xs space-y-2">
              <div className="text-center border-b border-slate-200 dark:border-[#24352F] pb-2 space-y-0.5">
                {hasCustomStoreLogo(activeStore) && (
                  <img
                    src={activeStore.logo_url!}
                    alt={activeStore.name}
                    className="w-11 h-11 rounded-xl object-contain mx-auto mb-1 border border-slate-200 dark:border-[#24352F] bg-white p-0.5"
                  />
                )}
                <div className="font-bold text-sm text-slate-900 dark:text-white">{activeStore.name || t('shopName')}</div>
                {activeStore.tagline && (
                  <div className="text-[10px] text-slate-500 dark:text-[#8FA69C]">{activeStore.tagline}</div>
                )}
                {(activeStore.address || activeStore.city || activeStore.phone || activeStore.gst_number) && (
                  <div className="text-[10px] text-slate-500 dark:text-[#8FA69C]">
                    {[
                      [activeStore.address, activeStore.city].filter(Boolean).join(', '),
                      activeStore.phone ? `Mo: ${activeStore.phone}` : '',
                      activeStore.gst_number ? `GSTIN: ${activeStore.gst_number}` : ''
                    ].filter(Boolean).join(' • ')}
                  </div>
                )}
              </div>

              <div className="flex justify-between items-center text-[11px] text-slate-700 dark:text-[#E7F0EC] pt-1">
                <span>{'Bill:'} <b className="font-mono text-slate-900 dark:text-white">{selectedSaleForView.invoice_no}</b></span>
                <span className="font-bold">{formatSaleDate(selectedSaleForView.created_at, selectedSaleForView.sale_date)}</span>
              </div>
              <div className="flex justify-between items-center text-[10px] text-slate-500 dark:text-[#8FA69C]">
                <span>{'Counter:'} {selectedSaleForView.counter_name || (selectedSaleForView.admin_slot === 2 ? 'Counter 2' : 'Counter 1')}</span>
                <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>{formatSaleTime(selectedSaleForView.created_at) || '—'}</span>
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-700 dark:text-[#E7F0EC]">
                <span>{t('customerName')}: {selectedSaleForView.customer_name}</span>
                {selectedSaleForView.customer_gender && (
                  <span className="text-[10px] text-slate-500">
                    {selectedSaleForView.customer_gender === 'Male' ? '👨 ' : selectedSaleForView.customer_gender === 'Female' ? '👩 ' : '🧑 '}
                    {selectedSaleForView.customer_gender} ({selectedSaleForView.customer_age_group || (selectedSaleForView.customer_age ? `${selectedSaleForView.customer_age}y` : '')})
                  </span>
                )}
              </div>

              <div className="border-t border-b border-slate-200 dark:border-[#24352F] py-1.5 space-y-1">
                {selectedSaleForView.items && selectedSaleForView.items.length > 0 ? (
                  selectedSaleForView.items.map((it, i) => {
                    const gross = Number(((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)).toFixed(2));
                    const itemDisc = typeof it.discount === 'number'
                      ? it.discount
                      : Math.max(0, Number((gross - (Number(it.total_price) || 0)).toFixed(2)));
                    return (
                      <div key={i} className="space-y-0.5 text-[11px] text-slate-800 dark:text-[#E7F0EC]">
                        <div className="flex justify-between gap-2">
                          <span className="truncate max-w-[150px] font-semibold">{it.product_name}</span>
                          <span className="font-mono">{it.quantity} {it.unit} &times; ₹{it.unit_price} = ₹{it.total_price}</span>
                        </div>
                        {itemDisc > 0 && (
                          <div className="text-[10px] text-emerald-700 dark:text-emerald-400 text-right font-semibold">
                            Item Disc: -₹{itemDisc}
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center text-[11px] text-slate-500 py-1">
                    {'Dairy Products'} &bull; ₹{selectedSaleForView.net_amount}
                  </div>
                )}
              </div>

              {/* Return Deductions on receipt if any */}
              {(() => {
                const viewModalReturns = (returns || []).filter(r => 
                  (selectedSaleForView && r.sale_id === selectedSaleForView.id) || 
                  (selectedSaleForView && r.invoice_no && r.invoice_no.trim().toLowerCase() === selectedSaleForView.invoice_no.trim().toLowerCase())
                );
                const viewModalRefundSum = Number(viewModalReturns.reduce((acc, r) => acc + r.refund_amount, 0).toFixed(2));
                if (viewModalReturns.length === 0) return null;

                return (
                  <div className="border-b border-dashed border-purple-300 dark:border-purple-800 py-1.5 space-y-0.5 text-purple-900 dark:text-purple-300 bg-purple-50/60 dark:bg-purple-950/30 px-2 rounded-lg">
                    <div className="text-[10px] font-bold uppercase tracking-wider flex items-center justify-between">
                      <span>{'Return Deduction:'}</span>
                      <span className="text-rose-600 dark:text-rose-400 font-extrabold">-₹{viewModalRefundSum}</span>
                    </div>
                    {viewModalReturns.map((mr, idx) => (
                      <div key={idx} className="flex justify-between text-[10px] text-slate-600 dark:text-slate-300">
                        <span>- {mr.product_name} ({mr.quantity} {mr.unit})</span>
                        <span className="font-semibold">-₹{mr.refund_amount}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}

              <div className="space-y-0.5 text-right font-bold text-xs pt-1 text-slate-900 dark:text-white">
                {selectedSaleForView.discount > 0 && (
                  <div className="text-slate-500 dark:text-[#8FA69C]">{t('discount')} -₹{selectedSaleForView.discount}</div>
                )}
                <div className="text-sm text-emerald-700 dark:text-emerald-400">{t('netAmount')} ₹{selectedSaleForView.net_amount}</div>
                <div className="text-[10px] font-normal text-slate-500 dark:text-[#8FA69C]">
                  {t('paymentMethod')}: {selectedSaleForView.payment_mode}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (selectedSaleForView) {
                    viewReportPDF(getSaleInvoicePayload(selectedSaleForView));
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2621] text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1 border border-slate-300 dark:border-slate-700 active:scale-95"
              >
                <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{'View'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (selectedSaleForView) {
                    printReport(getSaleInvoicePayload(selectedSaleForView));
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1 active:scale-95"
              >
                <Printer className="w-3.5 h-3.5 text-emerald-400" />
                <span>{'Print'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (selectedSaleForView) {
                    downloadReportPDF({
                      ...getSaleInvoicePayload(selectedSaleForView),
                      title: `Bill_${selectedSaleForView.invoice_no}`
                    });
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1 active:scale-95"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{'Download'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* RETURN PRODUCT MODAL */}
      {returnTarget && (
        <ReturnProductModal
          onClose={() => setReturnTarget(null)}
          prefillProductId={returnTarget.productId}
          prefillInvoiceNo={returnTarget.invoiceNo}
          prefillCustomerName={returnTarget.customerName}
          prefillCustomerPhone={returnTarget.customerPhone}
        />
      )}

      {/* EDIT SALE MODAL */}
      {editingSale && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#131F1B] rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 border border-slate-200/80 dark:border-[#24352F] my-8 animate-fadeIn">
            
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#24352F] pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Edit2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <span>{'Edit Invoice'}</span>
                </h3>
                <span className="text-xs font-mono text-slate-500 font-bold">#{editingSale.invoice_no}</span>
              </div>
              <button 
                onClick={() => setEditingSale(null)}
                className="text-slate-400 hover:text-slate-600 dark:text-[#8FA69C] dark:hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              
              {/* Customer Name & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {'Customer Name:'}
                  </label>
                  <input
                    type="text"
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {'Phone Number:'}
                  </label>
                  <input
                    type="tel"
                    value={editCustomerPhone}
                    onChange={(e) => setEditCustomerPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Gender & Age Group */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {'Gender:'}
                  </label>
                  <div className="flex gap-1">
                    {(['Male', 'Female', 'Other'] as CustomerGender[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setEditCustomerGender(g)}
                        className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                          editCustomerGender === g
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-600 dark:text-[#8FA69C]'
                        }`}
                      >
                        {g === 'Male' ? '👨 Male' : g === 'Female' ? '👩 Female' : '🧑 Other'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {'Age Group:'}
                  </label>
                  <select
                    value={editCustomerAgeGroup}
                    onChange={(e) => setEditCustomerAgeGroup(e.target.value as CustomerAgeGroup)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Kids (<18)">&lt;18 (Kids)</option>
                    <option value="Youth (18-25)">18-25 (Youth)</option>
                    <option value="Adults (26-45)">26-45 (Adults)</option>
                    <option value="Senior (45+)">45+ (Senior)</option>
                  </select>
                </div>
              </div>

              {/* Payment Mode & Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {'Payment Mode:'}
                  </label>
                  <select
                    value={editPaymentMode}
                    onChange={(e) => setEditPaymentMode(e.target.value as PaymentMode)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Cash">{'Cash'}</option>
                    <option value="Online_UPI">{'Online UPI (GPay/PhonePe)'}</option>
                    <option value="Udhar">{'Udhar (Credit)'}</option>
                    <option value="Split">{'Split Pay'}</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {'Discount (₹):'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editDiscount || ''}
                    placeholder="0"
                    onChange={(e) => setEditDiscount(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 text-right"
                  />
                </div>
              </div>

              {/* Items in Bill */}
              <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-[#24352F]">
                <div className="flex items-center justify-between font-bold text-slate-700 dark:text-slate-300">
                  <span>{'Bill Items:'}</span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {editItems.length} {'items'}
                  </span>
                </div>

                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {editItems.map((item, idx) => (
                    <div 
                      key={idx} 
                      className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#1A2A25] border border-slate-200/60 dark:border-[#24352F]"
                    >
                      <div className="flex-1 min-w-0 pr-2">
                        <span className="font-semibold text-slate-900 dark:text-white truncate block">{item.product_name}</span>
                        <span className="text-[10px] text-slate-500">₹{item.unit_price} / {item.unit}</span>
                      </div>

                      {/* Quantity Editor Controls */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const newQty = Math.max(0.1, Number((item.quantity - 1).toFixed(2)));
                            setEditItems(prev => prev.map((it, i) => i === idx ? {
                              ...it,
                              quantity: newQty,
                              total_price: Number((newQty * it.unit_price).toFixed(2))
                            } : it));
                          }}
                          className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center font-bold text-slate-700 dark:text-white hover:bg-slate-300"
                        >
                          <Minus className="w-3 h-3" />
                        </button>

                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={item.quantity}
                          onChange={(e) => {
                            const q = Math.max(0.01, parseFloat(e.target.value) || 0.01);
                            setEditItems(prev => prev.map((it, i) => i === idx ? {
                              ...it,
                              quantity: q,
                              total_price: Number((q * it.unit_price).toFixed(2))
                            } : it));
                          }}
                          className="w-14 px-1.5 py-0.5 rounded border border-slate-300 dark:border-[#24352F] bg-white dark:bg-[#131F1B] font-bold text-center text-slate-900 dark:text-white text-xs"
                        />

                        <button
                          type="button"
                          onClick={() => {
                            const newQty = Number((item.quantity + 1).toFixed(2));
                            setEditItems(prev => prev.map((it, i) => i === idx ? {
                              ...it,
                              quantity: newQty,
                              total_price: Number((newQty * it.unit_price).toFixed(2))
                            } : it));
                          }}
                          className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center font-bold text-slate-700 dark:text-white hover:bg-slate-300"
                        >
                          <Plus className="w-3 h-3" />
                        </button>

                        <span className="w-16 text-right font-black text-emerald-700 dark:text-emerald-400">
                          ₹{item.total_price}
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            setEditItems(prev => prev.filter((_, i) => i !== idx));
                          }}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg ml-1"
                          title={'Remove Item'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Total Calculation Preview */}
              {(() => {
                const sub = Number(editItems.reduce((acc, it) => acc + (it.total_price || 0), 0).toFixed(2));
                const net = Math.max(0, Number((sub - (Number(editDiscount) || 0)).toFixed(2)));
                return (
                  <div className="p-3 rounded-2xl bg-slate-100 dark:bg-[#1A2A25] space-y-1 font-bold">
                    <div className="flex justify-between text-slate-600 dark:text-slate-400 text-xs">
                      <span>{'Subtotal:'}</span>
                      <span>₹{sub.toFixed(2)}</span>
                    </div>
                    {editDiscount > 0 && (
                      <div className="flex justify-between text-rose-600 text-xs">
                        <span>{'Discount:'}</span>
                        <span>-₹{Number(editDiscount).toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400 text-sm font-black pt-1 border-t border-slate-200 dark:border-[#24352F]">
                      <span>{'Updated Net Total:'}</span>
                      <span className="text-base">₹{net.toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}

            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#24352F]">
              <button
                type="button"
                onClick={() => setEditingSale(null)}
                disabled={isSavingEdit}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2A25] text-slate-700 dark:text-slate-200 font-bold text-xs active:scale-95 transition"
              >
                {'Cancel'}
              </button>

              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={isSavingEdit || editItems.length === 0}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-black text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingEdit ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {saleToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#131F1B] rounded-3xl max-w-sm w-full p-6 shadow-2xl space-y-4 border border-rose-200 dark:border-rose-900/60 animate-fadeIn">
            
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {'Delete Invoice Confirmation'}
                </h3>
                <span className="text-xs font-mono text-rose-600 dark:text-rose-400 font-bold">#{saleToDelete.invoice_no}</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/60 dark:border-rose-900/40 text-xs text-rose-950 dark:text-rose-200 space-y-1">
              <div><strong>{'Customer:'}</strong> {saleToDelete.customer_name}</div>
              <div><strong>{'Amount:'}</strong> ₹{saleToDelete.net_amount} ({saleToDelete.payment_mode})</div>
              <div><strong>{'Date & Time:'}</strong> {formatSaleDateTime(saleToDelete.created_at, saleToDelete.sale_date).dateTimeFormatted}</div>
              <p className="text-[11px] text-rose-700 dark:text-rose-400 pt-1 border-t border-rose-200/50 dark:border-rose-900/40 font-medium">
                {'⚠️ This bill will be permanently deleted from sales ledger and Supabase.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSaleToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A2A25] text-slate-700 dark:text-slate-200 font-bold text-xs active:scale-95 transition"
              >
                {'Cancel'}
              </button>

              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md shadow-rose-600/20 active:scale-95 transition"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeleting ? 'Deleting...' : 'Yes, Delete Bill'}</span>
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
