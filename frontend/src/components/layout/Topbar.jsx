import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HiOutlineMenu,
  HiOutlineBell,
  HiOutlineCloud,
  HiOutlineDesktopComputer,
  HiOutlineDownload,
  HiOutlineRefresh,
  HiOutlineExclamation,
  HiOutlineCheckCircle,
} from 'react-icons/hi';
import toast from 'react-hot-toast';
import SearchBar from '../ui/SearchBar';
import { dbApi } from '../../api/db';
import { productApi } from '../../api/products';
import './Topbar.css';

export default function Topbar({ onMenuClick }) {
  const navigate = useNavigate();
  const [dbState, setDbState] = useState(null);
  const [updateState, setUpdateState] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [loadingNotif, setLoadingNotif] = useState(false);
  const notifRef = useRef(null);

  const desktopBridge = typeof window !== 'undefined' ? window.powervoltDesktop : null;

  const fetchDbConfig = useCallback(() => {
    dbApi.getConfig()
      .then((res) => {
        if (res?.data) setDbState(res.data);
      })
      .catch(() => {});
  }, []);

  const fetchNotifications = useCallback(async () => {
    setLoadingNotif(true);
    try {
      const res = await productApi.getLowStock();
      setLowStockItems(Array.isArray(res?.data) ? res.data : []);
    } catch {
      // ignore background error
    } finally {
      setLoadingNotif(false);
    }
  }, []);

  useEffect(() => {
    fetchDbConfig();
    fetchNotifications();
    if (!desktopBridge?.isDesktop) return;
    const timer = setInterval(fetchDbConfig, 20000);
    return () => clearInterval(timer);
  }, [desktopBridge, fetchDbConfig, fetchNotifications]);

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

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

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

  const hasUpdateAlert = desktopBridge?.isDesktop && (
    updateState?.status === 'available' || updateState?.status === 'downloaded'
  );
  const pendingSyncCount = dbState?.pendingSyncCount || 0;
  const hasSyncAlert = pendingSyncCount > 0;
  const totalNotifications = lowStockItems.length + (hasUpdateAlert ? 1 : 0) + (hasSyncAlert ? 1 : 0);

  const toggleNotif = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      fetchNotifications();
      fetchDbConfig();
    }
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

        <div className="topbar__notif-wrap" ref={notifRef}>
          <button
            type="button"
            className={`topbar__icon-btn ${notifOpen ? 'topbar__icon-btn--active' : ''}`}
            aria-label="Notifications"
            aria-expanded={notifOpen}
            id="btn-notifications"
            onClick={toggleNotif}
          >
            <HiOutlineBell />
            {totalNotifications > 0 && (
              <span className="topbar__badge">{totalNotifications > 99 ? '99+' : totalNotifications}</span>
            )}
          </button>

          {notifOpen && (
            <div className="topbar__notif-dropdown" role="menu">
              <div className="topbar__notif-header">
                <span>Notifications</span>
                <button
                  type="button"
                  className="topbar__notif-refresh"
                  onClick={() => { fetchNotifications(); fetchDbConfig(); }}
                  title="Refresh notifications"
                >
                  <HiOutlineRefresh size={14} />
                </button>
              </div>

              <div className="topbar__notif-list">
                {hasUpdateAlert && (
                  <button
                    type="button"
                    className="topbar__notif-item"
                    onClick={() => {
                      setNotifOpen(false);
                      if (updateState?.status === 'downloaded') {
                        handleInstallUpdate();
                      } else {
                        navigate('/admin/settings');
                      }
                    }}
                  >
                    <span className="topbar__notif-icon topbar__notif-icon--success">
                      <HiOutlineDownload size={16} />
                    </span>
                    <div className="topbar__notif-content">
                      <div className="topbar__notif-title">
                        {updateState?.status === 'downloaded'
                          ? `Update v${updateState.availableVersion} Ready to Install`
                          : `Update v${updateState.availableVersion} Available`}
                      </div>
                      <div className="topbar__notif-sub">
                        {updateState?.status === 'downloaded'
                          ? 'Click to install update and restart'
                          : 'Open Settings to download and install'}
                      </div>
                    </div>
                  </button>
                )}

                {hasSyncAlert && (
                  <button
                    type="button"
                    className="topbar__notif-item"
                    onClick={() => {
                      setNotifOpen(false);
                      navigate('/admin/settings');
                    }}
                  >
                    <span className="topbar__notif-icon topbar__notif-icon--info">
                      <HiOutlineCloud size={16} />
                    </span>
                    <div className="topbar__notif-content">
                      <div className="topbar__notif-title">
                        {pendingSyncCount} Offline Change{pendingSyncCount > 1 ? 's' : ''} Queued
                      </div>
                      <div className="topbar__notif-sub">
                        Will auto-sync to Cloud when online
                      </div>
                    </div>
                  </button>
                )}

                {loadingNotif && totalNotifications === 0 ? (
                  <div className="topbar__notif-empty">Loading notifications...</div>
                ) : totalNotifications === 0 ? (
                  <div className="topbar__notif-empty">
                    <HiOutlineCheckCircle size={20} style={{ color: '#16a34a' }} />
                    <span>All caught up — no alerts</span>
                  </div>
                ) : (
                  lowStockItems.slice(0, 10).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="topbar__notif-item"
                      onClick={() => {
                        setNotifOpen(false);
                        navigate('/admin/products');
                      }}
                    >
                      <span className="topbar__notif-icon topbar__notif-icon--warn">
                        <HiOutlineExclamation size={16} />
                      </span>
                      <div className="topbar__notif-content">
                        <div className="topbar__notif-title">Low Stock: {item.productName}</div>
                        <div className="topbar__notif-sub">
                          Remaining: {item.currentStock} {item.unit || 'Nos'} (Threshold: {item.lowStockThreshold})
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>

              {lowStockItems.length > 0 && (
                <button
                  type="button"
                  className="topbar__notif-footer"
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('/admin/products');
                  }}
                >
                  View all {lowStockItems.length} low-stock product{lowStockItems.length > 1 ? 's' : ''}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="topbar__avatar" id="user-avatar">
          <span>PV</span>
        </div>
      </div>
    </header>
  );
}
