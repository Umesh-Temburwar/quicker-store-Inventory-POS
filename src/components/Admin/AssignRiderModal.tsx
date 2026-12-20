import React, { useState, useEffect } from 'react';
import { Bike, X, User, Phone, Truck, FileText, CheckCircle2 } from 'lucide-react';
import { getApiBaseUrl } from '../../lib/apiBase';
import { supabase } from '../../lib/supabase';
import { StoreRider } from '../../types';

const BACKEND_BASE = getApiBaseUrl();

export interface AssignRiderModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderId: string;
  orderNumber: string;
  customerName: string;
  currentRiderName?: string;
  currentRiderPhone?: string;
  currentRiderVehicle?: string;
  onRiderAssigned: (rider: {
    rider_id?: string | null;
    rider_name: string;
    rider_phone: string;
    rider_vehicle?: string;
    notes?: string;
    delivery_otp_preview?: string;
  }) => void;
}

// Offline fallback presets if live riders table is empty or unreachable
const FALLBACK_PRESET_RIDERS: StoreRider[] = [
  {
    id: '00000000-0000-0000-0000-000000000021',
    full_name: 'Sunil Rao',
    phone: '9876543210',
    vehicle_no: 'MH-31-DY-1008 (Express Scooter)',
    vehicle_type: 'Express Dairy Fleet Rider',
    duty_status: 'ONLINE',
    is_active: true,
  },
  {
    id: '00000000-0000-0000-0000-000000000022',
    full_name: 'Nilesh Sakhare (Counter 1)',
    phone: '9896000000',
    vehicle_no: 'MH-31-DY-2024 (Store Fleet)',
    vehicle_type: 'Shop Counter Dispatcher',
    duty_status: 'ONLINE',
    is_active: true,
  },
];

export const AssignRiderModal: React.FC<AssignRiderModalProps> = ({
  isOpen,
  onClose,
  orderId,
  orderNumber,
  customerName,
  currentRiderName,
  currentRiderPhone,
  currentRiderVehicle,
  onRiderAssigned,
}) => {
  const [fleetRiders, setFleetRiders] = useState<StoreRider[]>(FALLBACK_PRESET_RIDERS);
  const [selectedRiderId, setSelectedRiderId] = useState<string | null>(null);
  const [riderName, setRiderName] = useState(currentRiderName || 'Sunil Rao');
  const [riderPhone, setRiderPhone] = useState(currentRiderPhone || '9876543210');
  const [riderVehicle, setRiderVehicle] = useState(currentRiderVehicle || 'MH-31-DY-1008');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadLiveRiders = async () => {
      try {
        const { data, error: ridersErr } = await supabase
          .from('riders')
          .select('id, profile_id, store_id, full_name, phone, vehicle_no, vehicle_type, duty_status, is_active')
          .eq('is_active', true)
          .order('duty_status', { ascending: false });
        if (active && !ridersErr && data && data.length > 0) {
          setFleetRiders(data as StoreRider[]);
          if (!currentRiderName) {
            const firstOnline = (data as StoreRider[]).find((r) => r.duty_status === 'ONLINE') || (data as StoreRider[])[0];
            if (firstOnline) {
              setSelectedRiderId(firstOnline.profile_id || firstOnline.id);
              setRiderName(firstOnline.full_name);
              setRiderPhone(firstOnline.phone);
              setRiderVehicle(firstOnline.vehicle_no || '');
            }
          }
        }
      } catch {
        // Keep offline presets seamlessly
      }
    };
    loadLiveRiders();
    return () => {
      active = false;
    };
  }, [isOpen, currentRiderName]);

  if (!isOpen) return null;

  const handleSelectPreset = (preset: StoreRider) => {
    setSelectedRiderId(preset.profile_id || preset.id);
    setRiderName(preset.full_name);
    setRiderPhone(preset.phone);
    setRiderVehicle(preset.vehicle_no || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!riderName.trim()) {
      setError('Rider name is required');
      return;
    }
    if (!riderPhone.trim() || riderPhone.trim().length < 10) {
      setError('Valid 10-digit phone number is required');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let generatedOtpPreview: string | undefined;

      // 1. Prefer backend endpoint (generates hashed Delivery OTP + audit trail)
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token || localStorage.getItem('token');
        const matchedRider = fleetRiders.find((r) => r.id === selectedRiderId || r.profile_id === selectedRiderId);
        const profileRiderId = matchedRider?.profile_id || undefined;
        const fleetRiderId = matchedRider?.id || undefined;

        if (token) {
          const res = await fetch(`${BACKEND_BASE}/ecommerce/admin/orders/${orderId}/assign-rider`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              rider_id: profileRiderId || fleetRiderId,
              rider_name: riderName.trim(),
              rider_phone: riderPhone.trim(),
              rider_vehicle: riderVehicle.trim() || undefined,
              notes: notes.trim() || undefined,
            }),
          });
          if (res.ok) {
            const json = await res.json();
            generatedOtpPreview = json?.data?.delivery_otp_preview;
          }
        }
      } catch {
        // Fallback to direct Supabase update below
      }

      // 2. Also ensure direct Supabase fields stay updated cleanly (respecting profiles FK on assigned_rider_id)
      const matchedRider = fleetRiders.find((r) => r.id === selectedRiderId || r.profile_id === selectedRiderId);
      const updates: Record<string, unknown> = {
        delivery_partner_name: riderName.trim(),
        delivery_partner_phone: riderPhone.trim(),
        delivery_partner_vehicle: riderVehicle.trim() || null,
        updated_at: new Date().toISOString(),
      };
      if (matchedRider?.profile_id) {
        updates.assigned_rider_id = matchedRider.profile_id;
      }
      if (matchedRider?.id) {
        updates.rider_id = matchedRider.id;
      }
      if (notes.trim()) {
        updates.delivery_notes = notes.trim();
      }

      const { error: dbError } = await supabase
        .from('ecommerce_orders')
        .update(updates)
        .eq('id', orderId);

      if (dbError) {
        console.warn('Database update error:', dbError.message);
      }

      onRiderAssigned({
        rider_id: selectedRiderId,
        rider_name: riderName.trim(),
        rider_phone: riderPhone.trim(),
        rider_vehicle: riderVehicle.trim() || undefined,
        notes: notes.trim() || undefined,
        delivery_otp_preview: generatedOtpPreview,
      });

      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to assign rider');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white dark:bg-[#131F1B] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden animate-scale-up">
        {/* Header */}
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Bike className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold">Assign Delivery Boy / Rider</h3>
              <p className="text-xs text-slate-400">
                Order #{orderNumber} • {customerName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {error && (
            <div className="bg-rose-50 text-rose-800 text-xs p-3 rounded-xl border border-rose-200">
              {error}
            </div>
          )}

          {/* Quick Select Live Fleet */}
          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">
              Select Delivery Rider ({fleetRiders.length} active)
            </label>
            <div className="grid grid-cols-1 gap-2 max-h-44 overflow-y-auto">
              {fleetRiders.map((preset) => {
                const isSelected =
                  (selectedRiderId && (preset.profile_id === selectedRiderId || preset.id === selectedRiderId)) ||
                  riderName === preset.full_name;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1A2A25] text-slate-700 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold truncate">{preset.full_name}</span>
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase ${
                            preset.duty_status === 'ONLINE'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                              : preset.duty_status === 'BUSY'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {preset.duty_status}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                        {preset.vehicle_type || 'Fleet Rider'} • {preset.phone}
                      </span>
                    </div>
                    {isSelected && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rider Name */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-slate-500" />
              <span>Rider Full Name</span>
            </label>
            <input
              type="text"
              value={riderName}
              onChange={(e) => setRiderName(e.target.value)}
              placeholder="e.g. Sunil Rao"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
              required
            />
          </div>

          {/* Rider Phone */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-slate-500" />
              <span>Rider Contact Phone</span>
            </label>
            <input
              type="tel"
              value={riderPhone}
              onChange={(e) => setRiderPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
              required
            />
          </div>

          {/* Vehicle Number */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-slate-500" />
              <span>Vehicle Number / Details</span>
            </label>
            <input
              type="text"
              value={riderVehicle}
              onChange={(e) => setRiderVehicle(e.target.value)}
              placeholder="e.g. MH-31-DY-1008 (Scooter)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>

          {/* Special Delivery Instructions / Notes */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              <span>Staff Dispatch Notes</span>
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Deliver chilled milk pack first; collect cash on arrival"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1A2A25] text-slate-900 dark:text-white text-xs font-medium focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
            />
          </div>

          {/* Submit Actions */}
          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all active:scale-95"
            >
              <Bike className="w-4 h-4" />
              <span>{isSubmitting ? 'Assigning...' : 'Confirm Assignment'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
