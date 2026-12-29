import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import {
  useAudioPlayer,
  useAudioPlayerStatus,
  setAudioModeAsync,
} from 'expo-audio';
import { clock, shuffled, target } from '../src/queue';
import {
  removeCopy,
  restore,
  save,
  source,
  importMusic,
  Session,
  Track,
} from './storage';
import { glass as g } from './theme';

const palette = ['#fa996b', '#a795ff', '#69c0de', '#c6cf75'];
function Cover({ index }: { index: number }) {
  return (
    <View style={[s.art, { backgroundColor: palette[index % 4] }]}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View
          key={i}
          style={[s.ring, { left: i * 6 - 13, top: index % 2 ? -16 : 10 }]}
        />
      ))}
    </View>
  );
}
function Button({
  name,
  label,
  action,
  on = false,
  big = false,
}: {
  name: string;
  label: string;
  action: () => void;
  on?: boolean;
  big?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={action}
      style={({ pressed }) => [
        s.button,
        big && s.play,
        pressed && (big ? s.playPressed : s.pressed),
      ]}
    >
      <Text
        style={{
          fontSize: big ? 19 : 13,
          fontWeight: '700',
          color: big ? g.ink : on ? g.violet : g.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type Props = {
  track: Track;
  start: number;
  autoplay: boolean;
  session: Session;
  position: React.MutableRefObject<number>;
  persist: () => void;
  step: (step: number, ended?: boolean) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
};
function Transport({ generation, ...props }: Props & { generation: number }) {
  const player = useAudioPlayer(null, {
    updateInterval: 300,
    keepAudioSessionActive: true,
  });
  // Registration belongs to the player, across Controls remounts.
  const registered = useRef<string | null>(null);
  const clearRegistration = () => {
    if (registered.current === null) return;
    registered.current = null;
    player.clearLockScreenControls();
  };
  const stopAndClear = () => {
    try {
      player.pause();
    } catch {}
    try {
      clearRegistration();
    } catch {}
  };
  const showTrack = () => {
    const { id, title, artist } = props.track;
    if (registered.current === id) return;
    if (registered.current === null) {
      player.setActiveForLockScreen(
        true,
        { title, artist },
        { showSeekBackward: true, showSeekForward: true },
      );
    } else {
      player.updateLockScreenMetadata({ title, artist });
    }
    registered.current = id;
  };
  const [loaded, setLoaded] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    try {
      if (!props.autoplay) {
        player.pause();
        try {
          clearRegistration();
        } catch {}
      }
      player.replace(source(props.track.id));
      setLoaded(generation);
      setFailed(false);
    } catch {
      stopAndClear();
      setFailed(true);
    }
  }, [player, generation, props.track.id]);
  useEffect(() => stopAndClear, [player]);
  if (failed) return <Text style={s.error}>別の曲を選んでください</Text>;
  return loaded === generation ? (
    <Controls {...props} player={player} showTrack={showTrack} stopAndClear={stopAndClear} />
  ) : null;
}

const RESTORE_WAIT_MS = 4000;

function Controls({
  showTrack,
  stopAndClear,
  player,
  track,
  start,
  autoplay,
  session,
  position,
  persist,
  step,
  toggleShuffle,
  toggleRepeat,
}: Props & {
  player: ReturnType<typeof useAudioPlayer>;
  showTrack: () => void;
  stopAndClear: () => void;
}) {
  const status = useAudioPlayerStatus(player);
  const [drag, setDrag] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [ready, setReady] = useState(false);
  const finished = useRef(false);
  const initialized = useRef(false);
  const alive = useRef(true);
  const seeking = useRef(false);
  const pending = useRef(start);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const lastSaved = useRef(0);
  const error = !!status.error || status.playbackState === 'error';
  const requested = useRef(false);
  useEffect(() => {
    if (error) {
      requested.current = false;
      stopAndClear();
    }
  }, [error]);
  const played = useRef(false);
  const [expired, setExpired] = useState(false);
  const durationKnown = Number.isFinite(status.duration) && status.duration > 0;
  const ended = status.didJustFinish || status.playbackState === 'ended';
  const waiting = start > 0 && !ready && !expired && !durationKnown;
  useEffect(() => {
    if (start <= 0 || ready) return;
    const timer = setTimeout(() => {
      if (!initialized.current) setExpired(true);
    }, RESTORE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [start, ready]);
  const play = () => {
    setProblem('');
    finished.current = false;
    try {
      player.play();
      requested.current = true;
    } catch {
      stopAndClear();
      setProblem('再生できません。別の曲を選んでください');
      return;
    }
    try {
      showTrack();
    } catch {
      setProblem('ロック画面での操作を有効にできませんでした');
    }
  };
  const canStart = !error && status.isLoaded && !ended && !waiting;
  useEffect(() => {
    if (ready || !canStart || initialized.current) return;
    initialized.current = true;
    // Buffering or an old ended event must not schedule a second seek.
    async function init() {
      try {
        if (start > 0) {
          if (!expired && start < status.duration) await player.seekTo(start);
          else setProblem('前回の位置を復元できないため、先頭から再生します');
        }
      } catch {
        if (alive.current) setProblem('前回の位置を復元できませんでした');
      }
      if (!alive.current) return;
      setReady(true);
      if (autoplay) play();
    }
    void init();
  }, [canStart, player, ready]);
  useEffect(() => {
    if (error || !ready || seeking.current) return;
    if (ended) {
      // replace can deliver the preceding track's final notification.
      if (finished.current) return;
      const live = player.currentStatus;
      if (live.playing) return;
      // A short clip can finish before the first 300 ms playing sample.
      // Check the native playhead too, so a stale finish at startup is ignored.
      const shortFinish =
        requested.current &&
        live.duration > 0 &&
        live.duration <= 0.3 &&
        live.currentTime >= live.duration * 0.9;
      if (!played.current && !shortFinish) return;
      finished.current = true;
      position.current = 0;
      persist();
      step(1, true);
      return;
    }
    if (!status.isLoaded || finished.current) return;
    if (status.playing) played.current = true;
    if (!Number.isFinite(status.currentTime) || status.currentTime < 0) return;
    // Ignore the pre-seek sample retained by useAudioPlayerStatus.
    if (pending.current > 0 && (!played.current || status.currentTime === 0))
      return;
    pending.current = 0;
    if (
      !status.playing &&
      position.current === status.currentTime &&
      !lastSaved.current
    )
      return;
    position.current = status.currentTime;
    if (!status.playing || Date.now() - lastSaved.current > 4000) {
      lastSaved.current = Date.now();
      persist();
    }
  }, [
    ready,
    error,
    status.currentTime,
    status.isLoaded,
    status.playing,
    status.didJustFinish,
    status.playbackState,
  ]);

  return (
    <View style={s.panel}>
      <Text style={s.tag}>
        {error
          ? '読み込み失敗'
          : !ready
            ? '準備中'
            : status.playing
              ? '再生中'
              : '停止中'}
      </Text>
      <Text testID="selection" style={s.selected} numberOfLines={1}>
        {track.title}
      </Text>
      {error || problem ? (
        <Text style={s.error}>
          {error ? 'この曲を再生できません。別の曲を選んでください' : problem}
        </Text>
      ) : null}
      <Slider
        accessibilityLabel="再生位置"
        minimumValue={0}
        maximumValue={status.duration || 1}
        disabled={!ready || !status.duration}
        value={drag ?? status.currentTime}
        minimumTrackTintColor={g.violet}
        maximumTrackTintColor={g.track}
        thumbTintColor={g.cyan}
        onValueChange={setDrag}
        onSlidingComplete={async (value) => {
          try {
            seeking.current = true;
            await player.seekTo(value);
            if (!alive.current) return;
            pending.current = value;
            position.current = value;
            persist();
          } catch {
            setProblem('再生位置を変更できませんでした');
          } finally {
            seeking.current = false;
            setDrag(null);
          }
        }}
      />
      <View style={s.between}>
        <Text style={s.meta}>{clock(drag ?? status.currentTime)}</Text>
        <Text style={s.meta}>{clock(status.duration)}</Text>
      </View>
      <View style={s.between}>
        <Button
          name="シャッフル"
          label={session.random ? 'ランダム' : '曲順'}
          on={session.random}
          action={toggleShuffle}
        />
        <Button name="前の曲" label="◀◀" action={() => step(-1)} />
        <Button
          big
          name={status.playing ? '一時停止' : '再生'}
          label={status.playing ? 'Ⅱ' : '▶'}
          action={() => {
            if (status.playing) player.pause();
            else if (ready && !error) play();
            else setProblem('曲を読み込んでいます');
          }}
        />
        <Button name="次の曲" label="▶▶" action={() => step(1)} />
        <Button
          name="リピート"
          label={{ off: '反復なし', one: '1曲', all: '全曲' }[session.repeat]}
          on={session.repeat !== 'off'}
          action={toggleRepeat}
        />
      </View>
    </View>
  );
}

export function Library() {
  const [data, setData] = useState(restore);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [generation, setGeneration] = useState(0);
  const [mode, setMode] = useState(false);
  const position = useRef(data.position);
  const latest = useRef(data);
  latest.current = data;
  const persist = () => {
    try {
      save({ ...latest.current, position: position.current });
    } catch {
      setMessage('再生状態を保存できません。空き容量を確認してください');
    }
  };
  const restored = useRef(data);
  useEffect(() => {
    if (data !== restored.current) persist();
  }, [data]);
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    })
      .catch(() => setMessage('バックグラウンド再生を設定できませんでした'))
      .finally(() => setMode(true));
    const sub = AppState.addEventListener('change', (state) => {
      if (
        state !== 'active' &&
        (latest.current !== restored.current ||
          position.current !== restored.current.position)
      )
        persist();
    });
    return () => sub.remove();
  }, []);
  const current = data.tracks.find((t) => t.id === data.id);
  function select(id: string, auto = true) {
    position.current = 0;
    setData((d) => ({ ...d, id, position: 0 }));
    setGeneration((g) => (auto ? Math.abs(g) + 1 : -Math.abs(g) - 1));
  }
  function step(delta: number, ended = false) {
    const id = target(data.order, data.id, delta, data.repeat, ended);
    select(id ?? data.id, !!id);
  }
  const matches = data.tracks.filter(
    (t) =>
      (filter === 0 || data.favorites.includes(t.id)) &&
      (t.artist === 'この端末' ? t.title : t.title + ' ' + t.artist)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function confirmRemoval(item: Track) {
    Alert.alert(
      'アプリ内のコピーを削除しますか？',
      item.title + '\n' + item.id + '\n元のMP3は残ります。',
      [
        { text: 'キャンセル', style: 'cancel' },
        {
          text: '削除',
          style: 'destructive',
          onPress: () => {
            const current = latest.current;
            if (!current.tracks.includes(item)) return;
            try {
              removeCopy(item.id);
            } catch {
              setMessage('コピーを削除できませんでした');
              return;
            }
            const keep = (id: string) => id !== item.id;
            const order = current.order.filter(keep);
            if (current.id === item.id) select(order[0] ?? '', false);
            setData((d) => ({
              ...d,
              order,
              tracks: d.tracks.filter((t) => keep(t.id)),
              favorites: d.favorites.filter(keep),
            }));
          },
        },
      ],
    );
  }
  async function add() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const { added, failed, duplicates, unreadable } = await importMusic();
      if (added.length) {
        setQuery('');
        setFilter(0);
        setData((d) => {
          const id = d.id || added[0].id;
          const order = [...d.order, ...added.map((t) => t.id)];
          return {
            ...d,
            id,
            tracks: [...d.tracks, ...added],
            order: d.random ? shuffled(order, id) : order,
          };
        });
      }
      const notices = [];
      if (duplicates) notices.push(duplicates + ' 件は取込済みです');
      if (failed)
        notices.push(
          failed + ' 件を取り込めませんでした。MP3形式と空き容量を確認してください',
        );
      if (unreadable)
        notices.push('既存の ' + unreadable + ' 件は重複を確認できませんでした');
      setMessage(notices.join('。'));
    } catch {
      setMessage('ファイルを開けませんでした');
    } finally {
      setBusy(false);
    }
  }
  return (
    <SafeAreaView style={s.screen}>
      <StatusBar barStyle="light-content" />
      <View style={s.top}>
        <Text style={s.tag}>SPOOOTIFY / LOCAL</Text>
        <View style={s.between}>
          <Text accessibilityRole="header" style={s.heading}>
            ライブラリ
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={({ pressed }) => [s.add, pressed && s.addPressed]}
            onPress={add}
          >
            <Text style={s.addText}>{busy ? '取込中…' : '＋ MP3を追加'}</Text>
          </Pressable>
        </View>
        <TextInput
          accessibilityLabel="ライブラリ検索"
          style={s.search}
          placeholder="曲を検索"
          placeholderTextColor={g.muted}
          value={query}
          onChangeText={setQuery}
        />
        <View style={s.between}>
          {['すべて', 'お気に入り'].map((name, i) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === i }}
              style={s.filter}
              onPress={() => setFilter(i)}
            >
              <Text style={{ color: filter === i ? g.violet : g.muted }}>
                {name}
              </Text>
            </Pressable>
          ))}
          <Text style={s.meta}>{matches.length} 曲</Text>
        </View>
        {message ? <Text style={s.error}>{message}</Text> : null}
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={matches}
        keyExtractor={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !data.tracks.length ? (
            <View style={s.top}>
              <Text style={s.selected}>好きな曲を持ち歩こう</Text>
              <Text style={s.meta}>
                「＋
                MP3を追加」で端末の曲を選び、曲名をタップすると再生できます。
              </Text>
            </View>
          ) : (
            <Pressable
              onPress={() => {
                setFilter(0);
                setQuery('');
              }}
              style={s.top}
            >
              <Text style={s.title}>該当する曲がありません。条件をクリア</Text>
            </Pressable>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: item.id === data.id }}
            style={({ pressed }) => [
              s.row,
              item.id === data.id && s.current,
              pressed && s.pressed,
            ]}
            onPress={() => select(item.id)}
          >
            <Cover index={data.tracks.indexOf(item)} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text
                style={[s.title, item.id === data.id && { color: g.violet }]}
                numberOfLines={1}
              >
                {item.title}
              </Text>
              <Text style={s.meta}>{item.artist}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.title + 'のお気に入り切替'}
              style={s.button}
              onPress={(event) => {
                event.stopPropagation();
                setData((d) => ({
                  ...d,
                  favorites: d.favorites.includes(item.id)
                    ? d.favorites.filter((id) => id !== item.id)
                    : [...d.favorites, item.id],
                }));
              }}
            >
              <Text style={{ color: g.violet, fontSize: 22 }}>
                {data.favorites.includes(item.id) ? '♥' : '♡'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.title + 'を削除'}
              disabled={busy}
              style={s.button}
              onPress={(event) => {
                event.stopPropagation();
                confirmRemoval(item);
              }}
            >
              <Text style={s.error}>削除</Text>
            </Pressable>
          </Pressable>
        )}
      />
      {mode && current && (
        <Transport
          generation={generation}
          session={data}
          track={current}
          position={position}
          persist={persist}
          start={data.position}
          autoplay={generation > 0}
          step={step}
          toggleShuffle={() =>
            setData((d) => {
              const ids = d.tracks.map((t) => t.id);
              return {
                ...d,
                random: !d.random,
                order: d.random ? ids : shuffled(ids, d.id),
              };
            })
          }
          toggleRepeat={() =>
            setData((d) => ({
              ...d,
              repeat:
                d.repeat === 'off' ? 'all' : d.repeat === 'all' ? 'one' : 'off',
            }))
          }
        />
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Library />
    </SafeAreaProvider>
  );
}
// 上辺の明るい縁と、下へ落ちる影で、面に厚みを持たせる。
const lit = {
  borderWidth: 1,
  borderColor: g.edge,
  borderTopColor: g.shine,
};
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: g.bg },
  top: { paddingHorizontal: 18, paddingTop: 12, gap: 8 },
  tag: { color: g.violet, fontWeight: '800', letterSpacing: 2, fontSize: 11 },
  heading: { color: g.text, fontSize: 24, fontWeight: '800' },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  search: {
    backgroundColor: g.well,
    borderWidth: 1,
    borderColor: g.edge,
    borderTopColor: g.shade,
    borderRadius: 14,
    paddingHorizontal: 14,
    color: g.text,
    minHeight: 44,
  },
  add: {
    ...lit,
    backgroundColor: g.violet,
    borderTopColor: 'rgba(255, 255, 255, 0.55)',
    borderRadius: 24,
    paddingHorizontal: 13,
    minHeight: 44,
    justifyContent: 'center',
  },
  addPressed: { backgroundColor: '#7486ea', transform: [{ translateY: 1 }] },
  addText: { color: g.ink, fontWeight: '700', fontSize: 13 },
  filter: { minHeight: 44, justifyContent: 'center' },
  art: { width: 50, height: 50, overflow: 'hidden', borderRadius: 7 },
  ring: {
    position: 'absolute',
    width: 50,
    height: 50,
    borderRadius: 25,
    borderColor: '#141719',
    borderWidth: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 9,
    gap: 14,
  },
  current: { backgroundColor: g.raised },
  title: { color: g.text, fontSize: 16, fontWeight: '600' },
  selected: {
    fontSize: 20,
    fontWeight: '800',
    color: g.text,
    marginVertical: 6,
  },
  meta: { color: g.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  panel: {
    ...lit,
    backgroundColor: g.surface,
    borderRadius: 20,
    padding: 16,
    margin: 10,
    shadowColor: '#020410',
    shadowOpacity: 0.5,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
  error: { color: g.danger, fontSize: 13 },
  button: {
    minWidth: 44,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 押すと少し沈み、面が明るくなる。透明にして消えたように見せない。
  pressed: { backgroundColor: g.pressed, transform: [{ translateY: 1 }] },
  play: {
    ...lit,
    backgroundColor: g.violet,
    borderTopColor: 'rgba(255, 255, 255, 0.55)',
    borderRadius: 28,
    width: 55,
    height: 55,
  },
  playPressed: { backgroundColor: '#7486ea', transform: [{ translateY: 1 }] },
});
