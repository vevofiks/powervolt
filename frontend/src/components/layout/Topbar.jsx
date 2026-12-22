import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HiOutlineMenu,
  HiOutlineBell,
  HiOutlineCloud,
  HiOutlineDesktopComputer,
  HiOutlineDownload,
  HiOutlineRefresh,
} from 'react-icons/hi';
import toast from 'react-hot-toast';
import SearchBar from '../ui/SearchBar';
import { dbApi } from '../../api/db';
import './Topbar.css';

export default function Topbar({ onMenuClick }) {
  const navigate = useNavigate();
  const [dbState, setDbState] = useState(null);
  const [updateState, setUpdateState] = useState(null);

  const desktopBridge = typeof window !== 'undefined' ? window.powervoltDesktop : null;

  useEffect(() => {
    const fetchDbConfig = () => {
      dbApi.getConfig()
        .then((res) => {
          if (res?.data) setDbState(res.data);
        })
        .catch(() => {});
    };

    fetchDbConfig();
    if (!desktopBridge?.isDesktop) return;
    const timer = setInterval(fetchDbConfig, 20000);
    return () => clearInterval(timer);
  }, [desktopBridge]);

  useEffect(() => {
    if (!desktopBridge?.isDesktop) return;
    desktopBridge.getUpdateState().then(setUpdateState).catch(() => {});
    const unsubscribe = desktopBridge.onUpdateStatus((nextState) => {
      setUpdateState(nextState);
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [desktopBridge]);

  const handleDownloadUpdate = async () => {
    if (!desktopBridge) return;
    toast.loading('Downloading update...', { id: 'pv-update' });
    const res = await desktopBridge.downloadUpdate();
    if (res?.status === 'error') {
      toast.error(res.message || 'Update download failed', { id: 'pv-update' });
    } else {
      toast.dismiss('pv-update');
    }
  };

  const handleInstallUpdate = () => {
    if (!desktopBridge) return;
    desktopBridge.installUpdate();
  };

  const renderDbBadge = () => {
    if (!dbState) return null;

    const isBoth = dbState.effectiveStorage === 'both';
    const isCloudOnly = dbState.effectiveStorage === 'cloud';
    const pending = dbState.pendingSyncCount || 0;

    let pillClass = 'topbar__db-pill--local';
    let label = 'Local DB';
    let Icon = HiOutlineDesktopComputer;

    if (isBoth) {
      pillClass = 'topbar__db-pill--both';
      label = pending > 0 ? `Online (Syncing ${pending})` : 'Online • Cloud + Local';
      Icon = HiOutlineCloud;
    } else if (isCloudOnly) {
      pillClass = 'topbar__db-pill--cloud';
      label = 'Cloud DB';
      Icon = HiOutlineCloud;
    } else if (dbState.mode === 'auto' && dbState.hasCloudUrl) {
      pillClass = 'topbar__db-pill--offline';
      label = pending > 0 ? `Offline • Local (${pending} queued)` : 'Offline • Local DB';
      Icon = HiOutlineDesktopComputer;
    }

    return (
      <button
        type="button"
        onClick={() => navigate('/admin/settings')}
        className={`topbar__db-pill ${pillClass}`}
        title="View or configure Dual Database & Backup settings"
      >
        <Icon size={15} />
        <span>{label}</span>
      </button>
    );
  };

  return (
    <header className="topbar" id="topbar">
      <div className="topbar__left">
        <button className="topbar__menu-btn" onClick={onMenuClick} aria-label="Toggle menu">
          <HiOutlineMenu />
        </button>
        <SearchBar />
      </div>

      <div className="topbar__right">
        {desktopBridge?.isDesktop && updateState?.status === 'available' && (
          <button
            type="button"
            className="topbar__update-btn topbar__update-btn--available"
            onClick={handleDownloadUpdate}
            title={`Download update v${updateState.availableVersion}`}
          >
            <HiOutlineDownload size={16} />
            <span>Update v{updateState.availableVersion}</span>
          </button>
        )}

        {desktopBridge?.isDesktop && updateState?.status === 'downloading' && (
          <div className="topbar__update-btn topbar__update-btn--downloading">
            <HiOutlineRefresh size={16} className="spin-icon" />
            <span>Downloading {updateState.percent || 0}%</span>
          </div>
        )}

        {desktopBridge?.isDesktop && updateState?.status === 'downloaded' && (
          <button
            type="button"
            className="topbar__update-btn topbar__update-btn--ready"
            onClick={handleInstallUpdate}
            title="Restart and install the new update"
          >
            <HiOutlineDownload size={16} />
            <span>Install Update & Restart</span>
          </button>
        )}

        {renderDbBadge()}

        <button className="topbar__icon-btn" aria-label="Notifications" id="btn-notifications">
          <HiOutlineBell />
          <span className="topbar__badge">3</span>
        </button>
        <div className="topbar__avatar" id="user-avatar">
          <span>PV</span>
        </div>
      </div>
    </header>
  );
}
