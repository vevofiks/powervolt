import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HiOutlineMenu,
  HiOutlineBell,
  HiOutlineExclamation,
  HiOutlineCheckCircle,
  HiOutlineRefresh,
} from 'react-icons/hi';
import SearchBar from '../ui/SearchBar';
import { productApi } from '../../api/products';
import './Topbar.css';

export default function Topbar({ onMenuClick }) {
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [loadingNotif, setLoadingNotif] = useState(false);
  const notifRef = useRef(null);

  const fetchNotifications = useCallback(async () => {
    setLoadingNotif(true);
    try {
      const res = await productApi.getLowStock();
      setLowStockItems(Array.isArray(res?.data) ? res.data : []);
    } catch {
      // ignore background fetch error
    } finally {
      setLoadingNotif(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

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

  const totalCount = lowStockItems.length;

  const toggleNotif = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) fetchNotifications();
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
            {totalCount > 0 && (
              <span className="topbar__badge">{totalCount > 99 ? '99+' : totalCount}</span>
            )}
          </button>

          {notifOpen && (
            <div className="topbar__notif-dropdown" role="menu">
              <div className="topbar__notif-header">
                <span>Notifications</span>
                <button
                  type="button"
                  className="topbar__notif-refresh"
                  onClick={fetchNotifications}
                  title="Refresh notifications"
                >
                  <HiOutlineRefresh size={14} />
                </button>
              </div>

              <div className="topbar__notif-list">
                {loadingNotif && totalCount === 0 ? (
                  <div className="topbar__notif-empty">Loading notifications...</div>
                ) : totalCount === 0 ? (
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
