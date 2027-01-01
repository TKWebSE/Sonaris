"""Offline, opt-in practice stems. No model or recording download."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def decode(source, output):
    # Do not let FFmpeg follow playlists, embedded URLs or auxiliary files.
    fmt = {'.mp3': 'mp3', '.wav': 'wav'}.get(source.suffix.lower())
    if not fmt or not source.is_file():
        raise ValueError('ローカルの MP3 または WAV を指定してください')
    with source.open('rb') as stream:
        subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-protocol_whitelist', 'pipe',
                        '-f', fmt, '-i', 'pipe:0', '-map_metadata', '-1', '-vn',
                        '-t', '301', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le',
                        '-n', str(output)], stdin=stream, check=True)
    with wave.open(str(output)) as wav:
        if not 2048 <= wav.getnframes() <= 300 * 44100:
            raise ValueError('0.05秒〜5分の音声を指定してください')


def components(source, folder):
    """Median filtering along time/frequency axes. Ambiguous bins go to residual."""
    import numpy as np
    from scipy import signal, ndimage
    from scipy.io import wavfile
    rate, pcm = wavfile.read(source)
    labels = ['harmonic', 'percussive', 'residual']
    outputs = [np.zeros_like(pcm) for _ in labels]
    # Bound temporary FFT arrays. Blend overlapping blocks at the joins.
    step, fade = rate * 10, 8192
    for start in range(0, len(pcm), step):
        if start and start + fade >= len(pcm):
            break
        end = min(start + step + fade, len(pcm))
        print(round(start / len(pcm) * 100), '%', flush=True)
        for channel in range(2):
            data = pcm[start:end, channel].astype('float32')
            _, _, spec = signal.stft(data, rate, nperseg=2048, noverlap=1536)
            mag = np.abs(spec)
            h = ndimage.median_filter(mag, size=(1, 17))
            p = ndimage.median_filter(mag, size=(17, 1))
            total = h + p + 1e-9
            tonal = np.maximum(h - p, 0) / total
            attack = np.maximum(p - h, 0) / total
            for target, mask in zip(outputs, [tonal, attack, 1 - tonal - attack]):
                _, values = signal.istft(spec * mask, rate, nperseg=2048, noverlap=1536)
                if start:
                    weight = np.linspace(0, 1, fade)
                    values[:fade] = weight * values[:fade] + (1 - weight) * target[start:start+fade, channel]
                target[start:end, channel] = np.clip(np.rint(values[:len(data)]), -32768, 32767)
    for label, data in zip(labels, outputs):
        wavfile.write(folder / (label + '.wav'), rate, data)


def run(source, destination, repo=None, device='cpu'):
    source = source.resolve(strict=True)
    if destination.exists():
        raise FileExistsError('既存フォルダは変更しません。新しい保存先を指定してください')
    # Keep incomplete output out of the user-visible destination.
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        root = Path(temp)
        decoded, result = root / 'input.wav', root / 'result'
        result.mkdir()
        original = digest(source)
        decode(source, decoded)
        if repo is None:
            components(decoded, result)
            method = 'hpss-v1'
        else:
            # Only an explicitly selected, preinstalled local repository.
            repo = repo.resolve(strict=True)
            if not (repo / 'htdemucs_6s.yaml').is_file() or not list(repo.glob('*.th')):
                raise ValueError('信頼済みのローカル6パートモデルが必要です')
            method = 'htdemucs_6s'
            subprocess.run([sys.executable, '-m', 'demucs', '--repo', str(repo), '-n', method,
                            '-d', device, '--shifts', '0', '-o', str(root), str(decoded)], check=True)
            for name in ['vocals', 'guitar', 'bass', 'drums', 'piano', 'other']:
                shutil.move(root / method / 'input' / (name + '.wav'), result / (name + '.wav'))
        if original != digest(source):
            raise ValueError('処理中に原本が変わったため中止しました')
        files = {p.name: digest(p) for p in result.glob('*.wav')}
        (result / 'parts.json').write_text(json.dumps(dict(source_sha256=original, method=method,
                                                           files=files), indent=2), encoding='utf8')
        result.rename(destination)
        print('100%')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--owned', action='store_true', required=True, help='本人所有または解析許諾済み')
    parser.add_argument('--model-repo', type=Path)
    parser.add_argument('--device', choices=['cpu', 'cuda'], default='cpu')
    args = parser.parse_args()
    run(args.source, args.destination, args.model_repo, args.device)
