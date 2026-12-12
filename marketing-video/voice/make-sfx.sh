#!/bin/sh
# Sound effects for the videos, synthesised with ffmpeg: nothing downloaded, nothing to license.
set -e
cd "$(dirname "$0")/.." && mkdir -p media/sfx
ffmpeg -loglevel error -y -f lavfi -i "anoisesrc=color=pink:duration=0.7:amplitude=0.6:seed=7" -af "highpass=f=500,lowpass=f=5200,afade=t=in:d=0.32:curve=exp,afade=t=out:st=0.32:d=0.38,volume=0.9" -ar 48000 media/sfx/whoosh.wav
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='0.6*sin(2*PI*(900+500*exp(-40*t))*t)*exp(-38*t)':d=0.14:s=48000" -af "lowpass=f=4000" media/sfx/pop.wav
# The Backy chime: two bell-like notes, E5 then A5, with a short echo.
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='0.42*(sin(2*PI*659.25*t)+0.25*sin(2*PI*1318.5*t))*exp(-3.2*t)+0.42*gt(t,0.17)*(sin(2*PI*880*(t-0.17))+0.25*sin(2*PI*1760*(t-0.17)))*exp(-2.6*(t-0.17))':d=1.6:s=48000" -af "aecho=0.8:0.5:70|140:0.25|0.15,afade=t=out:st=1.2:d=0.4" media/sfx/backy-chime.wav
