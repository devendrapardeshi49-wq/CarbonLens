import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import {
  ActionItemDto,
  ActionStatus5,
  apiCreateAction,
  apiDeleteAction,
  apiListActions,
  apiUpdateAction,
} from '../services/api';
import { Badge, PageHeader } from '../components/ui/Badges';
import { formatCo2e, formatInr } from '../utils/calculations';

const STATUS_OPTIONS: ActionStatus5[] = [
  'Recommended',
  'Planned',
  'In Progress',
  'Completed',
  'On Hold',
];

const STATUS_VARIANT: Record<ActionStatus5, 'slate' | 'forest' | 'gold' | 'teal' | 'amber'> = {
  Recommended: 'slate',
  Planned: 'forest',
  'In Progress': 'gold',
  Completed: 'teal',
  'On Hold': 'amber',
};

export const ActionTrackerPage: React.FC = () => {
  const { business, user, isDemoAccount, tasks, addTask, updateTask, deleteTask, notify } = useCarbonLens();
  const businessId = business.businessId || user?.business_id || '';
  const canCallApi = Boolean(user && !isDemoAccount && businessId);

  const [actions, setActions] = useState<ActionItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, {
    elecSaved: string;
    fuelSaved: string;
    grossSavings: string;
    expense: string;
    docRef: string;
  }>>({});

  // New action form
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const [targetDate, setTargetDate] = useState('2027-04-30');
  const [status, setStatus] = useState<ActionStatus5>('Planned');
  const [investment, setInvestment] = useState('0');
  const [estSavings, setEstSavings] = useState('120000');
  const [estReduction, setEstReduction] = useState('8500');

  const mapTaskToDto = (t: (typeof tasks)[number]): ActionItemDto => ({
    id: t.id,
    business_id: businessId || 'DEMO-SGEW-001',
    recommendation_id: t.recommendationId ?? null,
    title: t.title,
    responsible_person: t.owner,
    implementation_date: t.targetDate,
    investment_amount_inr: 0,
    status: t.status === 'Not Started' ? 'Planned' : (t.status as ActionStatus5),
    estimated_annual_savings_inr: t.estimatedSavingsInr,
    estimated_co2e_reduction_kg: t.estimatedReductionKg,
    actual_electricity_kwh_saved: null,
    actual_fuel_saved_litres: null,
    actual_gross_savings_inr: t.actualSavingsInr > 0 ? t.actualSavingsInr : null,
    actual_expense_inr: null,
    actual_net_savings_inr: t.actualSavingsInr > 0 ? t.actualSavingsInr : null,
    actual_co2e_reduction_kg: t.actualReductionKg > 0 ? t.actualReductionKg : null,
    actual_supporting_doc_ref: '',
    has_verified_actuals: t.actualSavingsInr > 0 || t.actualReductionKg > 0,
    notes: t.notes || '',
    created_at: '2026-12-26',
    updated_at: '2026-12-26',
  });

  const fetchActions = useCallback(async () => {
    if (isDemoAccount) {
      const demoRows = tasks.map(mapTaskToDto);
      setActions(demoRows);
      return;
    }
    if (!canCallApi) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiListActions(businessId);
      setActions(res.actions);
      const nextDrafts: typeof drafts = {};
      for (const a of res.actions) {
        nextDrafts[a.id] = {
          elecSaved: a.actual_electricity_kwh_saved !== null ? String(a.actual_electricity_kwh_saved) : '',
          fuelSaved: a.actual_fuel_saved_litres !== null ? String(a.actual_fuel_saved_litres) : '',
          grossSavings: a.actual_gross_savings_inr !== null ? String(a.actual_gross_savings_inr) : '',
          expense: a.actual_expense_inr !== null ? String(a.actual_expense_inr) : '',
          docRef: a.actual_supporting_doc_ref || '',
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load actions from server.';
      setLoadError(msg);
      notify('error', 'Failed to load actions', msg);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoAccount, tasks, canCallApi, businessId, notify]);

  useEffect(() => {
    fetchActions();
  }, [fetchActions]);

  const totalEstSavings = actions.reduce((s, a) => s + a.estimated_annual_savings_inr, 0);
  const totalActualNetSavings = actions
    .filter((a) => a.has_verified_actuals && a.actual_net_savings_inr !== null)
    .reduce((s, a) => s + (a.actual_net_savings_inr || 0), 0);
  const totalActualKg = actions
    .filter((a) => a.has_verified_actuals && a.actual_co2e_reduction_kg !== null)
    .reduce((s, a) => s + (a.actual_co2e_reduction_kg || 0), 0);
  const completedCount = actions.filter((a) => a.status === 'Completed').length;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setFormError(null);
    if (!title.trim() || title.trim().length < 2) {
      const msg = 'Please enter an action title (at least 2 characters).';
      setFormError(msg);
      notify('error', 'Validation error', msg);
      return;
    }
    if (isDemoAccount) {
      addTask({
        id: `task-demo-${Date.now()}`,
        title: title.trim(),
        owner: owner.trim() || 'Plant Operations',
        targetDate,
        status: status === 'Completed' ? 'Completed' : status === 'In Progress' ? 'In Progress' : 'Not Started',
        estimatedSavingsInr: Number(estSavings) || 0,
        actualSavingsInr: 0,
        estimatedReductionKg: Math.max(0, Number(estReduction) || 0),
        actualReductionKg: 0,
        progressPercent: status === 'Completed' ? 100 : status === 'In Progress' ? 50 : 0,
        notes: 'DEMO DATA — Added locally in demo mode.',
      });
      setTitle('');
      setOwner('');
      notify('success', 'Demo action added', 'Updates live in demo session.');
      return;
    }
    if (!canCallApi) {
      const msg = 'Please sign in with an active business account to save actions.';
      setFormError(msg);
      notify('warning', 'Sign in required', msg);
      return;
    }
    setCreating(true);
    try {
      const res = await apiCreateAction({
        business_id: businessId,
        title: title.trim(),
        responsible_person: owner.trim() || 'Plant Operations',
        implementation_date: targetDate,
        investment_amount_inr: Math.max(0, Number(investment) || 0),
        status,
        estimated_annual_savings_inr: Number(estSavings) || 0,
        estimated_co2e_reduction_kg: Math.max(0, Number(estReduction) || 0),
      });
      const created = res?.action;
      if (!created || !created.id) {
        throw new Error('Server did not confirm the saved action.');
      }
      setActions((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
      setTitle('');
      setOwner('');
      setLoadError(null);
      notify('success', 'Action saved', `"${created.title}" persisted to your account. Estimates stay separate from verified actuals.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save action. Please try again.';
      setFormError(msg);
      notify('error', 'Failed to create action', msg);
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (action: ActionItemDto, nextStatus: ActionStatus5) => {
    if (isDemoAccount) {
      updateTask(action.id, {
        status: nextStatus === 'Completed' ? 'Completed' : nextStatus === 'In Progress' ? 'In Progress' : 'Not Started',
        progressPercent: nextStatus === 'Completed' ? 100 : nextStatus === 'In Progress' ? 50 : 0,
      });
      notify('info', 'Status updated', `${action.title} → ${nextStatus}`);
      return;
    }
    setSavingId(action.id);
    try {
      await apiUpdateAction(action.id, { status: nextStatus });
      await fetchActions();
      notify('info', 'Status updated', `${action.title} → ${nextStatus}`);
    } catch (err) {
      notify('error', 'Update failed', err instanceof Error ? err.message : 'Check backend.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveActuals = async (action: ActionItemDto) => {
    const d = drafts[action.id];
    if (!d) return;
    const payload: Parameters<typeof apiUpdateAction>[1] = {
      status: action.status,
    };
    if (d.elecSaved.trim() !== '') payload.actual_electricity_kwh_saved = Number(d.elecSaved);
    if (d.fuelSaved.trim() !== '') payload.actual_fuel_saved_litres = Number(d.fuelSaved);
    if (d.grossSavings.trim() !== '') payload.actual_gross_savings_inr = Number(d.grossSavings);
    if (d.expense.trim() !== '') payload.actual_expense_inr = Number(d.expense);
    if (d.docRef.trim() !== '') payload.actual_supporting_doc_ref = d.docRef.trim();

    setSavingId(action.id);
    try {
      await apiUpdateAction(action.id, payload);
      await fetchActions();
      notify('success', 'Actuals saved', 'Achieved CO₂e & net savings calculated strictly from measured inputs.');
    } catch (err) {
      notify('error', 'Could not save actuals', err instanceof Error ? err.message : 'Check values.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (action: ActionItemDto) => {
    if (isDemoAccount) {
      deleteTask(action.id);
      notify('info', 'Demo action deleted', action.title);
      return;
    }
    try {
      await apiDeleteAction(action.id);
      await fetchActions();
      notify('info', 'Action deleted', action.title);
    } catch (err) {
      notify('error', 'Delete failed', err instanceof Error ? err.message : 'Check backend.');
    }
  };

  const updateDraft = (id: string, field: keyof (typeof drafts)[string], value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || { elecSaved: '', fuelSaved: '', grossSavings: '', expense: '', docRef: '' }), [field]: value },
    }));
  };

  return (
    <div>
      <PageHeader
        title="Carbon Action Tracker"
        subtitle="Backend-persisted implementation tracker supporting Recommended, Planned, In Progress, Completed & On Hold — strictly separating estimates from verified actuals."
        badge={businessId}
        actions={
          <button onClick={fetchActions} disabled={loading} className="cl-btn-secondary text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        }
      />

      {loadError && !isDemoAccount && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
          <span><strong>Could not load actions:</strong> {loadError}</span>
          <button type="button" onClick={fetchActions} className="cl-btn-secondary py-1 px-2.5 text-[11px]">Retry</button>
        </div>
      )}
      {isDemoAccount && (
        <div className="mb-6 rounded-xl border border-[#EFE1BE] bg-[#FFF7E6] p-3.5 text-xs text-[#9A5B0B]">
          <strong>DEMO DATA:</strong> Interactive in-browser Action Tracker for Shree Ganesh Engineering Works. Changes stay strictly inside demo mode.
        </div>
      )}

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase text-[#475569]">Total Actions</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
            {completedCount} / {actions.length}
          </div>
          <div className="text-xs text-[#64748B]">completed initiatives</div>
        </div>
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase text-[#475569]">Estimated Savings</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#0B2F24] cl-tabular">
            {formatInr(totalEstSavings, true)}
          </div>
          <div className="text-xs text-[#64748B]">planned annual estimate</div>
        </div>
        <div className="cl-card p-5">
          <div className="text-xs font-semibold uppercase text-[#475569]">Verified Actual Savings</div>
          <div className="mt-1 font-display text-2xl font-bold text-[#00A676] cl-tabular">
            {formatInr(totalActualNetSavings, true)}
          </div>
          <div className="text-xs text-[#64748B]">only when actuals entered</div>
        </div>
        <div className="rounded-xl bg-[#0B2F24] p-5 text-white">
          <div className="text-xs font-semibold uppercase text-[#A7F3D0]">Achieved CO₂e Cut</div>
          <div className="mt-1 font-display text-2xl font-bold cl-tabular">
            {formatCo2e(totalActualKg)}
          </div>
          <div className="text-xs text-[#DCE8E2]/80">never copied from estimates</div>
        </div>
      </div>

      {/* Add Action Form */}
      <form onSubmit={handleAdd} className="cl-card p-5 mb-6">
        <h2 className="text-sm font-bold text-[#0B2F24] mb-3 flex items-center gap-2">
          <Plus className="h-4 w-4 text-[#00A676]" /> Add Reduction Action
        </h2>
        {formError && (
          <div className="mb-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
            {formError}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
          <div className="lg:col-span-2">
            <label className="cl-label">Action Title</label>
            <input
              className="cl-input text-xs"
              placeholder="e.g., Replace Bay A & B fluorescent lamps with LEDs"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              minLength={2}
            />
          </div>
          <div>
            <label className="cl-label">Responsible Person</label>
            <input
              className="cl-input text-xs"
              placeholder="Name / Role"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            />
          </div>
          <div>
            <label className="cl-label">Initial Status</label>
            <select
              className="cl-input text-xs"
              value={status}
              onChange={(e) => setStatus(e.target.value as ActionStatus5)}
            >
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="cl-label">Target Date</label>
            <input type="date" className="cl-input text-xs" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">Investment (₹)</label>
            <input type="number" min={0} className="cl-input text-xs cl-tabular" value={investment} onChange={(e) => setInvestment(e.target.value)} />
          </div>
          <div>
            <label className="cl-label">Est. Savings (₹/yr)</label>
            <input type="number" className="cl-input text-xs cl-tabular" value={estSavings} onChange={(e) => setEstSavings(e.target.value)} />
          </div>
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label className="cl-label">Est. Cut (kg CO₂e/yr)</label>
              <input type="number" min={0} className="cl-input text-xs cl-tabular" value={estReduction} onChange={(e) => setEstReduction(e.target.value)} />
            </div>
            <button type="submit" disabled={creating} className="cl-btn-primary py-2.5 text-xs shrink-0 disabled:opacity-60">
              <Plus className="h-4 w-4" /> {creating ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </form>

      {/* Action List */}
      <div className="space-y-4">
        {actions.length === 0 ? (
          <div className="cl-card p-8 text-center text-xs text-[#475569]">
            No actions saved yet for <strong>{businessId}</strong>. Add a task above or click <strong>Add to Tracker</strong> from the Recommendations page.
          </div>
        ) : (
          actions.map((action) => {
            const d = drafts[action.id] || { elecSaved: '', fuelSaved: '', grossSavings: '', expense: '', docRef: '' };
            return (
              <div key={action.id} className="cl-card p-5 space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckSquare className="h-4 w-4 text-[#155E3B] shrink-0" />
                      <h3 className="text-sm font-bold text-[#0B2F24]">{action.title}</h3>
                      <Badge variant={STATUS_VARIANT[action.status] || 'slate'}>{action.status}</Badge>
                      {action.has_verified_actuals ? (
                        <Badge variant="teal">Actuals Recorded</Badge>
                      ) : (
                        <Badge variant="amber">Estimate Only</Badge>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-[#475569]">
                      Owner: <strong>{action.responsible_person}</strong> · Target: <strong>{action.implementation_date || 'Unset'}</strong> · CapEx: <strong>{formatInr(action.investment_amount_inr)}</strong>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 text-xs">
                      <span className="text-[#475569]">
                        Estimated: <strong className="font-mono text-[#0B2F24]">{formatInr(action.estimated_annual_savings_inr)}/yr</strong> &amp; <strong className="font-mono text-[#0B2F24]">{formatCo2e(action.estimated_co2e_reduction_kg)}/yr</strong>
                      </span>
                      <span className="text-[#155E3B]">
                        Actual Achieved:{' '}
                        <strong className="font-mono">
                          {action.actual_net_savings_inr !== null ? formatInr(action.actual_net_savings_inr) : 'Not recorded'}
                        </strong>
                        {' · '}
                        <strong className="font-mono">
                          {action.actual_co2e_reduction_kg !== null ? formatCo2e(action.actual_co2e_reduction_kg) : 'Not recorded'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      className="cl-input py-1.5 text-xs w-36"
                      value={action.status}
                      disabled={savingId === action.id}
                      onChange={(e) => handleStatusChange(action, e.target.value as ActionStatus5)}
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleDelete(action)}
                      className="rounded-lg border border-[#E2E8E4] p-2 text-[#94A3B8] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1B]"
                      aria-label="Delete action"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Measured Actuals Entry */}
                <div className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-[#475569] mb-2">
                    Record Measured Post-Implementation Actuals (optional — updates achieved totals strictly from real inputs)
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6 items-end text-xs">
                    <div>
                      <label className="text-[10px] text-[#64748B]">Actual kWh Saved</label>
                      <input type="number" min={0} className="cl-input py-1.5 text-xs cl-tabular" placeholder="e.g. 31000" value={d.elecSaved} onChange={(e) => updateDraft(action.id, 'elecSaved', e.target.value)} />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#64748B]">Actual Fuel Saved (L)</label>
                      <input type="number" min={0} className="cl-input py-1.5 text-xs cl-tabular" placeholder="e.g. 500" value={d.fuelSaved} onChange={(e) => updateDraft(action.id, 'fuelSaved', e.target.value)} />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#64748B]">Gross Savings (₹)</label>
                      <input type="number" min={0} className="cl-input py-1.5 text-xs cl-tabular" placeholder="e.g. 310000" value={d.grossSavings} onChange={(e) => updateDraft(action.id, 'grossSavings', e.target.value)} />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#64748B]">Actual Expense (₹)</label>
                      <input type="number" min={0} className="cl-input py-1.5 text-xs cl-tabular" placeholder="e.g. 5000" value={d.expense} onChange={(e) => updateDraft(action.id, 'expense', e.target.value)} />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#64748B]">Supporting Doc Ref</label>
                      <input type="text" className="cl-input py-1.5 text-xs" placeholder="MSEDCL_Q1_Diff" value={d.docRef} onChange={(e) => updateDraft(action.id, 'docRef', e.target.value)} />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveActuals(action)}
                      disabled={savingId === action.id}
                      className="cl-btn-secondary py-1.5 text-xs justify-center"
                    >
                      <Save className="h-3.5 w-3.5" /> Save Actuals
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
