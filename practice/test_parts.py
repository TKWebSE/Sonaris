import tempfile
import unittest
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from separate import run, digest


def fixture(path):
    t = np.arange(44100 * 11) / 44100
    signal = 5000 * np.sin(2 * np.pi * 330 * t)
    signal[::22050] += 18000
    wave = np.column_stack([signal, signal]).astype('int16')
    wavfile.write(path, 44100, wave)
    return wave


class Parts(unittest.TestCase):
    def test_preserves_source_and_timing(self):
        with tempfile.TemporaryDirectory() as base:
            path, dest = Path(base) / 'tone.wav', Path(base) / 'mix'
            original = fixture(path)
            before = digest(path)
            run(path, dest)
            self.assertEqual(before, digest(path))
            stems = [wavfile.read(dest / (label+'.wav'))[1].astype('int32')
                     for label in ['harmonic', 'percussive', 'residual']]
            self.assertTrue(all(p.shape == original.shape for p in stems))
            self.assertLessEqual(np.max(abs(sum(stems) - original)), 3)
            self.assertGreater(abs(stems[0]).mean(), 1000)
            self.assertGreater(abs(stems[1]).max(), 2000)
            with self.assertRaises(FileExistsError):
                run(path, dest)
            with self.assertRaises(ValueError):
                run(path, Path(base)/'missing', Path(base))
            self.assertFalse((Path(base)/'missing').exists())


if __name__ == '__main__':
    unittest.main()
