import { useEffect, useRef, useState, type FormEvent } from 'react';
import L from 'leaflet';
import { MapPin, Plus, Search, Trash2, AlertCircle } from 'lucide-react';
import { apiRequest } from '../api';
import type { AuthUser, DensityLevel, Direction, MonitoringLocation } from '../types';

interface TrafficMapViewProps {
  token: string;
  user: AuthUser;
}

const MARKER_COLORS: Record<DensityLevel, string> = {
  LOW: '#16A34A',
  MEDIUM: '#D97706',
  HIGH: '#DC2626',
};

export function TrafficMapView({ token, user }: TrafficMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [locations, setLocations] = useState<MonitoringLocation[]>([]);
  const [selectedLoc, setSelectedLoc] = useState<MonitoringLocation | null>(null);
  const [search, setSearch] = useState('');
  const [densityFilter, setDensityFilter] = useState<'ALL' | DensityLevel>('ALL');
  const [error, setError] = useState<string | null>(null);

  // Add Location form (Admin)
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [roadName, setRoadName] = useState('');
  const [latitude, setLatitude] = useState('28.6315');
  const [longitude, setLongitude] = useState('77.2167');
  const [direction, setDirection] = useState<Direction | 'CORRIDOR'>('NORTH');
  const [vehicleCount, setVehicleCount] = useState('12');
  const [notes, setNotes] = useState('');

  async function loadLocations() {
    try {
      const res = await apiRequest<{ locations: MonitoringLocation[] }>('/api/locations', {
        token,
      });
      setLocations(res.locations);
      if (res.locations.length > 0 && !selectedLoc) {
        setSelectedLoc(res.locations[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load monitoring locations.');
    }
  }

  useEffect(() => {
    void loadLocations();
  }, [token]);

  // Initialize Leaflet Map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [28.629, 77.221],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = layer;

    map.on('click', (e: L.LeafletMouseEvent) => {
      setLatitude(e.latlng.lat.toFixed(5));
      setLongitude(e.latlng.lng.toFixed(5));
    });

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  const filteredLocations = locations.filter((loc) => {
    const matchesSearch =
      !search.trim() ||
      loc.name.toLowerCase().includes(search.toLowerCase()) ||
      loc.road_name.toLowerCase().includes(search.toLowerCase());
    const matchesDensity = densityFilter === 'ALL' || loc.density_level === densityFilter;
    return matchesSearch && matchesDensity;
  });

  // Render Leaflet circle markers whenever filtered list updates
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const loc of filteredLocations) {
      const color = MARKER_COLORS[loc.density_level];
      const marker = L.circleMarker([loc.latitude, loc.longitude], {
        radius: loc.density_level === 'HIGH' ? 12 : loc.density_level === 'MEDIUM' ? 10 : 8,
        color: '#070B14',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.92,
      });

      const sourceLabel =
        loc.data_source === 'recorded'
          ? 'Recorded (AI Video Detection)'
          : 'Simulated Baseline (Not Live Road Feed)';

      const popupEl = document.createElement('div');
      popupEl.className = 'space-y-1 text-xs';
      const title = document.createElement('div');
      title.className = 'font-bold text-sm text-white';
      title.textContent = loc.name;
      const road = document.createElement('div');
      road.className = 'text-slate-300';
      road.textContent = `${loc.road_name} · ${loc.direction_code}`;
      const metrics = document.createElement('div');
      metrics.className = 'font-mono text-cyan-300 pt-1';
      metrics.textContent = `${loc.current_vehicle_count} vehicles · ${loc.density_level} DENSITY`;
      const prov = document.createElement('div');
      prov.className = 'text-slate-400';
      prov.textContent = sourceLabel;
      popupEl.append(title, road, metrics, prov);

      marker.bindPopup(popupEl);
      marker.on('click', () => setSelectedLoc(loc));
      marker.addTo(layer);
    }
  }, [filteredLocations]);

  function focusLocation(loc: MonitoringLocation) {
    setSelectedLoc(loc);
    mapInstanceRef.current?.flyTo([loc.latitude, loc.longitude], 15, { duration: 0.6 });
  }

  async function handleAddLocation(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ location: MonitoringLocation }>('/api/locations', {
        method: 'POST',
        token,
        body: {
          name,
          road_name: roadName,
          latitude: Number(latitude),
          longitude: Number(longitude),
          direction_code: direction,
          current_vehicle_count: Number(vehicleCount),
          notes,
        },
      });
      setLocations((prev) => [...prev, res.location]);
      setSelectedLoc(res.location);
      setShowAddForm(false);
      setName('');
      setRoadName('');
      setNotes('');
      mapInstanceRef.current?.flyTo([res.location.latitude, res.location.longitude], 14);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add location.');
    }
  }

  async function handleDeleteLocation(id: number) {
    try {
      await apiRequest(`/api/locations/${id}`, { method: 'DELETE', token });
      setLocations((prev) => prev.filter((l) => l.id !== id));
      if (selectedLoc?.id === id) setSelectedLoc(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove location.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Interactive Traffic Monitoring Map
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            OpenStreetMap + Leaflet.js corridor map. Displays recorded AI detection nodes alongside simulated intersection baselines.
          </p>
        </div>

        {user.role === 'admin' && (
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            {showAddForm ? 'Close Location Form' : 'Add Monitoring Location'}
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200 flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showAddForm && user.role === 'admin' && (
        <form
          onSubmit={handleAddLocation}
          className="p-5 rounded-xl bg-[#0E1525] border border-cyan-500/30 grid grid-cols-1 md:grid-cols-4 gap-4"
        >
          <div className="space-y-1">
            <label className="text-xs text-slate-300">Location Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Civic Hub Crossing"
              className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-300">Road / Corridor Name</label>
            <input
              type="text"
              required
              value={roadName}
              onChange={(e) => setRoadName(e.target.value)}
              placeholder="Central Arterial Blvd"
              className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-300">Latitude (or click map)</label>
            <input
              type="number"
              step="any"
              required
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-300">Longitude (or click map)</label>
            <input
              type="number"
              step="any"
              required
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-300">Direction</label>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as Direction | 'CORRIDOR')}
              className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
            >
              <option value="NORTH">NORTH</option>
              <option value="SOUTH">SOUTH</option>
              <option value="EAST">EAST</option>
              <option value="WEST">WEST</option>
              <option value="CORRIDOR">CORRIDOR</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-300">Initial Simulated Count</label>
            <input
              type="number"
              min={0}
              value={vehicleCount}
              onChange={(e) => setVehicleCount(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono"
            />
          </div>
          <div className="space-y-1 md:col-span-2 flex items-end gap-3">
            <div className="flex-1 space-y-1">
              <label className="text-xs text-slate-300">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Camera mast #4"
                className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer h-[38px]"
            >
              Save Node
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left List & Filter Sidebar */}
        <div className="xl:col-span-4 rounded-xl bg-[#0E1525] border border-slate-800/80 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-800/80 space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search intersections or roads..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090E1A] border border-slate-800">
              {(['ALL', 'LOW', 'MEDIUM', 'HIGH'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDensityFilter(lvl)}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded cursor-pointer ${
                    densityFilter === lvl
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-800/60 max-h-[460px] overflow-y-auto">
            {filteredLocations.length === 0 ? (
              <div className="p-6 text-sm text-slate-400 text-center">
                No monitoring locations match your filter.
              </div>
            ) : (
              filteredLocations.map((loc) => (
                <div
                  key={loc.id}
                  onClick={() => focusLocation(loc)}
                  className={`p-4 cursor-pointer transition-colors hover:bg-slate-800/30 flex items-start justify-between gap-3 ${
                    selectedLoc?.id === loc.id ? 'bg-cyan-500/10' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: MARKER_COLORS[loc.density_level] }}
                      />
                      <span className="text-sm font-medium text-white truncate">
                        {loc.name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {loc.road_name} ·{' '}
                      <span className={loc.data_source === 'recorded' ? 'text-cyan-300' : ''}>
                        {loc.data_source === 'recorded' ? 'Recorded (AI)' : 'Simulated'}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 flex items-center gap-2">
                    <div>
                      <div className="font-mono text-sm font-semibold text-white tabular-nums">
                        {loc.current_vehicle_count}
                      </div>
                      <div
                        className="text-[11px] font-semibold"
                        style={{ color: MARKER_COLORS[loc.density_level] }}
                      >
                        {loc.density_level}
                      </div>
                    </div>
                    {user.role === 'admin' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteLocation(loc.id);
                        }}
                        aria-label={`Delete ${loc.name}`}
                        className="p-1 text-slate-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Leaflet Map & Active Location Detail */}
        <div className="xl:col-span-8 space-y-4">
          <div className="rounded-xl overflow-hidden border border-slate-800/80 bg-[#0A101F] h-[440px]">
            <div ref={mapContainerRef} className="w-full h-full" />
          </div>

          {selectedLoc && (
            <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <h3 className="font-display text-base font-semibold text-white">
                    {selectedLoc.name}
                  </h3>
                  <span
                    className="text-xs font-semibold"
                    style={{ color: MARKER_COLORS[selectedLoc.density_level] }}
                  >
                    {selectedLoc.density_level} DENSITY
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {selectedLoc.road_name} · Approach {selectedLoc.direction_code} · Coordinates{' '}
                  <span className="font-mono">
                    {selectedLoc.latitude.toFixed(4)}, {selectedLoc.longitude.toFixed(4)}
                  </span>
                </p>
                <p className="text-xs text-slate-300">{selectedLoc.notes}</p>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-2xl font-bold text-white tabular-nums">
                  {selectedLoc.current_vehicle_count} vehicles
                </div>
                <div className="text-xs text-slate-400">
                  {selectedLoc.data_source === 'recorded'
                    ? 'Source: Recorded AI Detection'
                    : 'Source: Simulated Intersection Baseline'}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
