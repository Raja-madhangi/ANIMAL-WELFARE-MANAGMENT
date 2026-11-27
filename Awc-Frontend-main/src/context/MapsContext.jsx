import React, { createContext, useContext, useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import axios from 'axios';
import { API } from './AuthContext';

const MapsContext = createContext({
  apiKey: '',
  hasMapsKey: false,
  loadingKey: true,
});

export const MapsProvider = ({ children }) => {
  const envKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const [apiKey, setApiKey] = useState(envKey);
  const [loadingKey, setLoadingKey] = useState(!envKey);

  useEffect(() => {
    if (envKey) {
      setApiKey(envKey);
      setLoadingKey(false);
      return;
    }

    let active = true;
    axios
      .get(`${API}/maps/config`, { timeout: 3500 })
      .then((res) => {
        if (active && res.data?.apiKey) {
          setApiKey(res.data.apiKey);
        }
      })
      .catch(() => {
        // Fallback gracefully to GPS-only mode if server config unavailable
      })
      .finally(() => {
        if (active) setLoadingKey(false);
      });

    return () => {
      active = false;
    };
  }, [envKey]);

  const value = {
    apiKey,
    hasMapsKey: Boolean(apiKey),
    loadingKey,
  };

  if (!apiKey) {
    return <MapsContext.Provider value={value}>{children}</MapsContext.Provider>;
  }

  return (
    <MapsContext.Provider value={value}>
      <APIProvider
        apiKey={apiKey}
        libraries={['marker', 'places']}
        language="en"
        region="IN"
      >
        {children}
      </APIProvider>
    </MapsContext.Provider>
  );
};

export const useMapsConfig = () => useContext(MapsContext);
