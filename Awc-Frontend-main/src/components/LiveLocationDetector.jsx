import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
  useApiLoadingStatus,
  APILoadingStatus,
} from '@vis.gl/react-google-maps';
import axios from 'axios';
import {
  Navigation,
  MapPin,
  Crosshair,
  Pause,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Radio,
  Compass,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import { API } from '../context/AuthContext';
import { useMapsConfig } from '../context/MapsContext';

export const PSG_CAMPUS_CENTER = { lat: 11.02476, lng: 77.00281 };

export const CAMPUS_ZONES = [
  { id: 'z1', name: 'PSG Tech Main Block', lat: 11.02476, lng: 77.00281, type: 'Rescue Desk' },
  { id: 'z2', name: 'Hostel Q Block', lat: 11.02585, lng: 77.00145, type: 'Feeding & Care Point' },
  { id: 'z3', name: 'Hostel A & B Blocks', lat: 11.02515, lng: 77.00095, type: 'Feeding Station' },
  { id: 'z4', name: 'Hostel C & D Blocks', lat: 11.02425, lng: 77.00110, type: 'Feeding Station' },
  { id: 'z5', name: 'PSG Tech Parking', lat: 11.02395, lng: 77.00365, type: 'Patrol Zone' },
  { id: 'z6', name: 'Sports Ground', lat: 11.02620, lng: 77.00340, type: 'Open Field' },
  { id: 'z7', name: 'Hostel Road', lat: 11.02480, lng: 77.00190, type: 'Daily Walk Route' },
];

export function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function findNearestCampusZone(lat, lng) {
  let best = CAMPUS_ZONES[0];
  let bestDist = Infinity;
  for (const zone of CAMPUS_ZONES) {
    const d = haversineDistanceMeters(lat, lng, zone.lat, zone.lng);
    if (d < bestDist) {
      bestDist = d;
      best = zone;
    }
  }
  return { zone: best, distanceMeters: bestDist };
}

function MapCameraSync({ target, autoFollow, targetZoom }) {
  const map = useMap();
  useEffect(() => {
    if (map && target && autoFollow) {
      map.panTo({ lat: target.lat, lng: target.lng });
      if (targetZoom) {
        map.setZoom(targetZoom);
      }
    }
  }, [map, target, autoFollow, targetZoom]);
  return null;
}

function PlaceSearchInput({ onSelectPlace }) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const sessionTokenRef = useRef(null);

  useEffect(() => {
    if (!placesLib || !query.trim() || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        setSearching(true);
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query.trim(),
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['in'],
        });
        setSuggestions(res?.suggestions || []);
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [placesLib, query]);

  const handlePickSuggestion = async (suggestion) => {
    if (!suggestion?.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      if (place.location) {
        const lat = typeof place.location.lat === 'function' ? place.location.lat() : place.location.lat;
        const lng = typeof place.location.lng === 'function' ? place.location.lng() : place.location.lng;
        onSelectPlace({
          lat,
          lng,
          label: place.formattedAddress || place.displayName || suggestion.placePrediction.text?.text || '',
        });
      }
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } finally {
      sessionTokenRef.current = null;
      setSuggestions([]);
      setQuery('');
    }
  };

  if (!placesLib) return null;

  return (
    <div className="relative px-3.5 py-2 bg-white/85 border-b border-[#1e3a2a]/10">
      <div className="relative flex items-center">
        <Search size={13} className="absolute left-3 text-[#1e3a2a]/45 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search street, area, or landmark (e.g. Peelamedu, Hopes)..."
          className="w-full pl-8 pr-8 py-1.5 bg-white border border-[#1e3a2a]/20 rounded-xl text-xs text-[#1e3a2a] placeholder-[#1e3a2a]/45 focus:outline-none focus:ring-1 focus:ring-[#1e3a2a]/40"
        />
        {searching ? (
          <Loader2 size={12} className="absolute right-3 animate-spin text-[#1e3a2a]/50" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
            }}
            className="absolute right-2.5 text-[#1e3a2a]/45 hover:text-[#1e3a2a] cursor-pointer"
          >
            <X size={13} />
          </button>
        ) : null}
      </div>

      {suggestions.length > 0 && (
        <ul className="absolute left-3.5 right-3.5 top-full mt-1 z-30 bg-white border border-[#1e3a2a]/20 rounded-xl shadow-lg max-h-48 overflow-y-auto divide-y divide-[#1e3a2a]/10">
          {suggestions.map((sug, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => handlePickSuggestion(sug)}
                className="w-full text-left px-3 py-2 text-xs text-[#1e3a2a] hover:bg-[#efe6cf]/70 flex items-start gap-2 cursor-pointer"
              >
                <MapPin size={13} className="text-[#e89670] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{sug.placePrediction?.text?.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MapsApiCanvas({
  coords,
  autoFollow,
  targetZoom,
  onUserPan,
  onSelectManualPoint,
  address,
  accuracy,
  showCampusZones,
}) {
  const status = useApiLoadingStatus();
  const [selectedZone, setSelectedZone] = useState(null);
  const [showLiveInfo, setShowLiveInfo] = useState(false);

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [status]);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center p-4 text-center bg-[#e8dfc4] text-[#1e3a2a]/80 text-xs gap-2">
        <AlertTriangle size={20} className="text-amber-700" />
        <p className="font-semibold">Interactive map view could not load right now.</p>
        <p className="text-[11px] opacity-75">
          Live GPS coordinates & campus distance tracking remain active.
        </p>
      </div>
    );
  }

  const center = coords || PSG_CAMPUS_CENTER;

  return (
    <GoogleMap
      defaultCenter={center}
      defaultZoom={coords ? targetZoom : 16}
      mapId="DEMO_MAP_ID"
      mapTypeId="roadmap"
      mapTypeControl={false}
      streetViewControl={false}
      fullscreenControl={false}
      gestureHandling="greedy"
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      onDragstart={() => {
        if (onUserPan) onUserPan();
      }}
      onClick={(ev) => {
        if (ev.detail?.latLng) {
          onSelectManualPoint(ev.detail.latLng.lat, ev.detail.latLng.lng);
        }
      }}
      style={{ width: '100%', height: '100%' }}
    >
      <MapCameraSync target={coords} autoFollow={autoFollow} targetZoom={targetZoom} />

      {showCampusZones &&
        CAMPUS_ZONES.map((zone) => (
          <AdvancedMarker
            key={zone.id}
            position={{ lat: zone.lat, lng: zone.lng }}
            title={`${zone.name} (${zone.type})`}
            onClick={() => setSelectedZone(zone)}
          >
            <Pin
              background="#1e3a2a"
              borderColor="#efe6cf"
              glyphColor="#e89670"
              scale={0.8}
            />
          </AdvancedMarker>
        ))}

      {selectedZone && (
        <InfoWindow
          position={{ lat: selectedZone.lat, lng: selectedZone.lng }}
          onCloseClick={() => setSelectedZone(null)}
        >
          <div className="text-[#1e3a2a] text-xs p-0.5 max-w-[190px] space-y-1.5">
            <div className="font-bold">{selectedZone.name}</div>
            <div className="text-[11px] opacity-75">{selectedZone.type}</div>
            <button
              type="button"
              onClick={() => {
                onSelectManualPoint(selectedZone.lat, selectedZone.lng);
                setSelectedZone(null);
              }}
              className="w-full px-2.5 py-1 rounded-full bg-[#1e3a2a] text-[#efe6cf] text-[10.5px] font-semibold hover:bg-[#284d3a] cursor-pointer"
            >
              Pin This Spot
            </button>
          </div>
        </InfoWindow>
      )}

      {coords && (
        <AdvancedMarker
          position={{ lat: coords.lat, lng: coords.lng }}
          draggable={true}
          title="Live Location Pin (drag or tap map to adjust)"
          zIndex={50}
          onClick={() => setShowLiveInfo((prev) => !prev)}
          onDragEnd={(ev) => {
            if (ev.latLng) {
              onSelectManualPoint(ev.latLng.lat(), ev.latLng.lng());
            }
          }}
        >
          <div className="relative flex items-center justify-center cursor-grab active:cursor-grabbing">
            <span className="animate-ping absolute inline-flex h-8 w-8 rounded-full bg-[#e89670] opacity-65" />
            <span className="relative flex h-5 w-5 rounded-full bg-[#e89670] border-2 border-white shadow-lg items-center justify-center">
              <span className="h-2 w-2 rounded-full bg-[#1e3a2a]" />
            </span>
          </div>
        </AdvancedMarker>
      )}

      {coords && showLiveInfo && (
        <InfoWindow
          position={{ lat: coords.lat, lng: coords.lng }}
          onCloseClick={() => setShowLiveInfo(false)}
        >
          <div className="text-[#1e3a2a] text-xs p-0.5 max-w-[210px]">
            <div className="font-bold flex items-center gap-1">
              Detected Pin {accuracy ? `(±${Math.round(accuracy)}m)` : ''}
            </div>
            <div className="text-[11px] mt-0.5">
              {address || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`}
            </div>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
}

const LiveLocationDetector = ({
  onLocationDetected,
  initialCoordinates = null,
  autoStart = false,
  compact = false,
  showCampusZones = true,
  actionLabel,
  onActionClick,
}) => {
  const { apiKey, hasMapsKey } = useMapsConfig();

  const [status, setStatus] = useState(initialCoordinates ? 'paused' : 'idle'); // idle | requesting | tracking | paused
  const [sourceType, setSourceType] = useState(initialCoordinates ? 'manual' : 'none'); // none | gps | network | manual
  const [errorMsg, setErrorMsg] = useState('');
  const [coords, setCoords] = useState(initialCoordinates);
  const [accuracy, setAccuracy] = useState(initialCoordinates?.accuracy || null);
  const [speed, setSpeed] = useState(null);
  const [fixCount, setFixCount] = useState(initialCoordinates ? 1 : 0);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const [mapZoom, setMapZoom] = useState(17);

  const [address, setAddress] = useState('');
  const [plusCode, setPlusCode] = useState('');
  const [geocoding, setGeocoding] = useState(false);

  const watchIdRef = useRef(null);
  const bestAccuracyRef = useRef(Infinity);
  const lastGeocodedCoordsRef = useRef(null);
  const onLocationDetectedRef = useRef(onLocationDetected);
  onLocationDetectedRef.current = onLocationDetected;

  const nearestCampus = useMemo(() => {
    if (!coords) return null;
    return findNearestCampusZone(coords.lat, coords.lng);
  }, [coords]);

  const fetchAddress = useCallback(async (lat, lng, acc, manualFlag = false) => {
    if (!manualFlag && lastGeocodedCoordsRef.current) {
      const movedMeters = haversineDistanceMeters(
        lastGeocodedCoordsRef.current.lat,
        lastGeocodedCoordsRef.current.lng,
        lat,
        lng
      );
      if (movedMeters < 15) return;
    }

    lastGeocodedCoordsRef.current = { lat, lng };
    setGeocoding(true);

    try {
      const res = await axios.get(`${API}/geocode/reverse`, {
        params: { lat, lng },
        timeout: 6000,
      });

      if (res.data?.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        return;
      }

      const resolvedAddress = res.data?.formattedAddress || '';
      const resolvedPlusCode = res.data?.plusCode || '';

      if (resolvedAddress) setAddress(resolvedAddress);
      if (resolvedPlusCode) setPlusCode(resolvedPlusCode);

      const campusMatch = findNearestCampusZone(lat, lng);
      const formattedLabel =
        campusMatch.distanceMeters <= 450
          ? `${campusMatch.zone.name} · ${resolvedAddress || `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`}`
          : resolvedAddress || `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      if (onLocationDetectedRef.current) {
        onLocationDetectedRef.current({
          address: formattedLabel,
          rawAddress: resolvedAddress,
          plusCode: resolvedPlusCode,
          coordinates: { lat, lng, accuracy: acc || null },
          nearestHotspot: campusMatch,
        });
      }
    } catch (err) {
      if (err?.response?.status === 429 || err?.response?.data?.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      const campusMatch = findNearestCampusZone(lat, lng);
      const fallbackLabel =
        campusMatch.distanceMeters <= 450
          ? `${campusMatch.zone.name} (GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)})`
          : `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      if (onLocationDetectedRef.current) {
        onLocationDetectedRef.current({
          address: fallbackLabel,
          rawAddress: '',
          plusCode: '',
          coordinates: { lat, lng, accuracy: acc || null },
          nearestHotspot: campusMatch,
        });
      }
    } finally {
      setGeocoding(false);
    }
  }, []);

  const stopTracking = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setStatus((prev) => (prev === 'tracking' || prev === 'requesting' ? 'paused' : prev));
  }, []);

  const applyGpsPosition = useCallback(
    (pos) => {
      const { latitude, longitude, accuracy: acc, speed: spd } = pos.coords;
      const numericAcc = typeof acc === 'number' ? acc : 9999;

      // Keep sharp mobile GPS locked rather than jumping back to coarse Wi-Fi spikes
      if (bestAccuracyRef.current <= 100 && numericAcc > bestAccuracyRef.current * 4 && numericAcc > 350) {
        return;
      }
      if (numericAcc < bestAccuracyRef.current) {
        bestAccuracyRef.current = numericAcc;
      }

      setCoords({ lat: latitude, lng: longitude });
      setAccuracy(acc ?? null);
      setSpeed(typeof spd === 'number' && !Number.isNaN(spd) ? spd : null);
      setSourceType(numericAcc > 800 ? 'network' : 'gps');
      setMapZoom(numericAcc <= 150 ? 18 : numericAcc <= 800 ? 16 : 14);
      setFixCount((c) => c + 1);
      setLastUpdated(new Date());
      setStatus('tracking');

      if (numericAcc > 800) {
        setErrorMsg(
          `Approx. network fix (±${Math.round(numericAcc / 1000)} km). Refining GPS — or tap map / search street.`
        );
      } else {
        setErrorMsg('');
      }

      fetchAddress(latitude, longitude, acc, false);
    },
    [fetchAddress]
  );

  const resolveBrowserNetworkFallback = useCallback(async () => {
    try {
      let netLoc = null;

      // Tier 3a: Browser-direct Google Maps Platform Geolocation API (user's browser IP)
      if (apiKey) {
        try {
          const gmpRes = await fetch(
            `https://www.googleapis.com/geolocation/v1/geolocate?key=${encodeURIComponent(apiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ considerIp: true }),
            }
          );
          if (gmpRes.ok) {
            const gmpData = await gmpRes.json();
            if (typeof gmpData?.location?.lat === 'number' && typeof gmpData?.location?.lng === 'number') {
              netLoc = {
                lat: gmpData.location.lat,
                lng: gmpData.location.lng,
                accuracy: gmpData.accuracy || 1800,
              };
            }
          }
        } catch {
          // Fall through
        }
      }

      // Tier 3b: Browser-direct IP lookup (ipwho.is)
      if (!netLoc) {
        try {
          const directRes = await axios.get('https://ipwho.is/', { timeout: 3500 });
          if (directRes.data?.success && typeof directRes.data.latitude === 'number') {
            netLoc = {
              lat: directRes.data.latitude,
              lng: directRes.data.longitude,
              accuracy: 2500,
              city: directRes.data.city,
            };
          }
        } catch {
          // Fall through
        }
      }

      // Only accept coarse IP estimate if it's genuinely close/reasonable (<= 25km of Coimbatore campus);
      // otherwise ISP gateways (e.g. Chennai/Bangalore) would teleport the map to the wrong city.
      if (netLoc) {
        const distFromCampus = haversineDistanceMeters(
          netLoc.lat,
          netLoc.lng,
          PSG_CAMPUS_CENTER.lat,
          PSG_CAMPUS_CENTER.lng
        );
        if (distFromCampus <= 25000 && netLoc.accuracy <= 3500) {
          setCoords({ lat: netLoc.lat, lng: netLoc.lng });
          setAccuracy(netLoc.accuracy);
          setSourceType('network');
          setMapZoom(14);
          setFixCount((c) => c + 1);
          setLastUpdated(new Date());
          setAutoFollow(true);
          setStatus('paused');
          setErrorMsg(
            `Approx. network area (${netLoc.city || 'Coimbatore'}). Open Shared URL on mobile for exact GPS, or tap map / search street.`
          );
          fetchAddress(netLoc.lat, netLoc.lng, netLoc.accuracy, true);
          return;
        }
      }
    } catch {
      // Ignore
    }

    // Preview/laptop blocked GPS and IP is far/inaccurate: stay cleanly on PSG Tech Campus rather than showing a wrong ISP city
    setCoords((prev) => prev || PSG_CAMPUS_CENTER);
    setAccuracy(null);
    setSourceType((prev) => (prev === 'none' ? 'manual' : prev));
    setMapZoom(16);
    setAutoFollow(true);
    setStatus('paused');
    setErrorMsg(
      'Preview/laptop blocked GPS · Open the Shared App URL on your mobile browser for live GPS, or search street / tap map below.'
    );
    fetchAddress(PSG_CAMPUS_CENTER.lat, PSG_CAMPUS_CENTER.lng, null, true);
  }, [apiKey, fetchAddress]);

  const beginLiveWatch = useCallback(() => {
    if (!navigator.geolocation || watchIdRef.current !== null) return;
    watchIdRef.current = navigator.geolocation.watchPosition(
      applyGpsPosition,
      () => {
        // If live watch stops upgrading, keep current fix intact without blocking UI
        if (watchIdRef.current !== null && navigator.geolocation) {
          navigator.geolocation.clearWatch(watchIdRef.current);
          watchIdRef.current = null;
        }
        setStatus((prev) => (prev === 'tracking' || prev === 'requesting' ? 'paused' : prev));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000,
      }
    );
  }, [applyGpsPosition]);

  const startTracking = useCallback(() => {
    if (!navigator.geolocation) {
      setErrorMsg('');
      setStatus('requesting');
      resolveBrowserNetworkFallback();
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    bestAccuracyRef.current = Infinity;
    setErrorMsg('');
    setAutoFollow(true);
    setStatus('requesting');

    // Tier 1: High-accuracy hardware GPS (synchronous inside tap triggers native mobile Location dialog)
    navigator.geolocation.getCurrentPosition(
      (firstPos) => {
        applyGpsPosition(firstPos);
        beginLiveWatch();
      },
      (err) => {
        // Tier 2: Indoors / timeout — retry with Wi-Fi/cell triangulation AND start live watch for GPS upgrade
        if (err?.code === 2 || err?.code === 3) {
          navigator.geolocation.getCurrentPosition(
            (wifiPos) => {
              applyGpsPosition(wifiPos);
              beginLiveWatch();
            },
            () => {
              resolveBrowserNetworkFallback();
            },
            {
              enableHighAccuracy: false,
              maximumAge: 60000,
              timeout: 8000,
            }
          );
          return;
        }

        // Tier 3: Blocked by browser/iframe permission -> seamlessly pin network/map fallback (no scary warning box)
        resolveBrowserNetworkFallback();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      }
    );
  }, [applyGpsPosition, beginLiveWatch, resolveBrowserNetworkFallback]);

  const handleManualPin = useCallback(
    (lat, lng, presetAddress = '') => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      bestAccuracyRef.current = Infinity;
      setErrorMsg('');
      setSourceType('manual');
      setMapZoom(18);
      setAutoFollow(true);
      setStatus('paused');
      setCoords({ lat, lng });
      setAccuracy(null);
      setLastUpdated(new Date());
      if (presetAddress) {
        setAddress(presetAddress);
      }
      fetchAddress(lat, lng, null, true);
    },
    [fetchAddress]
  );

  useEffect(() => {
    if (
      initialCoordinates &&
      typeof initialCoordinates.lat === 'number' &&
      typeof initialCoordinates.lng === 'number'
    ) {
      setCoords((prev) => {
        if (
          prev &&
          Math.abs(prev.lat - initialCoordinates.lat) < 0.000001 &&
          Math.abs(prev.lng - initialCoordinates.lng) < 0.000001
        ) {
          return prev;
        }
        return { lat: initialCoordinates.lat, lng: initialCoordinates.lng };
      });
    }
  }, [initialCoordinates]);

  useEffect(() => {
    if (autoStart) {
      startTracking();
    }
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [autoStart, startTracking]);

  const accuracyMeta = useMemo(() => {
    if (sourceType === 'manual' || accuracy == null) {
      return { label: 'Exact Pin Selected', cls: 'bg-emerald-100 text-emerald-800' };
    }
    if (accuracy <= 35) {
      return { label: `Exact GPS (±${Math.round(accuracy)}m)`, cls: 'bg-emerald-100 text-emerald-800' };
    }
    if (accuracy <= 250) {
      return { label: `Good GPS (±${Math.round(accuracy)}m)`, cls: 'bg-amber-100 text-amber-800' };
    }
    return {
      label:
        accuracy >= 1000
          ? `Approx. ISP/WiFi (±${(accuracy / 1000).toFixed(1)}km)`
          : `Approx. Network (±${Math.round(accuracy)}m)`,
      cls: 'bg-orange-100 text-orange-900',
    };
  }, [accuracy, sourceType]);

  return (
    <div className="rounded-2xl border border-[#1e3a2a]/15 bg-[#efe6cf]/90 overflow-hidden shadow-sm">
      {/* Top Control Header */}
      <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-[#1e3a2a]/5 border-b border-[#1e3a2a]/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              status === 'tracking' && sourceType === 'gps'
                ? 'bg-emerald-500 animate-pulse ring-4 ring-emerald-500/20'
                : status === 'requesting'
                ? 'bg-amber-500 animate-ping'
                : 'bg-[#1e3a2a]/40'
            }`}
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#1e3a2a] flex items-center gap-1.5 flex-wrap">
              <Radio size={13} className="text-[#e89670] shrink-0" />
              <span>Real-Time Location Detector</span>
              {status === 'tracking' && sourceType === 'gps' && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  LIVE GPS
                </span>
              )}
              {sourceType === 'network' && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-900">
                  APPROXIMATE
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#1e3a2a]/65 truncate">
              {status === 'tracking'
                ? `Live tracking active · Fix #${fixCount}${lastUpdated ? ` · ${lastUpdated.toLocaleTimeString()}` : ''}`
                : status === 'requesting'
                ? 'Detecting live location...'
                : status === 'paused' && coords
                ? sourceType === 'manual'
                  ? 'Exact pin selected · Drag marker or tap map to adjust'
                  : 'Location pinned · Drag pin or search street to refine'
                : 'Tap Start Live GPS, search street, or tap map to pin'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {status === 'tracking' || status === 'requesting' ? (
            <button
              type="button"
              onClick={stopTracking}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-white border border-[#1e3a2a]/20 text-[#1e3a2a] hover:bg-[#1e3a2a]/5 cursor-pointer"
            >
              <Pause size={12} /> Pause
            </button>
          ) : (
            <button
              type="button"
              onClick={startTracking}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#1e3a2a] text-[#efe6cf] hover:bg-[#284d3a] shadow-sm cursor-pointer"
            >
              <Navigation size={12} />
              {coords ? 'Track Live GPS' : 'Start Live GPS'}
            </button>
          )}

          {coords && hasMapsKey && (
            <button
              type="button"
              onClick={() => setAutoFollow(true)}
              title="Re-center map on my location"
              className={`p-1.5 rounded-full border cursor-pointer transition-colors ${
                autoFollow
                  ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                  : 'bg-white text-[#1e3a2a] border-[#1e3a2a]/20 hover:bg-[#1e3a2a]/5'
              }`}
            >
              <Crosshair size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Places Search Box */}
      {hasMapsKey && (
        <PlaceSearchInput
          onSelectPlace={({ lat, lng, label }) => handleManualPin(lat, lng, label)}
        />
      )}

      {/* Subtle compact single-line notice only when coarse/network */}
      {errorMsg && (
        <div className="px-3.5 py-1.5 bg-amber-50/90 border-b border-amber-200/70 text-amber-950 text-[11px] flex items-start gap-2">
          <AlertTriangle size={12} className="shrink-0 text-amber-700 mt-0.5" />
          <span className="flex-1 leading-snug">{errorMsg}</span>
        </div>
      )}

      {/* Live Map Viewport (explicit CSS height prevents CF2 0x0 collapse) */}
      {hasMapsKey ? (
        <div className={`relative w-full ${compact ? 'h-52 sm:h-56' : 'h-64 sm:h-72 md:h-80'} bg-[#e8dfc4]`}>
          <MapsApiCanvas
            coords={coords}
            autoFollow={autoFollow}
            targetZoom={mapZoom}
            onUserPan={() => setAutoFollow(false)}
            onSelectManualPoint={(lat, lng) => handleManualPin(lat, lng)}
            address={address}
            accuracy={accuracy}
            showCampusZones={showCampusZones}
          />
          <div className="absolute bottom-2 left-2 right-2 pointer-events-none flex items-center justify-between gap-2">
            <span className="pointer-events-auto bg-white/90 backdrop-blur-sm text-[#1e3a2a] text-[10.5px] font-medium px-2.5 py-1 rounded-full border border-[#1e3a2a]/15 shadow-sm">
              Tap anywhere on map or drag pin to refine spot
            </span>
          </div>
        </div>
      ) : (
        <div className="px-4 py-3 bg-[#e8dfc4]/60 border-b border-[#1e3a2a]/10 text-xs text-[#1e3a2a]/75 flex items-center gap-2">
          <Compass size={15} className="text-[#e89670] shrink-0" />
          <span>GPS telemetry mode active. Tap "Start Live GPS" to capture live coordinates.</span>
        </div>
      )}

      {/* Always-available quick campus spot pins */}
      {showCampusZones && (
        <div className="px-3 py-2 bg-[#efe6cf]/60 border-b border-[#1e3a2a]/10 flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-bold text-[#1e3a2a]/65 mr-0.5">Quick Pin:</span>
          {CAMPUS_ZONES.map((z) => {
            const isSelected =
              coords &&
              Math.abs(coords.lat - z.lat) < 0.00015 &&
              Math.abs(coords.lng - z.lng) < 0.00015;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => handleManualPin(z.lat, z.lng)}
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#1e3a2a] text-[#efe6cf] border-[#1e3a2a]'
                    : 'bg-white/90 hover:bg-[#1e3a2a] hover:text-[#efe6cf] text-[#1e3a2a] border-[#1e3a2a]/20'
                }`}
              >
                {z.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Telemetry & Resolved Location Strip */}
      <div className="p-3 sm:p-4 bg-white/75 space-y-2.5 text-xs">
        {coords ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-mono text-[11.5px] text-[#1e3a2a] font-semibold">
                <MapPin size={13} className="text-[#e89670] shrink-0" />
                <span>
                  {coords.lat.toFixed(6)}, {coords.lng.toFixed(6)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full ${accuracyMeta.cls}`}>
                  {accuracyMeta.label}
                </span>
                {speed != null && speed > 0.4 && (
                  <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-[#1e3a2a]/10 text-[#1e3a2a]">
                    {(speed * 3.6).toFixed(1)} km/h
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-[#efe6cf]/70 border border-[#1e3a2a]/10 p-2.5 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-[#1e3a2a]/55">
                    Detected Street / Area Address
                  </div>
                  <div className="text-xs font-medium text-[#1e3a2a] mt-0.5 break-words">
                    {geocoding ? (
                      <span className="inline-flex items-center gap-1 text-[#1e3a2a]/65">
                        <Loader2 size={11} className="animate-spin" /> Resolving address...
                      </span>
                    ) : address ? (
                      address
                    ) : (
                      `Coordinates captured (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`
                    )}
                  </div>
                </div>
                {plusCode && (
                  <span className="text-[10px] font-mono bg-white px-2 py-0.5 rounded-md border border-[#1e3a2a]/10 text-[#1e3a2a]/70 shrink-0">
                    {plusCode}
                  </span>
                )}
              </div>

              {nearestCampus && (
                <div className="pt-1.5 border-t border-[#1e3a2a]/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#1e3a2a]/80">
                    Nearest AWC Hotspot:{' '}
                    <strong className="text-[#1e3a2a]">
                      {nearestCampus.zone.name}
                    </strong>{' '}
                    <span className="text-[#1e3a2a]/60">
                      (
                      {nearestCampus.distanceMeters < 1000
                        ? `${nearestCampus.distanceMeters} m away`
                        : `${(nearestCampus.distanceMeters / 1000).toFixed(1)} km away`}
                      )
                    </span>
                  </span>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#e89670] hover:text-[#1e3a2a] font-semibold"
                  >
                    Open in Google Maps <ExternalLink size={11} />
                  </a>
                </div>
              )}
            </div>

            {actionLabel && onActionClick && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    onActionClick({
                      address:
                        nearestCampus && nearestCampus.distanceMeters <= 450
                          ? `${nearestCampus.zone.name}${address ? ` · ${address}` : ''}`
                          : address || `GPS: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
                      coordinates: { lat: coords.lat, lng: coords.lng, accuracy },
                    })
                  }
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full text-xs font-bold bg-[#e89670] hover:bg-[#d8825c] text-[#1e3a2a] shadow-sm transition-colors cursor-pointer"
                >
                  <CheckCircle2 size={14} /> {actionLabel}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[#1e3a2a]/70 text-[11.5px]">
            <span>
              Tap <strong>Start Live GPS</strong> (allow mobile Location when asked), search your street, or tap the map.
            </span>
            <span className="text-[10.5px] text-[#1e3a2a]/55">Campus pins active on map</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default LiveLocationDetector;
