import crypto from 'node:crypto';
import type { StudioContext } from '../queue/job-queue.js';
import type { SettingsRepository } from '../repositories/settings.repo.js';
import { formatCaptionTxt } from './package.service.js';

const CONFIG_KEY = 'googleDriveConfig';
const EPISODE_UPLOAD_PREFIX = 'gdrive:episode:';

const OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

interface StoredGoogleDriveConfig {
  clientId: string;
  clientSecret: string;
  folderId: string;
  accessToken?: string;
  refreshToken?: string;
  tokenExpiryMs?: number;
  accountEmail?: string;
}

export interface GoogleDriveStatus {
  configured: boolean;
  connected: boolean;
  accountEmail: string | null;
  folderId: string;
  clientIdMasked: string;
  hasClientSecret: boolean;
}

export interface GoogleDriveUploadedFile {
  name: string;
  fileId: string;
  webViewLink: string;
}

export interface GoogleDriveEpisodeUpload {
  episodeId: string;
  uploadedAt: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  accountEmail: string | null;
  files: GoogleDriveUploadedFile[];
}

class GoogleDriveError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'GoogleDriveError';
  }
}

function maskClientId(clientId: string): string {
  const trimmed = clientId.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-8)}`;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function sanitizeFolderName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled';
}

export class GoogleDriveService {
  private pendingStates = new Map<string, { redirectUri: string; expiresAt: number }>();

  constructor(private readonly settingsRepo: SettingsRepository) {}

  private readConfig(): StoredGoogleDriveConfig {
    const saved = this.settingsRepo.get<Partial<StoredGoogleDriveConfig> | null>(CONFIG_KEY, null);
    return {
      clientId: (saved?.clientId ?? process.env.GOOGLE_DRIVE_CLIENT_ID ?? '').trim(),
      clientSecret: (saved?.clientSecret ?? process.env.GOOGLE_DRIVE_CLIENT_SECRET ?? '').trim(),
      folderId: (saved?.folderId ?? process.env.GOOGLE_DRIVE_FOLDER_ID ?? '').trim(),
      accessToken: saved?.accessToken,
      refreshToken: saved?.refreshToken,
      tokenExpiryMs: saved?.tokenExpiryMs,
      accountEmail: saved?.accountEmail,
    };
  }

  private writeConfig(cfg: StoredGoogleDriveConfig): void {
    this.settingsRepo.set(CONFIG_KEY, cfg);
  }

  public getStatus(): GoogleDriveStatus {
    const cfg = this.readConfig();
    const configured = Boolean(cfg.clientId && cfg.clientSecret);
    const connected = Boolean(configured && cfg.refreshToken);
    return {
      configured,
      connected,
      accountEmail: cfg.accountEmail ?? null,
      folderId: cfg.folderId,
      clientIdMasked: maskClientId(cfg.clientId),
      hasClientSecret: Boolean(cfg.clientSecret),
    };
  }

  public saveConfig(patch: {
    clientId?: string;
    clientSecret?: string;
    folderId?: string;
  }): GoogleDriveStatus {
    const current = this.readConfig();
    const nextClientId =
      patch.clientId !== undefined ? patch.clientId.trim() : current.clientId;
    const nextClientSecret =
      patch.clientSecret !== undefined && patch.clientSecret.trim() !== ''
        ? patch.clientSecret.trim()
        : current.clientSecret;
    const nextFolderId =
      patch.folderId !== undefined ? patch.folderId.trim() : current.folderId;

    const clientChanged = nextClientId !== current.clientId;
    this.writeConfig({
      clientId: nextClientId,
      clientSecret: nextClientSecret,
      folderId: nextFolderId,
      ...(clientChanged
        ? {}
        : {
            accessToken: current.accessToken,
            refreshToken: current.refreshToken,
            tokenExpiryMs: current.tokenExpiryMs,
            accountEmail: current.accountEmail,
          }),
    });
    return this.getStatus();
  }

  public disconnect(): GoogleDriveStatus {
    const current = this.readConfig();
    this.writeConfig({
      clientId: current.clientId,
      clientSecret: current.clientSecret,
      folderId: current.folderId,
    });
    return this.getStatus();
  }

  public createAuthUrl(redirectUri: string): { authUrl: string; redirectUri: string } {
    const cfg = this.readConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new GoogleDriveError(
        400,
        'ابتدا Client ID و Client Secret مربوط به Google Cloud OAuth2 را در تنظیمات ذخیره کنید.'
      );
    }

    const now = Date.now();
    for (const [k, v] of this.pendingStates.entries()) {
      if (v.expiresAt < now) this.pendingStates.delete(k);
    }

    const state = crypto.randomBytes(24).toString('hex');
    this.pendingStates.set(state, { redirectUri, expiresAt: now + 10 * 60_000 });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: OAUTH_SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    return {
      authUrl: `${OAUTH_AUTH_URL}?${params.toString()}`,
      redirectUri,
    };
  }

  public async handleOAuthCallback(code: string, state: string): Promise<GoogleDriveStatus> {
    const pending = this.pendingStates.get(state);
    this.pendingStates.delete(state);
    if (!pending || pending.expiresAt < Date.now()) {
      throw new GoogleDriveError(400, 'نشست ورود به Google Drive منقضی یا نامعتبر است. دوباره تلاش کنید.');
    }

    const cfg = this.readConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new GoogleDriveError(400, 'تنظیمات OAuth2 یافت نشد.');
    }

    const tokenRes = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: pending.redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      throw new GoogleDriveError(
        400,
        `دریافت توکن از گوگل ناموفق بود: ${tokenData.error_description || tokenData.error || tokenRes.status}`
      );
    }

    let accountEmail = cfg.accountEmail;
    try {
      const userRes = await fetch(USERINFO_URL, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (userRes.ok) {
        const userJson = (await userRes.json()) as { email?: string };
        if (userJson.email) accountEmail = userJson.email;
      }
    } catch {
      // Non-fatal
    }

    const refreshToken = tokenData.refresh_token || cfg.refreshToken;
    if (!refreshToken) {
      throw new GoogleDriveError(
        400,
        'توکن تمدید (refresh_token) از گوگل دریافت نشد. لطفاً دسترسی اپ را در اکانت گوگل ریست کرده و دوباره متصل شوید.'
      );
    }

    this.writeConfig({
      ...cfg,
      accessToken: tokenData.access_token,
      refreshToken,
      tokenExpiryMs: Date.now() + Math.max(60, (tokenData.expires_in ?? 3600) - 60) * 1000,
      accountEmail,
    });

    return this.getStatus();
  }

  private async getValidAccessToken(): Promise<string> {
    const cfg = this.readConfig();
    if (!cfg.clientId || !cfg.clientSecret || !cfg.refreshToken) {
      throw new GoogleDriveError(
        409,
        'حساب Google Drive متصل نیست. از بخش «تنظیمات استودیو» به Google Drive متصل شوید.'
      );
    }

    if (cfg.accessToken && cfg.tokenExpiryMs && Date.now() < cfg.tokenExpiryMs) {
      return cfg.accessToken;
    }

    const res = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: cfg.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      throw new GoogleDriveError(
        401,
        `تمدید توکن Google Drive ناموفق بود: ${data.error_description || data.error || res.status}. لطفاً دوباره متصل شوید.`
      );
    }

    this.writeConfig({
      ...cfg,
      accessToken: data.access_token,
      tokenExpiryMs: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 60) * 1000,
    });

    return data.access_token;
  }

  private async findOrCreateFolder(
    accessToken: string,
    name: string,
    parentId?: string
  ): Promise<{ id: string; webViewLink: string }> {
    const qParts = [
      "mimeType='application/vnd.google-apps.folder'",
      `name='${escapeDriveQueryValue(name)}'`,
      'trashed=false',
    ];
    if (parentId) {
      qParts.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
    }

    const searchParams = new URLSearchParams({
      q: qParts.join(' and '),
      fields: 'files(id,name,webViewLink)',
      pageSize: '1',
    });

    const searchRes = await fetch(`${DRIVE_FILES_URL}?${searchParams.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const searchJson = (await searchRes.json()) as {
      files?: Array<{ id: string; webViewLink?: string }>;
      error?: { message?: string };
    };
    if (!searchRes.ok) {
      throw new GoogleDriveError(
        502,
        `خطا در جستجوی پوشه Google Drive: ${searchJson.error?.message || searchRes.status}`
      );
    }
    const existing = searchJson.files?.[0];
    if (existing?.id) {
      return {
        id: existing.id,
        webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
      };
    }

    const createRes = await fetch(`${DRIVE_FILES_URL}?fields=id,webViewLink`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    const created = (await createRes.json()) as {
      id?: string;
      webViewLink?: string;
      error?: { message?: string };
    };
    if (!createRes.ok || !created.id) {
      throw new GoogleDriveError(
        502,
        `ساخت پوشه در Google Drive ناموفق بود: ${created.error?.message || createRes.status}`
      );
    }
    return {
      id: created.id,
      webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
    };
  }

  private async findExistingFileId(
    accessToken: string,
    name: string,
    parentId: string
  ): Promise<string | null> {
    const q = [
      `name='${escapeDriveQueryValue(name)}'`,
      `'${escapeDriveQueryValue(parentId)}' in parents`,
      'trashed=false',
    ].join(' and ');

    const params = new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' });
    const res = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { files?: Array<{ id: string }> };
    return data.files?.[0]?.id ?? null;
  }

  private async uploadFileResumable(
    accessToken: string,
    params: { name: string; mimeType: string; data: Buffer; parentId: string }
  ): Promise<GoogleDriveUploadedFile> {
    const existingId = await this.findExistingFileId(accessToken, params.name, params.parentId);
    const initUrl = existingId
      ? `${DRIVE_UPLOAD_URL}/${encodeURIComponent(existingId)}?uploadType=resumable&fields=id,name,webViewLink`
      : `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink`;

    const initRes = await fetch(initUrl, {
      method: existingId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': params.mimeType,
        'X-Upload-Content-Length': String(params.data.length),
      },
      body: JSON.stringify(
        existingId ? { name: params.name } : { name: params.name, parents: [params.parentId] }
      ),
    });

    const uploadUrl = initRes.headers.get('location');
    if (!initRes.ok || !uploadUrl) {
      const errText = await initRes.text();
      throw new GoogleDriveError(
        502,
        `شروع آپلود فایل "${params.name}" در Google Drive ناموفق بود (${initRes.status}): ${errText.slice(0, 200)}`
      );
    }

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': params.mimeType,
        'Content-Length': String(params.data.length),
      },
      body: new Uint8Array(params.data),
    });

    const uploaded = (await putRes.json()) as {
      id?: string;
      name?: string;
      webViewLink?: string;
      error?: { message?: string };
    };
    if (!putRes.ok || !uploaded.id) {
      throw new GoogleDriveError(
        502,
        `آپلود فایل "${params.name}" ناموفق بود: ${uploaded.error?.message || putRes.status}`
      );
    }

    return {
      name: uploaded.name || params.name,
      fileId: uploaded.id,
      webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    };
  }

  public getEpisodeUpload(episodeId: string): GoogleDriveEpisodeUpload | null {
    return this.settingsRepo.get<GoogleDriveEpisodeUpload | null>(
      EPISODE_UPLOAD_PREFIX + episodeId,
      null
    );
  }

  public async uploadEpisode(
    ctx: StudioContext,
    episodeId: string
  ): Promise<GoogleDriveEpisodeUpload> {
    const episode = ctx.episodesRepo.getById(episodeId);
    if (!episode) {
      throw new GoogleDriveError(404, `Episode "${episodeId}" not found`);
    }
    const brand = ctx.brandsRepo.getByIdAndVersion(episode.brandId, episode.brandVersionId);
    if (!brand) {
      throw new GoogleDriveError(404, 'Brand version not found');
    }

    const videoArt = ctx.artifactsRepo.getCurrent(episode.id, 'video');
    if (!videoArt || !ctx.storage.exists(videoArt.storageKey)) {
      throw new GoogleDriveError(
        409,
        'ویدیوی نهایی (final.mp4) هنوز رندر نشده است. ابتدا ریلز را نهایی کنید.'
      );
    }
    const coverArt = ctx.artifactsRepo.getCurrent(episode.id, 'cover');
    if (!coverArt || !ctx.storage.exists(coverArt.storageKey)) {
      throw new GoogleDriveError(
        409,
        'کاور نهایی (cover.png) هنوز رندر نشده است. ابتدا کاور را رندر کنید.'
      );
    }

    const script = ctx.episodesRepo.parseScript(episode);
    const hashtags: string[] = episode.hashtagsJson
      ? JSON.parse(episode.hashtagsJson)
      : script?.hashtags ?? [];
    const captionBody = episode.caption ?? script?.caption ?? episode.title;
    const captionKey = `brands/${brand.slug}/episodes/${episode.slug}/out/caption.txt`;
    const captionBuf = ctx.storage.exists(captionKey)
      ? await ctx.storage.readBuffer(captionKey)
      : Buffer.from(formatCaptionTxt(captionBody, hashtags), 'utf8');

    const [videoBuf, coverBuf] = await Promise.all([
      ctx.storage.readBuffer(videoArt.storageKey),
      ctx.storage.readBuffer(coverArt.storageKey),
    ]);

    const accessToken = await this.getValidAccessToken();
    const cfg = this.readConfig();

    const rootFolderId = cfg.folderId
      ? cfg.folderId
      : (await this.findOrCreateFolder(accessToken, 'Create Social Studio')).id;

    const brandFolder = await this.findOrCreateFolder(
      accessToken,
      sanitizeFolderName(brand.name),
      rootFolderId
    );
    const epFolderName = sanitizeFolderName(
      `Ep${String(episode.episodeNumber).padStart(2, '0')} - ${episode.title}`
    );
    const episodeFolder = await this.findOrCreateFolder(accessToken, epFolderName, brandFolder.id);

    const files: GoogleDriveUploadedFile[] = [];
    files.push(
      await this.uploadFileResumable(accessToken, {
        name: 'final.mp4',
        mimeType: 'video/mp4',
        data: videoBuf,
        parentId: episodeFolder.id,
      })
    );
    files.push(
      await this.uploadFileResumable(accessToken, {
        name: 'cover.png',
        mimeType: 'image/png',
        data: coverBuf,
        parentId: episodeFolder.id,
      })
    );
    files.push(
      await this.uploadFileResumable(accessToken, {
        name: 'caption.txt',
        mimeType: 'text/plain; charset=utf-8',
        data: captionBuf,
        parentId: episodeFolder.id,
      })
    );

    const record: GoogleDriveEpisodeUpload = {
      episodeId: episode.id,
      uploadedAt: new Date().toISOString(),
      folderId: episodeFolder.id,
      folderName: epFolderName,
      folderUrl: episodeFolder.webViewLink,
      accountEmail: cfg.accountEmail ?? null,
      files,
    };

    this.settingsRepo.set(EPISODE_UPLOAD_PREFIX + episode.id, record);
    ctx.eventBus?.emit({ type: 'episode:updated', episodeId: episode.id });
    return record;
  }
}
