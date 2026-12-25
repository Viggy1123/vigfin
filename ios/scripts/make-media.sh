#!/bin/bash
# Makes a small made-up library for the tests: make-media.sh <ffmpeg> <folder>
# One file per way of playing: as it is (MP4), repacked (HEVC and H.264 in MKV) and re-encoded (10-bit H.264).
set -euo pipefail
FF="$1"; OUT="$2"
for f in "/System/Library/Fonts/Supplemental/Arial Bold.ttf" /usr/share/fonts/truetype/*/*Bold.ttf; do [ -f "$f" ] && FONT="$f" && break; done
cp "$FONT" /tmp/vigfin-test-font.ttf
run() { "$FF" -hide_banner -loglevel error -nostdin -y "$@"; }

subs() { # one line every 4 seconds
  for i in $(seq 0 4 176); do
    printf '%d\n00:%02d:%02d,000 --> 00:%02d:%02d,500\n%s %d\n\n' $((i / 4 + 1)) $((i / 60)) $((i % 60)) $(((i + 3) / 60)) $(((i + 3) % 60)) "$1" "$i"
  done
}
subs "English line" > /tmp/vigfin-en.srt
subs "Foreign words" > /tmp/vigfin-forced.srt

art() { # name, title, colors, size
  run -f lavfi -i "gradients=s=$4:c0=$3:x0=0:y0=0:x1=${4%x*}:y1=${4#*x}:d=1:speed=0.00001,drawtext=fontfile=/tmp/vigfin-test-font.ttf:text='$2':fontcolor=white:fontsize=w/9:x=(w-tw)/2:y=h*0.72" -frames:v 1 "$1"
}
picture() { echo "gradients=s=640x360:c0=$1:r=24:d=180:speed=0.02,drawtext=fontfile=/tmp/vigfin-test-font.ttf:text='%{pts\:hms}':fontcolor=white@0.6:fontsize=46:x=(w-tw)/2:y=(h-th)/2"; }
movie() { # folder name, title, colors, then ffmpeg output options and the file ending
  local dir="$OUT/movies/$1" title="$2" colors="$3" ext="$4"; shift 4
  mkdir -p "$dir"
  art "$dir/poster.jpg" "$title" "$colors" 600x900 & art "$dir/backdrop.jpg" " " "$colors" 1280x720 &
  run -f lavfi -i "$(picture "$colors")" -f lavfi -i "sine=440:r=48000:d=180" -i /tmp/vigfin-en.srt -i /tmp/vigfin-forced.srt "$@" "$dir/$(basename "$dir").$ext"
  wait
}
nfo() { # file, kind, title, year, rating, genre, story, extra
  mkdir -p "$(dirname "$1")"
  echo "<$2><title>$3</title><year>$4</year><rating>$5</rating><genre>$6</genre><plot>$7</plot>${8:-}</$2>" > "$1"
}
nfo "$OUT/movies/Ember Station (2024)/movie.nfo" movie "Ember Station" 2024 7.8 Drama "The last night train leaves a mountain town that is about to disappear from the map. Eleven passengers are on it, and only ten tickets were sold." "<mpaa>PG-13</mpaa>"
nfo "$OUT/movies/The Long Winter (2025)/movie.nfo" movie "The Long Winter" 2025 6.9 Adventure "A lighthouse keeper finds footprints in the snow that lead only one way." "<mpaa>PG</mpaa>"
nfo "$OUT/movies/Northbound (2023)/movie.nfo" movie "Northbound" 2023 8.1 Thriller "Two sisters drive a stolen truck to the end of the northernmost road." "<mpaa>R</mpaa>"
nfo "$OUT/shows/Glass Harbor (2023)/tvshow.nfo" tvshow "Glass Harbor" 2023 8.4 Mystery "Every tide brings something back to the harbor. This time it is a door."
n=1
for title in "Low Tide" "The Door" "Salt and Glass"; do
  nfo "$OUT/shows/Glass Harbor (2023)/Season 01/Glass Harbor S01E0$n.nfo" episodedetails "$title" 2023 8.0 Mystery "Nora goes down to the water and finds that somebody was there before her." "<season>1</season><episode>$n</episode>"
  n=$((n + 1))
done
FAST=(-preset ultrafast -g 48 -t 180)
movie "Ember Station (2024)" "Ember Station" 0x4a1d6e:c1=0xe8875a mkv -map 0 -map 1 -map 1 -map 2 -map 3 -c:v libx265 -pix_fmt yuv420p -x265-params log-level=error "${FAST[@]}" -c:a:0 ac3 -c:a:1 aac -c:s srt \
  -metadata:s:a:0 language=eng -metadata:s:a:1 language=fre -metadata:s:s:0 language=eng -metadata:s:s:1 language=eng -metadata:s:s:1 title=Forced -disposition:s:0 0 -disposition:s:1 forced &
movie "The Long Winter (2025)" "The Long Winter" 0x0b2a4a:c1=0x2f8f9d mp4 -map 0 -map 1 -c:v libx264 -pix_fmt yuv420p "${FAST[@]}" -c:a aac -movflags +faststart &
wait
movie "Northbound (2023)" "Northbound" 0x1f0a3c:c1=0x8b5cf6 mkv -map 0 -map 1 -map 2 -c:v libx264 -pix_fmt yuv420p10le "${FAST[@]}" -c:a flac -c:s srt -metadata:s:a:0 language=eng -metadata:s:s:0 language=eng &
show="$OUT/shows/Glass Harbor (2023)"
mkdir -p "$show/Season 01"
art "$show/poster.jpg" "Glass Harbor" 0x3d1024:c1=0xd9486e 600x900
art "$show/backdrop.jpg" " " 0x3d1024:c1=0xd9486e 1280x720
run -f lavfi -i "$(picture 0x3d1024:c1=0xd9486e)" -f lavfi -i "sine=330:r=48000:d=180" -map 0 -map 1 -c:v libx264 -pix_fmt yuv420p "${FAST[@]}" -c:a aac -metadata:s:a:0 language=eng "$show/Season 01/Glass Harbor S01E01.mkv"
for e in 2 3; do cp "$show/Season 01/Glass Harbor S01E01.mkv" "$show/Season 01/Glass Harbor S01E0$e.mkv"; done
wait
