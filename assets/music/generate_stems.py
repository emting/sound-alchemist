#!/usr/bin/env python3
"""Deterministic ACT I score (std lib + ffmpeg with libmp3lame)."""
from array import array
from math import exp, pi, sin, tanh
from pathlib import Path
import hashlib
import json
import random
import subprocess
import sys

SR = 44100
BEAT = .5
SECONDS = 16
SIZE = SR * SECONDS
TAU = 2 * pi
HERE = Path(__file__).resolve().parent

def midi(n):
    return 440 * 2 ** ((n - 69) / 12)

def make_layer():
    return [array('f', [0]) * SIZE for _ in range(2)]

def paint(layer, beat, duration, sample, pan=0):
    at = round(beat * BEAT * SR)
    gain_l, gain_r = (1 - .48 * max(0, pan)), (1 - .48 * max(0, -pan))
    for j in range(round(duration * SR)):
        v = sample(j / SR)
        n = (at + j) % SIZE
        layer[0][n] += v * gain_l
        layer[1][n] += v * gain_r

def kick(v):
    def sample(t):
        phase = TAU * (47*t + 109*.027*(1-exp(-t/.027)))
        return v * min(1, t/.0015) * exp(-t*14) * (sin(phase) + .075*sin(phase*2))
    return sample

def drum_noise(seed, v, kind):
    rng, last = random.Random(seed), 0
    def sample(t):
        nonlocal last
        white = rng.uniform(-1,1)
        high = white - .86*last
        last = white
        if kind == 'hat':
            return v * min(1, t/.003) * exp(-t*41) * (.72*high + .12*sin(9800*t)*sin(4750*t))
        if kind == 'snare':
            return v * min(1, t/.002) * (
                exp(-t*21)*(.54*high + .16*white) + exp(-t*38)*.5*sin(TAU*(177*t+.38*(1-exp(-t*45)))))
        return v * min(1, t/.004) * (exp(-t*15)*.8*sin(TAU*(87*t + (1-exp(-t*24))))+exp(-t*25)*.12*high)
    return sample

def bass_note(hz, dur, v):
    def sample(t):
        f = TAU*hz*t
        env=max(0,min(1,t/.009,(dur-t)/.026))*(.62+.38*exp(-t*11))
        return v*env*tanh(.93*sin(f)+.23*sin(2*f)+.14*exp(-t*9)*sin(4*f)+.05*sin(5*f))
    return sample

def lead_note(hz, dur, v):
    def sample(t):
        f=TAU*hz*t
        env=max(0,min(1,t/.006,(dur-t)/.09))*exp(-t*4.8)
        return v*env*(.67*sin(f+.71*exp(-t*9)*sin(f*2.005))+.15*sin(f*2.01)+.075*exp(-t*19)*sin(f*3.99))
    return sample

def make():
    drum, bass, lead = (make_layer() for _ in range(3))
    root_by_bar = [38,38,34,36,38,38,34,33] # D, Bb, C and A
    for bar, root in enumerate(root_by_bar):
        off = bar*4
        for k, v in [(0,.27),(1.5,.19),(2,.24),(3.5,.19)]:
            if bar in (3,7) and k==3.5: continue
            paint(drum,off+k,.3,kick(v))
        for n in range(8):
            beat=off+n*.5+(0.027 if n%2 else 0)
            paint(drum,beat,.11,drum_noise(1000+bar*8+n,.045 if n%2 else .034,'hat'),pan=(-.72 if n%2 else .57))
        for n in (1,3):
            paint(drum,off+n,.2,drum_noise(2000+bar*4+n,.105,'snare'),pan=.08)
        if bar in (3,7):
            for n in (3.25,3.5,3.75):
                paint(drum,off+n,.12,drum_noise(3800+bar*4+round(n*4),.115,'tom'),pan=(n-3.5)*1.8)
        seq = [(0,0,.38,.145),(.75,0,.17,.11),(1.5,12,.16,.11),(2,0,.38,.15),(2.75,7,.16,.12),(3.25,0,.16,.12),(3.75,(-2 if bar in (1,5) else 7),.11,.11)]
        for i,n,d,v in seq: paint(bass,off+i,d,bass_note(midi(root+n),d,v))
    phrase = [
        [(0,74,.46),(1.5,77,.35),(2.5,81,.50),(3.5,79,.24)],
        [(0,77,.48),(1.5,76,.39),(2.50,74,.67)],
        [(.5,77,.44),(1.5,82,.48),(3,81,.36)],
        [(0,79,.42),(1,76,.29),(2,72,.45),(3.25,73,.22)],
        [(0,74,.53),(1,77,.32),(1.75,81,.38),(3,86,.44)],
        [(0,84,.45),(1.5,81,.47),(2.75,77,.45)],
        [(0,82,.46),(1.5,81,.36),(2.5,77,.32),(3.5,74,.21)],
        [(0,76,.37),(1,79,.4),(2,73,.54)],
    ]
    for bar, notes in enumerate(phrase):
        for j,(beat,n,d) in enumerate(notes):
            hz=midi(n); at=bar*4+beat
            paint(lead,at,d,lead_note(hz,d,.170 if j==0 else .155),pan=-.32 if j%2 else .22)
            paint(lead,at+.75,d,lead_note(hz,d,.036),pan=.82)
            paint(lead,at+1.5,d,lead_note(hz,d,.018),pan=-.87)
    return {'drums':drum,'bass':bass,'melody':lead}

def pcm(layer):
    out=array('h')
    edge=round(.005*SR)
    for i, (a,b) in enumerate(zip(*layer)):
        scale=min(1,i/edge,(SIZE-1-i)/edge)*32767
        out.extend((round(a*scale),round(b*scale)))
    if sys.byteorder != 'little': out.byteswap()
    return out.tobytes()

def ff(*args, input=None):
    return subprocess.run(['ffmpeg','-nostdin','-v','error',*args],input=input,stdout=subprocess.PIPE,check=True).stdout

def vals(data):
    q=array('h'); q.frombytes(data)
    if sys.byteorder!='little': q.byteswap()
    return q

def main():
    stats={}
    decoded={}
    for name, layer in make().items():
        target=HERE / f'{name}.mp3'
        ff('-y','-f','s16le','-ar',str(SR),'-ac','2','-i','pipe:0','-c:a','libmp3lame','-b:a','112k',
           '-map_metadata','-1','-write_xing','1',str(target),input=pcm(layer))
        data=ff('-i',str(target),'-f','s16le','-ac','2','-ar',str(SR),'pipe:1')
        q=decoded[name]=vals(data)
        assert len(q)==SIZE*2
        stats[name]={'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'decoded_sample_frames':len(q)//2,
                     'decoded_peak_pcm':max(map(abs,q)), 'endpoint_pcm_jump':max(abs(q[0]-q[-2]),abs(q[1]-q[-1])),
                     'rms_pcm':round((sum(x*x for x in q)/len(q))**.5,3)}
    combos={'all_unity':(1,1,1),'bass_led':(.9,1,.10),'melody_led':(.66,.25,1)}
    mixes={}
    for name, (a,b,c) in combos.items():
        peak=max(abs(a*x+b*y+c*z) for x,y,z in zip(decoded['drums'],decoded['bass'],decoded['melody']))
        assert peak<32767
        mixes[name]={'peak_pcm':round(peak),'clip':False}
    result={'rate_hz':SR,'channels':2,'tempo_bpm':120,'meter':'4/4','bars':8,'frames':SIZE,'seconds':16,
        'ffmpeg_decode':stats,'linear_float_mix':mixes}
    (HERE/'timing-validation.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps(result,indent=2))

if __name__ == '__main__': main()
