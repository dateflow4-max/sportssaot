import urllib.request, re, time, sys
for attempt in range(8):
    html = urllib.request.urlopen('http://localhost:3000/', timeout=30).read().decode('utf-8', 'ignore')
    pieces = re.findall(r'data-piece="([^"]+)"', html)
    frames_urls = re.findall(r'/frames/[^" ]+', html)
    print(f"attempt {attempt} pieces={pieces}")
    print(f"  data-frames={html.count('data-frames')} frame_urls={len(frames_urls)} new_uuid={'6cf2612b' in html} old_uuid={'d30aed89' in html}")
    if 'racing-stripe-football-jersey' in pieces:
        print("  NEW PIECE PRESENT", frames_urls[:2], "...", frames_urls[-2:] if len(frames_urls) > 2 else "")
        break
    time.sleep(15)
else:
    sys.exit(2)
