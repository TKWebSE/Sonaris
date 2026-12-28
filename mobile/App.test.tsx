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
  replace: jest.fn(),
  clearLockScreenControls: jest.fn(),
  pause: jest.fn(),
  duration: 39,
  seekTo: mockSeek,
  setActiveForLockScreen: mockLock,
};
const mockStatus = {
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
  }),
  save: (v: unknown) => mockSave(v),
  source: (s: string) => s,
}));
jest.setTimeout(20000);
beforeEach(() => jest.clearAllMocks());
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
  mockStatus.didJustFinish = true;
  mockPlayer.replace.mockImplementation(() => {
    mockStatus.didJustFinish = false;
  });
  view.rerender(<Library />);
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(1));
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
