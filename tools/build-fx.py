#!/usr/bin/env python3
"""Generate the 'Mech destruction effect images and explosion sound (all original,
procedurally generated). Output: assets/fx/*.webp and assets/sounds/mech-explosion.ogg.
Needs numpy, scipy, Pillow and ffmpeg (with libopus)."""
import os, subprocess, numpy as np
from PIL import Image
from scipy.ndimage import zoom, gaussian_filter
from scipy.signal import butter, sosfilt

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FX = os.path.join(ROOT, "assets", "fx"); SND = os.path.join(ROOT, "assets", "sounds")
os.makedirs(FX, exist_ok=True); os.makedirs(SND, exist_ok=True)
rng = np.random.default_rng(3025)

def fractal(n, octaves=5):
    out = np.zeros((n, n))
    for o in range(octaves):
        size = 4 * 2 ** o
        layer = zoom(rng.random((size, size)), n / size, order=3)[:n, :n]
        out += layer / 2 ** o
    out -= out.min(); return out / out.max()

def grid(n):
    y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
    return np.hypot(x, y), np.arctan2(y, x)

def save(name, rgba):
    Image.fromarray(np.clip(rgba * 255, 0, 255).astype(np.uint8), "RGBA").save(os.path.join(FX, name), "WEBP", quality=90, method=6)

def ramp(t, stops):
    t = np.clip(t, 0, 1); xs = [s[0] for s in stops]
    return np.stack([np.interp(t, xs, [s[1][c] for s in stops]) for c in range(3)], -1)

N = 256
r, a = grid(N)
for i in range(3):
    noise = fractal(N)
    billow = fractal(N, 6)
    edge = 0.58 + 0.34 * (billow - 0.5)
    heat = np.clip(1 - r / edge, 0, 1) ** 0.7 * (0.55 + 0.7 * noise)
    color = ramp(heat, [(0, (0.45, 0.05, 0.0)), (0.3, (0.95, 0.3, 0.02)), (0.6, (1.0, 0.65, 0.1)), (0.85, (1.0, 0.92, 0.55)), (1, (1, 1, 0.9))])
    alpha = gaussian_filter(np.clip((edge - r) / 0.18, 0, 1), 1.5) * np.clip(0.55 + noise, 0, 1)
    save(f"fireball-{i + 1}.webp", np.dstack([color, alpha]))

glow = np.clip(1 - r, 0, 1) ** 2.2
save("flash.webp", np.dstack([ramp(glow, [(0, (1, 0.8, 0.4)), (1, (1, 1, 1))]), glow]))

for i in range(2):
    noise = fractal(N)
    edge = 0.7 + 0.25 * (noise - 0.5)
    alpha = gaussian_filter(np.clip((edge - r) / 0.35, 0, 1), 3) * (0.35 + 0.65 * noise)
    shade = 0.18 + 0.32 * fractal(N)
    save(f"smoke-{i + 1}.webp", np.dstack([shade, shade * 0.97, shade * 0.94, alpha * 0.9]))

ring = np.exp(-((r - 0.78) / 0.08) ** 2) * (0.6 + 0.4 * fractal(N))
save("shockwave.webp", np.dstack([ramp(ring, [(0, (1, 0.6, 0.3)), (1, (1, 0.95, 0.8))]), ring * 0.85]))

S = 64
y, x = np.mgrid[0:S, 0:S] / (S - 1) * 2 - 1
streak = np.exp(-(y / 0.18) ** 2) * np.clip(1 - np.abs(x), 0, 1) ** 1.5 * (x > -0.9)
save("spark.webp", np.dstack([ramp(streak, [(0, (1, 0.45, 0.05)), (1, (1, 1, 0.8))]), streak]))

chunk = np.zeros((S, S)); pts = 7
angles = np.sort(rng.random(pts) * 2 * np.pi); radii = 0.5 + 0.4 * rng.random(pts)
rr, aa = np.hypot(x, y), np.arctan2(y, x) % (2 * np.pi)
limit = np.interp(aa, np.r_[angles, angles[0] + 2 * np.pi], np.r_[radii, radii[0]], period=2 * np.pi)
chunk = (rr < limit).astype(float)
shade = 0.15 + 0.25 * (x * -0.5 + y * -0.5 + 1) / 2
save("debris.webp", np.dstack([shade + 0.1, shade, shade * 0.9, gaussian_filter(chunk, 0.7)]))

# ---------------------------------------------------------------- sound
SR = 44100; T = 4.2; n = int(SR * T); t = np.arange(n) / SR
def lp(sig, hz, order=4): return sosfilt(butter(order, hz, "low", fs=SR, output="sos"), sig)
def hp(sig, hz, order=4): return sosfilt(butter(order, hz, "high", fs=SR, output="sos"), sig)
def stereo_noise(): return rng.standard_normal((2, n))

crack = hp(stereo_noise(), 1800) * np.exp(-t / 0.025) * 0.9
boom = lp(stereo_noise(), 180) * (1 - np.exp(-t / 0.006)) * np.exp(-t / 0.9) * 9
body = lp(stereo_noise(), 900) * np.exp(-t / 0.35) * 1.6
freq = 32 + 38 * np.exp(-t / 0.4)
thump = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t / 0.7) * 0.9
rumble = lp(stereo_noise(), 90) * np.exp(-((t - 1.4) / 1.6) ** 2) * 5
debris = np.zeros((2, n))
for _ in range(140):
    start = int(SR * (0.25 + rng.exponential(0.7)))
    if start >= n - 4000: continue
    length = int(SR * rng.uniform(0.004, 0.03)); ch = rng.integers(0, 2)
    seg = hp(rng.standard_normal(length), rng.uniform(1500, 5000), 2) * np.exp(-np.arange(length) / (length / 4))
    debris[ch, start:start + length] += seg * rng.uniform(0.05, 0.3) * np.exp(-(start / SR) / 1.4)
mix = crack + boom + body + thump + rumble + debris
mix *= np.minimum(1, (T - t) / 0.6)  # fade out
mix = np.tanh(mix * 1.4) * 0.92  # soft saturation
mix /= np.abs(mix).max() / 0.95
wav = os.path.join(SND, "mech-explosion.wav")
from scipy.io import wavfile
wavfile.write(wav, SR, (mix.T * 32767).astype(np.int16))
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libopus", "-b:a", "128k", os.path.join(SND, "mech-explosion.ogg")], check=True)
os.remove(wav)

# ---------------------------------------------------------------- earthquake rumble
T = 7.0; n = int(SR * T); t = np.arange(n) / SR
env = np.clip(t / 0.8, 0, 1) ** 1.5 * np.clip((T - t) / 2.5, 0, 1) ** 1.2
swell = 0.75 + 0.25 * np.sin(2 * np.pi * 0.7 * t) * np.sin(2 * np.pi * 0.23 * t + 1)
deep = lp(stereo_noise(), 60) * 14
mid = lp(hp(stereo_noise(), 80), 300) * 1.4
groan = np.sin(2 * np.pi * np.cumsum(26 + 6 * np.sin(2 * np.pi * 0.31 * t)) / SR) * 0.5
quake = (deep + mid + groan) * env * swell
cracks = np.zeros((2, n))
for _ in range(60):
    start = int(SR * rng.uniform(0.6, T - 1.5)); length = int(SR * rng.uniform(0.01, 0.08)); ch = rng.integers(0, 2)
    seg = lp(hp(rng.standard_normal(length), 400, 2), 3000, 2) * np.exp(-np.arange(length) / (length / 3))
    cracks[ch, start:start + length] += seg * rng.uniform(0.1, 0.45) * env[start]
quake += cracks
quake = np.tanh(quake * 1.2); quake /= np.abs(quake).max() / 0.95
wav = os.path.join(SND, "earthquake.wav")
wavfile.write(wav, SR, (quake.T * 32767).astype(np.int16))
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libopus", "-b:a", "128k", os.path.join(SND, "earthquake.ogg")], check=True)
os.remove(wav)
print("fx and sounds written")
