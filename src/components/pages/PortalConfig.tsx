import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  StalkerPortalClient,
  type PortalCategory,
  type PortalMediaItem,
} from '@/services/stalkerPortalService';
import {
  Settings,
  Wifi,
  Monitor,
  Upload,
  Download,
  Play,
  Tv,
  Film,
  Clapperboard,
  Search,
  ArrowLeft,
  Loader2,
  CheckCircle2,
  XCircle,
  Folder,
  Heart,
  Info,
  Star,
  StopCircle,
  AlertCircle,
} from 'lucide-react';

interface ElectronAPI {
  isElectron: boolean;
  play: (opts: { url: string; playerType?: string }) => Promise<{ status: string; player?: string; message?: string }>;
  stop: () => Promise<{ status: string }>;
  getStatus: () => Promise<{ running: boolean; player: string | null }>;
  openPlayerDialog: () => Promise<string | null>;
  detectPlayers: () => Promise<{ players: string[]; dlls: string[]; dllDir: string }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

interface SavedProfile {
  name: string;
  hostname: string;
  macAddress: string;
  serialNumber?: string;
  deviceId?: string;
  player?: string;
}

const STORAGE_KEY = 'mac_portal_profiles';
const PLAYERS_KEY = 'mac_portal_players';
const FAVORITES_KEY = 'mac_portal_favorites';

function loadProfiles(): SavedProfile[] {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

function saveProfiles(profiles: SavedProfile[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
}

function loadPlayerPaths(): string[] {
  try {
    const data = localStorage.getItem(PLAYERS_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (!Array.isArray(parsed)) return [];
    if (parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
      const migrated = parsed.map((p: { name?: string; type?: string; path?: string }) => p.path || p.type || p.name || '').filter(Boolean);
      savePlayerPaths(migrated);
      return migrated;
    }
    return parsed.filter((p: unknown) => typeof p === 'string');
  } catch {
    return [];
  }
}

function savePlayerPaths(paths: string[]) {
  localStorage.setItem(PLAYERS_KEY, JSON.stringify(paths));
}

function loadFavorites(): PortalMediaItem[] {
  try {
    const data = localStorage.getItem(FAVORITES_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

function saveFavorites(items: PortalMediaItem[]) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(items));
}

function generateSerial(mac: string): string {
  let hash = 0;
  for (let i = 0; i < mac.length; i++) {
    hash = ((hash << 5) - hash) + mac.charCodeAt(i);
    hash = hash & hash;
  }
  const hex = Math.abs(hash).toString(16).toUpperCase();
  return (hex + 'ABCDEFGHIJ').slice(0, 13);
}

function generateDeviceId(mac: string): string {
  let hash = 0;
  for (let i = 0; i < mac.length; i++) {
    hash = ((hash << 5) - hash) + mac.charCodeAt(i);
    hash = hash & hash;
  }
  const h = Math.abs(hash).toString(16).padStart(8, '0');
  return (h + h + h + h + h + h + h + h).slice(0, 64).toUpperCase();
}

type ViewLevel = 'categories' | 'channels';

export default function PortalConfig() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Config fields
  const [hostname, setHostname] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [playerPath, setPlayerPath] = useState('');
  const [threads, setThreads] = useState(5);
  const [profileName, setProfileName] = useState('');

  // Profiles
  const [profiles, setProfiles] = useState<SavedProfile[]>(loadProfiles);

  // Player paths
  const [savedPlayers, setSavedPlayers] = useState<string[]>(loadPlayerPaths);

  // Connection
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<'Live' | 'Movies' | 'Series' | 'Favorites' | 'Info'>('Live');
  const [categories, setCategories] = useState<Record<string, PortalCategory[]>>({
    Live: [],
    Movies: [],
    Series: [],
  });
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [mediaItems, setMediaItems] = useState<PortalMediaItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [client, setClient] = useState<StalkerPortalClient | null>(null);
  const [profileInfo, setProfileInfo] = useState<Record<string, unknown> | null>(null);
  const [favorites, setFavorites] = useState<PortalMediaItem[]>(loadFavorites);
  const [viewLevel, setViewLevel] = useState<ViewLevel>('categories');

  useEffect(() => {
    if (macAddress.length === 17) {
      setSerialNumber(generateSerial(macAddress));
      setDeviceId(generateDeviceId(macAddress));
    }
  }, [macAddress]);

  // Auto-detect players on mount
  useEffect(() => {
    const api = window.electronAPI;
    if (api?.isElectron) {
      api.detectPlayers().then((detected) => {
        const newPaths: string[] = [];
        if (detected.players) newPaths.push(...detected.players);
        if (detected.dlls) newPaths.push(...detected.dlls.map((d: string) => `${detected.dllDir}\\${d}`));
        // Add friendly named aliases
        if (detected.players?.some((p: string) => p.toLowerCase().includes('vlc')) || detected.dlls?.some((d: string) => d.toLowerCase().includes('vlc')))
          newPaths.push('Sid-VLC');
        if (detected.players?.some((p: string) => p.toLowerCase().includes('mpv')) || detected.dlls?.some((d: string) => d.toLowerCase().includes('mpv')))
          newPaths.push('Sid-MPV');
        if (newPaths.length > 0) {
          setSavedPlayers((prev) => {
            const combined = [...new Set([...newPaths, ...prev])];
            savePlayerPaths(combined);
            return combined;
          });
        }
      });
    } else {
      // Browser mode — no local file detection. Use Electron for native playback.
    }
  }, []);

  const handleConnect = async () => {
    if (!hostname || !macAddress) {
      setError('Hostname and MAC address are required');
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      const portalClient = new StalkerPortalClient({
        hostname,
        macAddress,
        serialNumber: serialNumber || undefined,
        deviceId: deviceId || undefined,
        proxyBaseUrl: import.meta.env.VITE_API_HOST || 'http://localhost:3000',
      });
      await portalClient.handshake();
      const profile = await portalClient.getProfile();
      setProfileInfo(profile);

      const [liveCats, movieCats, seriesCats] = await Promise.all([
        portalClient.getCategories('IPTV'),
        portalClient.getCategories('VOD'),
        portalClient.getCategories('Series'),
      ]);

      setCategories({ Live: liveCats, Movies: movieCats, Series: seriesCats });
      setClient(portalClient);
      setConnected(true);
      setViewLevel('categories');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      setError(msg);
    } finally {
      setConnecting(false);
    }
  };

  const loadCategoryItems = async (categoryId: string) => {
    if (!client) return;
    setLoadingItems(true);
    setSelectedCategory(categoryId);
    try {
      const typeMap: Record<string, 'IPTV' | 'VOD' | 'Series'> = {
        Live: 'IPTV',
        Movies: 'VOD',
        Series: 'Series',
      };
      const items = await client.fetchAllItems(typeMap[activeTab], categoryId);
      setMediaItems(items);
      setViewLevel('channels');
    } catch (err: unknown) {
      console.error('Failed to load items:', err);
    } finally {
      setLoadingItems(false);
    }
  };

  const launchExternalPlayer = async (item: PortalMediaItem) => {
    if (!client) return;
    try {
      const type = item.item_type === 'channel' ? 'itv' : 'vod';
      const cmd = item.cmd || `/media/file_${item.id}.mpg`;
      const streamUrl = await client.createStreamLink(type, cmd);
      if (!streamUrl) {
        setError('Failed to get stream URL');
        return;
      }
      const api = window.electronAPI;
      if (api?.isElectron) {
        const result = await api.play({ url: streamUrl, playerType: playerPath });
        if (result.status === 'error') throw new Error(result.message || 'Playback failed');
        return;
      }
      throw new Error('Native playback only works in the Electron app. Run: npm run electron:dev');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to launch player';
      setError(msg);
    }
  };

  const toggleFavorite = (item: PortalMediaItem) => {
    const exists = favorites.find(f => f.id === item.id);
    let updated: PortalMediaItem[];
    if (exists) {
      updated = favorites.filter(f => f.id !== item.id);
    } else {
      updated = [...favorites, item];
    }
    setFavorites(updated);
    saveFavorites(updated);
  };

  const isFavorite = (itemId: string) => favorites.some(f => f.id === itemId);

  const handlePlay = (item: PortalMediaItem) => {
    if (playerPath) {
      launchExternalPlayer(item);
    } else {
      setError('Please select a player first (type a path in the Player field and click Save, or choose from Saved...)');
    }
  };

  // Player management
  const openPlayerFilePicker = async () => {
    const api = window.electronAPI;
    if (api?.isElectron) {
      const result = await api.openPlayerDialog();
      if (result) setPlayerPath(result);
    } else {
      fileInputRef.current?.click();
    }
  };

  const handlePlayerFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      setPlayerPath(files[0].name);
    }
  };

  const stopPlayback = async () => {
    const api = window.electronAPI;
    if (api?.isElectron) {
      await (api as any).stopAll();
    }
  };

  const saveCurrentPlayer = () => {
    if (!playerPath.trim()) return;
    const existing = savedPlayers.findIndex(p => p.toLowerCase() === playerPath.toLowerCase());
    if (existing >= 0) {
      const updated = [...savedPlayers];
      updated[existing] = playerPath;
      setSavedPlayers(updated);
      savePlayerPaths(updated);
    } else {
      const updated = [...savedPlayers, playerPath];
      setSavedPlayers(updated);
      savePlayerPaths(updated);
    }
  };

  const loadPlayerFromSaved = (path: string) => {
    setPlayerPath(path);
  };

  const deleteSavedPlayer = (path: string) => {
    const updated = savedPlayers.filter(p => p !== path);
    setSavedPlayers(updated);
    savePlayerPaths(updated);
  };

  // Profile management
  const saveProfile = () => {
    const name = profileName.trim() || `Portal ${profiles.length + 1}`;
    const existing = profiles.findIndex((p) => p.name === name);
    const profile: SavedProfile = { name, hostname, macAddress, serialNumber, deviceId, player: playerPath };
    if (existing >= 0) {
      profiles[existing] = profile;
    } else {
      profiles.push(profile);
    }
    saveProfiles(profiles);
    setProfiles([...profiles]);
    setProfileName('');
  };

  const loadProfile = (profile: SavedProfile) => {
    setHostname(profile.hostname);
    setMacAddress(profile.macAddress);
    setSerialNumber(profile.serialNumber || '');
    setDeviceId(profile.deviceId || '');
    setPlayerPath(profile.player || '');
    setProfileName(profile.name);
  };

  const deleteProfile = (name: string) => {
    const updated = profiles.filter((p) => p.name !== name);
    saveProfiles(updated);
    setProfiles(updated);
  };

  const exportConfig = () => {
    const config = {
      app_name: profileName || 'S!d!madtv-Stb-v1',
      export_date: new Date().toISOString(),
      hostname,
      mac_address: macAddress,
      serial_number: serialNumber,
      device_id: deviceId,
      media_player: playerPath,
      media_players: savedPlayers,
      threads,
      profiles,
      favorites,
    };
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profileName || 'S!d!madtv-Stb-v1'}_portal.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importConfig = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        setHostname(data.hostname || '');
        setMacAddress(data.mac_address || '');
        setSerialNumber(data.serial_number || '');
        setDeviceId(data.device_id || '');
        setPlayerPath(data.media_player || '');
        setThreads(data.threads || 5);
        setProfileName(data.app_name || '');
        if (data.media_players) {
          setSavedPlayers(data.media_players);
          savePlayerPaths(data.media_players);
        }
      } catch {
        setError('Invalid portal config file');
      }
    };
    input.click();
  };

  const filteredItems = mediaItems.filter((item) =>
    item.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredFavorites = favorites.filter((item) =>
    item.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const goBackToCategories = () => {
    setViewLevel('categories');
    setSelectedCategory(null);
    setMediaItems([]);
  };

  if (connected) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-950 via-slate-950 to-indigo-950 text-gray-100">
        {error && (
          <div className="flex items-center gap-2 px-4 py-2 bg-red-500/10 border-b border-red-500/20 text-red-300 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}
        <header className="px-4 py-3 border-b border-gray-800/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => { setConnected(false); setClient(null); }}
              className="p-2 rounded-lg hover:bg-gray-800 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold">{hostname.replace(/^https?:\/\//, '')}</h1>
            <span className="flex items-center gap-1 text-xs text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="w-3 h-3" /> Connected
            </span>
            {window.electronAPI?.isElectron && (
              <button onClick={stopPlayback} className="p-1.5 rounded-lg hover:bg-gray-800 transition-colors" title="Stop Playback">
                <StopCircle className="w-4 h-4 text-red-400" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="text"
                placeholder="Search..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 pr-3 py-1.5 rounded-lg bg-gray-800 border border-gray-700 text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 w-48"
              />
            </div>
            <button onClick={exportConfig} className="p-2 rounded-lg hover:bg-gray-800 transition-colors" title="Export Config">
              <Download className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Tab Bar */}
        <div className="flex border-b border-gray-800/40">
          {(['Live', 'Movies', 'Series', 'Favorites', 'Info'] as const).map((tab) => {
            const icons = { Live: Tv, Movies: Film, Series: Clapperboard, Favorites: Heart, Info: Info };
            const Icon = icons[tab];
            return (
              <button
                key={tab}
                onClick={() => { setActiveTab(tab); setViewLevel('categories'); setSelectedCategory(null); setMediaItems([]); }}
                className={`flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors ${
                  activeTab === tab
                    ? 'text-indigo-400 border-b-2 border-indigo-400 bg-indigo-500/5'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                <Icon className="w-4 h-4" /> {tab}
              </button>
            );
          })}
        </div>

        {/* Info Tab */}
        {activeTab === 'Info' && (
          <div className="p-6 max-w-2xl mx-auto">
            <h2 className="text-lg font-semibold mb-4">Account Info</h2>
            {profileInfo ? (
              <div className="space-y-3 bg-gray-900/60 border border-gray-800 rounded-2xl p-6">
                {Object.entries(profileInfo).map(([key, val]) => (
                  <div key={key} className="flex justify-between text-sm">
                    <span className="text-gray-400 font-medium">{key}</span>
                    <span className="text-gray-200">{String(val)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-gray-500">No info loaded yet.</p>
            )}
          </div>
        )}

        {/* Favorites Tab */}
        {activeTab === 'Favorites' && (
          <div className="p-4" style={{ height: 'calc(100vh - 104px)', overflowY: 'auto' }}>
            {filteredFavorites.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {filteredFavorites.map((item) => (
                  <div
                    key={item.id}
                    className="group relative bg-gray-900/60 border border-gray-800 rounded-xl overflow-hidden hover:border-indigo-500/50 transition-all"
                  >
                    <div onClick={() => handlePlay(item)} className="aspect-video bg-gray-800 flex items-center justify-center overflow-hidden cursor-pointer">
                      <Play className="w-8 h-8 text-gray-600" />
                    </div>
                    <div className="p-2 flex items-center justify-between gap-1">
                      <p className="text-xs text-gray-300 truncate flex-1">{item.name}</p>
                      <button onClick={(e) => { e.stopPropagation(); toggleFavorite(item); }} className="shrink-0 p-1 rounded hover:bg-gray-700 text-yellow-400 transition-colors" title="Remove from Favorites">
                        <Star className="w-3 h-3 fill-current" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center h-48 text-gray-500">No favorites yet</div>
            )}
          </div>
        )}

        {/* Live/Movies/Series Content */}
        {activeTab !== 'Favorites' && activeTab !== 'Info' && (
          <div className="flex" style={{ height: 'calc(100vh - 104px)' }}>
            {/* Category sidebar */}
            <aside className="w-56 border-r border-gray-800/40 overflow-y-auto p-2 space-y-0.5 shrink-0">
              {categories[activeTab]?.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => loadCategoryItems(cat.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-gray-400 hover:bg-gray-800/50 hover:text-gray-200'
                  }`}
                >
                  {cat.title}
                </button>
              ))}
            </aside>

            {/* Content area */}
            <main className="flex-1 overflow-y-auto p-4">
              {viewLevel === 'channels' && (
                <div className="mb-3 flex items-center gap-2">
                  <button onClick={goBackToCategories} className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 transition-colors">
                    <ArrowLeft className="w-3 h-3" /> Back to categories
                  </button>
                </div>
              )}
              {loadingItems ? (
                <div className="flex items-center justify-center h-48">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                </div>
              ) : filteredItems.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {filteredItems.map((item) => (
                    <div
                      key={item.id}
                      className="group relative bg-gray-900/60 border border-gray-800 rounded-xl overflow-hidden hover:border-indigo-500/50 transition-all hover:shadow-lg hover:shadow-indigo-500/10"
                    >
                      <div
                        onClick={() => handlePlay(item)}
                        className="aspect-video bg-gray-800 flex items-center justify-center overflow-hidden cursor-pointer"
                      >
                        {item.screenshot_uri ? (
                          <img
                            src={item.screenshot_uri.startsWith('http') ? item.screenshot_uri : `${hostname.replace(/\/+$/, '')}/${item.screenshot_uri.replace(/^\//, '')}`}
                            alt={item.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = 'none';
                              (e.target as HTMLImageElement).parentElement!.classList.add('flex', 'items-center', 'justify-center');
                            }}
                          />
                        ) : (
                          <Play className="w-8 h-8 text-gray-600" />
                        )}
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                          <Play className="w-10 h-10 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </div>
                      <div className="p-2 flex items-center justify-between gap-1">
                        <p className="text-xs text-gray-300 truncate flex-1">{item.name}</p>
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleFavorite(item); }}
                          className={`shrink-0 p-1 rounded hover:bg-gray-700 transition-colors ${isFavorite(item.id) ? 'text-yellow-400' : 'text-gray-500 hover:text-gray-200'}`}
                          title={isFavorite(item.id) ? 'Remove from Favorites' : 'Add to Favorites'}
                        >
                          <Star className={`w-3 h-3 ${isFavorite(item.id) ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : selectedCategory ? (
                <div className="flex items-center justify-center h-48 text-gray-500">No items found</div>
              ) : (
                <div className="flex items-center justify-center h-48 text-gray-500">Select a category to browse</div>
              )}
            </main>
          </div>
        )}
      </div>
    );
  }

  // Disconnected / Config view
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-950 via-slate-950 to-indigo-950 text-gray-100 p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-8">
          <button
            onClick={() => navigate('/')}
            className="p-2 rounded-lg hover:bg-gray-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-2xl font-bold">S!d!madtv-Stb-v1</h1>
        </div>

        {/* Main config card */}
        <div className="bg-gray-900/60 border border-gray-800 rounded-2xl p-6 space-y-4">
          {/* Hostname */}
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1.5">Hostname</label>
            <div className="relative">
              <Wifi className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input
                type="text"
                placeholder="http://your-portal.com:25461/c"
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-gray-800 border border-gray-700 text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 text-sm"
              />
            </div>
          </div>

          {/* MAC Address */}
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1.5">MAC Address</label>
            <div className="relative">
              <Monitor className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
              <input
                type="text"
                placeholder="00:1A:79:XX:XX:XX"
                value={macAddress}
                onChange={(e) => setMacAddress(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-gray-800 border border-gray-700 text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 text-sm font-mono"
                maxLength={17}
              />
            </div>
          </div>

          {/* Player section - matching Python app exactly */}
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1.5">Player</label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Path to player executable..."
                value={playerPath}
                onChange={(e) => setPlayerPath(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-gray-800 border border-gray-700 text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 text-sm"
              />
              <button
                onClick={openPlayerFilePicker}
                className="px-3 py-2 rounded-xl bg-gray-700 hover:bg-gray-600 text-gray-200 text-sm font-medium transition-colors flex items-center gap-1.5"
                title="Choose Player"
              >
                <Folder className="w-4 h-4" /> Choose
              </button>
              <select
                value={playerPath}
                onChange={(e) => { if (e.target.value) loadPlayerFromSaved(e.target.value); }}
                className="px-2 py-2 rounded-xl bg-gray-800 border border-gray-700 text-gray-200 text-sm focus:outline-none focus:border-indigo-500 max-w-[180px]"
              >
                <option value="">Saved...</option>
                {savedPlayers.map((p, i) => (
                  <option key={i} value={p}>{p.split('\\').pop()?.split('/').pop() || p}</option>
                ))}
              </select>
              <button
                onClick={saveCurrentPlayer}
                disabled={!playerPath.trim()}
                className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
              >
                Save
              </button>
            </div>
            {/* Saved player paths list */}
            {savedPlayers.length > 0 && (
              <div className="mt-2 space-y-1 max-h-28 overflow-y-auto">
                {savedPlayers.map((p, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-gray-800/40 border border-gray-800">
                    <span className="text-xs text-gray-400 truncate flex-1">{p.split('\\').pop()?.split('/').pop() || p}</span>
                    <div className="flex gap-1 shrink-0">
                      <button onClick={() => loadPlayerFromSaved(p)} className="p-0.5 rounded hover:bg-gray-700 text-gray-500 hover:text-gray-200 transition-colors" title="Load">
                        <Settings className="w-3 h-3" />
                      </button>
                      <button onClick={() => deleteSavedPlayer(p)} className="p-0.5 rounded hover:bg-red-500/20 text-gray-500 hover:text-red-400 transition-colors" title="Delete">
                        <XCircle className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Hidden file input for player picker */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".exe,.bat,.cmd"
            className="hidden"
            onChange={handlePlayerFileSelected}
          />

          {/* Threads */}
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1.5">Threads</label>
            <input
              type="number"
              min={1}
              max={20}
              value={threads}
              onChange={(e) => setThreads(Math.max(1, parseInt(e.target.value) || 1))}
              className="w-24 px-3 py-2 rounded-xl bg-gray-800 border border-gray-700 text-gray-200 focus:outline-none focus:border-indigo-500 text-sm"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 px-4 py-2.5 rounded-xl">
              <XCircle className="w-4 h-4 shrink-0" /> {error}
            </div>
          )}

          {/* Get Playlist button */}
          <button
            onClick={handleConnect}
            disabled={connecting || !hostname || !macAddress}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all flex items-center justify-center gap-2"
          >
            {connecting ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Connecting...</>
            ) : (
              <><Wifi className="w-4 h-4" /> Get Playlist</>
            )}
          </button>
        </div>

        {/* Export/Import + Profiles section */}
        <div className="bg-gray-900/60 border border-gray-800 rounded-2xl p-6 mt-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
              <Settings className="w-4 h-4" /> Profiles
            </h2>
            <div className="flex gap-2">
              <button onClick={importConfig} className="p-2 rounded-lg hover:bg-gray-800 transition-colors" title="Import Portal">
                <Upload className="w-4 h-4" />
              </button>
              <button onClick={exportConfig} className="p-2 rounded-lg hover:bg-gray-800 transition-colors" title="Export Portal">
                <Download className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Profile name..."
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-gray-200 placeholder-gray-500 focus:outline-none focus:border-indigo-500 text-sm"
            />
            <button
              onClick={saveProfile}
              disabled={!hostname || !macAddress}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              Save
            </button>
          </div>

          {profiles.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-4">No saved profiles</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {profiles.map((profile) => (
                <div
                  key={profile.name}
                  className="flex items-center justify-between p-3 rounded-xl bg-gray-800/40 border border-gray-800 hover:border-gray-700 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-200 truncate">{profile.name}</p>
                    <p className="text-xs text-gray-500 truncate">{profile.hostname}</p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button
                      onClick={() => loadProfile(profile)}
                      className="p-1.5 rounded-lg hover:bg-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
                      title="Load"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => deleteProfile(profile.name)}
                      className="p-1.5 rounded-lg hover:bg-red-500/20 text-gray-400 hover:text-red-400 transition-colors"
                      title="Delete"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-6 text-center">
          <button
            onClick={() => navigate('/')}
            className="text-sm text-gray-500 hover:text-gray-300 transition-colors"
          >
            Back to Home
          </button>
        </div>
      </div>
    </div>
  );
}
