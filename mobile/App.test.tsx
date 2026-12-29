import { Alert } from 'react-native';
import {
  fireEvent,
  act,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { Library } from './App';
const mockPlay = jest.fn(),
  mockSeek = jest.fn(),
  mockLock = jest.fn(),
  mockSave = jest.fn();
const mockPlayer = {
  play: mockPlay,
  updateLockScreenMetadata: jest.fn(),
  currentStatus: { playing: false, duration: 39, currentTime: 0 },
  replace: jest.fn(),
  clearLockScreenControls: jest.fn(),
  pause: jest.fn(),
  duration: 39,
  seekTo: mockSeek,
  setActiveForLockScreen: mockLock,
};
const mockStatus = {
  error: null as string | null,
  playing: false,
  isLoaded: true,
  currentTime: 0,
  duration: 39,
  didJustFinish: false,
};
jest.mock('expo-audio', () => ({
  useAudioPlayer: () => mockPlayer,
  useAudioPlayerStatus: () => mockStatus,
  setAudioModeAsync: async () => {},
}));
jest.mock('@react-native-community/slider', () => 'Slider');
jest.mock('./storage', () => ({
  restore: jest.fn(() => ({
    id: 'a',
    order: ['a', 'b'],
    tracks: [
      { id: 'a', title: 'Dusk', artist: 'Piano' },
      { id: 'b', title: 'Bloom', artist: 'Keys' },
    ],
    random: false,
    repeat: 'off',
    position: 5,
    favorites: [],
  })),
  importMusic: async () => ({
    added: [{ id: 'track-1.mp3', title: 'Local', artist: 'この端末' }],
    failed: 0,
    unreadable: 1,
  }),
  save: (v: unknown) => mockSave(v),
  source: (s: string) => s,
}));
jest.setTimeout(20000);
beforeEach(() => {
  // VirtualizedList batches updates on a timer. Advance it inside RNTL's
  // waitFor/act boundaries, including tests without explicit clock advances.
  jest.useFakeTimers();
  jest.clearAllMocks();
  Object.assign(mockStatus, {
    playing: false, isLoaded: true, currentTime: 0, duration: 39, didJustFinish: false,
  });
  mockStatus.error = null;
  Object.assign(mockPlayer.currentStatus, { playing: false, duration: 39, currentTime: 0 });
  mockPlayer.replace.mockImplementation(() => {
    mockStatus.didJustFinish = false;
    mockStatus.playing = false;
    mockStatus.currentTime = 0;
  });
});
afterEach(() => jest.useRealTimers());
test('復帰時は自動再生せず、選曲で再生とロック画面を更新する', async () => {
  render(<Library />);
  await waitFor(() => expect(mockSeek).toHaveBeenCalledWith(5));
  expect(mockPlay).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Bloom'));
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(1));
  expect(mockLock).toHaveBeenCalledWith(
    true,
    expect.objectContaining({ title: 'Bloom' }),
    expect.anything(),
  );
  fireEvent.press(screen.getByLabelText('前の曲'));
  await waitFor(() =>
    expect(screen.getByTestId('selection')).toHaveTextContent('Dusk'),
  );
});
test('追加後に端末の曲を選び、検索を解除できる', async () => {
  render(<Library />);
  fireEvent.press(screen.getByText('＋ MP3を追加'));
  fireEvent.press(await screen.findByText('Local'));
  expect(screen.getByText('既存の 1 件は重複を確認できませんでした')).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByTestId('selection')).toHaveTextContent('Local'),
  );
  fireEvent.changeText(screen.getByLabelText('ライブラリ検索'), 'なし');
  fireEvent.press(screen.getByText(/条件をクリア/));
  expect(screen.getByText('3 曲')).toBeTruthy();
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'track-1.mp3' }),
  );
});

test('初回は空のライブラリに取り込み、再生ボタンで開始できる', async () => {
  const storage = jest.requireMock('./storage');
  storage.restore.mockReturnValueOnce({
    id: '',
    order: [],
    tracks: [],
    random: false,
    repeat: 'off',
    position: 0,
    favorites: [],
  });
  render(<Library />);
  expect(screen.getByText('好きな曲を持ち歩こう')).toBeTruthy();
  fireEvent.press(screen.getByText('＋ MP3を追加'));
  await waitFor(() =>
    expect(screen.getByTestId('selection')).toHaveTextContent('Local'),
  );
  await screen.findByText('停止中');
  expect(mockPlay).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('再生'));
  expect(mockPlay).toHaveBeenCalledTimes(1);
});

test('長さが判明してから復元し、古いゼロ秒の通知を保存しない', async () => {
  mockStatus.duration = 0;
  const view = render(<Library />);
  await screen.findByText('準備中');
  expect(mockSeek).not.toHaveBeenCalled();
  mockStatus.duration = 39;
  view.rerender(<Library />);
  await screen.findByText('停止中');
  expect(mockSeek).toHaveBeenCalledWith(5);
  fireEvent.press(screen.getByLabelText('シャッフル'));
  expect(mockSave).toHaveBeenLastCalledWith(
    expect.objectContaining({ position: 5, random: true }),
  );
});
test.each([false, true])('曲末の差し替え、1曲反復=%s', async (one) => {
  const view = render(<Library />);
  await screen.findByText('停止中');
  if (one)
    for (let i = 0; i < 2; i++)
      fireEvent.press(screen.getByLabelText('リピート'));
  fireEvent.press(screen.getByLabelText('再生'));
  mockStatus.playing = true;
  view.rerender(<Library />);
  mockStatus.playing = false;
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(2));
  expect(mockLock).toHaveBeenCalledTimes(1);
  expect(mockPlayer.updateLockScreenMetadata).toHaveBeenCalledTimes(one ? 0 : 1);
  expect(mockPlayer.replace).toHaveBeenLastCalledWith(one ? 'a' : 'b');
  expect(mockPlayer.clearLockScreenControls).not.toHaveBeenCalled();
});
test('確認するまで削除せず、確定後は対象だけ一覧から除く', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const storage = jest.requireMock('./storage');
  storage.removeCopy = jest.fn();
  render(<Library />);
  await screen.findByText('停止中');
  fireEvent.press(screen.getByLabelText('Bloomを削除'), {
    stopPropagation: jest.fn(),
  });
  expect(storage.removeCopy).not.toHaveBeenCalled();
  act(() => {
    alert.mock.calls[0][2]![1].onPress!();
  });
  expect(storage.removeCopy).toHaveBeenCalledWith('b');
  expect(screen.getByText('1 曲')).toBeTruthy();
  alert.mockRestore();
});
test('復元待ちに曲を替えても古いシークで新しい位置を上書きしない', async () => {
  let resolve!: () => void;
  mockSeek.mockImplementationOnce(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  render(<Library />);
  await waitFor(() => expect(mockSeek).toHaveBeenCalledWith(5));
  fireEvent.press(screen.getByText('Bloom'));
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(1));
  await act(async () => resolve());
  expect(mockSave).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: 'b', position: 0 }),
  );
});

test('曲変更は情報だけ更新し、最終曲停止とアンマウントで解除する', async () => {
  const view = render(<Library />);
  await screen.findByText('停止中');
  fireEvent.press(screen.getByLabelText('再生'));
  fireEvent.press(screen.getByLabelText('次の曲'));
  expect(mockLock).toHaveBeenCalledTimes(1);
  expect(mockPlayer.updateLockScreenMetadata).toHaveBeenCalledWith({
    title: 'Bloom', artist: 'Keys',
  });
  mockStatus.playing = true;
  view.rerender(<Library />);
  mockStatus.playing = false;
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  expect(mockPlayer.clearLockScreenControls).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByLabelText('再生'));
  expect(mockLock).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(mockPlayer.clearLockScreenControls).toHaveBeenCalledTimes(2);
});

test('4秒後に復元を断念し、再生が進むまで保存位置を保つ', async () => {
  mockStatus.duration = 0;
  const view = render(<Library />);
  await screen.findByText('準備中');
  act(() => jest.advanceTimersByTime(4000));
  expect(screen.getByText('停止中')).toBeTruthy();
  expect(mockPlay).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('再生'));
  expect(mockPlay).toHaveBeenCalledTimes(1);
  mockStatus.duration = 39;
  mockStatus.playing = true;
  view.rerender(<Library />);
  expect(mockSeek).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('シャッフル'));
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ position: 5 }));
  mockStatus.currentTime = 1;
  view.rerender(<Library />);
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ position: 1 }));
});

test('期限前に始まったシークを期限後に重複実行しない', async () => {
  let finish!: () => void;
  mockSeek.mockImplementationOnce(() => new Promise<void>(done => { finish = done; }));
  mockStatus.duration = 0;
  const view = render(<Library />);
  await screen.findByText('準備中');
  act(() => jest.advanceTimersByTime(3800));
  mockStatus.duration = 39;
  view.rerender(<Library />);
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  mockStatus.didJustFinish = false;
  view.rerender(<Library />);
  act(() => jest.advanceTimersByTime(500));
  expect(screen.getByText('準備中')).toBeTruthy();
  await act(async () => finish());
  expect(mockSeek).toHaveBeenCalledTimes(1);
  expect(screen.getByText('停止中')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
});

test.each([true, false])('待機中の解除後に期限を無視する unmount=%s', async unmount => {
  mockStatus.duration = 0;
  const view = render(<Library />);
  await screen.findByText('準備中');
  if (unmount) view.unmount();
  else fireEvent.press(screen.getByLabelText('次の曲'));
  act(() => jest.advanceTimersByTime(5000));
  expect(mockSeek).not.toHaveBeenCalled();
  expect(mockPlay).toHaveBeenCalledTimes(unmount ? 0 : 1);
  if (!unmount) expect(screen.getByTestId('selection')).toHaveTextContent('Bloom');
});

test('前曲の終端通知で新しい曲を飛ばさない', async () => {
  const view = render(<Library />);
  await screen.findByText('停止中');
  fireEvent.press(screen.getByLabelText('次の曲'));
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  mockStatus.didJustFinish = false;
  mockStatus.playing = true;
  view.rerender(<Library />);
  mockPlayer.currentStatus.playing = true;
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  expect(mockPlayer.replace).toHaveBeenCalledTimes(2);
  expect(mockPlayer.clearLockScreenControls).not.toHaveBeenCalled();
});

test.each(['replace', 'status'])('読込失敗時に旧タイトルを解除し再登録できる %s', async kind => {
  const view = render(<Library />);
  await screen.findByText('停止中');
  fireEvent.press(screen.getByLabelText('再生'));
  if (kind === 'replace') mockPlayer.replace.mockImplementationOnce(() => { throw Error('invalid'); });
  else mockStatus.error = 'invalid';
  fireEvent.press(screen.getByLabelText('次の曲'));
  expect(mockPlayer.clearLockScreenControls).toHaveBeenCalledTimes(1);
  expect(mockPlay).toHaveBeenCalledTimes(1);
  mockStatus.error = null;
  fireEvent.press(screen.getByText('Dusk'));
  expect(mockLock).toHaveBeenCalledTimes(2);
  view.unmount();
});

test('100msの合成曲は再生中通知なしでもネイティブ終端で一度だけ進む', async () => {
  const view = render(<Library />);
  await screen.findByText('停止中');
  fireEvent.press(screen.getAllByText('Dusk')[0]);
  mockStatus.duration = 0.1;
  mockPlayer.currentStatus.duration = 0.1;
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  expect(mockPlayer.replace).toHaveBeenCalledTimes(2);
  mockStatus.didJustFinish = false;
  view.rerender(<Library />);
  mockPlayer.currentStatus.currentTime = 0.1;
  mockStatus.didJustFinish = true;
  view.rerender(<Library />);
  expect(mockPlayer.replace).toHaveBeenCalledTimes(3);
  expect(screen.getByTestId('selection')).toHaveTextContent('Bloom');
  expect(mockLock).toHaveBeenCalledTimes(1);
});
