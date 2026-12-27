import { Route, Routes } from 'react-router-dom'
import HomePage from './pages/HomePage.jsx'
import CustomerPage from './pages/customer/CustomerPage.jsx'
import KitchenPage from './pages/kitchen/KitchenPage.jsx'
import ManagerPage from './pages/manager/ManagerPage.jsx'

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/customer" element={<CustomerPage />} />
      <Route path="/manager" element={<ManagerPage />} />
      <Route path="/kitchen" element={<KitchenPage />} />
      <Route
        path="*"
        element={
          <main>
            <h1>Page Not Found</h1>
          </main>
        }
      />
    </Routes>
  )
}

export default App
