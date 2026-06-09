export interface PortalConfig {
  hostname: string;
  macAddress: string;
  serialNumber?: string;
  deviceId?: string;
  streamBaseUrl?: string;
  timezone?: string;
  numThreads?: number;
  mediaPlayers?: string[];
  name?: string;
  proxyBaseUrl?: string;
}

export interface PortalCategory {
  id: string;
  title: string;
  categoryType: 'IPTV' | 'VOD' | 'Series';
}

export interface PortalMediaItem {
  id: string;
  name: string;
  cmd?: string;
  screenshot_uri?: string;
  item_type?: 'channel' | 'vod' | 'series' | 'season' | 'episode';
  movie_id?: string;
  channel_id?: string;
  season_id?: string;
  series_number?: string;
  is_series?: string;
  is_season?: boolean | string;
  is_episode?: boolean | string;
  video_id?: string;
  genres_str?: string;
  year?: string;
  director?: string;
  actors?: string;
  description?: string;
  rating_imdb?: string;
  age?: string;
  time?: string;
  added?: string;
  o_name?: string;
  [key: string]: unknown;
}

export interface PortalProfile {
  token?: string;
  [key: string]: unknown;
}

export interface PortalAccountInfo {
  [key: string]: unknown;
}

function generateSerial(mac: string): string {
  let hash = 0;
  for (let i = 0; i < mac.length; i++) {
    const char = mac.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  const hex = Math.abs(hash).toString(16).toUpperCase();
  return (hex + 'ABCDEFGHIJ').slice(0, 13);
}

function generateDeviceId(mac: string): string {
  let hash = 0;
  for (let i = 0; i < mac.length; i++) {
    const char = mac.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  const h = Math.abs(hash).toString(16).padStart(8, '0');
  return (h + h + h + h + h + h + h + h).slice(0, 64).toUpperCase();
}

function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function getPortalBaseUrl(hostname: string): string {
  const base = hostname.replace(/\/+$/, '');
  if (base.endsWith('/c') || base.includes('/stalker_portal')) {
    return base.replace(/\/c\/?$/, '').replace(/\/stalker_portal.*$/, '');
  }
  return base;
}

export class StalkerPortalClient {
  private config: PortalConfig;
  private sessionToken: string | null = null;
  private bearerToken: string | null = null;
  private tokenTimestamp: number = 0;
  private serial: string;
  private deviceId: string;
  private streamBaseUrl: string;
  private tokenValidityMs = 3600_000;
  private proxyBaseUrl: string;

  constructor(config: PortalConfig) {
    this.config = config;
    this.serial = config.serialNumber || generateSerial(config.macAddress);
    this.deviceId = config.deviceId || generateDeviceId(config.macAddress);
    this.streamBaseUrl = config.streamBaseUrl || '';
    this.proxyBaseUrl = (config.proxyBaseUrl || 'http://localhost:3000').replace(/\/+$/, '');
  }

  private get baseUrl(): string {
    return getPortalBaseUrl(this.config.hostname);
  }

  private get headers(): Record<string, string> {
    const h: Record<string, string> = {
      'Accept': '*/*',
      'User-Agent': 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3',
      'Referer': `${this.baseUrl}/stalker_portal/c/index.html`,
      'Accept-Language': 'en-US,en;q=0.5',
      'X-User-Agent': 'Model: MAG250; Link: WiFi',
      'Connection': 'Close',
    };
    if (this.bearerToken) {
      h['Authorization'] = `Bearer ${this.bearerToken}`;
    }
    return h;
  }

  private get cookies(): Record<string, string> {
    const c: Record<string, string> = {
      mac: encodeURIComponent(this.config.macAddress),
      stb_lang: 'en',
      timezone: encodeURIComponent(this.config.timezone || 'Europe/London'),
    };
    if (this.bearerToken) {
      c.token = encodeURIComponent(this.bearerToken);
    }
    return c;
  }

  private cookieString(): string {
    return Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private async portalFetch(
    url: string,
    params?: Record<string, string>,
    extraHeaders?: Record<string, string>
  ): Promise<Response> {
    const fullUrl = params
      ? url + '?' + new URLSearchParams(params).toString()
      : url;
    const h: Record<string, string> = { ...this.headers, ...extraHeaders };
    h['Cookie'] = this.cookieString();
    const proxyUrl = `${this.proxyBaseUrl}/portal/proxy?url=${encodeURIComponent(toBase64(fullUrl))}`;
    const resp = await fetch(proxyUrl, { headers: { 'X-Stalker-Headers': JSON.stringify(h) } });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(`Portal request failed: ${resp.status} ${text.slice(0, 100)}`);
    }
    return resp;
  }

  private async portalJson(
    url: string,
    params?: Record<string, string>,
    extraHeaders?: Record<string, string>
  ): Promise<Record<string, unknown>> {
    const resp = await this.portalFetch(url, params, extraHeaders);
    const text = await resp.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Invalid JSON response: ${text.slice(0, 200)}`);
    }
  }

  private isTokenExpired(): boolean {
    return (
      !this.sessionToken ||
      Date.now() - this.tokenTimestamp > this.tokenValidityMs
    );
  }

  async handshake(): Promise<void> {
    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      type: 'stb',
      action: 'handshake',
      JsHttpRequest: '1-xml',
    };

    const json = await this.portalJson(url, params);

    const js = (json.js as Record<string, unknown>) || {};
    const token = (js.token as string) || null;
    if (token) {
      this.sessionToken = token;
      this.bearerToken = token;
      this.tokenTimestamp = Date.now();
    } else {
      throw new Error('Handshake failed: no token received');
    }
  }

  async getProfile(): Promise<PortalProfile> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      type: 'stb',
      action: 'get_profile',
      JsHttpRequest: '1-xml',
    };

    const json = await this.portalJson(url, params);
    const js = (json.js as Record<string, unknown>) || {};
    if (js.token) {
      this.sessionToken = js.token as string;
      this.bearerToken = js.token as string;
      this.tokenTimestamp = Date.now();
    }
    return js as PortalProfile;
  }

  async getAccountInfo(): Promise<PortalAccountInfo> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      type: 'account_info',
      action: 'get_main_info',
      JsHttpRequest: '1-xml',
    };

    const json = await this.portalJson(url, params);
    return (json.js as PortalAccountInfo) || {};
  }

  async getCategories(categoryType: 'IPTV' | 'VOD' | 'Series'): Promise<PortalCategory[]> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;

    let type: string;
    let action: string;
    if (categoryType === 'IPTV') {
      type = 'itv';
      action = 'get_genres';
    } else if (categoryType === 'VOD') {
      type = 'vod';
      action = 'get_categories';
    } else {
      type = 'series';
      action = 'get_categories';
    }

    const params: Record<string, string> = {
      type,
      action,
      JsHttpRequest: '1-xml',
    };

    const json = await this.portalJson(url, params);
    const list = (json.js as unknown[]) || [];

    return list
      .filter((i): i is Record<string, unknown> => typeof i === 'object' && i !== null)
      .map((item) => ({
        id: String(item.id || ''),
        title: String(item.title || item.name || item.category_name || ''),
        categoryType,
      }))
      .filter((c) => c.id && c.title)
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  async getOrderedList(
    categoryType: 'IPTV' | 'VOD' | 'Series',
    categoryId: string,
    page: number = 0
  ): Promise<{ data: PortalMediaItem[]; totalItems: number }> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;

    let type: string;
    let paramKey: string;
    if (categoryType === 'IPTV') {
      type = 'itv';
      paramKey = 'genre';
    } else {
      type = 'vod';
      paramKey = 'category';
    }

    const params: Record<string, string> = {
      type,
      action: 'get_ordered_list',
      [paramKey]: categoryId,
      JsHttpRequest: '1-xml',
      p: String(page),
    };

    if (categoryType === 'Series') {
      params.type = 'series';
    }

    const json = await this.portalJson(url, params);
    const js = (json.js as Record<string, unknown>) || {};
    const data = (js.data as unknown[]) || [];
    const totalItemsStr = String(js.total_items || '0');
    const totalItems = parseInt(totalItemsStr, 10) || 0;

    const itemType =
      categoryType === 'IPTV' ? 'channel' : categoryType === 'VOD' ? 'vod' : 'series';

    const items: PortalMediaItem[] = data
      .filter((i): i is Record<string, unknown> => typeof i === 'object' && i !== null)
      .map((item) => {
        const mi: PortalMediaItem = {
          id: String(item.id || ''),
          name: String(item.name || ''),
          cmd: item.cmd as string | undefined,
          screenshot_uri: item.screenshot_uri as string | undefined,
          item_type: itemType,
        };
        if (categoryType === 'Series') {
          mi.movie_id = String(item.video_id || item.movie_id || item.id || '');
          mi.is_series = '1';
          mi.series_number = item.series_number as string | undefined;
          mi.is_season = item.is_season as boolean | string | undefined;
          mi.is_episode = item.is_episode as boolean | string | undefined;
          mi.season_id = item.season_id as string | undefined;
          mi.video_id = item.video_id as string | undefined;
        } else if (categoryType === 'VOD') {
          mi.movie_id = String(item.id || item.movie_id || '');
        } else {
          mi.channel_id = String(item.id || item.channel_id || '');
        }
        mi.genres_str = item.genres_str as string | undefined;
        mi.year = item.year as string | undefined;
        mi.director = item.director as string | undefined;
        mi.actors = item.actors as string | undefined;
        mi.description = item.description as string | undefined;
        mi.rating_imdb = item.rating_imdb as string | undefined;
        mi.age = item.age as string | undefined;
        mi.time = item.time as string | undefined;
        mi.added = item.added as string | undefined;
        mi.o_name = item.o_name as string | undefined;
        return mi;
      });

    return { data: items, totalItems };
  }

  async fetchAllItems(
    categoryType: 'IPTV' | 'VOD' | 'Series',
    categoryId: string,
    onProgress?: (pct: number) => void
  ): Promise<PortalMediaItem[]> {
    const first = await this.getOrderedList(categoryType, categoryId, 0);
    const totalItems = first.totalItems;
    const itemsPerPage = first.data.length || 1;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
    const maxPages = totalPages > 50 ? 50 : totalPages;

    let allItems = [...first.data];

    const pagePromises: Promise<{ data: PortalMediaItem[] }>[] = [];
    for (let p = 1; p < maxPages; p++) {
      pagePromises.push(
        this.getOrderedList(categoryType, categoryId, p).then((r) => r)
      );
    }

    if (pagePromises.length > 0) {
      const concurrency = Math.min(pagePromises.length, 5);
      for (let i = 0; i < pagePromises.length; i += concurrency) {
        const batch = pagePromises.slice(i, i + concurrency);
        const results = await Promise.all(batch);
        for (const r of results) {
          allItems.push(...r.data);
        }
        if (onProgress) {
          onProgress(Math.min(100, Math.round(((i + concurrency) / pagePromises.length) * 100)));
        }
      }
    }

    const seen = new Set<string>();
    allItems = allItems.filter((item) => {
      const key = item.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    allItems.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return allItems;
  }

  async createStreamLink(
    type: 'itv' | 'vod',
    cmd: string
  ): Promise<string | null> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      action: 'create_link',
      type,
      cmd,
      JsHttpRequest: '1-xml',
    };

    const json = await this.portalJson(url, params);
    const js = (json.js as Record<string, unknown>) || {};

    let streamUrl = (js.url as string) || (js.cmd as string) || null;
    if (!streamUrl) return null;

    streamUrl = streamUrl.replace(/^(ffmpeg\s*)/i, '').trim();

    if (!streamUrl.match(/^https?:\/\//i)) {
      const base = this.streamBaseUrl || `${baseUrl}/vod4`;
      streamUrl = `${base}/${streamUrl.replace(/^\//, '')}`;
    }

    return streamUrl;
  }

  async getVodStreamUrl(movieId: string): Promise<string | null> {
    const { data } = await this.getOrderedList('VOD', '*', 0);
    const item = data.find((i) => i.movie_id === movieId || i.id === movieId);
    if (!item) return null;

    return this.createStreamLink('vod', `/media/file_${item.id}.mpg`);
  }

  async getChannelStreamUrl(cmd: string): Promise<string | null> {
    return this.createStreamLink('itv', cmd);
  }

  async getEpisodeStreamUrl(
    movieId: string,
    seasonId: string,
    episodeId: string
  ): Promise<string | null> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      type: 'vod',
      action: 'get_ordered_list',
      movie_id: movieId,
      season_id: seasonId,
      episode_id: episodeId,
      JsHttpRequest: '1-xml',
    };

    const json = await this.portalJson(url, params);
    const js = (json.js as Record<string, unknown>) || {};
    const data = (js.data as unknown[]) || [];
    if (data.length === 0) return null;

    const ep = data[0] as Record<string, unknown>;
    const streamId = String(ep.id || '');
    if (!streamId) return null;

    return this.createStreamLink('vod', `/media/file_${streamId}.mpg`);
  }

  async fetchSeasons(movieId: string): Promise<PortalMediaItem[]> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      type: 'vod',
      action: 'get_ordered_list',
      movie_id: movieId,
      season_id: '0',
      episode_id: '0',
      JsHttpRequest: '1-xml',
      p: '0',
    };

    const json = await this.portalJson(url, params);
    const js = (json.js as Record<string, unknown>) || {};
    const data = (js.data as unknown[]) || [];

    const seasons: PortalMediaItem[] = [];
    for (const item of data) {
      const it = item as Record<string, unknown>;
      if (it.is_season === true || it.is_season === '1' || it.is_season === 1) {
        seasons.push({
          id: String(it.id || ''),
          name: String(it.name || 'Season ' + (it.id || '')),
          item_type: 'season',
          season_id: String(it.season_id || it.id || ''),
          movie_id: String(
            it.video_id || it.movie_id || movieId
          ),
        });
      }
    }
    return seasons;
  }

  async fetchEpisodes(
    movieId: string,
    seasonId: string
  ): Promise<PortalMediaItem[]> {
    if (this.isTokenExpired()) await this.handshake();

    const baseUrl = this.baseUrl;
    const url = `${baseUrl}/portal.php`;
    const params: Record<string, string> = {
      type: 'vod',
      action: 'get_ordered_list',
      movie_id: movieId,
      season_id: seasonId,
      episode_id: '0',
      JsHttpRequest: '1-xml',
      p: '0',
    };

    const json = await this.portalJson(url, params);
    const js = (json.js as Record<string, unknown>) || {};
    const data = (js.data as unknown[]) || [];

    return data
      .filter((i): i is Record<string, unknown> => typeof i === 'object' && i !== null)
      .map((item) => ({
        id: String(item.id || ''),
        name: String(item.name || 'Episode ' + (item.id || '')),
        item_type: 'episode' as const,
        season_id: seasonId,
        movie_id: movieId,
        series_number: String(item.series_number || item.episode_number || ''),
        screenshot_uri: item.screenshot_uri as string | undefined,
        cmd: item.cmd as string | undefined,
      }));
  }

  hasToken(): boolean {
    return this.sessionToken !== null;
  }

  getToken(): string | null {
    return this.sessionToken;
  }

  getSerial(): string {
    return this.serial;
  }

  getDeviceId(): string {
    return this.deviceId;
  }
}
