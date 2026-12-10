import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiUrl, mediaUrl, normalizeApiBase } from './src/api-url';
import { findSupportedLink, type SocialPlatform } from './src/platform-url';

type DownloadKind = 'hd' | 'sd' | 'mp3';
type MediaResult = {
  platform: SocialPlatform;
  title: string;
  author: string;
  thumbnail: string;
  downloads: Record<DownloadKind, string | null>;
  isImage: boolean;
  url: string;
};
type HistoryItem = Pick<MediaResult, 'platform' | 'title' | 'author' | 'thumbnail' | 'url'>;
type DownloadOption = { kind: DownloadKind; label: string; detail: string; format: string; url: string | null };

type ApiPayload = {
  error?: string;
  title?: string;
  author?: string;
  username?: string;
  thumbnail?: string;
  caption?: string;
  mediaUrl?: string;
  downloadUrl?: string;
  downloadUrls?: Partial<Record<DownloadKind, string | null>>;
  extension?: string;
  mediaType?: string;
};
type InfoPage = 'faq' | 'privacy' | 'terms';

const FAQ_ITEMS = [
  { question: 'Is LUNA free?', answer: 'Yes. There is no LUNA account or subscription.' },
  { question: 'Is it safe?', answer: 'LUNA never asks for your TikTok or Instagram password. Your link is sent to the LUNA website you configure so its server can look up available media.' },
  { question: 'Where are files saved?', answer: 'On Android, LUNA downloads the file to temporary app storage and opens the Android share sheet. Choose Save or a destination app to keep it.' },
  { question: 'Can I download private videos?', answer: 'Availability depends on the source and server configuration. Only save media you own or have permission to download.' },
];

const COLORS = {
  background: '#050914',
  panel: '#0c1424',
  panelSoft: '#101c30',
  border: '#1b2a43',
  text: '#f3f6fb',
  muted: '#99a8bd',
  faint: '#61718a',
  blue: '#65b2ff',
  blueDark: '#327ce8',
  pink: '#fb7185',
  green: '#56d6a2',
  danger: '#ff7686',
};

const API_BASE_KEY = 'luna-mobile-api-base';
const HISTORY_KEY = 'luna-mobile-history';
const ENV_API_BASE = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim();

function durableThumbnail(value: string): string {
  return value.startsWith('/api/proxy') ? '' : value;
}

function formatAuthor(value: string): string {
  const handle = value.trim().replace(/^@+/, '');
  return handle ? `@${handle}` : '@creator';
}

function readHistory(raw: string | null): HistoryItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is HistoryItem =>
        Boolean(item) &&
        typeof item.url === 'string' &&
        (item.platform === 'TikTok' || item.platform === 'Instagram') &&
        typeof item.title === 'string' &&
        typeof item.author === 'string',
      )
      .slice(0, 5)
      .map((item) => ({ ...item, thumbnail: durableThumbnail(typeof item.thumbnail === 'string' ? item.thumbnail : '') }));
  } catch {
    return [];
  }
}

function friendlyError(payload: ApiPayload | null, fallback: string): string {
  return payload?.error || fallback;
}

export default function App() {
  const [platform, setPlatform] = useState<SocialPlatform>('TikTok');
  const [url, setUrl] = useState('');
  const [apiBase, setApiBase] = useState('');
  const [apiDraft, setApiDraft] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [result, setResult] = useState<MediaResult | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [infoPage, setInfoPage] = useState<InfoPage | null>(null);
  const [downloading, setDownloading] = useState<DownloadKind | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadToast, setDownloadToast] = useState('');
  const downloadToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downloadToastAnimation = useRef(new Animated.Value(0)).current;

  const showDownloadToast = (message: string) => {
    setDownloadToast(message);
    if (downloadToastTimer.current) clearTimeout(downloadToastTimer.current);
    downloadToastTimer.current = setTimeout(() => setDownloadToast(''), 3600);
  };

  useEffect(() => () => {
    if (downloadToastTimer.current) clearTimeout(downloadToastTimer.current);
  }, []);

  useEffect(() => {
    if (!downloadToast) return;
    downloadToastAnimation.setValue(0);
    const animation = Animated.spring(downloadToastAnimation, {
      toValue: 1,
      useNativeDriver: true,
      speed: 20,
      bounciness: 8,
    });
    animation.start();
    return () => animation.stop();
  }, [downloadToast, downloadToastAnimation]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const values = await AsyncStorage.multiGet([API_BASE_KEY, HISTORY_KEY]);
        if (!active) return;
        const savedBase = values.find(([key]) => key === API_BASE_KEY)?.[1] || ENV_API_BASE;
        let normalizedBase = '';
        try {
          normalizedBase = normalizeApiBase(savedBase);
        } catch {
          normalizedBase = '';
        }
        setApiBase(normalizedBase);
        setApiDraft(normalizedBase);
        setHistory(readHistory(values.find(([key]) => key === HISTORY_KEY)?.[1] || null));
      } catch {
        if (active && ENV_API_BASE) {
          try {
            const normalizedBase = normalizeApiBase(ENV_API_BASE);
            setApiBase(normalizedBase);
            setApiDraft(normalizedBase);
          } catch {
            setApiBase('');
          }
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const updateUrl = (value: string) => {
    setUrl(value);
    const detected = findSupportedLink(value);
    if (detected) setPlatform(detected.platform);
    setError('');
    setNotice('');
    setResult(null);
  };

  const handlePaste = async () => {
    try {
      const clipboardText = await Clipboard.getStringAsync();
      if (!clipboardText) {
        setError('Your clipboard is empty. Copy a TikTok or Instagram link first.');
        return;
      }
      updateUrl(clipboardText);
    } catch {
      setError('Could not read the clipboard. Paste the link into the box instead.');
    }
  };

  const remember = (media: MediaResult) => {
    const item: HistoryItem = {
      platform: media.platform,
      title: media.title,
      author: media.author,
      thumbnail: durableThumbnail(media.thumbnail),
      url: media.url,
    };
    setHistory((current) => {
      const next = [item, ...current.filter((entry) => entry.url !== item.url)].slice(0, 5);
      void AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const fetchMedia = async (rawInput = url) => {
    const detected = findSupportedLink(rawInput);
    if (!detected) {
      setError('Paste a valid TikTok or Instagram link to get started.');
      setResult(null);
      return;
    }
    if (!apiBase) {
      setError('Connect the website/API in Settings before fetching a link.');
      setSettingsError('Add the public website address to continue.');
      setApiDraft(apiBase);
      setSettingsOpen(true);
      return;
    }

    const cleanUrl = detected.url;
    setPlatform(detected.platform);
    setUrl(cleanUrl);
    setIsLoading(true);
    setError('');
    setNotice('');
    setResult(null);

    try {
      let media: MediaResult;
      if (detected.platform === 'Instagram') {
        const response = await fetch(apiUrl(apiBase, '/api/download'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cleanUrl }),
        });
        const payload = (await response.json().catch(() => null)) as ApiPayload | null;
        if (!response.ok || !payload?.mediaUrl) {
          throw new Error(friendlyError(payload, response.status === 504 ? 'Instagram took too long to respond. Please try again.' : 'Could not fetch this Instagram post.'));
        }

        const extension = payload.extension === 'jpg' || payload.mediaType === 'image' ? 'jpg' : 'mp4';
        const download = payload.downloadUrl || `/api/proxy?url=${encodeURIComponent(payload.mediaUrl)}&kind=${extension === 'jpg' ? 'image' : 'video'}&filename=luna-instagram.${extension}`;
        const caption = typeof payload.caption === 'string' ? payload.caption.trim().split('\n')[0].slice(0, 100) : '';
        const rawAuthor = payload.author || payload.username || 'Instagram Creator';
        const thumbnail = payload.thumbnail || (extension === 'jpg' ? payload.mediaUrl : '');
        media = {
          platform: 'Instagram',
          title: payload.title || caption || (extension === 'jpg' ? 'Instagram Photo' : 'Instagram Video'),
          author: rawAuthor,
          thumbnail: mediaUrl(apiBase, thumbnail),
          downloads: { hd: mediaUrl(apiBase, download), sd: null, mp3: null },
          isImage: extension === 'jpg',
          url: cleanUrl,
        };
      } else {
        const response = await fetch(apiUrl(apiBase, `/api/tiktok/info?url=${encodeURIComponent(cleanUrl)}`));
        const payload = (await response.json().catch(() => null)) as ApiPayload | null;
        if (!response.ok || !payload) {
          throw new Error(friendlyError(payload, 'Could not fetch this TikTok video. Please try again.'));
        }
        media = {
          platform: 'TikTok',
          title: payload.title || 'TikTok Video',
          author: payload.author || 'TikTok User',
          thumbnail: mediaUrl(apiBase, payload.thumbnail),
          downloads: {
            hd: payload.downloadUrls?.hd ? mediaUrl(apiBase, payload.downloadUrls.hd) : null,
            sd: payload.downloadUrls?.sd ? mediaUrl(apiBase, payload.downloadUrls.sd) : null,
            mp3: payload.downloadUrls?.mp3 ? mediaUrl(apiBase, payload.downloadUrls.mp3) : null,
          },
          isImage: false,
          url: cleanUrl,
        };
      }

      setResult(media);
      remember(media);
      setNotice('Link ready. Choose an available format below.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const saveApiSettings = async () => {
    try {
      const normalized = normalizeApiBase(apiDraft);
      if (!normalized) throw new Error('Enter the website address first.');
      await AsyncStorage.setItem(API_BASE_KEY, normalized);
      setApiBase(normalized);
      setApiDraft(normalized);
      setSettingsOpen(false);
      setError('');
      setSettingsError('');
      setNotice('Website address saved. You can now fetch links.');
    } catch (caught) {
      setSettingsError(caught instanceof Error ? caught.message : 'Enter a valid website origin.');
    }
  };

  const clearHistory = async () => {
    setHistory([]);
    try {
      await AsyncStorage.removeItem(HISTORY_KEY);
    } catch {
      setNotice('History cleared for this session.');
    }
  };

  const handleDownload = async (option: DownloadOption) => {
    if (!option.url || downloading) return;
    setError('');
    setNotice('');
    setDownloading(option.kind);
    setDownloadProgress(0);

    try {
      const filename = `luna-${platform.toLowerCase()}-${Date.now()}.${option.format.toLowerCase()}`;
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.location.assign(option.url);
        setNotice('Your browser is starting the download.');
        showDownloadToast('Download started — check your browser downloads.');
        return;
      }

      if (!FileSystem.cacheDirectory) throw new Error('Temporary storage is unavailable on this device.');
      const destination = `${FileSystem.cacheDirectory}${filename}`;
      const task = FileSystem.createDownloadResumable(
        option.url,
        destination,
        {},
        (progress) => {
          const expected = progress.totalBytesExpectedToWrite;
          setDownloadProgress(expected > 0 ? Math.min(99, (progress.totalBytesWritten / expected) * 100) : null);
        },
      );
      const downloaded = await task.downloadAsync();
      if (!downloaded || downloaded.status < 200 || downloaded.status >= 300) {
        throw new Error('The file could not be downloaded. Fetch a fresh link and try again.');
      }

      setDownloadProgress(100);
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        const mimeType = option.format === 'MP3' ? 'audio/mpeg' : option.format === 'JPG' ? 'image/jpeg' : 'video/mp4';
        await Sharing.shareAsync(downloaded.uri, {
          mimeType,
          dialogTitle: `Save ${option.label}`,
        });
        setNotice('Choose Save or another destination from the Android share sheet.');
        showDownloadToast(`${option.format} download ready ✓`);
      } else {
        setNotice(`File downloaded to app storage: ${downloaded.uri}`);
        showDownloadToast(`${option.format} downloaded ✓`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Download failed. Please try again.');
    } finally {
      setDownloading(null);
      setDownloadProgress(null);
    }
  };

  const downloadOptions: DownloadOption[] = result
    ? [
        {
          kind: 'hd',
          label: result.platform === 'Instagram' ? (result.isImage ? 'Download photo' : 'Download video') : 'Download HD',
          detail: result.platform === 'Instagram' ? (result.isImage ? 'Full size image' : 'Best available quality') : 'Best available quality',
          format: result.isImage ? 'JPG' : 'MP4',
          url: result.downloads.hd,
        },
        ...(result.downloads.sd
          ? [{ kind: 'sd' as const, label: 'Download SD', detail: 'Smaller video file', format: 'MP4', url: result.downloads.sd }]
          : []),
        ...(result.downloads.mp3
          ? [{ kind: 'mp3' as const, label: 'Download MP3', detail: 'Audio only', format: 'MP3', url: result.downloads.mp3 }]
          : []),
      ]
    : [];
  const sampleUrl = platform === 'Instagram'
    ? 'https://www.instagram.com/reel/DfEUfYFsFVS/'
    : 'https://www.tiktok.com/@tiktok/video/7106594312292453675';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.page}>
            <View style={styles.topbar}>
              <View style={styles.brand}>
                <View style={styles.brandMark}><Text style={styles.brandMoon}>☾</Text></View>
                <View>
                  <Text style={styles.brandName}>LUNA</Text>
                  <Text style={styles.brandCaption}>VIDEO SAVER</Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open settings"
                onPress={() => {
                  setApiDraft(apiBase);
                  setSettingsOpen(true);
                }}
                style={styles.settingsButton}
              >
                <Text style={styles.settingsGlyph}>⚙</Text>
              </Pressable>
            </View>

            <View style={styles.hero}>
              <View style={styles.badge}>
                <View style={styles.badgeDot} />
                <Text style={styles.badgeText}>FREE · NO SIGN-UP</Text>
              </View>
              <Text style={styles.title}>Save the videos you love.</Text>
              <Text style={styles.subtitle}>Download available videos from TikTok and Instagram in a few taps.</Text>
            </View>

            <View style={styles.panel}>
              <View style={styles.platformSwitch} accessibilityRole="tablist">
                {(['TikTok', 'Instagram'] as const).map((item) => (
                  <Pressable
                    key={item}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: platform === item }}
                    onPress={() => {
                      const detected = findSupportedLink(url);
                      if (detected && detected.platform !== item) setUrl('');
                      setPlatform(item);
                      setResult(null);
                      setError('');
                    }}
                    style={[styles.platformTab, platform === item && styles.platformTabActive]}
                  >
                    <Text style={[styles.platformLabel, platform === item && styles.platformLabelActive]}>{item}</Text>
                    <Text style={[styles.platformHint, platform === item && styles.platformHintActive]}>{item === 'TikTok' ? 'Videos' : 'Reels & posts'}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.inputLabel}>VIDEO LINK</Text>
              <View style={styles.inputRow}>
                <TextInput
                  accessibilityLabel="Video link or share text"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  onChangeText={updateUrl}
                  onSubmitEditing={() => void fetchMedia()}
                  placeholder="Paste a TikTok or Instagram link"
                  placeholderTextColor={COLORS.faint}
                  returnKeyType="go"
                  style={styles.input}
                  value={url}
                />
                <Pressable accessibilityRole="button" onPress={() => void handlePaste()} style={styles.pasteButton}>
                  <Text style={styles.pasteGlyph}>▣</Text>
                  <Text style={styles.pasteText}>Paste</Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={isLoading || !url.trim()}
                onPress={() => void fetchMedia()}
                style={[styles.fetchButton, (isLoading || !url.trim()) && styles.buttonDisabled]}
              >
                {isLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.fetchButtonText}>Fetch download options <Text style={styles.arrow}>→</Text></Text>}
              </Pressable>
              <View style={styles.sampleRow}>
                <Text style={styles.sampleText}>No link handy? </Text>
                <Pressable accessibilityRole="button" onPress={() => updateUrl(sampleUrl)}>
                  <Text style={styles.sampleAction}>Try a sample {platform} link →</Text>
                </Pressable>
              </View>

              <View style={styles.stepRow}>
                {['Paste link', 'Fetch media', 'Save file'].map((step, index) => (
                  <View key={step} style={styles.stepItem}>
                    <View style={[styles.stepDot, index === 0 && styles.stepDotActive]}><Text style={[styles.stepNumber, index === 0 && styles.stepNumberActive]}>{index + 1}</Text></View>
                    <Text style={styles.stepText}>{step}</Text>
                  </View>
                ))}
              </View>

              {error ? <Text accessibilityRole="alert" style={styles.errorMessage}>{error}</Text> : null}
              {notice ? <Text accessibilityRole="status" style={styles.noticeMessage}>{notice}</Text> : null}

              {result ? (
                <View style={styles.resultCard}>
                  {result.thumbnail ? (
                    <Image source={{ uri: result.thumbnail }} resizeMode="cover" style={styles.thumbnail} />
                  ) : (
                    <View style={[styles.thumbnail, styles.thumbnailPlaceholder]}><Text style={styles.thumbnailMoon}>☾</Text></View>
                  )}
                  <View style={styles.resultInfo}>
                    <View style={styles.resultSourceRow}>
                      <Text style={styles.resultSource}>{result.platform.toUpperCase()} · {result.isImage ? 'PHOTO' : 'VIDEO'}</Text>
                      <View style={styles.availablePill}><View style={styles.availableDot} /><Text style={styles.availableText}>READY</Text></View>
                    </View>
                    <Text numberOfLines={2} style={styles.resultTitle}>{result.title}</Text>
                    <Text style={styles.resultAuthor}>{formatAuthor(result.author)}</Text>
                  </View>

                  <View style={styles.downloadList}>
                    {downloadOptions.map((option) => (
                      <Pressable
                        key={option.kind}
                        accessibilityRole="button"
                        disabled={!option.url || Boolean(downloading)}
                        onPress={() => void handleDownload(option)}
                        style={[styles.downloadButton, option.kind === 'hd' && styles.downloadButtonPrimary, (downloading && downloading !== option.kind) && styles.buttonDisabled]}
                      >
                        <View style={styles.downloadIcon}><Text style={styles.downloadIconText}>{downloading === option.kind ? '…' : '↓'}</Text></View>
                        <View style={styles.downloadCopy}>
                          <Text style={[styles.downloadLabel, option.kind === 'hd' && styles.downloadLabelPrimary]}>{downloading === option.kind ? 'Downloading…' : option.label}</Text>
                          <Text style={styles.downloadDetail}>{option.detail}</Text>
                        </View>
                        <View style={styles.formatPill}><Text style={styles.formatText}>{option.format}</Text></View>
                      </Pressable>
                    ))}
                  </View>
                  {downloading ? (
                    <View style={styles.progressArea}>
                      <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${downloadProgress ?? 8}%` }]} /></View>
                      <Text style={styles.progressText}>{downloadProgress === null ? 'Receiving file…' : `${Math.round(downloadProgress)}%`}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.permissionText}>Only save media you own or have permission to download.</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.highlights}>
              <View style={styles.highlight}><Text style={styles.highlightIcon}>✓</Text><Text style={styles.highlightText}>No account</Text></View>
              <View style={styles.highlight}><Text style={styles.highlightIcon}>◇</Text><Text style={styles.highlightText}>Available quality</Text></View>
              <View style={styles.highlight}><Text style={styles.highlightIcon}>↗</Text><Text style={styles.highlightText}>Works on Android</Text></View>
            </View>

            {history.length > 0 ? (
              <View style={styles.historySection}>
                <View style={styles.historyHeader}>
                  <View><Text style={styles.sectionEyebrow}>ON THIS DEVICE</Text><Text style={styles.sectionTitle}>Recent links</Text></View>
                  <Pressable accessibilityRole="button" onPress={() => void clearHistory()}><Text style={styles.clearText}>Clear</Text></Pressable>
                </View>
                {history.map((item) => (
                  <View key={item.url} style={styles.historyRow}>
                    <View style={styles.historyMark}><Text style={styles.historyMarkText}>{item.platform === 'TikTok' ? '♪' : '◎'}</Text></View>
                    <View style={styles.historyCopy}>
                      <Text numberOfLines={1} style={styles.historyTitle}>{item.title}</Text>
                      <Text style={styles.historyMeta}>{item.platform} · {formatAuthor(item.author)}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Fetch ${item.title} again`} onPress={() => void fetchMedia(item.url)} style={styles.historyAction}>
                      <Text style={styles.historyActionText}>↻</Text>
                    </Pressable>
                  </View>
                ))}
                <Text style={styles.historyFootnote}>History stays on this device. Download links are fetched again when you reopen an item.</Text>
              </View>
            ) : null}

            <View style={styles.footer}>
              <View style={styles.footerLinks}>
                <Pressable accessibilityRole="button" onPress={() => setInfoPage('faq')}><Text style={styles.footerLink}>FAQ</Text></Pressable>
                <Pressable accessibilityRole="button" onPress={() => setInfoPage('privacy')}><Text style={styles.footerLink}>Privacy</Text></Pressable>
                <Pressable accessibilityRole="button" onPress={() => setInfoPage('terms')}><Text style={styles.footerLink}>Terms</Text></Pressable>
              </View>
              <Text style={styles.footerBrand}>☾ LUNA</Text>
              <Text style={styles.footerCopy}>A simple way to save media you have permission to keep.</Text>
              <Text style={styles.footerLegal}>LUNA is not affiliated with TikTok or Instagram.</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {downloadToast ? (
        <Animated.View
          pointerEvents="none"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[
            styles.downloadToast,
            {
              opacity: downloadToastAnimation,
              transform: [
                { translateY: downloadToastAnimation.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
                { scale: downloadToastAnimation.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) },
              ],
            },
          ]}
        >
          <View style={styles.downloadToastIcon}><Text style={styles.downloadToastIconText}>✓</Text></View>
          <Text style={styles.downloadToastText}>{downloadToast}</Text>
        </Animated.View>
      ) : null}

      <Modal animationType="slide" onRequestClose={() => setSettingsOpen(false)} transparent visible={settingsOpen}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View><Text style={styles.sectionEyebrow}>APP SETTINGS</Text><Text style={styles.modalTitle}>Connect LUNA</Text></View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close settings" onPress={() => setSettingsOpen(false)} style={styles.closeButton}><Text style={styles.closeGlyph}>×</Text></Pressable>
            </View>
            <Text style={styles.modalDescription}>Enter the website address that runs your LUNA download service. The app uses the same API as the website.</Text>
            <Text style={styles.inputLabel}>WEBSITE ADDRESS</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onChangeText={(value) => {
                setApiDraft(value);
                setSettingsError('');
              }}
              placeholder="https://your-luna-domain.com"
              placeholderTextColor={COLORS.faint}
              style={styles.settingsInput}
              value={apiDraft}
            />
            {settingsError ? <Text accessibilityRole="alert" style={styles.errorMessage}>{settingsError}</Text> : null}
            {apiBase ? <Text style={styles.connectedText}>Connected address: {apiBase}</Text> : <Text style={styles.settingsHint}>Use the website's public URL, not an Instagram password or session cookie.</Text>}
            <Pressable accessibilityRole="button" onPress={() => void saveApiSettings()} style={styles.fetchButton}>
              <Text style={styles.fetchButtonText}>Save website address <Text style={styles.arrow}>→</Text></Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setSettingsOpen(false)} style={styles.cancelButton}><Text style={styles.cancelText}>Cancel</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal animationType="slide" onRequestClose={() => setInfoPage(null)} transparent visible={infoPage !== null}>
        <View style={styles.modalBackdrop}>
          <View style={styles.infoModalCard}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.sectionEyebrow}>HELP & LEGAL</Text>
                <Text style={styles.modalTitle}>{infoPage === 'faq' ? 'Frequently asked questions' : infoPage === 'privacy' ? 'Privacy' : 'Terms'}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close information" onPress={() => setInfoPage(null)} style={styles.closeButton}><Text style={styles.closeGlyph}>×</Text></Pressable>
            </View>
            <ScrollView style={styles.infoScroll}>
              {infoPage === 'faq' ? FAQ_ITEMS.map((item) => (
                <View key={item.question} style={styles.faqItem}>
                  <Text style={styles.faqQuestion}>{item.question}</Text>
                  <Text style={styles.infoParagraph}>{item.answer}</Text>
                </View>
              )) : infoPage === 'privacy' ? (
                <Text style={styles.infoParagraph}>LUNA does not require an account. Recent links stay on this device. When you fetch a link, it is sent to the LUNA website address you configured so its server can look up media. Do not enter platform passwords or session cookies in this app.</Text>
              ) : (
                <Text style={styles.infoParagraph}>Only save media that you own or have permission to download. Respect creators’ copyright and the rules of the source platforms. LUNA is not affiliated with TikTok or Instagram.</Text>
              )}
            </ScrollView>
            <Pressable accessibilityRole="button" onPress={() => setInfoPage(null)} style={styles.fetchButton}>
              <Text style={styles.fetchButtonText}>Got it</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 18, paddingBottom: 30 },
  page: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  topbar: { height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#142945', borderWidth: 1, borderColor: '#315579' },
  brandMoon: { color: COLORS.blue, fontSize: 25, marginTop: -2 },
  brandName: { color: COLORS.text, fontSize: 16, fontWeight: '900', letterSpacing: 3 },
  brandCaption: { color: COLORS.faint, fontSize: 9, fontWeight: '700', letterSpacing: 1.7, marginTop: 1 },
  settingsButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#0a1220' },
  settingsGlyph: { color: COLORS.muted, fontSize: 20 },
  hero: { alignItems: 'flex-start', marginBottom: 23 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderColor: '#274568', backgroundColor: '#0d1e33' },
  badgeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.green },
  badgeText: { color: '#bddcff', fontWeight: '800', fontSize: 10, letterSpacing: 1.3 },
  title: { color: COLORS.text, fontSize: 34, lineHeight: 39, fontWeight: '900', letterSpacing: -1.2, marginTop: 16 },
  subtitle: { color: COLORS.muted, fontSize: 14, lineHeight: 21, marginTop: 9, maxWidth: 400 },
  panel: { padding: 16, borderRadius: 24, backgroundColor: COLORS.panel, borderWidth: 1, borderColor: COLORS.border, shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 22, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
  platformSwitch: { flexDirection: 'row', gap: 8, padding: 5, borderRadius: 17, backgroundColor: '#070d18', borderWidth: 1, borderColor: '#1c2a40', marginBottom: 19 },
  platformTab: { flex: 1, minHeight: 54, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  platformTabActive: { backgroundColor: '#172d49', borderWidth: 1, borderColor: '#2b527b' },
  platformLabel: { color: COLORS.muted, fontSize: 14, fontWeight: '800' },
  platformLabelActive: { color: COLORS.text },
  platformHint: { color: COLORS.faint, fontSize: 10, marginTop: 2 },
  platformHintActive: { color: '#aac9e8' },
  inputLabel: { color: COLORS.muted, fontWeight: '800', fontSize: 10, letterSpacing: 1.5, marginBottom: 8 },
  inputRow: { minHeight: 55, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#2b3c55', borderRadius: 15, backgroundColor: '#080f1d', paddingLeft: 13, paddingRight: 6 },
  input: { flex: 1, minWidth: 0, color: COLORS.text, fontSize: 13, paddingVertical: 14 },
  pasteButton: { flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: '#14233a', borderRadius: 11, paddingHorizontal: 11, paddingVertical: 10 },
  pasteGlyph: { color: COLORS.blue, fontSize: 14 },
  pasteText: { color: '#d6e8fa', fontWeight: '700', fontSize: 11 },
  fetchButton: { minHeight: 54, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginTop: 11, paddingHorizontal: 16, backgroundColor: COLORS.blueDark, borderWidth: 1, borderColor: '#5a9cff', shadowColor: COLORS.blueDark, shadowOpacity: 0.3, shadowRadius: 13, shadowOffset: { width: 0, height: 5 }, elevation: 4 },
  fetchButtonText: { color: '#fff', fontSize: 14, fontWeight: '800', letterSpacing: 0.1 },
  arrow: { fontSize: 18 },
  sampleRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginTop: 11 },
  sampleText: { color: COLORS.faint, fontSize: 11 },
  sampleAction: { color: COLORS.blue, fontWeight: '700', fontSize: 11, paddingVertical: 3 },
  buttonDisabled: { opacity: 0.48 },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 3, marginTop: 19 },
  stepItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: '#354660', alignItems: 'center', justifyContent: 'center' },
  stepDotActive: { backgroundColor: '#142e4c', borderColor: COLORS.blue },
  stepNumber: { fontSize: 10, fontWeight: '800', color: COLORS.faint },
  stepNumberActive: { color: COLORS.blue },
  stepText: { color: COLORS.faint, fontSize: 10, fontWeight: '600' },
  errorMessage: { color: COLORS.danger, backgroundColor: '#29121b', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 12, lineHeight: 18, marginTop: 14 },
  noticeMessage: { color: '#a4e7c8', backgroundColor: '#0c241c', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 12, lineHeight: 18, marginTop: 14 },
  downloadToast: { position: 'absolute', left: 16, right: 16, bottom: 24, maxWidth: 560, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(86,214,162,0.48)', backgroundColor: '#0c241c', shadowColor: COLORS.green, shadowOpacity: 0.22, shadowRadius: 16, shadowOffset: { width: 0, height: 7 }, elevation: 12, zIndex: 30 },
  downloadToastIcon: { width: 25, height: 25, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#174b38' },
  downloadToastIconText: { color: COLORS.green, fontSize: 15, fontWeight: '900' },
  downloadToastText: { flexShrink: 1, color: COLORS.text, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  resultCard: { marginTop: 17, overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: '#294364', backgroundColor: '#0a1321' },
  thumbnail: { width: '100%', height: 196, backgroundColor: '#111d2e' },
  thumbnailPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  thumbnailMoon: { color: '#4b82ba', fontSize: 54 },
  resultInfo: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 12 },
  resultSourceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultSource: { color: COLORS.blue, fontWeight: '900', fontSize: 9, letterSpacing: 1.3 },
  availablePill: { flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: '#103122' },
  availableDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: COLORS.green },
  availableText: { color: '#96e6bd', fontWeight: '900', fontSize: 8, letterSpacing: 0.8 },
  resultTitle: { color: COLORS.text, fontSize: 17, lineHeight: 22, fontWeight: '800', marginTop: 9 },
  resultAuthor: { color: COLORS.muted, fontSize: 12, marginTop: 4 },
  downloadList: { paddingHorizontal: 11, paddingBottom: 5, gap: 8 },
  downloadButton: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, borderColor: '#25344a', backgroundColor: '#101b2b' },
  downloadButtonPrimary: { backgroundColor: '#142b46', borderColor: '#3f74a9' },
  downloadIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1a3859' },
  downloadIconText: { color: '#d3eaff', fontSize: 22, lineHeight: 26, fontWeight: '700' },
  downloadCopy: { flex: 1 },
  downloadLabel: { color: '#d2dbea', fontWeight: '800', fontSize: 13 },
  downloadLabelPrimary: { color: COLORS.text },
  downloadDetail: { color: COLORS.faint, fontSize: 10, marginTop: 2 },
  formatPill: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 5, borderWidth: 1, borderColor: '#304461', backgroundColor: '#0a1321' },
  formatText: { color: '#b7d5f2', fontWeight: '900', fontSize: 9, letterSpacing: 0.7 },
  progressArea: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 4 },
  progressTrack: { flex: 1, height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: '#1b2c40' },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: COLORS.blue },
  progressText: { color: COLORS.muted, minWidth: 52, textAlign: 'right', fontSize: 10, fontWeight: '700' },
  permissionText: { color: COLORS.faint, fontSize: 10, lineHeight: 15, padding: 14, paddingTop: 8 },
  highlights: { flexDirection: 'row', justifyContent: 'space-between', gap: 7, marginTop: 17, marginBottom: 4 },
  highlight: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  highlightIcon: { color: COLORS.green, fontSize: 13, fontWeight: '900' },
  highlightText: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  historySection: { marginTop: 30 },
  historyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 11 },
  sectionEyebrow: { color: COLORS.blue, fontSize: 9, fontWeight: '900', letterSpacing: 1.3 },
  sectionTitle: { color: COLORS.text, fontSize: 20, fontWeight: '800', marginTop: 3 },
  clearText: { color: COLORS.muted, fontSize: 12, fontWeight: '700', padding: 8 },
  historyRow: { minHeight: 63, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.panel, paddingHorizontal: 11, marginBottom: 8 },
  historyMark: { width: 35, height: 35, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#172a43' },
  historyMarkText: { color: COLORS.blue, fontSize: 19, fontWeight: '800' },
  historyCopy: { flex: 1 },
  historyTitle: { color: COLORS.text, fontWeight: '700', fontSize: 12 },
  historyMeta: { color: COLORS.faint, fontSize: 10, marginTop: 3 },
  historyAction: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#14233a', alignItems: 'center', justifyContent: 'center' },
  historyActionText: { color: COLORS.blue, fontSize: 21, fontWeight: '700' },
  historyFootnote: { color: COLORS.faint, fontSize: 10, lineHeight: 15, marginTop: 2 },
  footer: { alignItems: 'center', paddingTop: 32, paddingBottom: 8 },
  footerLinks: { flexDirection: 'row', gap: 22, marginBottom: 22 },
  footerLink: { color: COLORS.muted, fontSize: 11, fontWeight: '700', paddingVertical: 5 },
  footerBrand: { color: '#7c9fbe', fontWeight: '900', fontSize: 11, letterSpacing: 2 },
  footerCopy: { color: COLORS.faint, textAlign: 'center', fontSize: 10, marginTop: 6 },
  footerLegal: { color: '#516078', textAlign: 'center', fontSize: 9, marginTop: 6 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.66)' },
  modalCard: { padding: 22, paddingBottom: 32, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: '#0c1424', borderWidth: 1, borderColor: '#273a53' },
  infoModalCard: { width: '100%', maxHeight: '85%', padding: 22, paddingBottom: 30, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: '#0c1424', borderWidth: 1, borderColor: '#273a53' },
  infoScroll: { flexGrow: 0, marginTop: 8, marginBottom: 12 },
  faqItem: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  faqQuestion: { color: COLORS.text, fontSize: 13, fontWeight: '800', marginBottom: 5 },
  infoParagraph: { color: COLORS.muted, fontSize: 12, lineHeight: 19 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  modalTitle: { color: COLORS.text, fontSize: 23, fontWeight: '900', marginTop: 3 },
  closeButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#17263b', alignItems: 'center', justifyContent: 'center' },
  closeGlyph: { color: COLORS.muted, fontSize: 24, lineHeight: 27 },
  modalDescription: { color: COLORS.muted, fontSize: 12, lineHeight: 18, marginBottom: 20 },
  settingsInput: { minHeight: 51, borderWidth: 1, borderColor: '#30435c', borderRadius: 13, paddingHorizontal: 13, color: COLORS.text, backgroundColor: '#080f1b', fontSize: 13 },
  connectedText: { color: '#a4e7c8', fontSize: 10, marginTop: 8 },
  settingsHint: { color: COLORS.faint, fontSize: 10, lineHeight: 15, marginTop: 8 },
  cancelButton: { alignItems: 'center', padding: 12, marginTop: 5 },
  cancelText: { color: COLORS.muted, fontWeight: '700', fontSize: 12 },
});
