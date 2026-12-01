import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import AppLayout from './components/layout/AppLayout';
import ErrorBoundary from './components/common/ErrorBoundary';
import ProtectedRoute from './components/common/ProtectedRoute';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import SalesInvoice from './pages/SalesInvoice';
import CreateSalesInvoice from './pages/CreateSalesInvoice';
import ViewSalesInvoice from './pages/ViewSalesInvoice';
import CreditNotes from './pages/CreditNotes';
import CreateCreditNote from './pages/CreateCreditNote';
import ViewCreditNote from './pages/ViewCreditNote';
import ServiceInvoices from './pages/ServiceInvoices';
import CreateServiceInvoice from './pages/CreateServiceInvoice';
import ViewServiceInvoice from './pages/ViewServiceInvoice';
import Customers from './pages/Customers';
import CustomerDetails from './pages/CustomerDetails';
import Products from './pages/Products';
import Accounts from './pages/Accounts';
import AccountDetails from './pages/AccountDetails';
import Expenses from './pages/Expenses';
import WorkSites from './pages/WorkSites';
import WorkSiteDetails from './pages/WorkSiteDetails';
import Workers from './pages/Workers';
import WorkerDetails from './pages/WorkerDetails';
import Attendance from './pages/Attendance';
import Salary from './pages/Salary';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import LandingPage from './pages/landing/LandingPage';
import Vendors from './pages/Vendors';
import PurchaseBills from './pages/PurchaseBills';
import CreatePurchaseBill from './pages/CreatePurchaseBill';
import ViewPurchaseBill from './pages/ViewPurchaseBill';
import VendorDetails from './pages/VendorDetails';

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Toaster position="top-right" />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<Login />} />
          <Route path="/admin" element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="sales-invoice" element={<SalesInvoice />} />
              <Route path="sales-invoice/create" element={<CreateSalesInvoice />} />
              <Route path="sales-invoice/edit/:id" element={<CreateSalesInvoice />} />
              <Route path="sales-invoice/:id" element={<ViewSalesInvoice />} />
              <Route path="credit-notes" element={<CreditNotes />} />
              <Route path="credit-notes/create" element={<CreateCreditNote />} />
              <Route path="credit-notes/edit/:id" element={<CreateCreditNote />} />
              <Route path="credit-notes/:id" element={<ViewCreditNote />} />
              <Route path="service-invoice" element={<ServiceInvoices />} />
              <Route path="service-invoice/create" element={<CreateServiceInvoice />} />
              <Route path="service-invoice/edit/:id" element={<CreateServiceInvoice />} />
              <Route path="service-invoice/:id" element={<ViewServiceInvoice />} />
              <Route path="customers" element={<Customers />} />
              <Route path="customers/:id" element={<CustomerDetails />} />
              <Route path="vendors" element={<Vendors />} />
              <Route path="vendors/:id" element={<VendorDetails />} />
              <Route path="purchase-bills" element={<PurchaseBills />} />
              <Route path="purchase-bills/create" element={<CreatePurchaseBill />} />
              <Route path="purchase-bills/edit/:id" element={<CreatePurchaseBill />} />
              <Route path="purchase-bills/:id" element={<ViewPurchaseBill />} />
              <Route path="products" element={<Products />} />
              <Route path="accounts" element={<Accounts />} />
              <Route path="accounts/:id" element={<AccountDetails />} />
              <Route path="expenses" element={<Expenses />} />
              <Route path="work-sites" element={<WorkSites />} />
              <Route path="work-sites/:id" element={<WorkSiteDetails />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="workers" element={<Workers />} />
              <Route path="staffs" element={<Workers />} />
              <Route path="workers/:id" element={<WorkerDetails />} />
              <Route path="salary" element={<Salary />} />
              <Route path="reports" element={<Reports />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<div style={{ padding: 20 }}>Page Not Found</div>} />
            </Route>
          </Route>
          <Route path="*" element={<LandingPage />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

