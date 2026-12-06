import React, { useEffect, useState } from 'react';
import './App.css';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import Home from './pages/Home';
import About from './pages/About';
import Activities from './pages/Activities';
import Adoption from './pages/Adoption';
import Awareness from './pages/Awareness';
import Gallery from './pages/Gallery';
import Team from './pages/Team';
import Join from './pages/Join';
import Events from './pages/Events';
import Queries from './pages/Queries';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import AdminPanel from './pages/AdminPanel';
import { Toaster } from './components/ui/toaster';
import { AuthProvider } from './context/AuthContext';
import { RescueProvider } from './context/RescueContext';
import { MapsProvider } from './context/MapsContext';
import AwcChatbot from './components/AwcChatbot';
import FirestoreErrorBoundary from './components/FirestoreErrorBoundary';

function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  return (
    <FirestoreErrorBoundary>
      <div className="App">
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <BrowserRouter>
          <MapsProvider>
            <AuthProvider>
              <RescueProvider>
                <Navbar />
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/activities" element={<Activities />} />
                  <Route path="/adoption" element={<Adoption />} />
                  <Route path="/awareness" element={<Awareness />} />
                  <Route path="/events" element={<Events />} />
                  <Route path="/queries" element={<Queries />} />
                  <Route path="/gallery" element={<Gallery />} />
                  <Route path="/team" element={<Team />} />
                  <Route path="/join" element={<Join />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/admin/login" element={<Login />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/admin" element={<AdminPanel />} />
                </Routes>
                <Footer />
                <AwcChatbot />
                <Toaster />
              </RescueProvider>
            </AuthProvider>
          </MapsProvider>
        </BrowserRouter>
      </div>
    </FirestoreErrorBoundary>
  );
}

export default App;
