import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { CartProvider } from './context/CartContext.jsx'
import { DeliveryProvider } from './context/DeliveryContext.jsx'
import { LanguageProvider } from './context/LanguageContext.jsx'
import { ToastProvider } from './context/ToastContext.jsx'
import { WishlistProvider } from './context/WishlistContext.jsx'
import { StoreSettingsProvider } from './context/StoreSettingsContext.jsx'
import AdminLayout from './layouts/AdminLayout.jsx'
import CustomerLayout from './layouts/CustomerLayout.jsx'
import DeliveryLayout from './layouts/DeliveryLayout.jsx'
import AuditLogs from './pages/AuditLogs.jsx'
import AdminCategories from './pages/admin/Categories.jsx'
import AdminCustomers from './pages/admin/Customers.jsx'
import AdminCoupons from './pages/admin/Coupons.jsx'
import AdminDashboard from './pages/admin/Dashboard.jsx'
import DeliveryStaff from './pages/admin/DeliveryStaff.jsx'
import AdminInventory from './pages/admin/Inventory.jsx'
import AdminOrders from './pages/admin/Orders.jsx'
import AdminPayments from './pages/admin/Payments.jsx'
import AdminProducts from './pages/admin/Products.jsx'
import AdminReports from './pages/admin/Reports.jsx'
import AdminReviews from './pages/admin/Reviews.jsx'
import AdminSettings from './pages/admin/Settings.jsx'
import AdminSupport from './pages/admin/Support.jsx'
import AdminNotifications from './pages/admin/Notifications.jsx'
import AssignedOrders from './pages/delivery/AssignedOrders.jsx'
import DeliveryDetails from './pages/delivery/DeliveryDetails.jsx'
import DeliveryDashboard from './pages/delivery/Dashboard.jsx'
import DeliveryHistory from './pages/delivery/History.jsx'
import LoginPage from './pages/auth/Login.jsx'
import ForgotPassword from './pages/auth/ForgotPassword.jsx'
import RegisterPage from './pages/auth/Register.jsx'
import Cart from './pages/customer/Cart.jsx'
import Checkout from './pages/customer/Checkout.jsx'
import ChapaPaymentCallback from './pages/customer/ChapaPaymentCallback.jsx'
import AboutUs from './pages/customer/AboutUs.jsx'
import Categories from './pages/customer/Categories.jsx'
import ContactUs from './pages/customer/ContactUs.jsx'
import Home from './pages/customer/Home.jsx'
import MyOrders from './pages/customer/MyOrders.jsx'
import Offers from './pages/customer/Offers.jsx'
import ProductDetails from './pages/customer/ProductDetails.jsx'
import Profile from './pages/customer/Profile.jsx'
import Shop from './pages/customer/Shop.jsx'
import Wishlist from './pages/customer/Wishlist.jsx'

function NotFound() {
  return (
    <main className="grid min-h-screen place-content-center bg-slate-50 px-4 text-center">
      <h1 className="text-3xl font-bold text-slate-900">Page not found</h1>
      <p className="mt-2 text-slate-600">The page you requested does not exist.</p>
      <Link to="/" className="mt-5 font-semibold text-emerald-700">
        Return to the store
      </Link>
    </main>
  )
}

function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ToastProvider>
        <StoreSettingsProvider>
        <LanguageProvider>
          <AuthProvider>
            <WishlistProvider>
              <CartProvider>
                <DeliveryProvider>
            <Routes>
              <Route path="/payment/chapa/callback" element={<ChapaPaymentCallback />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="register" element={<RegisterPage />} />

              <Route path="/" element={<CustomerLayout />}>
                <Route index element={<Home />} />
                <Route path="shop" element={<Shop />} />
                <Route path="categories" element={<Categories />} />
                <Route path="offers" element={<Offers />} />
                <Route path="about" element={<AboutUs />} />
                <Route path="contact" element={<ContactUs />} />
                <Route path="product/:id" element={<ProductDetails />} />
                <Route path="products/:productId" element={<ProductDetails />} />
                <Route path="cart" element={<Cart />} />
                <Route path="wishlist" element={<Wishlist />} />
                <Route
                  path="checkout"
                  element={
                    <ProtectedRoute allowedRoles={['customer']}>
                      <Checkout />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="my-orders"
                  element={
                    <ProtectedRoute allowedRoles={['customer', 'admin', 'delivery']}>
                      <MyOrders />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="my-orders/:orderId"
                  element={
                    <ProtectedRoute allowedRoles={['customer', 'admin', 'delivery']}>
                      <MyOrders />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="profile"
                  element={
                    <ProtectedRoute allowedRoles={['customer', 'admin', 'delivery']}>
                      <Profile />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="audit-logs"
                  element={
                    <ProtectedRoute allowedRoles={['customer', 'admin', 'delivery']}>
                      <AuditLogs />
                    </ProtectedRoute>
                  }
                />
              </Route>

              <Route
                path="admin"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<AdminDashboard />} />
                <Route path="dashboard" element={<AdminDashboard />} />
                <Route path="products" element={<AdminProducts />} />
                <Route path="categories" element={<AdminCategories />} />
                <Route path="promotions" element={<AdminCoupons />} />
                <Route path="orders" element={<AdminOrders />} />
                <Route path="payments" element={<AdminPayments />} />
                <Route path="customers" element={<AdminCustomers />} />
                <Route path="delivery-staff" element={<DeliveryStaff />} />
                <Route path="inventory" element={<AdminInventory />} />
                <Route path="reports" element={<AdminReports />} />
                <Route path="reviews" element={<AdminReviews />} />
                <Route path="settings" element={<AdminSettings />} />
                <Route path="support" element={<AdminSupport />} />
                <Route path="notifications" element={<AdminNotifications />} />
                <Route path="audit-logs" element={<AuditLogs />} />
              </Route>

              <Route
                path="delivery"
                element={
                  <ProtectedRoute allowedRoles={['delivery']}>
                    <DeliveryLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<DeliveryDashboard />} />
                <Route path="dashboard" element={<DeliveryDashboard />} />
                <Route path="assigned-orders" element={<AssignedOrders />} />
                <Route path="orders" element={<AssignedOrders />} />
                <Route path="details/:orderId" element={<DeliveryDetails />} />
                <Route path="orders/:orderId" element={<DeliveryDetails />} />
                <Route path="history" element={<DeliveryHistory />} />
                <Route path="audit-logs" element={<AuditLogs />} />
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
                </DeliveryProvider>
              </CartProvider>
            </WishlistProvider>
          </AuthProvider>
        </LanguageProvider>
        </StoreSettingsProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}

export default App
