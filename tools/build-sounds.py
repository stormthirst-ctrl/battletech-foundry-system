#!/usr/bin/env python3
"""Synthesise the weapon and impact sounds (all original, procedural).
Output: assets/sounds/weapons/*.ogg. Needs numpy, scipy and ffmpeg with libopus."""
import os, subprocess, numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "assets", "sounds", "weapons")
os.makedirs(OUT, exist_ok=True)
SR = 44100
rng = np.random.default_rng(3050)


def t_axis(seconds):
    return np.arange(int(SR * seconds)) / SR


def lp(sig, hz, order=4): return sosfilt(butter(order, hz, "low", fs=SR, output="sos"), sig)
def hp(sig, hz, order=4): return sosfilt(butter(order, hz, "high", fs=SR, output="sos"), sig)
def bp(sig, lo, hi, order=2): return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), sig)


def noise(seconds): return rng.standard_normal(int(SR * seconds))


def sweep(f0, f1, seconds, curve=6.0):
    """Frequency gliding exponentially from f0 to f1; returns phase."""
    t = t_axis(seconds)
    f = f1 + (f0 - f1) * np.exp(-curve * t / seconds)
    return 2 * np.pi * np.cumsum(f) / SR


def env(seconds, attack=0.003, decay=None, release=0.02):
    t = t_axis(seconds)
    e = np.clip(t / max(attack, 1e-4), 0, 1)
    if decay:
        e *= np.exp(-t / decay)
    # Smooth fade over the last part, so nothing stops abruptly.
    fade = max(release, 0.3 * seconds)
    e *= np.sin(np.clip((seconds - t) / fade, 0, 1) * np.pi / 2) ** 2
    return e


def place(track, clip, at):
    start = max(0, int(SR * at))
    end = min(len(track), start + len(clip))
    track[start:end] += clip[:end - start]
    return track


def reverb(sig, size=0.6, mix=0.25, tone=3000):
    ir = lp(noise(size), tone, 2) * np.exp(-t_axis(size) / (size / 5))
    wet = fftconvolve(sig, ir)[:len(sig)]
    wet /= np.abs(wet).max() + 1e-9
    return sig * (1 - mix) + wet * mix * np.abs(sig).max()


def stereo(sig, width=0.004):
    """Fake width: a slightly delayed, filtered copy on the right."""
    d = int(SR * width)
    right = np.r_[np.zeros(d), sig[:-d]] if d else sig
    return np.stack([sig, 0.85 * right + 0.15 * lp(sig, 2500, 2)])


def save(name, sig, peak=0.9, tail=0.3):
    sig = np.r_[sig, np.zeros(int(SR * tail))]
    sig = reverb(sig, mix=0.18)
    sig = np.tanh(sig / (np.abs(sig).max() + 1e-9) * 1.3)
    sig = sig / np.abs(sig).max() * peak
    fade = np.clip((len(sig) - np.arange(len(sig))) / (SR * 0.05), 0, 1)
    st = stereo(sig * fade)
    wav = os.path.join(OUT, f"{name}.wav")
    wavfile.write(wav, SR, (st.T * 32767).astype(np.int16))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-c:a", "libopus", "-b:a", "96k",
                    os.path.join(OUT, f"{name}.ogg")], check=True)
    os.remove(wav)


# ------------------------------------------------------------------ lasers
def pew(f0, f1, seconds, grit=0.08, sub=0.0):
    ph = sweep(f0, f1, seconds, 5.0)
    t = t_axis(seconds)
    vib = 1 + 0.004 * np.sin(2 * np.pi * 38 * t)
    tone = np.sin(ph * vib) + 0.35 * np.sin(2 * ph * vib + 0.5) + 0.2 * np.sin(ph * 1.007)
    tone += grit * bp(noise(seconds), 1500, 6000)
    if sub:
        tone += sub * np.sin(sweep(f0 / 4, f1 / 3, seconds, 4.0))
    return tone * env(seconds, 0.002, seconds / 2.2, 0.03)


save("laser-small", pew(2600, 700, 0.2), peak=0.7)
save("laser-medium", pew(1800, 380, 0.3), peak=0.8)
save("laser-large", pew(1150, 170, 0.5, grit=0.12, sub=0.6), peak=0.85)
pulse = np.zeros(int(SR * 0.5))
for i in range(4):
    place(pulse, pew(2100 - i * 60, 520, 0.12, grit=0.05), i * 0.075)
save("laser-pulse", pulse, peak=0.75)

# ------------------------------------------------------------------ PPC
def ppc():
    seconds = 1.1
    t = t_axis(seconds)
    out = np.zeros_like(t)
    # charge-up whine
    charge = np.sin(sweep(300, 2400, 0.18, -3.0)) * np.linspace(0, 1, int(SR * 0.18)) ** 2 * 0.35
    place(out, charge, 0)
    # the bolt: swept band of noise (whoosh) plus an electric buzz and crackle
    body_t = t_axis(seconds - 0.15)
    centre = 3500 * np.exp(-body_t / 0.25) + 250
    whoosh = np.zeros_like(body_t)
    raw = noise(seconds - 0.15)
    block = 1024
    for s in range(0, len(raw), block):
        c = centre[s]
        whoosh[s:s + block] = bp(raw[max(0, s - 2048):s + block], c * 0.6, min(c * 1.6, SR / 2 - 100))[-len(raw[s:s + block]):]
    buzz = np.sign(np.sin(2 * np.pi * 110 * body_t + 3 * np.sin(2 * np.pi * 7 * body_t))) * 0.25
    buzz = lp(buzz, 1800)
    crackle = np.zeros_like(body_t)
    for _ in range(90):
        at = int(SR * rng.exponential(0.18))
        if at < len(crackle) - 300:
            crackle[at:at + 300] += hp(rng.standard_normal(300), 3000, 2) * np.exp(-np.arange(300) / 60) * rng.uniform(0.3, 1)
    bolt = (whoosh * 2.2 + buzz + crackle * 0.6) * env(seconds - 0.15, 0.01, 0.35, 0.1)
    place(out, bolt, 0.15)
    return out


save("ppc", ppc(), peak=0.9)

# ------------------------------------------------------------------ ballistic
def bang(size=1.0, seconds=0.5):
    t = t_axis(seconds)
    crack = hp(noise(seconds), 2000) * np.exp(-t / 0.008) * 0.8
    body = lp(noise(seconds), 2200 / size) * np.exp(-t / (0.06 * size)) * 1.5
    thump = np.sin(sweep(160 / size, 45 / size, seconds, 8)) * np.exp(-t / (0.12 * size)) * 1.2
    clack = np.zeros_like(t)
    at = int(SR * 0.09 * size)
    clack[at:at + 600] = bp(rng.standard_normal(600), 1500, 5000) * np.exp(-np.arange(600) / 120) * 0.25
    return (crack + body + thump + clack) * env(seconds, 0.0005, None, 0.05)


save("ac-light", bang(0.9, 0.45), peak=0.8)
save("ac-heavy", bang(1.7, 0.9), peak=0.9)

mg = np.zeros(int(SR * 0.75))
for i in range(11):
    place(mg, bang(0.45, 0.1) * rng.uniform(0.7, 1.0), i * 0.062 + rng.uniform(-0.004, 0.004))
save("machinegun", mg, peak=0.7)

def gauss():
    seconds = 0.9
    t = t_axis(seconds)
    out = np.zeros_like(t)
    hum = np.sin(sweep(80, 900, 0.12, -4)) * np.linspace(0, 1, int(SR * 0.12)) ** 3 * 0.3
    place(out, hum, 0)
    shot_t = t_axis(seconds - 0.12)
    thunk = np.sin(sweep(220, 50, seconds - 0.12, 10)) * np.exp(-shot_t / 0.09) * 1.4
    crack = hp(noise(seconds - 0.12), 2500) * np.exp(-shot_t / 0.012)
    ring = np.sin(sweep(4200, 1900, seconds - 0.12, 3)) * np.exp(-shot_t / 0.18) * 0.25
    place(out, thunk + crack + ring, 0.12)
    return out


save("gauss", gauss(), peak=0.9)

# ------------------------------------------------------------------ missiles
def launch(seconds=0.55, pitch=1.0):
    t = t_axis(seconds)
    raw = noise(seconds)
    # A rocket motor: a low roar that recedes, a short ignition hiss and a pop.
    centre = (900 * np.exp(-t / 0.18) + 250) * pitch
    roar = np.zeros_like(t)
    block = 1024
    for s in range(0, len(raw), block):
        c = centre[s]
        roar[s:s + block] = bp(raw[max(0, s - 2048):s + block], c * 0.5, c * 1.8)[-len(raw[s:s + block]):]
    roar *= np.exp(-t / 0.22) * 2.4
    rumble = lp(raw, 220 * pitch) * np.exp(-t / 0.18) * 2.0
    hiss = bp(raw, 1500, 4000) * np.exp(-t / 0.06) * 0.35
    pop = np.sin(sweep(150, 55, seconds, 9)) * np.exp(-t / 0.035) * 1.0
    return (roar + rumble + hiss + pop) * env(seconds, 0.004, None, 0.08)


srm = np.zeros(int(SR * 0.9))
for i in range(3):
    place(srm, launch(0.55, rng.uniform(0.95, 1.1)) * rng.uniform(0.8, 1), i * 0.09)
save("srm", srm, peak=0.85)
lrm = np.zeros(int(SR * 1.6))
for i in range(9):
    place(lrm, launch(0.7, rng.uniform(0.75, 0.9)) * rng.uniform(0.6, 0.9), i * 0.1 + rng.uniform(0, 0.03))
save("lrm", lrm, peak=0.85)

# ------------------------------------------------------------------ flamer
def flamer():
    seconds = 1.3
    t = t_axis(seconds)
    raw = noise(seconds)
    flutter = 1 + 0.35 * lp(rng.standard_normal(len(t)), 12, 2) / 0.05
    roar = lp(raw, 900) * 2.0 + bp(raw, 900, 4000) * 0.5
    ignite = hp(noise(seconds), 2000) * np.exp(-t / 0.03) * 0.6
    return (roar * np.clip(flutter, 0.4, 1.6) + ignite) * env(seconds, 0.06, None, 0.35)


save("flamer", flamer(), peak=0.8)

# ------------------------------------------------------------------ impacts
def impact(size):
    seconds = 0.5 + 0.7 * size
    t = t_axis(seconds)
    crack = hp(noise(seconds), 1800) * np.exp(-t / (0.012 + 0.01 * size)) * 0.9
    boom = lp(noise(seconds), 140 + 160 / size) * np.exp(-t / (0.12 + 0.3 * size)) * (4 + 4 * size)
    body = lp(noise(seconds), 1200) * np.exp(-t / (0.06 + 0.12 * size)) * 1.5
    thump = np.sin(sweep(110, 38, seconds, 6)) * np.exp(-t / (0.1 + 0.2 * size)) * 0.9
    debris = np.zeros_like(t)
    for _ in range(int(12 * size)):
        at = int(SR * (0.08 + rng.exponential(0.15 * size)))
        n = int(SR * rng.uniform(0.004, 0.02))
        if at + n < len(t):
            debris[at:at + n] += hp(rng.standard_normal(n), rng.uniform(1500, 4500), 2) * np.exp(-np.arange(n) / (n / 4)) * rng.uniform(0.05, 0.25)
    return (crack + boom + body + thump + debris) * env(seconds, 0.001, None, 0.1)


save("impact-small", impact(0.4), peak=0.7)
save("impact-medium", impact(0.7), peak=0.8)
save("impact-large", impact(1.0), peak=0.88)
print("weapon sounds written:", sorted(os.listdir(OUT)))
