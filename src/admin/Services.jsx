import React, { useState, useEffect } from 'react';
import WebsiteServicePages from './WebsiteServicePages';
import {
  Settings, Save, Plus, Trash2,
  RefreshCcw, DollarSign, MapPin,
  AlertCircle, CheckCircle2, Clock,
  Info, Layout, Zap, Home as HomeIcon, Star, ListChecks, X as XIcon
} from 'lucide-react';

const ServicesManagement = () => {
  const [services, setServices] = useState([]);
  const [activeRegion, setActiveRegion] = useState('UK');
  const [activeTab, setActiveTab] = useState('Extras'); // Default to Extras as requested
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const [newFeature, setNewFeature] = useState({ name: '', rate: '', type: 'flat', description: '' });

  const fetchServices = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem("adminToken") || "";
      const response = await fetch(`${import.meta.env.VITE_API_URL}/services?region=${activeRegion}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await response.json();
      const clean = (str) => str.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
      const baseNames = ['Residential Cleaning', 'Deep Clean', 'Airbnb Cleaning', 'Office Cleaning', 'End of Tenancy', 'General Cleaning'];
      const roomNames = ['Bedroom', 'Bathroom', 'Cloakroom', 'Kitchen', 'Utility Room', 'Reception Room', 'Conservatory'];

      const mappedData = data.map(s => {
        let cat = s.category; // Use backend category if available
        if (!cat) {
          cat = 'Extras';
          if (baseNames.some(b => clean(b) === clean(s.name))) cat = 'Base';
          else if (roomNames.some(r => clean(r) === clean(s.name))) cat = 'Rooms';
        }
        return { ...s, category: cat, originalCategory: cat };
      });

      setServices(mappedData);
    } catch (error) {
      console.error('Error fetching services:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchServices(); }, [activeRegion]);

  const handleRateChange = (id, newRate) => {
    setServices(prev => prev.map(s => s._id === id ? { ...s, rate: parseFloat(newRate) || 0 } : s));
  };

  // Weekly/fortnightly hourly prices for regular cleans ("" = use the one-off price).
  const handleRegularRateChange = (id, field, value) => {
    setServices(prev => prev.map(s => s._id === id ? { ...s, [field]: value } : s));
  };

  const handleNameChange = (id, newName) => {
    // Keep originalCategory stable when renaming so the service stays in the right tab
    setServices(prev => prev.map(s => s._id === id ? { ...s, name: newName, originalCategory: s.originalCategory || s.category } : s));
  };

  const handleDescriptionChange = (id, newDesc) => {
    setServices(prev => prev.map(s => s._id === id ? { ...s, description: newDesc } : s));
  };

  const handleTypeChange = (id, newType) => {
    setServices(prev => prev.map(s => s._id === id ? { ...s, type: newType } : s));
  };

  const handleBulletChange = (id, idx, val) => {
    setServices(prev => prev.map(s => {
      if (s._id !== id) return s;
      const bullets = [...(s.bullets || [])];
      bullets[idx] = val;
      return { ...s, bullets };
    }));
  };

  const handleAddBullet = (id) => {
    setServices(prev => prev.map(s => {
      if (s._id !== id) return s;
      return { ...s, bullets: [...(s.bullets || []), ''] };
    }));
  };

  const handleRemoveBullet = (id, idx) => {
    setServices(prev => prev.map(s => {
      if (s._id !== id) return s;
      const bullets = (s.bullets || []).filter((_, i) => i !== idx);
      return { ...s, bullets };
    }));
  };

  // "What's included" (cleaning specification): rows of { title, text } shown to customers.
  const changeSpec = (id, fn) => setServices(prev => prev.map(s => (s._id === id ? { ...s, spec: fn([...(s.spec || [])]) } : s)));

  const saveService = async (service) => {
    setSaving(true);
    try {
      const isExisting = service._id && service._id.match(/^[0-9a-fA-F]{24}$/);
      const url = isExisting
        ? `${import.meta.env.VITE_API_URL}/services/${service._id}`
        : `${import.meta.env.VITE_API_URL}/services`;
      const method = isExisting ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...service,
          name: service.name.trim(),
          region: activeRegion,
          category: service.category || service.originalCategory || 'Extras'
        })
      });
      if (response.ok) {
        setMessage({ type: 'success', text: `"${service.name}" updated successfully!` });
        fetchServices();
        setTimeout(() => setMessage(null), 3000);
      }
    } catch (error) {
      console.error('Save error:', error);
      setMessage({ type: 'error', text: `Failed to update: ${error.message}` });
    } finally { setSaving(false); }
  };

  const deleteService = async (id) => {
    if (!window.confirm('Are you sure you want to remove this pricing entry?')) return;
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL}/services/${id}`, { method: 'DELETE' });
      if (response.ok) fetchServices();
    } catch (error) { console.error('Delete error:', error); }
  };

  const handleAddFeature = async () => {
    if (!newFeature.name || !newFeature.rate) return;
    await saveService({ ...newFeature, name: newFeature.name.trim(), region: activeRegion, category: activeTab });
    setNewFeature({ name: '', rate: '', type: 'flat', description: '' });
  };

  const categories = (() => {
    return {
      'Base': services.filter(s => s.originalCategory === 'Base'),
      'Rooms': services.filter(s => s.originalCategory === 'Rooms'),
      'Extras': services.filter(s => s.originalCategory === 'Extras' || !s.originalCategory)
    };
  })();

  return (
    <div className="space-y-6 animate-in fade-in duration-700 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white tracking-tight">Services & Pricing</h2>
          <p className="text-sm text-white/40 font-medium mt-1">Manage all rates, rooms, and extra add-ons</p>
        </div>
        <div className="flex items-center gap-1 bg-[#0B2D22] border border-white/7 rounded-xl p-1">
          {Object.keys(categories).map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`px-4 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all ${activeTab === tab ? 'bg-emerald-500 text-white shadow-sm' : 'text-white/40 hover:text-white/70'}`}>
              {tab}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-2xl border flex items-center gap-3 animate-in slide-in-from-top-2 ${message.type === 'success' ? 'bg-emerald-500/15 border-emerald-500/25 text-emerald-400' : 'bg-rose-500/15 border-rose-500/25 text-rose-400'}`}>
          {message.type === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          <p className="text-sm font-semibold">{message.text}</p>
        </div>
      )}

      {/* Add New Service for current Tab */}
      <div className="bg-[#0B2D22] border border-white/7 rounded-2xl p-6">
        <h3 className="text-sm font-bold text-white mb-5 flex items-center gap-2">
          <Plus size={16} className="text-emerald-400"/> Add New {activeTab} Service
        </h3>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            placeholder="Name (e.g. Fridge Cleaning)"
            value={newFeature.name}
            onChange={(e) => setNewFeature({...newFeature, name: e.target.value})}
            className="p-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-white/20 focus:outline-none focus:border-emerald-500/50 font-medium text-sm transition-all"
          />
          <input
            type="number"
            placeholder="Rate / Price"
            value={newFeature.rate}
            onChange={(e) => setNewFeature({...newFeature, rate: e.target.value})}
            className="p-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-white/20 focus:outline-none focus:border-emerald-500/50 font-medium text-sm transition-all"
          />
          <select
            value={newFeature.type}
            onChange={(e) => setNewFeature({...newFeature, type: e.target.value})}
            className="p-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-emerald-500/50 font-medium text-sm transition-all"
          >
            <option value="flat">Flat Rate</option>
            <option value="hourly">Hourly Rate</option>
          </select>
          <button
            onClick={handleAddFeature}
            className="bg-emerald-500 hover:bg-emerald-400 text-white p-3 rounded-xl font-bold text-sm transition-all"
          >
            Add {activeTab}
          </button>
          <div className="md:col-span-2 lg:col-span-4">
            <input
              type="text"
              placeholder="Brief description (optional)"
              value={newFeature.description}
              onChange={(e) => setNewFeature({...newFeature, description: e.target.value})}
              className="w-full p-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-white/20 focus:outline-none focus:border-emerald-500/50 font-medium text-sm transition-all"
            />
          </div>
        </div>
      </div>

      {/* Categorized Rates */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center text-white/40">
          <RefreshCcw size={32} className="animate-spin mb-3"/>
          <p className="font-semibold text-sm">Loading services…</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {categories[activeTab].map((service) => (
            <div key={service._id} className="bg-[#0B2D22] border border-white/7 rounded-2xl p-6 hover:border-white/15 transition-all group">
              <div className="flex justify-between items-start mb-5">
                <div className="flex-1 mr-2">
                  <input
                    type="text"
                    value={service.name}
                    onChange={(e) => handleNameChange(service._id, e.target.value)}
                    className="font-bold text-white bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none rounded-xl px-3 py-2 text-sm transition-all w-full mb-1 cursor-text"
                    title="Click to edit name"
                  />
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] font-semibold text-white/40 px-1">Rate Type:</span>
                    <select
                      value={service.type}
                      onChange={(e) => handleTypeChange(service._id, e.target.value)}
                      className="text-[9px] font-black text-white/60 uppercase tracking-widest bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none rounded-lg px-2 py-0.5 transition-all cursor-pointer"
                    >
                      <option value="flat">Flat</option>
                      <option value="hourly">Hourly</option>
                    </select>
                  </div>
                  <textarea
                    value={service.description || ''}
                    onChange={(e) => handleDescriptionChange(service._id, e.target.value)}
                    placeholder="Enter brief description..."
                    className="font-medium text-white/60 bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none rounded-xl px-3 py-2 text-xs placeholder:text-white/20 transition-all w-full mt-2 h-16 resize-none cursor-text"
                    title="Click to edit description"
                  />
                </div>
                <button
                  onClick={() => deleteService(service._id)}
                  className="p-2 text-white/25 hover:text-rose-400 transition-colors shrink-0"
                >
                  <Trash2 size={16}/>
                </button>
              </div>

              {/* Show to customers: off = hidden from the website and the customer app */}
              {(service.originalCategory === 'Base' || service.category === 'Base') && (
                <label className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-white/5 border border-white/10 px-3 py-2.5 cursor-pointer">
                  <span>
                    <span className="block text-xs font-bold text-white">Show to customers</span>
                    <span className="block text-[10px] text-white/40">{service.hidden ? 'Hidden from the website and the app. Press Save.' : 'Shown on the website and in the app.'}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={!service.hidden}
                    onChange={(e) => setServices(prev => prev.map(x => (x._id === service._id ? { ...x, hidden: !e.target.checked } : x)))}
                    className="h-5 w-5 accent-emerald-500 cursor-pointer"
                  />
                </label>
              )}

              {/* Set-up fee for this service (new regular cleans). Empty = the main set-up fee in Regular Cleans. */}
              {(service.originalCategory === 'Base' || service.category === 'Base') && (
                <div className="mt-2 rounded-xl bg-white/5 border border-white/10 px-3 py-2.5">
                  <p className="text-xs font-bold text-white">Set-up fee</p>
                  <p className="text-[10px] text-white/40 mb-2">
                    Added to the first payment of a new regular clean of this service. Leave empty to use the main set-up fee (Regular Cleans). 0 = no set-up fee.
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-white/50 text-sm">£</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={service.setupFee ?? ''}
                      placeholder="Main fee"
                      onChange={(e) => setServices(prev => prev.map(x => (x._id === service._id ? { ...x, setupFee: e.target.value === '' ? null : e.target.value } : x)))}
                      className="w-24 bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none rounded-lg px-2 py-1.5 text-sm font-bold text-white placeholder:text-white/25"
                    />
                    <select
                      value={service.setupFeePer || 'hour'}
                      onChange={(e) => setServices(prev => prev.map(x => (x._id === service._id ? { ...x, setupFeePer: e.target.value } : x)))}
                      className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-bold text-white"
                    >
                      <option value="hour" className="text-black">per hour of the first clean</option>
                      <option value="clean" className="text-black">once (flat amount)</option>
                    </select>
                  </div>
                  <p className="mt-1.5 text-[10px] text-white/40">Press Save to keep it.</p>
                </div>
              )}

              {/* Dirt levels — Extras only (e.g. Oven Cleaning: slightly / moderately / very dirty) */}
              {(service.originalCategory === 'Extras' || service.category === 'Extras') && !/^cleaning suppl/i.test(service.name || '') && (() => {
                const levels = Array.isArray(service.levels) ? service.levels : [];
                const setLevels = (fn) => setServices(prev => prev.map(x => (x._id === service._id ? { ...x, levels: fn([...(Array.isArray(x.levels) ? x.levels : [])]) } : x)));
                return (
                  <div className="mt-2 rounded-xl bg-white/5 border border-white/10 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-white">Dirt levels</p>
                      <div className="flex gap-1.5">
                        {levels.length === 0 && (
                          <button type="button" onClick={() => setLevels(() => ['Slightly dirty', 'Moderately dirty', 'Very dirty'].map((name) => ({ name, price: '', minutes: '' })))} className="text-[10px] font-bold text-emerald-400 hover:bg-emerald-500/10 px-2 py-1 rounded-lg">
                            + Slightly / Moderately / Very dirty
                          </button>
                        )}
                        <button type="button" onClick={() => setLevels((l) => [...l, { name: '', price: '', minutes: '' }])} className="text-[10px] font-bold text-emerald-400 hover:bg-emerald-500/10 px-2 py-1 rounded-lg">+ Add level</button>
                      </div>
                    </div>
                    <p className="text-[10px] text-white/40 mb-2">
                      {levels.length ? 'Customers must choose one. Its price is used instead of the normal price, and its extra minutes are added to the recommended hours. Levels without a price are not saved.' : 'Optional. Add levels if the price depends on how dirty it is.'}
                    </p>
                    {levels.map((l, i) => (
                      <div key={i} className="mb-1.5 flex items-center gap-1.5">
                        <input value={l.name} placeholder="Level name" onChange={(e) => setLevels((a) => { a[i] = { ...a[i], name: e.target.value }; return a; })} className="min-w-0 flex-1 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-bold text-white placeholder:text-white/25" />
                        <span className="text-white/50 text-xs">£</span>
                        <input type="number" min="0" step="0.5" value={l.price ?? ''} placeholder="Price" onChange={(e) => setLevels((a) => { a[i] = { ...a[i], price: e.target.value }; return a; })} className="w-20 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-bold text-white placeholder:text-white/25" />
                        <span className="text-white/50 text-xs">+</span>
                        <input type="number" min="0" step="15" value={l.minutes ?? ''} placeholder="0" onChange={(e) => setLevels((a) => { a[i] = { ...a[i], minutes: e.target.value }; return a; })} className="w-16 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-bold text-white placeholder:text-white/25" />
                        <span className="text-white/50 text-[10px]">mins</span>
                        <button type="button" onClick={() => setLevels((a) => a.filter((_, j) => j !== i))} className="p-1 text-white/30 hover:text-rose-400"><Trash2 size={13} /></button>
                      </div>
                    ))}
                    {levels.length > 0 && <p className="mt-1 text-[10px] text-white/40">Press Save to keep it.</p>}
                  </div>
                );
              })()}

              {/* Bullets editor — only for Base services */}
              {service.originalCategory === 'Base' && (
                <div className="mt-4 border-t border-white/[0.04] pt-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[10px] font-semibold text-white/40 flex items-center gap-1">
                      <ListChecks size={12} /> Feature Bullets
                    </p>
                    <button
                      onClick={() => handleAddBullet(service._id)}
                      className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 hover:bg-emerald-500/10 px-2 py-1 rounded-lg transition-all"
                    >
                      <Plus size={11} /> Add
                    </button>
                  </div>
                  <div className="space-y-2">
                    {(service.bullets || []).map((bullet, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <CheckCircle2 size={11} className="text-emerald-400/30 shrink-0" />
                        <input
                          type="text"
                          value={bullet}
                          onChange={e => handleBulletChange(service._id, idx, e.target.value)}
                          placeholder={`Bullet point ${idx + 1}`}
                          className="flex-1 text-xs font-bold text-white bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none placeholder:text-white/20 rounded-lg px-3 py-1.5 transition-all"
                        />
                        <button
                          onClick={() => handleRemoveBullet(service._id, idx)}
                          className="text-white/25 hover:text-rose-400 transition-colors shrink-0"
                        >
                          <XIcon size={13} />
                        </button>
                      </div>
                    ))}
                    {(!service.bullets || service.bullets.length === 0) && (
                      <p className="text-[10px] text-white/25 font-bold italic">No bullets yet — click Add to create one</p>
                    )}
                  </div>
                </div>
              )}

              {(service.originalCategory === 'Base' || service.category === 'Base') && (
                <div className="mt-4 pt-4 border-t border-white/7">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-[10px] font-semibold text-white/40 flex items-center gap-1">
                      <ListChecks size={12} /> What's included (cleaning specification)
                    </p>
                    <button
                      onClick={() => changeSpec(service._id, (rows) => [...rows, { title: '', text: '' }])}
                      className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 hover:bg-emerald-500/10 px-2 py-1 rounded-lg transition-all"
                    >
                      <Plus size={11} /> Add
                    </button>
                  </div>
                  <p className="text-[10px] text-white/25 mb-2">Customers see this clearly when they choose this service (website and app). Press save to apply.</p>
                  <div className="space-y-2">
                    {(service.spec || []).map((row, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <div className="flex-1 space-y-1">
                          <input
                            type="text"
                            value={row.title || ''}
                            maxLength={60}
                            onChange={e => changeSpec(service._id, (rows) => rows.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))}
                            placeholder="e.g. Kitchen & bathroom"
                            className="w-full text-xs font-bold text-white bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none placeholder:text-white/20 rounded-lg px-3 py-1.5"
                          />
                          <textarea
                            value={row.text || ''}
                            maxLength={400}
                            rows={2}
                            onChange={e => changeSpec(service._id, (rows) => rows.map((r, i) => (i === idx ? { ...r, text: e.target.value } : r)))}
                            placeholder="e.g. Clean sink, stove top, cabinet surfaces, toilets…"
                            className="w-full text-xs text-white/80 bg-white/5 border border-white/10 focus:border-emerald-500/50 focus:outline-none placeholder:text-white/20 rounded-lg px-3 py-1.5 resize-y"
                          />
                        </div>
                        <button onClick={() => changeSpec(service._id, (rows) => rows.filter((_, i) => i !== idx))} className="text-white/25 hover:text-rose-400 mt-1.5" aria-label="Remove">
                          <XIcon size={13} />
                        </button>
                      </div>
                    ))}
                    {!(service.spec || []).length && (
                      <p className="text-[10px] text-white/25 font-bold italic">Nothing yet — click Add (e.g. "Kitchen & bathroom", "Floors", "Dusting")</p>
                    )}
                  </div>
                </div>
              )}

              {service.type === 'hourly' && (
                <p className="text-[10px] font-semibold text-white/40 mt-4 -mb-2">One-off £/hr</p>
              )}
              <div className="flex gap-2 mt-4">
                <div className="relative flex-1">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-white/40">{activeRegion === 'UK' ? '£' : '₦'}</span>
                  <input
                    type="number"
                    value={service.rate}
                    onChange={(e) => handleRateChange(service._id, e.target.value)}
                    className="w-full pl-8 pr-4 py-3 bg-white/5 rounded-xl border border-white/10 font-bold text-white text-sm focus:outline-none focus:border-emerald-500/50 transition-all"
                  />
                </div>
                <button
                  onClick={() => saveService(service)}
                  className="bg-emerald-500/15 border border-emerald-500/25 text-emerald-400 p-3 rounded-xl hover:bg-emerald-500 hover:text-white transition-all"
                >
                  <Save size={20}/>
                </button>
              </div>
              {service.type === 'hourly' && (
                <div className="grid grid-cols-2 gap-2 mt-3">
                  {[
                    { field: 'weeklyRate', label: 'Weekly £/hr' },
                    { field: 'fortnightlyRate', label: 'Fortnightly £/hr' },
                    { field: 'monthlyRate', label: 'Monthly £/hr' },
                    { field: 'quarterlyRate', label: 'Every 3 months £/hr' },
                  ].map(({ field, label }) => (
                    <label key={field} className="block">
                      <span className="text-[10px] font-semibold text-white/40">{label}</span>
                      <div className="relative mt-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-white/40 text-sm">{activeRegion === 'UK' ? '£' : '₦'}</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={service[field] ?? ''}
                          onChange={(e) => handleRegularRateChange(service._id, field, e.target.value)}
                          placeholder="Not offered"
                          className="w-full pl-7 pr-3 py-2.5 bg-white/5 rounded-xl border border-white/10 font-bold text-white text-sm placeholder:text-white/20 placeholder:font-medium focus:outline-none focus:border-emerald-500/50 transition-all"
                        />
                      </div>
                    </label>
                  ))}
                  <p className="col-span-2 text-[10px] text-white/30">Customers can only choose the options you price here (one-off is always offered). If all four are empty, Regular cleaning offers weekly/fortnightly and Deep cleaning monthly/every 3 months at the one-off price. Press save to apply.</p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {activeRegion === 'UK' && <WebsiteServicePages />}
    </div>
  );
};

export default ServicesManagement;
