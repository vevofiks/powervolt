import { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import PageHeader from '../components/ui/PageHeader';
import Card from '../components/ui/Card';
import Input from '../components/ui/Input';
import Button from '../components/ui/Button';
import LoadingSkeleton from '../components/ui/LoadingSkeleton';
import { settingApi } from '../api/settings';
import { dbApi } from '../api/db';
import {
  HiOutlineSave,
  HiOutlineOfficeBuilding,
  HiOutlineCog,
  HiOutlineDatabase,
  HiOutlineDownload,
  HiOutlineUpload,
  HiOutlineRefresh,
  HiOutlineCloud,
  HiOutlineDesktopComputer,
  HiOutlineSwitchHorizontal,
  HiOutlineCheckCircle,
  HiOutlineFolderOpen,
  HiOutlineShieldCheck,
} from 'react-icons/hi';
import './Settings.css';

const formatBytes = (bytes) => {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export default function Settings() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);
  const [backupFiles, setBackupFiles] = useState([]);
  const [backupsDir, setBackupsDir] = useState('');
  const restoreInputRef = useRef(null);

  const [dbRefreshing, setDbRefreshing] = useState(false);
  const [dbStatus, setDbStatus] = useState(null);

  // Dual Database State (Smart Auto / Local / Cloud)
  const [dbConfig, setDbConfig] = useState(null);
  const [selectedMode, setSelectedMode] = useState('auto');
  const [cloudUrlInput, setCloudUrlInput] = useState('');
  const [showCloudUrl, setShowCloudUrl] = useState(false);
  const [dbTesting, setDbTesting] = useState(false);
  const [dbSwitching, setDbSwitching] = useState(false);
  const [dbFlushing, setDbFlushing] = useState(false);
  const [dbSyncing, setDbSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  // Desktop Software Updater State
  const desktopBridge = typeof window !== 'undefined' ? window.powervoltDesktop : null;
  const [appInfo, setAppInfo] = useState(null);
  const [updateState, setUpdateState] = useState(null);

  const [formData, setFormData] = useState({
    companyName: '',
    companyAddress: '',
    companyPhone: '',
    companyEmail: '',
    companyGstin: '',
    invoicePrefix: '',
  });

  const loadDbConfig = useCallback(async () => {
    try {
      const res = await dbApi.getConfig();
      if (res?.data) {
        setDbConfig(res.data);
        setSelectedMode(res.data.mode || 'auto');
      }
    } catch {
      // ignore
    }
  }, []);

  const loadLocalBackups = useCallback(async () => {
    try {
      const res = await settingApi.listBackups();
      if (res?.data) {
        setBackupFiles(res.data.items || []);
        setBackupsDir(res.data.backupsDir || '');
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await settingApi.get();
      setFormData(res.data);
    } catch {
      toast.error('Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
    loadDbConfig();
    loadLocalBackups();
  }, [fetchSettings, loadDbConfig, loadLocalBackups]);

  useEffect(() => {
    if (!desktopBridge?.isDesktop) return;
    desktopBridge.getAppInfo().then(setAppInfo).catch(() => {});
    desktopBridge.getUpdateState().then(setUpdateState).catch(() => {});
    const unsubscribe = desktopBridge.onUpdateStatus(setUpdateState);
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [desktopBridge]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await settingApi.update(formData);
      toast.success('Settings updated successfully');
    } catch (err) {
      toast.error(err.message || 'Failed to update settings');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackup = async () => {
    setIsBackingUp(true);
    try {
      const res = await settingApi.backup();
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(res.data, null, 2));
      const downloadAnchorNode = document.createElement('a');
      downloadAnchorNode.setAttribute('href', dataStr);
      downloadAnchorNode.setAttribute('download', `powervolt_backup_${new Date().toISOString().split('T')[0]}.json`);
      document.body.appendChild(downloadAnchorNode);
      downloadAnchorNode.click();
      downloadAnchorNode.remove();
      toast.success('Full backup JSON downloaded');
    } catch {
      toast.error('Failed to generate backup');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleSaveSnapshot = async () => {
    setIsSavingSnapshot(true);
    try {
      const res = await settingApi.createLocalBackup();
      toast.success(`Backup saved: ${res.data?.jsonFilename || 'snapshot'}`);
      loadLocalBackups();
    } catch (err) {
      toast.error(err.message || 'Failed to save local snapshot');
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  const handleRestoreFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!window.confirm(`Restore data from "${file.name}"? Existing UUID records are preserved and colliding invoice numbers are auto-renamed safely.`)) {
      return;
    }

    setIsRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await settingApi.restore(parsed);
      const insertedTotal = Object.values(res.data?.inserted || {}).reduce((a, b) => a + b, 0);
      toast.success(`Restored ${insertedTotal} new record(s) (skipped ${res.data?.skipped || 0} existing)`);
      loadDbConfig();
    } catch (err) {
      toast.error(err.message || 'Failed to restore backup file');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleRestoreLocalSnapshot = async (filename) => {
    if (!window.confirm(`Restore snapshot "${filename}" into the active database?`)) return;
    setIsRestoring(true);
    try {
      const res = await settingApi.restoreBackupFile(filename);
      const insertedTotal = Object.values(res.data?.inserted || {}).reduce((a, b) => a + b, 0);
      toast.success(`Restored ${insertedTotal} new record(s) from ${filename}`);
      loadDbConfig();
    } catch (err) {
      toast.error(err.message || 'Failed to restore snapshot');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleRefreshDb = async () => {
    setDbRefreshing(true);
    try {
      const res = await dbApi.refresh();
      setDbStatus(res.data || res);
      loadDbConfig();
      toast.success(`${res.message || 'Database refreshed'} (${res.dbDurationMs}ms)`);
    } catch {
      toast.error('Failed to refresh database connection');
    } finally {
      setDbRefreshing(false);
    }
  };

  const handleTestDb = async () => {
    setDbTesting(true);
    try {
      const modeToTest = selectedMode === 'local' ? 'local' : 'cloud';
      const payload = {
        mode: modeToTest,
        ...(modeToTest === 'cloud' && cloudUrlInput.trim() ? { cloudUrl: cloudUrlInput.trim() } : {}),
      };
      const res = await dbApi.testConnection(payload);
      toast.success(res.message || 'Database connection succeeded');
    } catch (err) {
      toast.error(err.message || 'Connection test failed');
    } finally {
      setDbTesting(false);
    }
  };

  const handleSwitchDb = async () => {
    if (selectedMode !== 'local' && !dbConfig?.hasCloudUrl && !cloudUrlInput.trim()) {
      return toast.error('Please paste your Cloud PostgreSQL Connection URL first');
    }
    setDbSwitching(true);
    try {
      const payload = {
        mode: selectedMode,
        ...(cloudUrlInput.trim() ? { cloudUrl: cloudUrlInput.trim() } : {}),
      };
      const res = await dbApi.switchMode(payload);
      setDbConfig(res.data);
      setCloudUrlInput('');
      toast.success(res.message || 'Database connected & synced');
      setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      toast.error(err.message || 'Failed to connect Cloud database. Check internet & URL.');
    } finally {
      setDbSwitching(false);
    }
  };

  const handleFlushPending = async () => {
    setDbFlushing(true);
    try {
      const res = await dbApi.flushPending();
      toast.success(res.message || 'Queued changes synced');
      if (res.data?.state) setDbConfig(res.data.state);
      else loadDbConfig();
    } catch (err) {
      toast.error(err.message || 'Unable to sync queued changes right now');
    } finally {
      setDbFlushing(false);
    }
  };

  const handleSync = async (direction) => {
    const label = direction === 'local-to-cloud' ? 'Local → Cloud' : 'Cloud → Local';
    if (!window.confirm(`Sync new records (${label})? Existing IDs are preserved and duplicate invoice numbers are auto-renamed so nothing clashes.`)) {
      return;
    }
    setDbSyncing(true);
    setSyncResult(null);
    try {
      const res = await dbApi.syncDatabases(direction);
      setSyncResult(res.data);
      toast.success(`Sync (${label}) completed safely`);
      loadDbConfig();
    } catch (err) {
      toast.error(err.message || 'Database sync failed');
    } finally {
      setDbSyncing(false);
    }
  };

  const handleCheckUpdates = async () => {
    if (!desktopBridge) return;
    const res = await desktopBridge.checkForUpdates();
    setUpdateState(res);
    if (res?.status === 'not-available') {
      toast.success('You are already on the latest version');
    } else if (res?.status === 'dev-mode') {
      toast(res.message);
    } else if (res?.status === 'error') {
      toast.error(res.message || 'Failed to check for updates');
    }
  };

  const handleDownloadUpdate = async () => {
    if (!desktopBridge) return;
    const res = await desktopBridge.downloadUpdate();
    if (res?.status === 'error') {
      toast.error(res.message || 'Failed to download update');
    }
  };

  const handleInstallUpdate = () => {
    if (!desktopBridge) return;
    desktopBridge.installUpdate();
  };

  if (loading) return <div className="page-wrapper"><LoadingSkeleton count={2} height={200} /></div>;

  return (
    <div className="settings-page">
      <PageHeader title="Settings" subtitle="Configure your company profile, offline/online dual sync, backups, and software updates" />

      <form onSubmit={handleSubmit} className="settings-form">
        <div className="settings-grid">
          {/* Software Updates (Desktop App) */}
          {desktopBridge?.isDesktop && (
            <Card title="Software Updates" icon={HiOutlineDownload}>
              <div className="data-management-box">
                <div className="data-info">
                  <h4>
                    Power Volt Desktop {appInfo?.version ? `(v${appInfo.version})` : ''}
                  </h4>
                  <p>
                    Install the latest features and fixes with one click from GitHub Releases.
                    {updateState?.message ? ` — ${updateState.message}` : ''}
                  </p>
                  {updateState?.status === 'downloading' && (
                    <div style={{ marginTop: '10px', maxWidth: '340px' }}>
                      <div style={{ height: '8px', background: '#e5e7eb', borderRadius: '999px', overflow: 'hidden' }}>
                        <div style={{ width: `${updateState.percent || 0}%`, height: '100%', background: '#16a34a', transition: 'width 0.2s ease' }} />
                      </div>
                      <span style={{ fontSize: '12px', color: '#0369a1', fontWeight: 600 }}>
                        {updateState.percent || 0}% downloaded
                      </span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {updateState?.status === 'downloaded' ? (
                    <Button
                      type="button"
                      variant="primary"
                      onClick={handleInstallUpdate}
                      icon={HiOutlineCheckCircle}
                    >
                      Install Update & Restart
                    </Button>
                  ) : updateState?.status === 'available' ? (
                    <Button
                      type="button"
                      variant="primary"
                      onClick={handleDownloadUpdate}
                      icon={HiOutlineDownload}
                    >
                      Download v{updateState.availableVersion}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      onClick={handleCheckUpdates}
                      loading={updateState?.status === 'checking' || updateState?.status === 'downloading'}
                      icon={HiOutlineRefresh}
                    >
                      {updateState?.status === 'downloading'
                        ? `Downloading (${updateState.percent || 0}%)...`
                        : 'Check & Install Updates'}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => window.open('https://github.com/vevofiks/powervolt/releases/latest', '_blank')}
                    icon={HiOutlineDownload}
                  >
                    Download Latest (.exe)
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {/* Dual Database Management (Smart Auto: Offline -> Local, Online -> Both) */}
          {dbConfig?.isDesktop && (
            <Card title="Database Mode (Offline → Local, Online → Both)" icon={HiOutlineDatabase}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: dbConfig.effectiveStorage === 'both' ? '#ecfdf5' : '#fffbeb',
                  border: `1px solid ${dbConfig.effectiveStorage === 'both' ? '#a7f3d0' : '#fde68a'}`,
                }}>
                  <div style={{ fontSize: '13px', color: '#1f2937' }}>
                    <strong>Live Status:</strong>{' '}
                    {dbConfig.effectiveStorage === 'both'
                      ? 'Online — Storing every change in BOTH Cloud & Local automatically'
                      : dbConfig.mode === 'local'
                      ? 'Local Only — Offline SQLite storage active'
                      : 'Offline — Storing safely in Local SQLite (auto-syncs when Cloud returns)'}
                    {dbConfig.pendingSyncCount > 0 && (
                      <span style={{ marginLeft: '8px', fontWeight: 700, color: '#b45309' }}>
                        • {dbConfig.pendingSyncCount} change(s) queued to sync
                      </span>
                    )}
                    {dbConfig.lastCloudError && dbConfig.effectiveStorage !== 'both' && dbConfig.mode !== 'local' && (
                      <div style={{ marginTop: '4px', fontSize: '12px', color: '#b91c1c' }}>
                        Cloud status: {dbConfig.lastCloudError}
                      </div>
                    )}
                  </div>
                  {dbConfig.pendingSyncCount > 0 && dbConfig.hasCloudUrl && (
                    <Button
                      type="button"
                      variant="primary"
                      onClick={handleFlushPending}
                      loading={dbFlushing}
                      icon={HiOutlineRefresh}
                    >
                      Sync Queued Now ({dbConfig.pendingSyncCount})
                    </Button>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: '12px',
                      borderRadius: '8px',
                      border: `2px solid ${selectedMode === 'auto' ? '#059669' : '#e5e7eb'}`,
                      background: selectedMode === 'auto' ? '#ecfdf5' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="dbMode"
                      value="auto"
                      checked={selectedMode === 'auto'}
                      onChange={() => setSelectedMode('auto')}
                      style={{ marginTop: '4px' }}
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                        <HiOutlineShieldCheck /> Smart Auto (Recommended)
                      </div>
                      <div style={{ fontSize: '12px', color: '#4b5563', marginTop: '4px' }}>
                        Offline saves to Local; Online saves to BOTH Cloud & Local with zero clashes.
                      </div>
                    </div>
                  </label>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: '12px',
                      borderRadius: '8px',
                      border: `2px solid ${selectedMode === 'local' ? '#16a34a' : '#e5e7eb'}`,
                      background: selectedMode === 'local' ? '#f0fdf4' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="dbMode"
                      value="local"
                      checked={selectedMode === 'local'}
                      onChange={() => setSelectedMode('local')}
                      style={{ marginTop: '4px' }}
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                        <HiOutlineDesktopComputer /> Local Only (Offline)
                      </div>
                      <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px', wordBreak: 'break-all' }}>
                        {dbConfig.localDbPath}
                      </div>
                    </div>
                  </label>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: '12px',
                      borderRadius: '8px',
                      border: `2px solid ${selectedMode === 'cloud' ? '#2563eb' : '#e5e7eb'}`,
                      background: selectedMode === 'cloud' ? '#eff6ff' : '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="dbMode"
                      value="cloud"
                      checked={selectedMode === 'cloud'}
                      onChange={() => setSelectedMode('cloud')}
                      style={{ marginTop: '4px' }}
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}>
                        <HiOutlineCloud /> Cloud Only (Neon)
                      </div>
                      <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px', wordBreak: 'break-all' }}>
                        {dbConfig.hasCloudUrl ? dbConfig.cloudUrlMasked : 'No Cloud URL configured yet'}
                      </div>
                    </div>
                  </label>
                </div>

                {selectedMode !== 'local' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <Input
                      label="Cloud PostgreSQL Connection URL (leave blank to keep existing)"
                      type={showCloudUrl ? 'text' : 'password'}
                      placeholder={dbConfig.hasCloudUrl ? 'Configured (enter new URL to replace)' : 'postgresql://user:password@host/neondb?sslmode=require'}
                      value={cloudUrlInput}
                      onChange={(e) => setCloudUrlInput(e.target.value)}
                    />
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#4b5563', cursor: 'pointer', width: 'fit-content' }}>
                      <input
                        type="checkbox"
                        checked={showCloudUrl}
                        onChange={(e) => setShowCloudUrl(e.target.checked)}
                      />
                      Show pasted URL
                    </label>
                  </div>
                )}

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleTestDb}
                    loading={dbTesting}
                    icon={HiOutlineRefresh}
                  >
                    Test Connection
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={handleSwitchDb}
                    loading={dbSwitching}
                    icon={HiOutlineCheckCircle}
                  >
                    Apply Mode ({selectedMode.toUpperCase()})
                  </Button>

                  {dbConfig.hasCloudUrl && (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleSync('local-to-cloud')}
                        loading={dbSyncing}
                        icon={HiOutlineSwitchHorizontal}
                      >
                        Sync Local → Cloud
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleSync('cloud-to-local')}
                        loading={dbSyncing}
                        icon={HiOutlineSwitchHorizontal}
                      >
                        Pull Cloud → Local
                      </Button>
                    </>
                  )}
                </div>

                {syncResult && (
                  <div style={{ fontSize: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px' }}>
                    <strong>Sync Complete ({syncResult.direction}):</strong>{' '}
                    Queue flushed: {syncResult.flushedQueue || 0} |{' '}
                    Inserted: {Object.entries(syncResult.inserted || {}).map(([k, v]) => `${k}: ${v}`).join(', ') || '0 new records'} |{' '}
                    Skipped existing: {syncResult.skipped} | Clash-resolved numbers: {syncResult.renamedConflicts}
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* Company Profile */}
          <Card title="Company Profile" icon={HiOutlineOfficeBuilding}>
            <div className="form-grid">
              <Input
                label="Company Name"
                required
                value={formData.companyName}
                onChange={(e) => setFormData(prev => ({ ...prev, companyName: e.target.value }))}
              />
              <Input
                label="GST Number"
                placeholder="22AAAAA0000A1Z5"
                value={formData.companyGstin}
                onChange={(e) => setFormData(prev => ({ ...prev, companyGstin: e.target.value }))}
              />
              <Input
                label="Phone Number"
                value={formData.companyPhone}
                onChange={(e) => setFormData(prev => ({ ...prev, companyPhone: e.target.value }))}
              />
              <Input
                label="Email Address"
                type="email"
                value={formData.companyEmail}
                onChange={(e) => setFormData(prev => ({ ...prev, companyEmail: e.target.value }))}
              />
              <div className="full-width">
                <Input
                  label="Business Address"
                  placeholder="Street, City, State, ZIP"
                  value={formData.companyAddress}
                  onChange={(e) => setFormData(prev => ({ ...prev, companyAddress: e.target.value }))}
                />
              </div>
            </div>
          </Card>

          {/* App Configuration */}
          <Card title="Invoice Configuration" icon={HiOutlineCog}>
            <div className="form-grid">
              <Input
                label="Invoice Prefix"
                placeholder="PV"
                value={formData.invoicePrefix}
                onChange={(e) => setFormData(prev => ({ ...prev, invoicePrefix: e.target.value }))}
                helperText="Appended to every invoice number (e.g., PV-INV-001)"
              />
              <Input
                label="Currency"
                value="INR (₹)"
                disabled
                helperText="Fixed for current region"
              />
            </div>
          </Card>

          {/* Database Health & Keep-Alive */}
          <Card title="Database Keep-Alive" icon={HiOutlineRefresh}>
            <div className="data-management-box">
              <div className="data-info">
                <h4>Database Refresh & Keep-Alive</h4>
                <p>Verify and refresh the active database connection ({dbConfig?.effectiveStorage === 'both' ? 'Cloud + Local' : dbConfig?.mode === 'local' ? 'Local SQLite' : 'Neon Cloud PostgreSQL'}).</p>
                {dbStatus && (
                  <div style={{ marginTop: '8px', fontSize: '12px', color: '#16a34a', fontWeight: 600 }}>
                    Status: {dbStatus.message} ({dbStatus.dbDurationMs ?? dbStatus.durationMs}ms)
                  </div>
                )}
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={handleRefreshDb}
                loading={dbRefreshing}
                icon={HiOutlineRefresh}
              >
                Refresh DB Now
              </Button>
            </div>
          </Card>

          {/* Backup & Restore */}
          <Card title="Backup & Restore" icon={HiOutlineDatabase}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="data-management-box">
                <div className="data-info">
                  <h4>Full Backup & Snapshot Restore</h4>
                  <p>
                    Export all 19 tables (invoices, credit notes, purchase bills, stock, accounts, ledger, workers) as JSON,
                    save local snapshots (including daily auto-backups), or restore safely without clashing IDs.
                  </p>
                  {backupsDir && (
                    <div style={{ marginTop: '6px', fontSize: '12px', color: '#6b7280', wordBreak: 'break-all' }}>
                      Backups folder: {backupsDir}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleBackup}
                    loading={isBackingUp}
                    icon={HiOutlineDownload}
                  >
                    Download JSON Backup
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={handleSaveSnapshot}
                    loading={isSavingSnapshot}
                    icon={HiOutlineSave}
                  >
                    Save Snapshot Now
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => restoreInputRef.current?.click()}
                    loading={isRestoring}
                    icon={HiOutlineUpload}
                  >
                    Restore from JSON
                  </Button>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleRestoreFileUpload}
                    style={{ display: 'none' }}
                  />
                  {desktopBridge?.openBackupsFolder && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => desktopBridge.openBackupsFolder()}
                      icon={HiOutlineFolderOpen}
                    >
                      Open Folder
                    </Button>
                  )}
                </div>
              </div>

              {backupFiles.length > 0 && (
                <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: '12px' }}>
                  <h5 style={{ margin: '0 0 8px 0', fontSize: '13px', fontWeight: 600, color: '#374151' }}>
                    Saved Snapshots ({backupFiles.length})
                  </h5>
                  <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {backupFiles.map((bf) => (
                      <div
                        key={bf.filename}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '8px 10px',
                          background: '#f9fafb',
                          border: '1px solid #e5e7eb',
                          borderRadius: '6px',
                          fontSize: '12px',
                        }}
                      >
                        <div>
                          <strong>{bf.filename}</strong>{' '}
                          <span style={{ color: '#6b7280' }}>
                            ({bf.type.toUpperCase()} • {formatBytes(bf.sizeBytes)})
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          {bf.type === 'json' && (
                            <button
                              type="button"
                              onClick={() => handleRestoreLocalSnapshot(bf.filename)}
                              disabled={isRestoring}
                              style={{
                                padding: '4px 10px',
                                borderRadius: '4px',
                                border: '1px solid #16a34a',
                                background: '#ecfdf5',
                                color: '#15803d',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Restore
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>

        <div className="settings-actions">
          <Button type="submit" loading={submitting} icon={HiOutlineSave} size="lg">
            Save All Changes
          </Button>
        </div>
      </form>
    </div>
  );
}
